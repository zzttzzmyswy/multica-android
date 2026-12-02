/**
 * Column density for the hand-rolled bar charts on the usage screen
 * (iteration 308).
 *
 * Those charts are plain RN views: one `flex-row` of `flex-1` columns, no chart
 * dependency. That reads well for a week of bars and breaks for a quarter of
 * them. The row used to carry a hard-coded `gap-1.5` (6px) between columns, and
 * gap in a flex row does not shrink — the columns do. At 90 daily buckets the
 * gaps alone ask for 89 × 6 = 534px inside a card that measures ~336dp on a
 * 392dp phone, so every column was squeezed to zero width and the whole plot
 * came out blank. The breakdown rows underneath, fed by the same array, still
 * listed the days, which is what made it look like a data bug rather than a
 * layout one.
 *
 * So the gap has to be derived from the width actually available, and the axis
 * cannot label a column every 3.7px. Both are pure arithmetic, kept out of the
 * component so the Node-only vitest lane can pin them.
 */

/**
 * The gap the charts used before this helper, and the widest they will use
 * again. A week of bars should look exactly the way it always has.
 */
export const MAX_GAP = 6;

/**
 * The narrowest a label slot may be before the axis starts skipping columns.
 *
 * Sized for the widest tick these charts actually emit: a five-character
 * "10/14" at `text-micro` (11px) measures ~30px, so 34 leaves it a little
 * headroom rather than truncating it to "10/…". Measured on device at 90 daily
 * columns: 26 produced ticks that fitted the stride but were then ellipsised,
 * which is its own kind of unreadable axis.
 */
export const MIN_LABEL_WIDTH = 34;

/** What a bar row needs to lay its columns out. */
export interface ChartDensity {
  /**
   * Pixels between adjacent columns. Zero when the columns are too dense for
   * any gap — a solid band of bars is still readable, an empty row is not.
   */
  gap: number;
  /**
   * Label every `n`th column, counted back from the newest. Always ≥ 1; 1
   * means every column gets a tick.
   */
  labelStride: number;
}

/** Non-negative, finite pixel value, or 0 for the nonsense cases. */
function finiteOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * How to lay `count` columns out across `width` pixels.
 *
 * The gap shrinks before the columns do. It is chosen so that the gaps never
 * take more than ~30% of the row — at 90 columns and 336px that yields a 1px
 * gap and ~2.7px columns, which is a dense but honest bar band; at 7 columns it
 * keeps the full 6px and the bars look untouched.
 *
 * `width === 0` means `onLayout` has not fired yet, which is the first frame of
 * every mount: gaps are 0 and every column is labelled, so the chart renders
 * something sane immediately and settles on the real numbers one frame later
 * rather than flashing an empty row.
 */
export function chartDensity(width: number, count: number): ChartDensity {
  const usable = finiteOrZero(width);
  const columns = Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;

  if (usable === 0 || columns === 1) {
    return { gap: 0, labelStride: 1 };
  }

  // Budget ~30% of the row for gaps, split across the gaps that exist (a row of
  // n columns has n-1 of them). Clamped to [0, MAX_GAP] so sparse charts keep
  // their familiar spread and dense ones never invert into negative space.
  const gapBudget = usable * 0.3;
  const gap = Math.min(MAX_GAP, Math.floor(gapBudget / (columns - 1)));

  // The axis may only print as many ticks as it has room for. Slot width is
  // what one column's label would get if every column were labelled.
  const slot = usable / columns;
  const labelStride = Math.max(1, Math.ceil(MIN_LABEL_WIDTH / slot));

  return { gap: Math.max(0, gap), labelStride };
}

/**
 * Whether column `index` gets an axis tick under `stride`.
 *
 * Anchored on the newest column rather than the oldest: the right-hand edge is
 * the end of a time series that a reader actually looks for ("what happened
 * lately"), and indexing from 0 leaves it unlabelled whenever the count is not
 * a multiple of the stride.
 */
export function shouldLabel(
  index: number,
  count: number,
  stride: number,
): boolean {
  if (stride <= 1) return true;
  if (!Number.isFinite(count) || count <= 0) return false;
  return (count - 1 - index) % stride === 0;
}

/**
 * Where one axis tick sits, and how wide its text box may be.
 *
 * Ticks cannot be laid out as `flex-1` siblings of the bars: at 90 daily
 * buckets a column is ~2.7px wide and a "10/7" tick needs ~26px, so a label
 * confined to its own column is clipped to nothing, and a label allowed to
 * spill a fixed amount either side overlaps its neighbour. Both were observed
 * on device. The box is therefore exactly one stride wide — the space the
 * reader granted it by skipping the columns in between — and centred on the
 * column it names, which makes overlap arithmetically impossible.
 *
 * The box is then nudged inward at the two ends so the first and last ticks
 * stay inside the plot instead of being half-clipped by the card edge.
 */
export interface TickBox {
  /** Left edge in pixels from the plot's left edge. */
  left: number;
  /** Width in pixels. */
  width: number;
}

export function tickBox(
  index: number,
  count: number,
  stride: number,
  slot: number,
): TickBox {
  const safeSlot = finiteOrZero(slot);
  const columns = Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
  if (safeSlot === 0) return { left: 0, width: 0 };

  const effectiveStride = Math.max(1, Math.floor(stride) || 1);
  const plotWidth = safeSlot * columns;
  // A stride wider than the column count (a 3-column chart cannot stride by 5)
  // still gets one full slot per tick rather than a whole-plot-wide box.
  const width = Math.min(plotWidth, safeSlot * effectiveStride);
  // Centre on the column: the column's own span is [i*slot, i*slot + slot).
  //
  // Deliberately NOT clamped to the plot's edges. Clamping the outermost tick
  // inward pushes it into its neighbour — measured on device at 91 daily
  // columns, where the clamped last tick overlapped the one before it by 11px,
  // which is the very defect the stride exists to prevent. Ticks are spaced
  // exactly one stride apart and each box is exactly one stride wide, so
  // centring them makes overlap arithmetically impossible; the price is that an
  // end tick may hang up to half a stride past the plot, into the card's own
  // padding, where it does no harm.
  const centre = index * safeSlot + safeSlot / 2;
  const left = centre - width / 2;

  return { left, width: Math.max(0, width) };
}
