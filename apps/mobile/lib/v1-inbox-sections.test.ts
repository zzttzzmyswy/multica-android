import { describe, expect, it } from "vitest";
import type {
  AgentTask,
  InboxItem,
  IssueWaitingSummaryRow,
} from "@multica/core/types";
import type { IssueActivityState } from "@multica/core/issues/surface/issue-activity";
import {
  buildV1InboxListRows,
  buildV1InboxPlacement,
  buildV1WaitingEntries,
  buildV1WorkingEntries,
  countV1InboxUnread,
  isV1InboxEnabled,
  isV1NeedsMeInboxItem,
  isV1ResultInboxItem,
  partitionV1InboxItems,
  placeV1InboxItem,
} from "@/lib/v1-inbox-sections";
import {
  buildActiveWaitingMap,
  computeWaitingTimerState,
  continuationWakeupEndMs,
  formatWaitingReason,
  isContinuationWakeup,
} from "@/lib/v1-waiting";

const NOW = Date.parse("2026-12-28T10:00:00Z");

const makeItem = (overrides: Partial<InboxItem> = {}): InboxItem => ({
  id: "item-1",
  workspace_id: "ws-1",
  recipient_type: "member",
  recipient_id: "u-1",
  actor_type: "agent",
  actor_id: "a-1",
  type: "new_comment",
  severity: "info",
  issue_id: "iss-1",
  issue_identifier: "MYS-1",
  title: "Issue 1",
  body: "Done!",
  issue_status: "in_progress",
  read: false,
  archived: false,
  created_at: "2026-12-28T09:00:00Z",
  details: null,
  ...overrides,
});

const makeTask = (overrides: Partial<AgentTask> = {}): AgentTask => ({
  id: "t-1",
  agent_id: "a-1",
  runtime_id: "rt-1",
  issue_id: "iss-1",
  issue_identifier: "MYS-1",
  issue_title: "Issue 1",
  status: "running",
  priority: 0,
  dispatched_at: null,
  started_at: "2026-12-28T09:30:00Z",
  completed_at: null,
  result: null,
  error: null,
  created_at: "2026-12-28T09:30:00Z",
  ...overrides,
});

const makeActivity = (
  runningTasks: AgentTask[] = [],
  queuedTasks: AgentTask[] = [],
): IssueActivityState => ({
  isWorking: runningTasks.length > 0,
  isQueued: queuedTasks.length > 0,
  runningTasks,
  queuedTasks,
});

const makeWait = (
  overrides: Partial<IssueWaitingSummaryRow> = {},
): IssueWaitingSummaryRow => ({
  id: "w-1",
  issue_id: "iss-wait",
  agent_id: "a-1",
  agent_name: "Worker",
  kind: "event",
  mode: "once",
  event_types: [],
  filter_task_id: null,
  filter_agent_name: null,
  interval_seconds: null,
  cron_expression: null,
  timezone: "UTC",
  next_fire_at: null,
  expires_at: "2026-12-28T12:00:00Z",
  condition: { type: "pull_request", event: "checks_finished" },
  waiting_source: "self",
  waiting_until: "2026-12-28T12:00:00Z",
  created_at: "2026-12-28T09:00:00Z",
  issue_title: "PR waiting",
  issue_identifier: "MYS-9",
  issue_status: "in_review",
  ...overrides,
});

describe("isV1InboxEnabled", () => {
  it("enables only when multica_v1 is true and viewer is not a guest", () => {
    expect(isV1InboxEnabled({ feature_flags: { multica_v1: true } }, false)).toBe(
      true,
    );
    expect(isV1InboxEnabled({ feature_flags: { multica_v1: true } }, true)).toBe(
      false,
    );
    expect(
      isV1InboxEnabled({ feature_flags: { multica_v1: false } }, false),
    ).toBe(false);
    expect(isV1InboxEnabled(undefined, false)).toBe(false);
  });
});

describe("V1 inbox classification & placement", () => {
  it("handles squad_handoff, request_waiting, and returned snooze correctly", () => {
    const handoff = makeItem({
      type: "mentioned",
      details: { squad_handoff: "true" },
    });
    expect(isV1NeedsMeInboxItem(handoff, NOW)).toBe(false);
    expect(isV1ResultInboxItem(handoff)).toBe(false);

    const reqWaiting = makeItem({
      type: "new_comment",
      details: { request_waiting: "true" },
    });
    expect(isV1ResultInboxItem(reqWaiting)).toBe(false);

    const snoozeReturned = makeItem({
      type: "status_changed",
      created_at: "2026-12-27T08:00:00Z",
      snoozed_until: "2026-12-28T09:00:00Z",
    });
    expect(isV1NeedsMeInboxItem(snoozeReturned, NOW)).toBe(true);
  });

  it("enforces 5-level mutually exclusive ownership across Needs me / Updates / Working / Waiting", () => {
    const items = [
      // 1. Needs me (even while agent is running on iss-1)
      makeItem({ id: "i-ask", issue_id: "iss-1", type: "agent_question" }),
      // 2. Unread finished result (stays in Updates even while running on iss-2)
      makeItem({ id: "i-result", issue_id: "iss-2", type: "new_comment", read: false }),
      // 3. Read comment while running → moves to Working
      makeItem({ id: "i-work", issue_id: "iss-3", type: "new_comment", read: true }),
      // 4. Waiting report (`request_waiting: true`) while waiting → moves to Waiting
      makeItem({
        id: "i-wait",
        issue_id: "iss-4",
        type: "new_comment",
        read: false,
        details: { request_waiting: "true" },
      }),
      // 5. Plain read news with no active run or wait → Updates
      makeItem({ id: "i-news", issue_id: "iss-5", type: "status_changed", read: true }),
    ];
    const activityByIssueId = new Map<string, IssueActivityState>([
      ["iss-1", makeActivity([makeTask({ issue_id: "iss-1" })])],
      ["iss-2", makeActivity([makeTask({ issue_id: "iss-2" })])],
      ["iss-3", makeActivity([makeTask({ issue_id: "iss-3" })])],
    ]);
    const waitingIssueIds = new Set(["iss-4"]);

    const placement = buildV1InboxPlacement({
      items,
      activityByIssueId,
      waitingIssueIds,
      now: NOW,
    });

    expect(placeV1InboxItem(items[0]!, placement, NOW)).toBe("needs_me");
    expect(placeV1InboxItem(items[1]!, placement, NOW)).toBe("updates");
    expect(placeV1InboxItem(items[2]!, placement, NOW)).toBe("working");
    expect(placeV1InboxItem(items[3]!, placement, NOW)).toBe("waiting");
    expect(placeV1InboxItem(items[4]!, placement, NOW)).toBe("updates");

    const partitioned = partitionV1InboxItems(items, placement, NOW);
    expect(partitioned.needsMe.map((i) => i.id)).toEqual(["i-ask"]);
    expect(partitioned.updates.map((i) => i.id)).toEqual(["i-result", "i-news"]);
    expect(partitioned.working.map((i) => i.id)).toEqual(["i-work"]);
    expect(countV1InboxUnread(items, placement)).toEqual({
      needsMe: 1,
      updates: 1,
    });
  });

  it("settles follow-up asks when viewer starts a newer run, but never settles unanswered agent_question", () => {
    const followUp = makeItem({
      id: "i-mention",
      issue_id: "iss-1",
      type: "mentioned",
      recipient_id: "u-1",
      created_at: "2026-12-28T08:00:00Z",
    });
    const question = makeItem({
      id: "i-q",
      issue_id: "iss-2",
      type: "agent_question",
      recipient_id: "u-1",
      created_at: "2026-12-28T08:00:00Z",
    });
    const newerViewerTask = (issueId: string) =>
      makeTask({
        issue_id: issueId,
        created_at: "2026-12-28T09:00:00Z",
        attribution: {
          source: "direct_human",
          precise: true,
          originator: { id: "u-1" },
        },
      });
    const activityByIssueId = new Map([
      ["iss-1", makeActivity([newerViewerTask("iss-1")])],
      ["iss-2", makeActivity([newerViewerTask("iss-2")])],
    ]);

    const placement = buildV1InboxPlacement({
      items: [followUp, question],
      activityByIssueId,
      now: NOW,
    });
    expect(placeV1InboxItem(followUp, placement, NOW)).toBe("working");
    expect(placeV1InboxItem(question, placement, NOW)).toBe("needs_me");
  });
});

describe("buildV1WorkingEntries & buildV1WaitingEntries & buildV1InboxListRows", () => {
  it("merges inbox rows, subscribed active issues, and workspace others without duplicates", () => {
    const workingInbox = makeItem({ id: "i-w1", issue_id: "iss-w1", read: true });
    const activityByIssueId = new Map<string, IssueActivityState>([
      [
        "iss-w1",
        makeActivity([
          makeTask({ issue_id: "iss-w1", started_at: "2026-12-28T09:10:00Z" }),
        ]),
      ],
      [
        "iss-sub",
        makeActivity([
          makeTask({
            issue_id: "iss-sub",
            issue_title: "Subscribed task",
            started_at: "2026-12-28T09:20:00Z",
          }),
        ]),
      ],
      [
        "iss-team",
        makeActivity(
          [],
          [
            makeTask({
              issue_id: "iss-team",
              status: "queued",
              issue_title: "Team task",
              created_at: "2026-12-28T09:25:00Z",
              started_at: null,
            }),
          ],
        ),
      ],
      [
        "iss-snoozed",
        makeActivity([makeTask({ issue_id: "iss-snoozed" })]),
      ],
    ]);

    const mineOnly = buildV1WorkingEntries({
      workingInboxItems: [workingInbox],
      activityByIssueId,
      subscribedIssueIds: new Set(["iss-sub", "iss-snoozed"]),
      snoozedIssueIds: new Set(["iss-snoozed"]),
      includeSubscribedActive: true,
      scope: "mine",
    });
    expect(mineOnly.map((e) => e.issueId)).toEqual(["iss-sub", "iss-w1"]);

    const workspaceAll = buildV1WorkingEntries({
      workingInboxItems: [workingInbox],
      activityByIssueId,
      subscribedIssueIds: new Set(["iss-sub"]),
      snoozedIssueIds: new Set(["iss-snoozed"]),
      includeSubscribedActive: true,
      scope: "workspace",
    });
    expect(workspaceAll.map((e) => e.issueId)).toEqual([
      "iss-sub",
      "iss-w1",
      "iss-team",
    ]);
    expect(workspaceAll[2]).toMatchObject({
      kind: "issue",
      scope: "workspace",
      status: "queued",
    });

    const rows = buildV1InboxListRows({
      needsMeItems: [],
      updateItems: [],
      workingEntries: workspaceAll,
      workingCollapsed: false,
      workingOthersCollapsed: false,
      workingCompact: true,
      workingScope: "workspace",
    });
    expect(rows.map((r) => r.kind)).toEqual([
      "needs_me_caught_up",
      "section_header",
      "working_entry",
      "working_entry",
      "working_subgroup_header",
      "working_entry",
    ]);
  });

  it("filters Waiting entries by ownership, excludes active/held/snoozed, and computes single earliest timer", () => {
    const w1 = makeWait({
      id: "w-1",
      issue_id: "iss-1",
      expires_at: "2026-12-28T11:00:00Z",
      waiting_until: "2026-12-28T11:00:00Z",
    });
    const w2 = makeWait({
      id: "w-2",
      issue_id: "iss-2",
      waiting_source: "blockers_done",
      waiting_until: null,
      expires_at: null,
      condition: null,
    });
    const expired = makeWait({
      id: "w-exp",
      issue_id: "iss-exp",
      expires_at: "2026-12-28T08:00:00Z",
      waiting_until: "2026-12-28T08:00:00Z",
    });

    const activeMap = buildActiveWaitingMap([w1, w2, expired], NOW);
    expect([...activeMap.keys()]).toEqual(["iss-1", "iss-2"]);
    expect(continuationWakeupEndMs(w2)).toBe(Number.POSITIVE_INFINITY);
    expect(isContinuationWakeup(expired, NOW)).toBe(false);

    const timer = computeWaitingTimerState(activeMap, NOW);
    expect(timer.nextBoundaryMs).toBe(Date.parse("2026-12-28T11:00:00Z"));
    expect(timer.expiredDisplayKey).toBeNull();

    const entries = buildV1WaitingEntries({
      waitingByIssueId: activeMap,
      inboxItems: [],
      placement: {
        activeIssueIds: new Set(),
        heldIssueIds: new Set(["iss-1"]),
      },
      subscribedIssueIds: new Set(["iss-1", "iss-2"]),
      snoozedIssueIds: new Set(),
    });
    expect(entries.map((e) => e.issue_id)).toEqual(["iss-2"]);

    const reason = formatWaitingReason(
      w2,
      {
        t: (k) => k,
        locale: "en-US",
      },
      new Date(NOW),
    );
    expect(reason).toBe("wakeups.wait.blockersDone");
  });
});
