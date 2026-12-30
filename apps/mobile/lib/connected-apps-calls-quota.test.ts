import { describe, expect, it } from "vitest";
import type { AppCallUsage, IssueAppCall } from "@multica/core/types";
import {
  groupIssueAppCallsByApp,
  groupIssueAppCallsByTask,
  resolveAppCallRow,
  toolLabel,
} from "./connected-apps";

function makeCall(overrides: Partial<IssueAppCall> = {}): IssueAppCall {
  return {
    id: "c1",
    task_id: "task-1",
    agent_id: "agent-1",
    account_scope: "personal",
    account_owner_user_id: "user-1",
    toolkit_slug: "gmail",
    tool_slug: "GMAIL_SEND_EMAIL",
    action_class: "send",
    outcome: "ok",
    request_id: null,
    error: null,
    created_at: "2026-12-30T10:00:00Z",
    ...overrides,
  };
}

describe("toolLabel and Issue App Calls grouping", () => {
  it("strips matching toolkit prefix (including hyphenated slugs) and formats title case", () => {
    expect(toolLabel("gmail", "GMAIL_SEND_EMAIL")).toBe("Send email");
    expect(toolLabel("google-calendar", "GOOGLE_CALENDAR_CREATE_EVENT")).toBe(
      "Create event",
    );
    expect(toolLabel("feishu", "LIST_DOCUMENTS")).toBe("List documents");
    expect(toolLabel("slack", "SLACK_")).toBe("SLACK_");
  });

  it("groups task calls by tool, picks newest call as latest outcome, and preserves chronological order", () => {
    // API returns newest-first
    const calls: IssueAppCall[] = [
      makeCall({
        id: "c3",
        task_id: "task-1",
        toolkit_slug: "github",
        tool_slug: "GITHUB_ADD_COMMENT",
        outcome: "ok",
      }),
      makeCall({
        id: "c2",
        task_id: "task-1",
        toolkit_slug: "gmail",
        tool_slug: "GMAIL_SEND_EMAIL",
        outcome: "error",
        error: "SMTP failed",
      }),
      makeCall({
        id: "c1",
        task_id: "task-1",
        toolkit_slug: "gmail",
        tool_slug: "GMAIL_SEND_EMAIL",
        outcome: "ok",
      }),
      makeCall({
        id: "c-other",
        task_id: "task-2",
        toolkit_slug: "slack",
        tool_slug: "SLACK_POST_MESSAGE",
        outcome: "ok",
      }),
    ];

    const groups = groupIssueAppCallsByTask(calls, "task-1");
    expect(groups.map((g) => g.tool)).toEqual([
      "GMAIL_SEND_EMAIL",
      "GITHUB_ADD_COMMENT",
    ]);
    expect(groups[0]?.calls).toHaveLength(2);
    expect(groups[0]?.latest.id).toBe("c2");
    expect(groups[0]?.latest.outcome).toBe("error");
    expect(groups[0]?.latest.error).toBe("SMTP failed");
  });

  it("aggregates issue app calls by (account_scope, toolkit_slug) and reports notable non-ok outcomes", () => {
    const calls: IssueAppCall[] = [
      makeCall({
        id: "c1",
        account_scope: "team",
        toolkit_slug: "github",
        tool_slug: "GITHUB_CREATE_PR",
        outcome: "ok",
      }),
      makeCall({
        id: "c2",
        account_scope: "team",
        toolkit_slug: "github",
        tool_slug: "GITHUB_CREATE_PR",
        outcome: "rate_limited",
      }),
      makeCall({
        id: "c3",
        account_scope: "personal",
        toolkit_slug: "github",
        tool_slug: "GITHUB_LIST_ISSUES",
        outcome: "pending",
      }),
    ];

    const summary = groupIssueAppCallsByApp(calls);
    expect(summary).toHaveLength(2);
    expect(summary[0]?.key).toBe("team:github");
    expect(summary[0]?.calls).toHaveLength(2);
    expect(summary[0]?.tools.get("GITHUB_CREATE_PR")).toBe(2);
    expect(summary[0]?.notable).toEqual([{ outcome: "rate_limited", count: 1 }]);
    expect(summary[1]?.key).toBe("personal:github");
    expect(summary[1]?.notable).toEqual([{ outcome: "pending", count: 1 }]);
  });
});

describe("resolveAppCallRow monthly quota derivation", () => {
  const usage = (overrides: Partial<AppCallUsage> = {}): AppCallUsage => ({
    action: "enforce",
    used: 40,
    limit: 100,
    reached: false,
    resetAt: "2027-01-01T00:00:00Z",
    members: [{ userId: "u1", calls: 40 }],
    ...overrides,
  });

  it("returns null when action is off or usage is not loaded yet", () => {
    expect(
      resolveAppCallRow(
        {
          action: "off",
          used: null,
          limit: null,
          reached: null,
          resetAt: null,
          members: [],
        },
        false,
        { mode: "limited", limit: 100 },
      ),
    ).toBeNull();
    expect(
      resolveAppCallRow(undefined, false, { mode: "limited", limit: 100 }),
    ).toBeNull();
  });

  it("returns unavailable when usage read fails and plan has a limited quota, otherwise null", () => {
    expect(
      resolveAppCallRow(undefined, true, { mode: "limited", limit: 250 }),
    ).toEqual({ kind: "unavailable", limit: 250 });
    expect(resolveAppCallRow(undefined, true, null)).toBeNull();
    expect(
      resolveAppCallRow(undefined, true, { mode: "unlimited", limit: null }),
    ).toBeNull();
  });

  it("computes reached under enforce, never under observe, and prefers entitlement limit snapshot", () => {
    expect(resolveAppCallRow(usage({ used: 100 }), false, null)).toEqual({
      kind: "metered",
      used: 100,
      limit: 100,
      reached: true,
      resetAt: "2027-01-01T00:00:00Z",
      members: [{ userId: "u1", calls: 40 }],
    });

    // Observe mode never marks reached even when used > limit
    expect(
      resolveAppCallRow(usage({ action: "observe", used: 500 }), false, null),
    ).toMatchObject({ kind: "metered", used: 500, limit: 100, reached: false });

    // Upgraded plan entitlement limit takes priority immediately over stale usage limit
    expect(
      resolveAppCallRow(usage({ used: 100, limit: 100 }), false, {
        mode: "limited",
        limit: 1500,
      }),
    ).toMatchObject({
      kind: "metered",
      used: 100,
      limit: 1500,
      reached: false,
    });
  });
});
