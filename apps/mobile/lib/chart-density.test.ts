import { describe, expect, it } from "vitest";
import {
  chartDensity,
  MAX_GAP,
  MIN_LABEL_WIDTH,
  shouldLabel,
  tickBox,
} from "./chart-density";

/**
 * The bar rows in the usage trend / errors cards lay columns out with
 * `flex-1` children inside one horizontal row. Before this helper the row
 * carried a fixed `gap-1.5` (6px) between columns, which is fine for a week of
 * bars and fatal for a quarter of them: 90 daily columns need 89 gaps = 534px
 * inside a card roughly 336dp wide, so the gaps alone overran the row and every
 * column collapsed to zero width. The card rendered as an empty box while the
 * breakdown rows directly beneath it — fed by the same array — listed the very
 * days the chart refused to draw.
 *
 * These tests pin the arithmetic that keeps that from being possible again:
 * the gaps must always leave room for the bars, and the axis must label a
 * readable number of columns rather than one per column.
 */
describe("chartDensity", () => {
  /** The real failure: a 90-day window on a 392dp phone. */
  const CARD_WIDTH = 336;

  it("leaves room for the bars when a quarter of columns cannot fit", () => {
    const d = chartDensity(CARD_WIDTH, 90);
    // The exact bug: 89 gaps at the old fixed 6px is 534px, wider than the card.
    const totalGap = d.gap * 89;
    expect(totalGap).toBeLessThan(CARD_WIDTH);
    // And each column keeps a drawable sliver rather than collapsing to zero.
    const columnWidth = (CARD_WIDTH - totalGap) / 90;
    expect(columnWidth).toBeGreaterThan(1);
  });

  it("never lets the gaps consume the row, for any column count", () => {
    // The invariant, not just the one count that was reported broken.
    for (const width of [240, 320, 336, 400, 600]) {
      for (const count of [1, 7, 26, 30, 53, 90, 180, 365]) {
        const d = chartDensity(width, count);
        if (count > 1) {
          expect(d.gap * (count - 1)).toBeLessThan(width);
        }
        expect(d.gap).toBeGreaterThanOrEqual(0);
        expect(d.gap).toBeLessThanOrEqual(MAX_GAP);
      }
    }
  });

  it("keeps the familiar 6px spread when the columns are wide enough", () => {
    // A week of bars has room to breathe, and should look the way it always has.
    expect(chartDensity(CARD_WIDTH, 7).gap).toBe(MAX_GAP);
  });

  it("shrinks the gap as columns get denser", () => {
    const sparse = chartDensity(CARD_WIDTH, 30).gap;
    const dense = chartDensity(CARD_WIDTH, 90).gap;
    const denser = chartDensity(CARD_WIDTH, 365).gap;
    expect(sparse).toBeGreaterThan(dense);
    expect(dense).toBeGreaterThan(denser);
  });

  describe("labelStride", () => {
    it("labels every column when they are far apart", () => {
      expect(chartDensity(CARD_WIDTH, 1).labelStride).toBe(1);
      expect(chartDensity(CARD_WIDTH, 7).labelStride).toBe(1);
    });

    it("skips columns so each label keeps its minimum width", () => {
      // 90 columns across 336px is 3.7px each; a "9/4" label needs ~26px.
      const { labelStride } = chartDensity(CARD_WIDTH, 90);
      expect(labelStride).toBeGreaterThan(1);
      const slot = CARD_WIDTH / 90;
      expect(slot * labelStride).toBeGreaterThanOrEqual(MIN_LABEL_WIDTH);
    });

    it("labels more often as columns get wider", () => {
      const dense = chartDensity(CARD_WIDTH, 90).labelStride;
      const medium = chartDensity(CARD_WIDTH, 30).labelStride;
      const sparse = chartDensity(CARD_WIDTH, 7).labelStride;
      expect(dense).toBeGreaterThan(medium);
      expect(medium).toBeGreaterThan(sparse);
    });
  });

  it("degrades to a sane shape before the row has been measured", () => {
    // onLayout has not fired on the first render; the chart must still render.
    const unmeasured = chartDensity(0, 90);
    expect(unmeasured.labelStride).toBe(1);
    expect(unmeasured.gap).toBe(0);
    expect(Number.isFinite(unmeasured.gap)).toBe(true);
  });

  it("survives a non-finite width rather than producing NaN styles", () => {
    for (const width of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const d = chartDensity(width, 30);
      expect(Number.isFinite(d.gap)).toBe(true);
      expect(d.gap).toBe(0);
    }
  });

  it("treats an empty series as one column and draws no gap", () => {
    const d = chartDensity(CARD_WIDTH, 0);
    expect(d.gap).toBe(0);
    expect(d.labelStride).toBe(1);
  });
});

describe("shouldLabel", () => {
  it("labels everything when the stride is one", () => {
    for (const i of [0, 3, 9]) expect(shouldLabel(i, 10, 1)).toBe(true);
  });

  it("always labels the newest column so the axis ends at today", () => {
    // The right-hand edge is the interesting end of a time series; anchoring
    // the stride at index 0 would leave the latest day unlabelled.
    const count = 91;
    const stride = 7;
    expect(shouldLabel(count - 1, count, stride)).toBe(true);
  });

  it("labels a readable subset, not every column", () => {
    const count = 91;
    const stride = 7;
    const labelled = Array.from({ length: count }, (_, i) =>
      shouldLabel(i, count, stride),
    ).filter(Boolean);
    expect(labelled.length).toBe(Math.ceil(count / stride));
  });

  it("spaces the labels evenly from the right edge", () => {
    const count = 20;
    const stride = 4;
    const indices = Array.from({ length: count }, (_, i) => i).filter((i) =>
      shouldLabel(i, count, stride),
    );
    // 19, 15, 11, 7, 3 — every fourth column counting back from the newest.
    expect(indices).toEqual([3, 7, 11, 15, 19]);
  });
});

describe("tickBox", () => {
  const CARD_WIDTH = 336;

  it("gives each tick exactly one stride of room, so ticks cannot overlap", () => {
    const count = 91;
    const slot = CARD_WIDTH / count;
    const stride = chartDensity(CARD_WIDTH, count).labelStride;
    // Every labelled tick, laid out left to right, must not collide.
    let previousRight = -Infinity;
    for (let i = 0; i < count; i++) {
      if (!shouldLabel(i, count, stride)) continue;
      const box = tickBox(i, count, stride, slot);
      expect(box.left).toBeGreaterThanOrEqual(previousRight - 0.001);
      previousRight = box.left + box.width;
    }
  });

  it("lets an end tick hang into the card padding rather than onto its neighbour", () => {
    // The two goals conflict at the edges, and not-overlapping wins: a tick
    // that spills half a stride into the card's own padding is legible, a tick
    // pushed inward onto the previous one is not.
    const count = 91;
    const slot = CARD_WIDTH / count;
    const stride = chartDensity(CARD_WIDTH, count).labelStride;
    for (const i of [count - 1, 0]) {
      if (!shouldLabel(i, count, stride)) continue;
      const box = tickBox(i, count, stride, slot);
      const halfStride = (slot * stride) / 2;
      expect(box.left).toBeGreaterThanOrEqual(-halfStride - 0.001);
      expect(box.left + box.width).toBeLessThanOrEqual(CARD_WIDTH + halfStride + 0.001);
    }
  });

  it("centres the tick on the column it names", () => {
    const slot = 40;
    const box = tickBox(2, 10, 1, slot);
    // Column 2 spans [80, 120), so its centre is 100.
    expect(box.left + box.width / 2).toBeCloseTo(100, 5);
    expect(box.width).toBe(slot);
  });

  it("widens the box for a wider stride, up to the plot", () => {
    const slot = 10;
    expect(tickBox(5, 20, 4, slot).width).toBe(40);
    // A stride wider than the plot cannot claim more than the plot.
    expect(tickBox(5, 20, 100, slot).width).toBeLessThanOrEqual(200);
  });

  it("returns a zero box before the plot has been measured", () => {
    expect(tickBox(0, 10, 1, 0)).toEqual({ left: 0, width: 0 });
  });
});

describe("axis readability", () => {
  // Regression: at 90 daily columns a 26px minimum made every tick fit its
  // stride and then get ellipsised to "10/…" on device, which is an axis that
  // names nothing. The minimum has to fit the widest tick the charts emit.
  it("reserves enough width for a five-character tick at every realistic density", () => {
    const WIDEST_TICK = "10/14";
    // ~6.1px per character at text-micro / 11px, the widest digit pair.
    const renderedWidth = WIDEST_TICK.length * 6.1;
    for (const count of [7, 30, 91, 180, 371]) {
      const slot = 336 / count;
      const { labelStride } = chartDensity(336, count);
      const roomPerTick = slot * labelStride;
      expect(roomPerTick).toBeGreaterThanOrEqual(renderedWidth);
    }
  });
});
