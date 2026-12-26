/**
 * Pure bidirectional lazy-windowing state machine for `TimelineList`.
 *
 * Why this exists:
 *   Long issues (e.g. MYS-2293 with 1,500+ timeline entries and 90+ sub-issues)
 *   previously passed the entire flattened list to FlashList on frame 1/2 (and
 *   mounted the full header, description, sub-issues, and 7+ async meta-section
 *   queries above the timeline). Even with cell recycling:
 *     - Anchoring at the latest comments (`startRenderingFromBottom`) jumped
 *       violently during load as async sections above resized and `flashListKey`
 *       remounted when timeline data landed.
 *     - Flattening and layout-indexing 1,600+ items kept JS work high and
 *       scrolling sluggish.
 *
 *   This module keeps FlashList bounded to a small lazy window of top-level
 *   timeline rows (default 25 rows ≈ 30–50 virtualized items):
 *     - Long issues (> `TIMELINE_LAZY_THRESHOLD`) and inbox-opened issues start
 *       in tail-anchored mode at the latest comments with `includeHeader: false`,
 *       so ZERO async header/sub-issue/meta resizes sit above the viewport.
 *     - Scrolling up (`expandWindowOlder`) lazily prepends `TIMELINE_WINDOW_STEP`
 *       older rows; reaching index 0 mounts the full header/sub-issues/meta.
 *     - Jumping to top (`createHeadTimelineWindow`) switches to a bounded head
 *       window (header + first 25 rows) that lazily appends newer rows on scroll
 *       down (`expandWindowNewer`).
 *     - Jumping to a thread / find hit (`focusRowInWindow`) opens a bounded
 *       window around the target row instead of dumping all 1,600+ rows.
 */

/** Issues with more than this many top-level timeline rows use lazy windowing. */
export const TIMELINE_LAZY_THRESHOLD = 40;

/** Number of top-level timeline rows rendered in the initial head or tail window. */
export const TIMELINE_WINDOW_INITIAL = 25;

/** Number of additional top-level rows revealed per lazy-load step. */
export const TIMELINE_WINDOW_STEP = 25;

/** Rows kept before a focused target (thread-nav / find / deep-link) so the
 *  user has immediate surrounding context without loading the whole timeline. */
export const TIMELINE_FOCUS_BEFORE = 8;

export interface TimelineWindow {
  /** Inclusive start index into `dataWithDivider` (`0 <= start <= end`). */
  readonly start: number;
  /** Exclusive end index into `dataWithDivider` (`start <= end <= totalRows`). */
  readonly end: number;
  /** Whether the full issue header, sub-issues, and meta sections mount above
   *  the timeline window. False while tail-windowed with older rows hidden so
   *  async header/sub-issue/meta height changes cannot shift the viewport. */
  readonly includeHeader: boolean;
  /** Whether FlashList should anchor its initial paint to the bottom of the
   *  rendered slice (`maintainVisibleContentPosition.startRenderingFromBottom`). */
  readonly startFromBottom: boolean;
}

export interface InitialWindowParams {
  totalRows: number;
  /** True when opened from Inbox or with a deep-link highlight target. */
  preferLatest: boolean;
  /** Optional target row index (e.g. an inbox deep-link comment id) when known. */
  targetRowIndex?: number;
}

/**
 * Compute the initial lazy window once timeline rows are available.
 *
 *   - Short issues (`totalRows <= TIMELINE_LAZY_THRESHOLD`): render everything
 *     with full header (`start = 0, end = totalRows, includeHeader = true`).
 *     `startFromBottom` tracks `preferLatest`.
 *   - Long issues (`totalRows > TIMELINE_LAZY_THRESHOLD`):
 *     - If a specific `targetRowIndex` sits older than the tail window, open a
 *       bounded window centered around it (`startFromBottom = false`).
 *     - Otherwise start tail-anchored at the latest `TIMELINE_WINDOW_INITIAL`
 *       rows (`includeHeader = false, startFromBottom = true`), so the reader
 *       lands cleanly on the newest comments with zero layout shifts above.
 */
export function createInitialTimelineWindow({
  totalRows,
  preferLatest,
  targetRowIndex,
}: InitialWindowParams): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  if (safeTotal <= TIMELINE_LAZY_THRESHOLD) {
    return {
      start: 0,
      end: safeTotal,
      includeHeader: true,
      startFromBottom: preferLatest && safeTotal > 0,
    };
  }

  const tailStart = Math.max(0, safeTotal - TIMELINE_WINDOW_INITIAL);
  if (
    targetRowIndex !== undefined &&
    targetRowIndex >= 0 &&
    targetRowIndex < tailStart
  ) {
    const start = Math.max(0, targetRowIndex - TIMELINE_FOCUS_BEFORE);
    const end = Math.min(
      safeTotal,
      Math.max(start + TIMELINE_WINDOW_INITIAL, targetRowIndex + TIMELINE_WINDOW_INITIAL - TIMELINE_FOCUS_BEFORE),
    );
    return {
      start,
      end,
      includeHeader: start === 0,
      startFromBottom: false,
    };
  }

  return {
    start: tailStart,
    end: safeTotal,
    includeHeader: tailStart === 0,
    startFromBottom: true,
  };
}

/** Bounded window anchored at the top of the issue (header + first slice). */
export function createHeadTimelineWindow(totalRows: number): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  const end =
    safeTotal <= TIMELINE_LAZY_THRESHOLD
      ? safeTotal
      : Math.min(safeTotal, TIMELINE_WINDOW_INITIAL);
  return {
    start: 0,
    end,
    includeHeader: true,
    startFromBottom: false,
  };
}

/** Bounded window anchored at the latest comments of the issue. */
export function createTailTimelineWindow(totalRows: number): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  if (safeTotal <= TIMELINE_LAZY_THRESHOLD) {
    return {
      start: 0,
      end: safeTotal,
      includeHeader: true,
      startFromBottom: safeTotal > 0,
    };
  }
  const start = Math.max(0, safeTotal - TIMELINE_WINDOW_INITIAL);
  return {
    start,
    end: safeTotal,
    includeHeader: start === 0,
    startFromBottom: true,
  };
}

/** Reveal the next slice of older rows above the current window. */
export function expandWindowOlder(
  win: TimelineWindow,
  totalRows: number,
  step = TIMELINE_WINDOW_STEP,
): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  const clampedEnd = Math.min(win.end, safeTotal);
  if (win.start <= 0 && win.includeHeader && clampedEnd === win.end) {
    return win;
  }
  const nextStart = Math.max(0, win.start - Math.max(1, step));
  return {
    start: nextStart,
    end: clampedEnd,
    includeHeader: nextStart === 0,
    startFromBottom: win.startFromBottom,
  };
}

/** Reveal the next slice of newer rows below the current window. */
export function expandWindowNewer(
  win: TimelineWindow,
  totalRows: number,
  step = TIMELINE_WINDOW_STEP,
): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  if (win.end >= safeTotal) return win;
  const nextEnd = Math.min(safeTotal, win.end + Math.max(1, step));
  return {
    start: Math.min(win.start, nextEnd),
    end: nextEnd,
    includeHeader: win.includeHeader,
    startFromBottom: win.startFromBottom,
  };
}

/**
 * Ensure `targetRowIndex` is inside the active window without dumping the
 * entire timeline. If the row is already rendered, returns `win` untouched so
 * the caller can scroll smoothly without any list-slice shift.
 */
export function focusRowInWindow(
  win: TimelineWindow,
  targetRowIndex: number,
  totalRows: number,
): TimelineWindow {
  const safeTotal = Math.max(0, totalRows);
  if (targetRowIndex < 0 || targetRowIndex >= safeTotal) return win;
  if (targetRowIndex >= win.start && targetRowIndex < win.end) {
    return win;
  }
  if (safeTotal <= TIMELINE_LAZY_THRESHOLD) {
    return {
      start: 0,
      end: safeTotal,
      includeHeader: true,
      startFromBottom: false,
    };
  }
  const start = Math.max(0, targetRowIndex - TIMELINE_FOCUS_BEFORE);
  const end = Math.min(
    safeTotal,
    Math.max(
      start + TIMELINE_WINDOW_INITIAL,
      targetRowIndex + (TIMELINE_WINDOW_INITIAL - TIMELINE_FOCUS_BEFORE),
    ),
  );
  return {
    start,
    end,
    includeHeader: start === 0,
    startFromBottom: false,
  };
}

/**
 * Reconcile an active window when `totalRows` changes (WS append, SWR
 * revalidation, or deletion) WITHOUT shifting the reader's scroll position.
 *
 *   - If the reader was already pinned to the tail (`win.end >= prevTotal`),
 *     newly appended rows extend `end` smoothly while `start` stays fixed.
 *   - If the reader is scrolled in older history (`win.end < prevTotal`),
 *     both bounds stay fixed so nothing jumps underneath.
 *   - On deletions (`nextTotal < prevTotal`), bounds clamp safely.
 */
export function reconcileTimelineWindow(
  win: TimelineWindow,
  prevTotal: number,
  nextTotal: number,
  preferLatest: boolean,
): TimelineWindow {
  const safeNext = Math.max(0, nextTotal);
  const safePrev = Math.max(0, prevTotal);

  if (safePrev === 0 && safeNext > 0) {
    return createInitialTimelineWindow({
      totalRows: safeNext,
      preferLatest,
    });
  }

  if (safeNext === safePrev) {
    return win;
  }

  if (safeNext > safePrev) {
    const pinnedToTail = win.end >= safePrev;
    const nextEnd = pinnedToTail ? safeNext : win.end;
    if (nextEnd === win.end) return win;
    return {
      start: win.start,
      end: nextEnd,
      includeHeader: win.includeHeader,
      startFromBottom: win.startFromBottom,
    };
  }

  // Deletions: clamp bounds while keeping the window non-empty when rows exist.
  const nextEnd = Math.min(win.end, safeNext);
  const nextStart = Math.min(win.start, nextEnd);
  if (nextStart === win.start && nextEnd === win.end) return win;
  return {
    start: nextStart,
    end: nextEnd,
    includeHeader: nextStart === 0 ? true : win.includeHeader,
    startFromBottom: win.startFromBottom,
  };
}
