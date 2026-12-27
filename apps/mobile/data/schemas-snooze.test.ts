/**
 * Snooze wire shapes (MUL-9333 / iteration 300).
 *
 * The two directions of degradation are what these cases pin, because both
 * failures are silent:
 *
 *  - a snoozed row that FAILS to parse takes a notification out of the list
 *    the user can see, and the inbox looks like it lost data;
 *  - a snoozed list that fails to parse blanks the tab, which reads as "you
 *    have nothing snoozed" over entries the server still holds.
 *
 * So every malformed value has to land on the harmless side: the row still
 * renders, and the list still renders the entries it could read.
 */
import { describe, expect, it } from "vitest";
import {
  InboxListSchema,
  IssueWaitingSummaryListSchema,
  IssueWaitingSummaryRowSchema,
  SnoozedInboxListSchema,
  SnoozeInboxIssueSchema,
  SnoozeInboxResponseSchema,
  SubscribedIssueIdsSchema,
  UnsnoozeInboxIssueSchema,
  UnsnoozeInboxResponseSchema,
} from "@/data/schemas";
import { isInboxItemSnoozed, isInboxRowListed } from "@multica/core/inbox/snooze";

/** A row shaped like the live `/api/inbox` response (captured 2026-11-28). */
const LIVE_ROW = {
  id: "01a2224f-5b48-71f6-bd30-bd6f78dae195",
  workspace_id: "22905062-4e0d-4733-8b7c-0a2b0f6a1c11",
  recipient_type: "member",
  recipient_id: "8f1e0f3a-0000-4000-8000-000000000000",
  actor_type: "agent",
  actor_id: "4a890197-0df8-4414-b2a0-cc912a5ff0e9",
  type: "new_comment",
  severity: "attention",
  issue_id: "01a171d0-6d8e-71ff-8ad2-ae185d7f8614",
  issue_identifier: "MYS-2931",
  issue_status: "in_progress",
  issue_priority: "high",
  title: "A comment arrived",
  body: "hello",
  read: true,
  archived: false,
  created_at: "2026-11-28T05:00:00Z",
  details: { comment_id: "c-1" },
  snoozed_until: null,
  snoozed_at: null,
};

describe("InboxItemSchema snooze fields", () => {
  it("reads a live row with null snooze times", () => {
    const [row] = InboxListSchema.parse([LIVE_ROW]);
    expect(row?.snoozed_until).toBeNull();
    expect(row?.snoozed_at).toBeNull();
    expect(isInboxItemSnoozed(row!)).toBe(false);
  });

  it("keeps the snooze time when the server sends one in the past", () => {
    // The server only lists a row once its snooze has run out, so a listed row
    // carrying a time always carries a PAST one — and must stay visible.
    const past = "2026-11-27T09:00:00Z";
    const [row] = InboxListSchema.parse([{ ...LIVE_ROW, snoozed_until: past }]);
    expect(row?.snoozed_until).toBe(past);
    expect(isInboxRowListed({ ...row!, archived: false })).toBe(true);
  });

  it("does not drop the row when the snooze time is malformed", () => {
    // A broken timestamp must never be the reason a notification disappears.
    const [row] = InboxListSchema.parse([{ ...LIVE_ROW, snoozed_until: 42 }]);
    expect(row?.id).toBe(LIVE_ROW.id);
    expect(isInboxItemSnoozed(row!)).toBe(false);
  });

  it("parses a row from a server that predates snooze (keys absent)", () => {
    const { snoozed_until: _u, snoozed_at: _a, ...old } = LIVE_ROW;
    const [row] = InboxListSchema.parse([old]);
    expect(row?.id).toBe(LIVE_ROW.id);
    expect(isInboxItemSnoozed(row!)).toBe(false);
  });
});

const LIVE_SNOOZED: Record<string, unknown>[] = [
  {
    issue_id: "01a171d0-6d8e-71ff-8ad2-ae185d7f8614",
    issue_identifier: "MYS-2931",
    issue_title: "外观与排版设置",
    issue_status: "in_progress",
    item_id: "01a2224f-5b48-71f6-bd30-bd6f78dae195",
    snoozed_until: "2026-11-29T09:00:00Z",
    snoozed_at: "2026-11-28T05:00:00Z",
    updates: 2,
  },
];

describe("SnoozedInboxListSchema", () => {
  it("parses the documented shape", () => {
    const rows = SnoozedInboxListSchema.parse(LIVE_SNOOZED);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.item_id).toBe("01a2224f-5b48-71f6-bd30-bd6f78dae195");
    expect(rows[0]?.updates).toBe(2);
  });

  it("drops one malformed entry and keeps the rest", () => {
    // One issue with a broken field must not empty the whole tab.
    const rows = SnoozedInboxListSchema.parse([
      LIVE_SNOOZED[0],
      { issue_id: "broken" },
      LIVE_SNOOZED[0],
    ]);
    expect(rows).toHaveLength(2);
  });

  it("reads a non-array body as nothing snoozed", () => {
    expect(SnoozedInboxListSchema.parse(null)).toEqual([]);
    expect(SnoozedInboxListSchema.parse({ items: [] })).toEqual([]);
  });

  it("tolerates an old server that omits the issue's title and status", () => {
    const { issue_title: _t, issue_status: _s, issue_identifier: _i, ...old } =
      LIVE_SNOOZED[0] as Record<string, unknown>;
    const rows = SnoozedInboxListSchema.parse([old]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.issue_title).toBeNull();
    expect(rows[0]?.issue_status).toBeNull();
  });

  it("coerces a stringified update count instead of losing the entry", () => {
    const rows = SnoozedInboxListSchema.parse([{ ...LIVE_SNOOZED[0], updates: "3" }]);
    expect(rows[0]?.updates).toBe(3);
  });
});

describe("SnoozeInboxResponseSchema", () => {
  it("reads the id and the settled time", () => {
    const parsed = SnoozeInboxResponseSchema.parse({
      issue_id: "i-1",
      snoozed_until: "2026-11-29T09:00:00Z",
    });
    expect(parsed.issue_id).toBe("i-1");
    expect(parsed.snoozed_until).toBe("2026-11-29T09:00:00Z");
  });

  it("allows an unsnooze-shaped body with no time", () => {
    const parsed = SnoozeInboxResponseSchema.parse({ issue_id: "i-1" });
    expect(parsed.snoozed_until).toBeNull();
  });
});

describe("SnoozedInboxIssueSchema standalone & issue-level snooze schemas (MUL-11141)", () => {
  it("defaults standalone to false when omitted or malformed, and keeps true", () => {
    const omitted = SnoozedInboxListSchema.parse(LIVE_SNOOZED);
    expect(omitted[0]?.standalone).toBe(false);

    const standalone = SnoozedInboxListSchema.parse([
      { ...LIVE_SNOOZED[0], standalone: true },
    ]);
    expect(standalone[0]?.standalone).toBe(true);

    const malformed = SnoozedInboxListSchema.parse([
      { ...LIVE_SNOOZED[0], standalone: "yes" },
    ]);
    expect(malformed[0]?.standalone).toBe(false);
  });

  it("parses SnoozeInboxIssueSchema strictly on created flag", () => {
    const ok = SnoozeInboxIssueSchema.parse({
      issue_id: "iss-1",
      item_id: "item-1",
      snoozed_until: "2027-01-05T09:00:00Z",
      count: 1,
      created: true,
    });
    expect(ok).toMatchObject({ issue_id: "iss-1", item_id: "item-1", created: true });

    // Missing or non-boolean `created` must fail so API layer falls back to created: false
    expect(
      SnoozeInboxIssueSchema.safeParse({
        issue_id: "iss-1",
        item_id: "item-1",
        snoozed_until: "2027-01-05T09:00:00Z",
        count: 1,
        created: "true",
      }).success,
    ).toBe(false);
  });

  it("parses UnsnoozeInboxIssueSchema and optional counts on UnsnoozeInboxResponseSchema", () => {
    expect(
      UnsnoozeInboxIssueSchema.parse({
        issue_id: "iss-1",
        count: 0,
        discarded: 1,
      }),
    ).toEqual({ issue_id: "iss-1", count: 0, discarded: 1 });

    expect(UnsnoozeInboxResponseSchema.parse({ issue_id: "iss-1" })).toEqual({
      issue_id: "iss-1",
    });
    expect(
      UnsnoozeInboxResponseSchema.parse({
        issue_id: "iss-1",
        count: 1,
        discarded: 0,
      }),
    ).toEqual({ issue_id: "iss-1", count: 1, discarded: 0 });
  });

  it("parses SubscribedIssueIdsSchema leniently from object or array", () => {
    expect(
      SubscribedIssueIdsSchema.parse({
        issue_ids: ["iss-1", "", 42, null, "iss-2"],
      }),
    ).toEqual(["iss-1", "iss-2"]);
    expect(SubscribedIssueIdsSchema.parse(["iss-3", null])).toEqual(["iss-3"]);
  });

  it("parses IssueWaitingSummaryRowSchema and drops broken rows per-element", () => {
    const selfRow = IssueWaitingSummaryRowSchema.parse({
      id: "w-1",
      issue_id: "iss-1",
      agent_id: null,
      agent_name: null,
      kind: "event",
      mode: "once",
      waiting_source: "blockers_done",
      waiting_until: null,
      issue_title: "Blocked task",
      issue_identifier: "MYS-100",
      issue_status: "in_progress",
    });
    expect(selfRow.agent_id).toBe("");
    expect(selfRow.waiting_source).toBe("blockers_done");
    expect(selfRow.waiting_until).toBeNull();

    const unknownSource = IssueWaitingSummaryRowSchema.parse({
      id: "w-2",
      issue_id: "iss-2",
      kind: "at",
      mode: "once",
      next_fire_at: "2027-01-05T09:00:00Z",
      waiting_source: "future_source",
    });
    expect(unknownSource.waiting_source).toBe("self");

    const list = IssueWaitingSummaryListSchema.parse([
      {
        id: "w-1",
        issue_id: "iss-1",
        kind: "event",
        mode: "once",
        waiting_source: "child_done",
      },
      { broken: true },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]?.issue_id).toBe("iss-1");

    // Non-array must fail so the Waiting tab surfaces retry instead of fake empty
    expect(IssueWaitingSummaryListSchema.safeParse({ items: [] }).success).toBe(
      false,
    );
  });
});
