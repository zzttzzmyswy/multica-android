import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { IssueStatusEntry, TimelineEntry } from "@multica/core/types";
import {
  IssuePullRequestsResponseSchema,
  PRAutoCompleteSchema,
  PRAutoLinkSchema,
} from "@/data/schemas";
import {
  PR_MERGE_STATUS_NONE,
  derivePRMergeStatus,
  mergePRMergeStatusSetting,
  prMergeStatusGroups,
} from "./github-settings";
import { formatActivity } from "./format-activity";
import { setLocale } from "./i18n";

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "en-US" }],
}));

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

let api: typeof import("@/data/api").api;

beforeAll(async () => {
  api = (await import("@/data/api")).api;
});

beforeEach(() => {
  vi.restoreAllMocks();
  setLocale("en");
});

const SAMPLE_PR = {
  id: "pr-1",
  provider: "github",
  workspace_id: "ws-1",
  repo_owner: "acme",
  repo_name: "app",
  number: 42,
  title: "Fix bug",
  state: "open",
  html_url: "https://github.com/acme/app/pull/42",
  branch: "fix-bug",
  author_login: "alice",
  author_avatar_url: null,
  merged_at: null,
  closed_at: null,
  pr_created_at: "2026-12-30T00:00:00Z",
  pr_updated_at: "2026-12-30T00:00:00Z",
  link_source: "manual",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("PRAutoCompleteSchema / PRAutoLinkSchema / IssuePullRequestsResponseSchema", () => {
  it("parses valid auto_complete and auto_link blocks", () => {
    expect(
      PRAutoCompleteSchema.parse({
        state: "waiting",
        pull_request_ids: ["pr-1"],
        issue_disabled: false,
        workspace_enabled: true,
        target_status: "in_review",
      }),
    ).toEqual({
      state: "waiting",
      pull_request_ids: ["pr-1"],
      issue_disabled: false,
      workspace_enabled: true,
      target_status: "in_review",
    });

    expect(
      PRAutoLinkSchema.parse({ active: false, reason: "no_integration" }),
    ).toEqual({ active: false, reason: "no_integration" });
  });

  it("degrades malformed auto_complete / auto_link to null without discarding pull_requests", () => {
    const parsed = IssuePullRequestsResponseSchema.parse({
      pull_requests: [SAMPLE_PR],
      auto_complete: { state: 12345 },
      auto_link: { active: "yes" },
    });
    expect(parsed.pull_requests).toHaveLength(1);
    expect(parsed.pull_requests[0]?.number).toBe(42);
    expect(parsed.auto_complete).toBeNull();
    expect(parsed.auto_link).toBeNull();
  });
});

describe("derivePRMergeStatus & prMergeStatusGroups", () => {
  it("follows legacy pr_auto_complete_enabled fallback when pr_merge_status is absent", () => {
    expect(derivePRMergeStatus(null)).toBe("done");
    expect(derivePRMergeStatus({ settings: {} })).toBe("done");
    expect(
      derivePRMergeStatus({ settings: { pr_auto_complete_enabled: true } }),
    ).toBe("done");
    expect(
      derivePRMergeStatus({ settings: { pr_auto_complete_enabled: false } }),
    ).toBe(PR_MERGE_STATUS_NONE);
  });

  it("normalizes whitespace and casing and degrades invalid values to none", () => {
    expect(
      derivePRMergeStatus({ settings: { pr_merge_status: "  In_Review  " } }),
    ).toBe("in_review");
    expect(
      derivePRMergeStatus({ settings: { pr_merge_status: "   " } }),
    ).toBe(PR_MERGE_STATUS_NONE);
    expect(
      derivePRMergeStatus({ settings: { pr_merge_status: 42 } }),
    ).toBe(PR_MERGE_STATUS_NONE);
    expect(
      mergePRMergeStatusSetting({ issue_prefix: "MYS" }, "in_review"),
    ).toEqual({ issue_prefix: "MYS", pr_merge_status: "in_review" });
  });

  it("builds started/done option groups while excluding blocked and archived statuses", () => {
    const statuses: IssueStatusEntry[] = [
      {
        id: "s-1",
        workspace_id: "ws-1",
        key: "qa_review",
        name: "QA Review",
        category: "in_review",
        color: "#00f",
        description: "",
        position: 10,
        is_system: false,
        archived_at: null,
        created_at: "",
        updated_at: "",
      },
      {
        id: "s-2",
        workspace_id: "ws-1",
        key: "blocked",
        name: "Blocked",
        category: "blocked",
        color: "#f00",
        description: "",
        position: 20,
        is_system: true,
        archived_at: null,
        created_at: "",
        updated_at: "",
      },
      {
        id: "s-3",
        workspace_id: "ws-1",
        key: "retired_done",
        name: "Retired",
        category: "done",
        color: "#0f0",
        description: "",
        position: 30,
        is_system: false,
        archived_at: "2026-12-01T00:00:00Z",
        created_at: "",
        updated_at: "",
      },
    ];
    const groups = prMergeStatusGroups(statuses);
    expect(groups).toEqual([
      { groupKey: "started", keys: ["in_progress", "in_review", "qa_review"] },
      { groupKey: "done", keys: ["done"] },
    ]);
  });
});

describe("PR automation API methods", () => {
  it("calls link, unlink, and setIssuePRAutoComplete with expected HTTP contracts", async () => {
    const envelope = {
      pull_requests: [SAMPLE_PR],
      auto_complete: {
        state: "issue_disabled",
        pull_request_ids: ["pr-1"],
        issue_disabled: true,
        workspace_enabled: true,
        target_status: "done",
      },
      auto_link: { active: true },
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(envelope))
      .mockResolvedValueOnce(jsonResponse({ ...envelope, pull_requests: [] }))
      .mockResolvedValueOnce(jsonResponse(envelope));

    const linked = await api.linkIssuePullRequest("issue-1", {
      url: "https://github.com/acme/app/pull/42",
    });
    expect(linked.pull_requests).toHaveLength(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.test/api/issues/issue-1/pull-requests",
    );
    expect((fetchSpy.mock.calls[0]?.[1] as RequestInit).method).toBe("POST");

    const unlinked = await api.unlinkIssuePullRequest("issue-1", "pr-1");
    expect(unlinked.pull_requests).toEqual([]);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toBe(
      "https://api.test/api/issues/issue-1/pull-requests/pr-1",
    );
    expect((fetchSpy.mock.calls[1]?.[1] as RequestInit).method).toBe("DELETE");

    const toggled = await api.setIssuePRAutoComplete("issue-1", true);
    expect(toggled.auto_complete?.issue_disabled).toBe(true);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toBe(
      "https://api.test/api/issues/issue-1/pr-auto-complete",
    );
    expect((fetchSpy.mock.calls[2]?.[1] as RequestInit).method).toBe("PUT");
    expect(
      JSON.parse(String((fetchSpy.mock.calls[2]?.[1] as RequestInit).body)),
    ).toEqual({ disabled: true });
  });
});

describe("formatActivity pr_auto_complete_changed", () => {
  const baseEntry: TimelineEntry = {
    type: "activity",
    id: "act-1",
    actor_type: "member",
    actor_id: "u-1",
    action: "pr_auto_complete_changed",
    details: {},
    created_at: "2026-12-30T00:00:00Z",
  };

  it("formats disabled and enabled messages in both en and zh", () => {
    setLocale("en");
    expect(
      formatActivity(
        { ...baseEntry, details: { disabled: true } },
        () => "Alice",
        { locale: "en-US" },
      ),
    ).toBe("set this issue to keep its status when PRs merge");
    expect(
      formatActivity(
        { ...baseEntry, details: { disabled: false } },
        () => "Alice",
        { locale: "en-US" },
      ),
    ).toBe("set this issue to change status when PRs merge again");

    setLocale("zh");
    expect(
      formatActivity(
        { ...baseEntry, details: { disabled: true } },
        () => "Alice",
        { locale: "zh-CN" },
      ),
    ).toBe("设置此任务合并后不改状态");
    expect(
      formatActivity(
        { ...baseEntry, details: { disabled: false } },
        () => "Alice",
        { locale: "zh-CN" },
      ),
    ).toBe("恢复了此任务合并后改状态");
  });
});
