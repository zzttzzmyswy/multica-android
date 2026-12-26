import { describe, expect, it } from "vitest";
import { TimelineEntriesSchema } from "@multica/core/api/schemas";
import { parseTimelineEntriesFast } from "./fast-timeline-parse";

const validComment = {
  type: "comment",
  id: "c-1",
  actor_type: "agent",
  actor_id: "a-1",
  created_at: "2026-12-09T00:00:00Z",
  content: "Hello world",
  parent_id: null,
  updated_at: "2026-12-09T00:01:00Z",
  revision: 3,
  reactions: [
    {
      id: "r-1",
      comment_id: "c-1",
      actor_type: "member",
      actor_id: "u-1",
      emoji: "👍",
      created_at: "2026-12-09T00:02:00Z",
    },
  ],
  attachments: [
    {
      id: "att-1",
      filename: "report.md",
      url: "https://example.com/report.md",
    },
  ],
  deleted_at: null,
  unknown_future_field: "preserved",
};

const validActivity = {
  type: "activity",
  id: "act-1",
  actor_type: "member",
  actor_id: "u-1",
  created_at: "2026-12-09T00:00:00Z",
  action: "status_changed",
  details: { from: "todo", to: "in_progress" },
  coalesced_count: 2,
};

describe("parseTimelineEntriesFast", () => {
  it("accepts valid timeline arrays with zero-clone fast path and preserves unknown keys", () => {
    const input = [validComment, validActivity];
    const fast = parseTimelineEntriesFast(input);
    const zod = TimelineEntriesSchema.safeParse(input);
    expect(zod.success).toBe(true);
    expect(fast).toBe(input);
    expect(fast).toEqual(zod.success ? zod.data : null);
  });

  it("matches .catch(undefined) semantics for malformed revision and deleted_at", () => {
    const input = [
      { ...validComment, revision: "not-a-number", deleted_at: 12345 },
    ];
    const fast = parseTimelineEntriesFast(input);
    const zod = TimelineEntriesSchema.safeParse(input);
    expect(zod.success).toBe(true);
    expect(fast).not.toBeNull();
    expect(fast![0]?.revision).toBeUndefined();
    expect(fast![0]?.deleted_at).toBeUndefined();
    expect(fast).toEqual(zod.success ? zod.data : null);
  });

  it("returns null on malformed payloads so callers delegate to Zod fallback", () => {
    expect(parseTimelineEntriesFast(null)).toBeNull();
    expect(parseTimelineEntriesFast({})).toBeNull();
    expect(parseTimelineEntriesFast([{ ...validComment, id: 123 }])).toBeNull();
    expect(
      parseTimelineEntriesFast([{ ...validComment, reactions: [{ id: "bad" }] }]),
    ).toBeNull();
    expect(
      parseTimelineEntriesFast([{ ...validComment, attachments: [{}] }]),
    ).toBeNull();
    expect(
      parseTimelineEntriesFast([{ ...validActivity, details: ["not-record"] }]),
    ).toBeNull();
    expect(
      parseTimelineEntriesFast([{ ...validActivity, coalesced_count: "2" }]),
    ).toBeNull();
  });
});
