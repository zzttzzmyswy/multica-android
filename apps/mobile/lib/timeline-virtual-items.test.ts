import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import { flattenCommentThread } from "./timeline-virtual-items";

function makeComment(
  id: string,
  extra: Partial<TimelineEntry> = {},
): TimelineEntry {
  return {
    type: "comment",
    id,
    actor_type: "member",
    actor_id: "u-1",
    created_at: "2026-12-09T00:00:00Z",
    content: `comment ${id}`,
    ...extra,
  };
}

describe("flattenCommentThread", () => {
  it("emits a single part for a standalone comment", () => {
    const items = flattenCommentThread(
      { entry: makeComment("c1"), replies: [] },
      true,
      { expandedResolvedIds: undefined, foldedRootIds: undefined },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "comment-part",
      key: "c1",
      position: "single",
      isRoot: true,
      isFirstTimeline: true,
    });
  });

  it("splits a 32-reply thread into top + 31 middle + 1 bottom virtualized parts", () => {
    const replies = Array.from({ length: 32 }, (_, i) =>
      makeComment(`r-${i}`, { parent_id: "root-1" }),
    );
    const items = flattenCommentThread(
      { entry: makeComment("root-1"), replies },
      false,
      { expandedResolvedIds: undefined, foldedRootIds: undefined },
    );
    expect(items).toHaveLength(33);
    expect(items[0]).toMatchObject({
      kind: "comment-part",
      key: "root-1",
      position: "top",
      isRoot: true,
      visibleReplyCount: 32,
    });
    expect(items[1]).toMatchObject({
      kind: "comment-part",
      key: "r-0",
      position: "middle",
      isRoot: false,
    });
    expect(items[31]).toMatchObject({
      kind: "comment-part",
      key: "r-30",
      position: "middle",
    });
    expect(items[32]).toMatchObject({
      kind: "comment-part",
      key: "r-31",
      position: "bottom",
    });
  });

  it("filters deleted replies out of virtualized parts", () => {
    const replies = [
      makeComment("r-live", { parent_id: "root" }),
      makeComment("r-del", { parent_id: "root", deleted_at: "2026-12-09T01:00:00Z" }),
    ];
    const items = flattenCommentThread(
      { entry: makeComment("root"), replies },
      false,
      { expandedResolvedIds: undefined, foldedRootIds: undefined },
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ key: "root", position: "top", visibleReplyCount: 1 });
    expect(items[1]).toMatchObject({ key: "r-live", position: "bottom" });
  });

  it("emits a single resolved bar when root is resolved and collapsed, and expands into parts", () => {
    const row = {
      entry: makeComment("root", { resolved_at: "2026-12-09T02:00:00Z" }),
      replies: [makeComment("r1", { parent_id: "root" })],
    };
    const collapsed = flattenCommentThread(row, false, {
      expandedResolvedIds: undefined,
      foldedRootIds: undefined,
    });
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]?.kind).toBe("comment-resolved-bar");

    const expanded = flattenCommentThread(row, false, {
      expandedResolvedIds: new Set(["root"]),
      foldedRootIds: undefined,
    });
    expect(expanded).toHaveLength(2);
    expect(expanded[0]).toMatchObject({ position: "top", rootResolved: true });
    expect(expanded[1]).toMatchObject({ position: "bottom", rootResolved: true });
  });

  it("handles reply-mode resolution with fold bar and resolution reply", () => {
    const row = {
      entry: makeComment("root"),
      replies: [
        makeComment("r1", { parent_id: "root" }),
        makeComment("r2", { parent_id: "root", resolved_at: "2026-12-09T03:00:00Z" }),
      ],
    };
    const items = flattenCommentThread(row, false, {
      expandedResolvedIds: undefined,
      foldedRootIds: undefined,
    });
    expect(items.map((x) => x.kind)).toEqual([
      "comment-part",
      "comment-fold-bar",
      "comment-part",
    ]);
    expect(items[0]).toMatchObject({ key: "root", position: "top" });
    expect(items[1]).toMatchObject({ key: "root::fold", hasBottomSibling: true });
    expect(items[2]).toMatchObject({
      key: "r2",
      position: "bottom",
      isResolutionReply: true,
    });
  });

  it("collapses folded roots into a single item hiding replies", () => {
    const items = flattenCommentThread(
      {
        entry: makeComment("root"),
        replies: [makeComment("r1", { parent_id: "root" })],
      },
      false,
      { expandedResolvedIds: undefined, foldedRootIds: new Set(["root"]) },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "comment-part",
      position: "single",
      rootFolded: true,
      visibleReplyCount: 1,
    });
  });
});
