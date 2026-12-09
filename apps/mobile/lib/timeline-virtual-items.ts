/**
 * Flattens comment threads into individually virtualizable FlashList items
 * while preserving the exact rounded-bubble visual and thread-resolution /
 * fold contracts of `CommentCard`.
 *
 * Why this matters (MYS-3390 / live MYS-2293):
 *   MYS-2293 contains live comment threads with up to 32 replies in a single
 *   thread. Rendering all 33 `CommentBody` trees inside one FlashList item
 *   mounts ~500 Android Views synchronously in a single frame when the thread
 *   enters `drawDistance`, causing 129 ms p99 frame spikes and doubling
 *   `Attached Views` (593 → 1,085).
 *
 *   Splitting each visible reply into its own FlashList item lets FlashList
 *   mount and recycle ONE `CommentBody` per cell (~18 Views) while stitching
 *   adjacent `top` / `middle` / `bottom` parts together seamlessly so the
 *   reader still sees one continuous rounded gray thread bubble with hairline
 *   dividers between replies.
 */
import type { TimelineEntry } from "@multica/core/types";
import { isDeletedComment } from "./comment-deletion";
import {
  deriveThreadResolution,
  foldThreadReplies,
} from "./thread-resolution";
import type { TimelineRow } from "./timeline-thread";

export type CommentBubblePosition = "single" | "top" | "middle" | "bottom";

export type VirtualCommentItem =
  | {
      kind: "comment-resolved-bar";
      key: string;
      entry: TimelineEntry;
      replies: TimelineEntry[];
      isFirstTimeline: boolean;
    }
  | {
      kind: "comment-part";
      key: string;
      /** Entry rendered by this cell (root for single/top, reply for middle/bottom). */
      entry: TimelineEntry;
      /** Owning thread root entry id (for collapse/resolve/highlight coordination). */
      rootId: string;
      /** Full root entry (only needed on root parts to render ResolvedIndicator). */
      rootEntry: TimelineEntry;
      /** All replies on this thread (kept on root part for find-in-folded / count). */
      replies: TimelineEntry[];
      position: CommentBubblePosition;
      isRoot: boolean;
      rootResolved: boolean;
      rootFolded: boolean;
      isResolutionReply: boolean;
      visibleReplyCount: number;
      isFirstTimeline: boolean;
    }
  | {
      kind: "comment-fold-bar";
      key: string;
      rootId: string;
      /** Folded intermediate replies behind the bar. */
      replies: TimelineEntry[];
      /** True when a resolution reply renders directly below this bar inside the same bubble. */
      hasBottomSibling: boolean;
      rootResolved: boolean;
    };

export interface FlattenThreadOptions {
  /** Expanded resolved root comment IDs for the current issue. */
  expandedResolvedIds: ReadonlySet<string> | undefined;
  /** Folded root comment IDs for the current issue. */
  foldedRootIds: ReadonlySet<string> | undefined;
}

/**
 * Flatten one `TimelineRow` (comment entry + replies) into 1 or more
 * virtualized FlashList items.
 *
 * Total visible comments emitted matches `CommentCard` 1-for-1:
 *   - Root-resolved & collapsed → 1 `comment-resolved-bar`
 *   - Root-folded → 1 `comment-part` (`position: "single"`, `rootFolded: true`)
 *   - Reply-resolved & collapsed → root (`top` or `single`) + optional
 *     `comment-fold-bar` + optional `resolutionReply` (`bottom`)
 *   - Expanded / normal thread with N visible replies → root (`top`) +
 *     N-1 middle replies (`middle`) + last reply (`bottom`), or `single` when N === 0.
 */
export function flattenCommentThread(
  row: TimelineRow,
  isFirstTimeline: boolean,
  opts: FlattenThreadOptions,
): VirtualCommentItem[] {
  const { entry, replies } = row;
  const resolution = deriveThreadResolution(entry, replies);
  const rootResolved = resolution.kind === "root";
  const replyResolutionId =
    resolution.kind === "reply" ? resolution.resolutionId : null;
  const expanded = opts.expandedResolvedIds?.has(entry.id) ?? false;

  if (rootResolved && !expanded) {
    return [
      {
        kind: "comment-resolved-bar",
        key: entry.id,
        entry,
        replies,
        isFirstTimeline,
      },
    ];
  }

  const rootFolded = opts.foldedRootIds?.has(entry.id) ?? false;
  const visibleReplies =
    replies.length === 0
      ? replies
      : replies.filter((reply) => !isDeletedComment(reply));

  if (rootFolded) {
    return [
      {
        kind: "comment-part",
        key: entry.id,
        entry,
        rootId: entry.id,
        rootEntry: entry,
        replies,
        position: "single",
        isRoot: true,
        rootResolved,
        rootFolded: true,
        isResolutionReply: false,
        visibleReplyCount: visibleReplies.length,
        isFirstTimeline,
      },
    ];
  }

  if (replyResolutionId !== null && !expanded) {
    const foldedReplies = foldThreadReplies(replies, resolution);
    const resolutionReply =
      replies.find((r) => r.id === replyResolutionId) ?? null;
    const hasTrailing = foldedReplies.length > 0 || resolutionReply !== null;
    const out: VirtualCommentItem[] = [
      {
        kind: "comment-part",
        key: entry.id,
        entry,
        rootId: entry.id,
        rootEntry: entry,
        replies,
        position: hasTrailing ? "top" : "single",
        isRoot: true,
        rootResolved,
        rootFolded: false,
        isResolutionReply: false,
        visibleReplyCount: visibleReplies.length,
        isFirstTimeline,
      },
    ];
    if (foldedReplies.length > 0) {
      out.push({
        kind: "comment-fold-bar",
        key: `${entry.id}::fold`,
        rootId: entry.id,
        replies: foldedReplies,
        hasBottomSibling: resolutionReply !== null,
        rootResolved,
      });
    }
    if (resolutionReply) {
      out.push({
        kind: "comment-part",
        key: resolutionReply.id,
        entry: resolutionReply,
        rootId: entry.id,
        rootEntry: entry,
        replies: EMPTY_REPLIES,
        position: "bottom",
        isRoot: false,
        rootResolved,
        rootFolded: false,
        isResolutionReply: true,
        visibleReplyCount: 0,
        isFirstTimeline: false,
      });
    }
    return out;
  }

  if (visibleReplies.length === 0) {
    return [
      {
        kind: "comment-part",
        key: entry.id,
        entry,
        rootId: entry.id,
        rootEntry: entry,
        replies,
        position: "single",
        isRoot: true,
        rootResolved,
        rootFolded: false,
        isResolutionReply: false,
        visibleReplyCount: 0,
        isFirstTimeline,
      },
    ];
  }

  const out: VirtualCommentItem[] = new Array(visibleReplies.length + 1);
  out[0] = {
    kind: "comment-part",
    key: entry.id,
    entry,
    rootId: entry.id,
    rootEntry: entry,
    replies,
    position: "top",
    isRoot: true,
    rootResolved,
    rootFolded: false,
    isResolutionReply: false,
    visibleReplyCount: visibleReplies.length,
    isFirstTimeline,
  };
  const lastIdx = visibleReplies.length - 1;
  for (let i = 0; i < visibleReplies.length; i++) {
    const reply = visibleReplies[i]!;
    out[i + 1] = {
      kind: "comment-part",
      key: reply.id,
      entry: reply,
      rootId: entry.id,
      rootEntry: entry,
      replies: EMPTY_REPLIES,
      position: i === lastIdx ? "bottom" : "middle",
      isRoot: false,
      rootResolved,
      rootFolded: false,
      isResolutionReply: reply.id === replyResolutionId,
      visibleReplyCount: 0,
      isFirstTimeline: false,
    };
  }
  return out;
}

const EMPTY_REPLIES: TimelineEntry[] = [];
