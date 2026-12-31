import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import {
  pinnedCommentPreview,
  selectPinnedComments,
} from "./pinned-comments";

function makeEntry(overrides: Partial<TimelineEntry>): TimelineEntry {
  return {
    type: "comment",
    id: "c1",
    actor_type: "member",
    actor_id: "u1",
    created_at: "2027-01-01T00:00:00Z",
    content: "hello",
    ...overrides,
  };
}

describe("selectPinnedComments", () => {
  it("returns empty array when input is undefined or empty", () => {
    expect(selectPinnedComments(undefined)).toEqual([]);
    expect(selectPinnedComments([])).toEqual([]);
  });

  it("keeps only non-deleted pinned comments in original order", () => {
    const entries: TimelineEntry[] = [
      makeEntry({ id: "c1", pinned_at: null }),
      makeEntry({ id: "a1", type: "activity", pinned_at: "2027-01-01T00:01:00Z" }),
      makeEntry({ id: "c2", pinned_at: "2027-01-01T00:02:00Z" }),
      makeEntry({
        id: "c3",
        pinned_at: "2027-01-01T00:03:00Z",
        deleted_at: "2027-01-01T00:04:00Z",
      }),
      makeEntry({
        id: "c4",
        parent_id: "c2",
        pinned_at: "2027-01-01T00:05:00Z",
      }),
    ];
    expect(selectPinnedComments(entries).map((e) => e.id)).toEqual(["c2", "c4"]);
  });
});

describe("pinnedCommentPreview", () => {
  it("strips markdown links, headings, emphasis, and code fences", () => {
    const raw =
      "## Decision\n\nApproved by [@Alice](mention://member/u1) with **v2** `flag`.\n```ts\nconst x = 1;\n```";
    expect(pinnedCommentPreview(raw)).toBe(
      "Decision Approved by @Alice with v2 flag. const x = 1;",
    );
  });

  it("truncates long previews with an ellipsis", () => {
    const out = pinnedCommentPreview("a".repeat(200), 20);
    expect(out.length).toBe(20);
    expect(out.endsWith("…")).toBe(true);
  });

  it("handles empty and null input", () => {
    expect(pinnedCommentPreview(null)).toBe("");
    expect(pinnedCommentPreview("")).toBe("");
  });
});
