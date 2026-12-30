import { QueryClient } from "@tanstack/react-query";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { IssueUnread } from "@multica/core/types";
import { IssueUnreadPageSchema } from "./schemas";
import { ApiError } from "./api-error";

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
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

let api: typeof import("./api").api;
let issueUnreadKeys: typeof import("./queries/issue-unread").issueUnreadKeys;
let issueUnreadTarget: typeof import("./queries/issue-unread").issueUnreadTarget;
let refreshIssueUnread: typeof import("./queries/issue-unread").refreshIssueUnread;
let applyIssueUnreadOptimistic: typeof import("./mutations/issue-unread").applyIssueUnreadOptimistic;
let shouldRetryIssueUnreadMutation: typeof import("./mutations/issue-unread").shouldRetryIssueUnreadMutation;
let nextIssueReadAutoClear: typeof import("@/lib/use-mark-issue-read-while-viewing").nextIssueReadAutoClear;
let INITIAL_ISSUE_READ_VIEWING_STATE: typeof import("@/lib/use-mark-issue-read-while-viewing").INITIAL_ISSUE_READ_VIEWING_STATE;

beforeAll(async () => {
  api = (await import("./api")).api;
  const queries = await import("./queries/issue-unread");
  issueUnreadKeys = queries.issueUnreadKeys;
  issueUnreadTarget = queries.issueUnreadTarget;
  refreshIssueUnread = queries.refreshIssueUnread;
  const mutations = await import("./mutations/issue-unread");
  applyIssueUnreadOptimistic = mutations.applyIssueUnreadOptimistic;
  shouldRetryIssueUnreadMutation = mutations.shouldRetryIssueUnreadMutation;
  const viewing = await import("@/lib/use-mark-issue-read-while-viewing");
  nextIssueReadAutoClear = viewing.nextIssueReadAutoClear;
  INITIAL_ISSUE_READ_VIEWING_STATE = viewing.INITIAL_ISSUE_READ_VIEWING_STATE;
});

beforeEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("IssueUnreadPageSchema", () => {
  it("normalizes nullish fields and preserves open outcome strings", () => {
    const parsed = IssueUnreadPageSchema.parse({
      items: [
        {
          issue_id: "i-1",
          outcome: "completed",
          agent_id: "a-1",
          task_id: "t-1",
          comment_id: "c-1",
          created_at: "2026-12-30T00:00:00Z",
        },
        {
          issue_id: "i-2",
          outcome: "future_outcome",
          created_at: "2026-12-30T00:01:00Z",
        },
      ],
      next_cursor: undefined,
    });
    expect(parsed.items).toEqual([
      {
        issue_id: "i-1",
        outcome: "completed",
        agent_id: "a-1",
        task_id: "t-1",
        comment_id: "c-1",
        created_at: "2026-12-30T00:00:00Z",
      },
      {
        issue_id: "i-2",
        outcome: "future_outcome",
        agent_id: null,
        task_id: null,
        comment_id: null,
        created_at: "2026-12-30T00:01:00Z",
      },
    ]);
    expect(parsed.next_cursor).toBeNull();
  });
});

describe("api.listIssueUnread cursor pagination & loop guard", () => {
  it("fetches multiple cursor pages until next_cursor is null", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              issue_id: "i-1",
              outcome: "completed",
              created_at: "2026-12-30T00:00:00Z",
            },
          ],
          next_cursor: "cur-2",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              issue_id: "i-2",
              outcome: "failed",
              created_at: "2026-12-30T00:01:00Z",
            },
          ],
          next_cursor: null,
        }),
      );

    const items = await api.listIssueUnread();
    expect(items.map((x) => x.issue_id)).toEqual(["i-1", "i-2"]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain(
      "/api/issues/unread?cursor=cur-2",
    );
  });

  it("breaks immediately if the server repeats a cursor (cycle protection)", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { issue_id: "i-1", outcome: "manual", created_at: "2026-12-30T00:00:00Z" },
          ],
          next_cursor: "cur-a",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { issue_id: "i-2", outcome: "manual", created_at: "2026-12-30T00:01:00Z" },
          ],
          next_cursor: "cur-b",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          items: [],
          next_cursor: "cur-a",
        }),
      );

    const items = await api.listIssueUnread();
    expect(items.map((x) => x.issue_id)).toEqual(["i-1", "i-2"]);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});

describe("issueUnreadTarget & optimistic cache helpers", () => {
  it("prefers comment_id over task_id and returns null for manual marks", () => {
    expect(
      issueUnreadTarget({
        issue_id: "i-1",
        outcome: "completed",
        agent_id: "a-1",
        task_id: "t-1",
        comment_id: "c-1",
        created_at: "2026-12-30T00:00:00Z",
      }),
    ).toBe("c-1");
    expect(
      issueUnreadTarget({
        issue_id: "i-1",
        outcome: "completed",
        agent_id: "a-1",
        task_id: "t-1",
        comment_id: null,
        created_at: "2026-12-30T00:00:00Z",
      }),
    ).toBe("t-1");
    expect(
      issueUnreadTarget({
        issue_id: "i-1",
        outcome: "manual",
        agent_id: null,
        task_id: null,
        comment_id: null,
        created_at: "2026-12-30T00:00:00Z",
      }),
    ).toBeNull();
    expect(issueUnreadTarget(null)).toBeNull();
  });

  it("applies optimistic mark unread/read and supports rollback on failure", async () => {
    const initial: IssueUnread[] = [
      {
        issue_id: "i-1",
        outcome: "completed",
        agent_id: "a-1",
        task_id: "t-1",
        comment_id: "c-1",
        created_at: "2026-12-30T00:00:00Z",
      },
    ];
    const afterRead = applyIssueUnreadOptimistic(initial, "i-1", false);
    expect(afterRead).toEqual([]);

    const afterUnread = applyIssueUnreadOptimistic(
      afterRead,
      "i-2",
      true,
      "2026-12-30T01:00:00Z",
    );
    expect(afterUnread).toEqual([
      {
        issue_id: "i-2",
        outcome: "manual",
        agent_id: null,
        task_id: null,
        comment_id: null,
        created_at: "2026-12-30T01:00:00Z",
      },
    ]);
    // Idempotent when already marked.
    expect(applyIssueUnreadOptimistic(afterUnread, "i-2", true)).toBe(afterUnread);

    // Retry policy: network / 5xx retries up to 2 failures; 4xx never retries.
    expect(shouldRetryIssueUnreadMutation(0, new Error("offline"))).toBe(true);
    expect(shouldRetryIssueUnreadMutation(1, new ApiError("timeout", 0, undefined))).toBe(true);
    expect(shouldRetryIssueUnreadMutation(1, new ApiError("err", 503, undefined))).toBe(true);
    expect(shouldRetryIssueUnreadMutation(2, new ApiError("err", 503, undefined))).toBe(false);
    expect(shouldRetryIssueUnreadMutation(0, new ApiError("forbidden", 403, undefined))).toBe(false);

    // refreshIssueUnread cancels and invalidates the workspace query key.
    const qc = new QueryClient();
    const cancelSpy = vi.spyOn(qc, "cancelQueries");
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    await refreshIssueUnread(qc, "ws-1");
    expect(cancelSpy).toHaveBeenCalledWith({ queryKey: issueUnreadKeys.all("ws-1") });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: issueUnreadKeys.all("ws-1") });
  });
});

describe("useMarkIssueReadWhileViewing state machine (nextIssueReadAutoClear)", () => {
  const completedMark: IssueUnread = {
    issue_id: "i-1",
    outcome: "completed",
    agent_id: "a-1",
    task_id: "t-1",
    comment_id: "c-1",
    created_at: "2026-12-30T00:00:00Z",
  };

  it("clears unread on open in foreground and does not loop if write fails and rolls back", () => {
    const first = nextIssueReadAutoClear(INITIAL_ISSUE_READ_VIEWING_STATE, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: completedMark,
    });
    expect(first.shouldMarkRead).toBe(true);

    // Same mark rolls back after a failed write → must NOT resubmit.
    const rollback = nextIssueReadAutoClear(first.nextState, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: completedMark,
    });
    expect(rollback.shouldMarkRead).toBe(false);

    // A newer run completes while staying on the issue → clears again.
    const newer = nextIssueReadAutoClear(rollback.nextState, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: { ...completedMark, created_at: "2026-12-30T00:05:00Z" },
    });
    expect(newer.shouldMarkRead).toBe(true);
  });

  it("preserves a manual unread mark set while the issue stays open", () => {
    const opened = nextIssueReadAutoClear(INITIAL_ISSUE_READ_VIEWING_STATE, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: null,
    });
    expect(opened.shouldMarkRead).toBe(false);

    const manualWhileOpen = nextIssueReadAutoClear(opened.nextState, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: {
        issue_id: "i-1",
        outcome: "manual",
        agent_id: null,
        task_id: null,
        comment_id: null,
        created_at: "2026-12-30T00:10:00Z",
      },
    });
    expect(manualWhileOpen.shouldMarkRead).toBe(false);
  });

  it("does not clear while backgrounded or unfocused, and clears once foregrounded", () => {
    const bg = nextIssueReadAutoClear(INITIAL_ISSUE_READ_VIEWING_STATE, {
      issueId: "i-1",
      isSuccess: true,
      active: false,
      unread: completedMark,
    });
    expect(bg.shouldMarkRead).toBe(false);

    const fg = nextIssueReadAutoClear(bg.nextState, {
      issueId: "i-1",
      isSuccess: true,
      active: true,
      unread: completedMark,
    });
    expect(fg.shouldMarkRead).toBe(true);
  });
});
