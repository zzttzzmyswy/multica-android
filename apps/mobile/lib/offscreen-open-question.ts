/**
 * Offscreen open Agent Question detection for FlashList-backed mobile timelines
 * (MUL-11773).
 *
 * Pure computation over the timeline rows, active lazy window, virtual list
 * items, and FlashList's currently viewable item keys. Kept separate from React
 * Native so every boundary case (single/multiple open questions, visible card,
 * folded/resolved parent, lazy-windowed off-screen card above or below) can be
 * tested deterministically in Node vitest.
 */
import type { TimelineEntry } from "@multica/core/types";
import { isOpenQuestion } from "./agent-question";
import type { TimelineRow } from "./timeline-thread";

export type OpenQuestionDirection = "above" | "below";

export interface OffscreenOpenQuestionState {
  visible: boolean;
  target: TimelineEntry | null;
  count: number;
  direction: OpenQuestionDirection;
}

export const HIDDEN_OFFSCREEN_QUESTION: OffscreenOpenQuestionState = {
  visible: false,
  target: null,
  count: 0,
  direction: "below",
};

export interface OffscreenListItemLike {
  kind: string;
  key: string;
  entry?: TimelineEntry;
  rootFolded?: boolean;
}

/** Collect every open agent question in chronological timeline order. */
export function collectOpenQuestions(
  entries: readonly TimelineEntry[] | undefined,
): TimelineEntry[] {
  if (!entries || entries.length === 0) return [];
  const open: TimelineEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (isOpenQuestion(entry)) open.push(entry);
  }
  return open;
}

function findRowIndexForEntry(
  rows: readonly TimelineRow[],
  entryId: string,
): number {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (
      row.entry.id === entryId ||
      row.replies.some((r) => r.id === entryId)
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Compute whether the floating "unanswered question" jump pill should appear,
 * which question it targets (oldest open), how many open questions exist, and
 * whether the target lies above or below the current viewport.
 */
export function computeOffscreenOpenQuestionState({
  openQuestions,
  listItems,
  viewableKeys,
  viewabilitySettled,
  minVisibleIndex,
  maxVisibleIndex,
  allRows,
  windowStart,
  windowEnd,
}: {
  openQuestions: readonly TimelineEntry[];
  listItems: readonly OffscreenListItemLike[];
  /** Keys of `listItems` currently intersecting the FlashList viewport. */
  viewableKeys: ReadonlySet<string>;
  /** True once FlashList has delivered its first viewability pass (or list is empty). */
  viewabilitySettled: boolean;
  minVisibleIndex: number | null;
  maxVisibleIndex: number | null;
  /** Full unwindowed `TimelineRow[]` (`dataWithDivider`) for direction when outside lazy window. */
  allRows: readonly TimelineRow[];
  windowStart: number;
  windowEnd: number;
}): OffscreenOpenQuestionState {
  if (openQuestions.length === 0) {
    return HIDDEN_OFFSCREEN_QUESTION;
  }

  const target = openQuestions[0]!;
  if (!viewabilitySettled) {
    return {
      visible: false,
      target,
      count: openQuestions.length,
      direction: "below",
    };
  }

  const openIds = new Set(openQuestions.map((q) => q.id));

  // A question card is considered visible only when an un-folded `comment-part`
  // cell for that exact comment id is currently viewable. A collapsed resolved
  // bar or manually folded root hides the card itself, so the pill stays shown.
  let targetListIndex = -1;
  for (let i = 0; i < listItems.length; i++) {
    const item = listItems[i]!;
    if (item.kind !== "comment-part" || !item.entry) continue;
    const entryId = item.entry.id;
    if (entryId === target.id) {
      targetListIndex = i;
    }
    if (!item.rootFolded && openIds.has(entryId) && viewableKeys.has(item.key)) {
      return {
        visible: false,
        target,
        count: openQuestions.length,
        direction: "below",
      };
    }
  }

  // Determine direction toward the oldest open question.
  let direction: OpenQuestionDirection = "below";
  if (targetListIndex >= 0 && minVisibleIndex !== null && maxVisibleIndex !== null) {
    if (targetListIndex < minVisibleIndex) {
      direction = "above";
    } else if (targetListIndex > maxVisibleIndex) {
      direction = "below";
    } else {
      // Same index range (e.g. folded root or collapsed reply inside visible range)
      direction = "above";
    }
  } else {
    const rowIdx = findRowIndexForEntry(allRows, target.id);
    if (rowIdx >= 0) {
      if (rowIdx < windowStart) {
        direction = "above";
      } else if (rowIdx >= windowEnd) {
        direction = "below";
      } else if (minVisibleIndex !== null && maxVisibleIndex !== null) {
        // Target is inside a collapsed resolved-bar / fold-bar inside the active window;
        // find its containing row in listItems to get accurate above/below direction.
        const row = allRows[rowIdx]!;
        const barIdx = listItems.findIndex(
          (item) =>
            (item.kind === "comment-resolved-bar" && item.entry?.id === row.entry.id) ||
            (item.kind === "comment-part" && item.entry?.id === row.entry.id),
        );
        if (barIdx >= 0) {
          direction = barIdx < minVisibleIndex ? "above" : "below";
        }
      }
    }
  }

  return {
    visible: true,
    target,
    count: openQuestions.length,
    direction,
  };
}
