import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import {
  getCachedDeliverableFiles,
  getDerivedTimelineRows,
} from "./timeline-derived-cache";

function comment(id: string, parentId?: string): TimelineEntry {
  return {
    type: "comment",
    id,
    actor_type: "member",
    actor_id: "u-1",
    created_at: `2026-12-09T00:00:0${id.slice(-1)}Z`,
    content: `body ${id}`,
    parent_id: parentId ?? null,
  };
}

describe("timeline-derived-cache", () => {
  it("returns stable cached TimelineRow[] for the same entries reference", () => {
    const entries = [comment("c1"), comment("c2", "c1")];
    const first = getDerivedTimelineRows(entries);
    const second = getDerivedTimelineRows(entries);
    expect(second).toBe(first);
    expect(first).toHaveLength(1);
    expect(first[0]?.replies).toHaveLength(1);
  });

  it("recomputes when given a new entries array reference", () => {
    const entriesA = [comment("c1")];
    const entriesB = [comment("c1"), comment("c2")];
    const a = getDerivedTimelineRows(entriesA);
    const b = getDerivedTimelineRows(entriesB);
    expect(a).not.toBe(b);
    expect(b).toHaveLength(2);
  });

  it("caches collectDeliverableFiles by entries reference", () => {
    const entries = [comment("c1")];
    const first = getCachedDeliverableFiles(entries);
    const second = getCachedDeliverableFiles(entries);
    expect(second).toBe(first);
  });
});
