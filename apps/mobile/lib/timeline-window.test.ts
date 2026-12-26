import { describe, expect, it } from "vitest";
import {
  TIMELINE_FOCUS_BEFORE,
  TIMELINE_LAZY_THRESHOLD,
  TIMELINE_WINDOW_INITIAL,
  TIMELINE_WINDOW_STEP,
  createHeadTimelineWindow,
  createInitialTimelineWindow,
  createTailTimelineWindow,
  expandWindowNewer,
  expandWindowOlder,
  focusRowInWindow,
  reconcileTimelineWindow,
} from "./timeline-window";

describe("createInitialTimelineWindow", () => {
  it("renders short issues in full with header and respects preferLatest", () => {
    const normal = createInitialTimelineWindow({
      totalRows: 12,
      preferLatest: false,
    });
    expect(normal).toEqual({
      start: 0,
      end: 12,
      includeHeader: true,
      startFromBottom: false,
    });

    const fromInbox = createInitialTimelineWindow({
      totalRows: 12,
      preferLatest: true,
    });
    expect(fromInbox).toEqual({
      start: 0,
      end: 12,
      includeHeader: true,
      startFromBottom: true,
    });
  });

  it("handles empty timelines without enabling startFromBottom", () => {
    expect(
      createInitialTimelineWindow({ totalRows: 0, preferLatest: true }),
    ).toEqual({
      start: 0,
      end: 0,
      includeHeader: true,
      startFromBottom: false,
    });
  });

  it("starts long issues tail-anchored at the latest slice with header deferred", () => {
    const total = 1_600;
    const win = createInitialTimelineWindow({
      totalRows: total,
      preferLatest: false,
    });
    expect(win).toEqual({
      start: total - TIMELINE_WINDOW_INITIAL,
      end: total,
      includeHeader: false,
      startFromBottom: true,
    });
  });

  it("stays tail-anchored when deep-link target is already inside the latest slice", () => {
    const total = 500;
    const win = createInitialTimelineWindow({
      totalRows: total,
      preferLatest: true,
      targetRowIndex: 495,
    });
    expect(win).toEqual({
      start: total - TIMELINE_WINDOW_INITIAL,
      end: total,
      includeHeader: false,
      startFromBottom: true,
    });
  });

  it("opens a bounded focus window when deep-link target is older than the tail", () => {
    const win = createInitialTimelineWindow({
      totalRows: 500,
      preferLatest: true,
      targetRowIndex: 120,
    });
    expect(win.start).toBe(120 - TIMELINE_FOCUS_BEFORE);
    expect(win.end).toBeGreaterThan(120);
    expect(win.end - win.start).toBe(TIMELINE_WINDOW_INITIAL);
    expect(win.includeHeader).toBe(false);
    expect(win.startFromBottom).toBe(false);
  });
});

describe("expandWindowOlder / expandWindowNewer", () => {
  it("lazily prepends older slices and enables header only on reaching index 0", () => {
    const total = 65;
    let win = createInitialTimelineWindow({ totalRows: total, preferLatest: false });
    expect(win.start).toBe(40);
    expect(win.includeHeader).toBe(false);

    win = expandWindowOlder(win, total);
    expect(win.start).toBe(40 - TIMELINE_WINDOW_STEP);
    expect(win.end).toBe(total);
    expect(win.includeHeader).toBe(false);

    win = expandWindowOlder(win, total);
    expect(win.start).toBe(0);
    expect(win.includeHeader).toBe(true);

    // Further expansion at index 0 is a referential no-op.
    expect(expandWindowOlder(win, total)).toBe(win);
  });

  it("lazily appends newer slices in head mode without dumping the entire list", () => {
    const total = 200;
    let win = createHeadTimelineWindow(total);
    expect(win).toEqual({
      start: 0,
      end: TIMELINE_WINDOW_INITIAL,
      includeHeader: true,
      startFromBottom: false,
    });

    win = expandWindowNewer(win, total);
    expect(win.start).toBe(0);
    expect(win.end).toBe(TIMELINE_WINDOW_INITIAL + TIMELINE_WINDOW_STEP);

    const atEnd = createTailTimelineWindow(total);
    expect(expandWindowNewer(atEnd, total)).toBe(atEnd);
  });
});

describe("focusRowInWindow", () => {
  it("returns the exact same window reference when target is already rendered", () => {
    const win = createTailTimelineWindow(500);
    expect(focusRowInWindow(win, 490, 500)).toBe(win);
  });

  it("opens a bounded window around an off-window target row", () => {
    const win = createTailTimelineWindow(500);
    const focused = focusRowInWindow(win, 50, 500);
    expect(focused.start).toBe(50 - TIMELINE_FOCUS_BEFORE);
    expect(focused.end - focused.start).toBe(TIMELINE_WINDOW_INITIAL);
    expect(focused.includeHeader).toBe(false);
    expect(focused.startFromBottom).toBe(false);
  });

  it("enables header when focusing near the very start of the timeline", () => {
    const win = createTailTimelineWindow(500);
    const focused = focusRowInWindow(win, 3, 500);
    expect(focused.start).toBe(0);
    expect(focused.includeHeader).toBe(true);
  });
});

describe("reconcileTimelineWindow", () => {
  it("hydrates cleanly on initial 0 → N load", () => {
    const empty = createInitialTimelineWindow({ totalRows: 0, preferLatest: false });
    const next = reconcileTimelineWindow(empty, 0, TIMELINE_LAZY_THRESHOLD + 60, false);
    expect(next.start).toBe(TIMELINE_LAZY_THRESHOLD + 60 - TIMELINE_WINDOW_INITIAL);
    expect(next.end).toBe(TIMELINE_LAZY_THRESHOLD + 60);
    expect(next.startFromBottom).toBe(true);
    expect(next.includeHeader).toBe(false);
  });

  it("extends tail smoothly on WS appends without moving start", () => {
    const win = createTailTimelineWindow(200);
    const next = reconcileTimelineWindow(win, 200, 203, false);
    expect(next.start).toBe(win.start);
    expect(next.end).toBe(203);
    expect(next.includeHeader).toBe(false);
  });

  it("leaves bounds untouched when user is browsing older history", () => {
    const head = createHeadTimelineWindow(200);
    const next = reconcileTimelineWindow(head, 200, 205, false);
    expect(next).toBe(head);
  });

  it("clamps safely when comments are deleted", () => {
    const win = createTailTimelineWindow(100);
    const next = reconcileTimelineWindow(win, 100, 95, false);
    expect(next.end).toBe(95);
    expect(next.start).toBeLessThanOrEqual(95);
  });

  it("returns the same reference when totalRows is unchanged", () => {
    const win = createTailTimelineWindow(100);
    expect(reconcileTimelineWindow(win, 100, 100, false)).toBe(win);
  });
});
