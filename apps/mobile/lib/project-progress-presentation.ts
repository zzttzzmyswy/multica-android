/**
 * Presentation rules for the project progress panel (iteration 304).
 *
 * The panel answers four questions the phone could not answer before: how far
 * along is this project, at the current pace when will it finish, will that
 * beat the due date, and where is the work sitting. Web answers all four in
 * one screen (`packages/views/projects/components/project-progress-section.tsx`);
 * this module holds the arithmetic so the SVG renderer and the breakdown list
 * stay dumb, and so the whole thing is testable in the Node vitest lane,
 * which has no renderer by design (`vitest.config.ts`).
 *
 * Nothing here fetches or renders. `projects/progress.ts` in
 * `@multica/core` owns the summary fallback rule (server `progress` first,
 * `issue_count` / `done_count` only when the field is absent); this module
 * starts from a `ProjectProgress` that has already been resolved.
 */
import type {
  ProjectProgress,
  ProjectProgressAssignee,
  ProjectProgressForecast,
  ProjectProgressLabel,
  ProjectProgressPoint,
} from "@multica/core/types";

/** Chart viewBox, matching web's `CHART_W` / `CHART_H` / `CHART_TOP`. */
export const CHART_WIDTH = 280;
export const CHART_HEIGHT = 96;
export const CHART_TOP = 6;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A calendar day ("YYYY-MM-DD") as a UTC midnight instant.
 *
 * UTC, not local, and that is a correctness requirement rather than a
 * preference: the server samples the weekly history on calendar days, and a
 * phone at UTC+8 parsing "2026-08-14" as local midnight gets
 * 2026-08-13T16:00Z — every point in the series then sits one day to the
 * left, and a sample the server took on a Friday renders under Thursday.
 * Web compares on the same clock (`dayValue`), so the two clients also agree
 * on the x-axis they draw.
 */
function dayValue(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function daysBetween(from: string, to: string): number {
  return Math.round((dayValue(to) - dayValue(from)) / DAY_MS);
}

/**
 * A history worth drawing, or null.
 *
 * One point cannot make a line: rendering it produces a single dot sitting on
 * the baseline of an otherwise empty box, which reads as "this project has
 * been flat" rather than "we have no history yet". Web's guard is
 * `history.length >= 2`; the same boundary here keeps the two clients showing
 * the same chart or the same absence of one.
 */
export function trendOrNull(
  history: readonly ProjectProgressPoint[] | null | undefined,
): ProjectProgressPoint[] | null {
  if (!history || history.length < 2) return null;
  return [...history];
}

export interface ChartGeometry {
  /** First sample's calendar day — the left edge of the axis. */
  firstDate: string;
  /** Last sample's calendar day; the server's "today". */
  todayDate: string;
  /** Last day the axis covers: the latest of today, the due date, the forecast. */
  endDate: string;
  /** The due date, but only when it is plottable (on or after `firstDate`). */
  dueDate: string | null;
  /** The forecast's completion day, when there is a forecast. */
  forecastDate: string | null;
  /** `dayValue(firstDate)` — exposed so tests can pin the UTC parse. */
  firstInstant: number;
  /** Smallest scope in the series is not needed; the LARGEST sets the top. */
  maxScope: number;
  /** x of the first sample, always 0. */
  xOfFirst: number;
  /** x of the last sample. */
  xOfToday: number;
  /** x of an arbitrary calendar day, clamped to the drawn span. */
  xOfDate: (date: string) => number;
  /** y of a value on the scope axis. */
  yOfScope: (value: number) => number;
  /** The band polygons' and polylines' points strings, pre-formatted. */
  lines: {
    scope: string;
    startedPlusCompleted: string;
    completed: string;
  };
  bands: {
    /** completed + started down to completed. */
    started: string;
    /** completed down to zero. */
    completed: string;
  };
}

/**
 * Everything the trend chart needs to place a pixel, or null when there is no
 * trend to draw.
 *
 * The axis ends at whichever of today / due date / forecast lands LAST, which
 * is what gives the forecast line room to run past the last sample instead of
 * piling up on the right edge — web does exactly this with its `end` reduce.
 *
 * A due date BEFORE the first sample is dropped rather than plotted: it cannot
 * be positioned inside the drawn span, and forcing it in would compress the
 * whole series to make room for a marker that describes a date the chart does
 * not cover. Web guards it the same way (`dayValue(dueDate) >= dayValue(first.date)`).
 */
export function chartGeometry(
  history: readonly ProjectProgressPoint[] | null | undefined,
  forecast: ProjectProgressForecast | null | undefined,
  dueDate: string | null | undefined,
): ChartGeometry | null {
  const points = trendOrNull(history);
  if (!points) return null;
  const first = points[0]!;
  const today = points[points.length - 1]!;

  const due =
    dueDate && !Number.isNaN(dayValue(dueDate)) && dayValue(dueDate) >= dayValue(first.date)
      ? dueDate
      : null;
  const forecastDate =
    forecast && !Number.isNaN(dayValue(forecast.completion_date))
      ? forecast.completion_date
      : null;

  const end = [today.date, due, forecastDate]
    .filter((d): d is string => !!d)
    .reduce((a, b) => (dayValue(b) > dayValue(a) ? b : a));

  // One day floor: a series whose samples all fall on one day would otherwise
  // divide by zero and put NaN into every coordinate, which the native SVG
  // path parser rejects outright.
  const span = Math.max(daysBetween(first.date, end), 1);
  const maxScope = Math.max(...points.map((p) => p.scope), 1);

  const xOfDate = (date: string) => {
    const days = daysBetween(first.date, date);
    // Clamp rather than extrapolate: a marker outside the axis would draw off
    // the viewBox, and `overflow-visible` on web is not something the phone's
    // SVG reproduces.
    const clamped = Math.min(Math.max(days, 0), span);
    return (clamped / span) * CHART_WIDTH;
  };
  const yOfScope = (value: number) => {
    const ratio = value / maxScope;
    return CHART_HEIGHT - (Number.isFinite(ratio) ? ratio : 0) * (CHART_HEIGHT - CHART_TOP);
  };

  const fmt = (n: number) => n.toFixed(1);
  const line = (value: (p: ProjectProgressPoint) => number) =>
    points.map((p) => `${fmt(xOfDate(p.date))},${fmt(yOfScope(value(p)))}`).join(" ");
  const band = (
    upper: (p: ProjectProgressPoint) => number,
    lower: (p: ProjectProgressPoint) => number,
  ) =>
    `${line(upper)} ${[...points]
      .reverse()
      .map((p) => `${fmt(xOfDate(p.date))},${fmt(yOfScope(lower(p)))}`)
      .join(" ")}`;

  return {
    firstDate: first.date,
    todayDate: today.date,
    endDate: end,
    dueDate: due,
    forecastDate,
    firstInstant: dayValue(first.date),
    maxScope,
    xOfFirst: 0,
    xOfToday: xOfDate(today.date),
    xOfDate,
    yOfScope,
    lines: {
      scope: line((p) => p.scope),
      startedPlusCompleted: line((p) => p.completed + p.started),
      completed: line((p) => p.completed),
    },
    bands: {
      started: band(
        (p) => p.completed + p.started,
        (p) => p.completed,
      ),
      completed: band(
        (p) => p.completed,
        () => 0,
      ),
    },
  };
}

export interface ProgressLegendBand {
  key: "completed" | "started" | "unstarted";
  count: number;
  /** i18n base key — the caller resolves it. */
  labelKey: string;
}

/**
 * The three bands the summary bar draws, in web's order.
 *
 * Deliberately NOT including cancelled: cancelled issues are excluded from
 * `scope`, so a fourth band would make the segments out-sum the bar they sit
 * in. The cancelled count is reported beside the bar as its own sentence.
 */
export function progressLegend(progress: ProjectProgress): ProgressLegendBand[] {
  return [
    { key: "completed", count: progress.completed, labelKey: "project.progressCompleted" },
    { key: "started", count: progress.started, labelKey: "project.progressStarted" },
    { key: "unstarted", count: progress.unstarted, labelKey: "project.progressUnstarted" },
  ];
}

export type ForecastSentence =
  | { kind: "none" }
  | { kind: "no_due"; date: string }
  | { kind: "ahead"; date: string; days: number }
  | { kind: "behind"; date: string; days: number }
  | { kind: "on_due"; date: string };

/**
 * What to say under the chart about the predicted finish, or null for
 * "say nothing".
 *
 * Three distinct shushes, and conflating them is the bug this pins:
 *
 *   - **Everything is done** (`completed >= scope`): there is no finish date
 *     to predict. Reporting one on a finished project is noise, and "0 days
 *     behind" on it is actively wrong.
 *   - **No forecast, and too little history to explain why**: web shows
 *     nothing here rather than the "too few recent completions" line —
 *     that line would blame the data for what is really an absent series.
 *   - **No forecast, but a real series**: say so, because the user is
 *     otherwise left wondering where the date went.
 *
 * `days` is always POSITIVE; the `kind` carries the direction. A signed count
 * would render as "比截止日期晚 -3 天".
 */
export function forecastSentence({
  progress,
  history,
  forecast,
  dueDate,
}: {
  progress: ProjectProgress;
  history: readonly ProjectProgressPoint[] | null | undefined;
  forecast: ProjectProgressForecast | null | undefined;
  dueDate: string | null | undefined;
}): ForecastSentence | null {
  if (progress.completed >= progress.scope) return null;
  if (!forecast) {
    const points = trendOrNull(history);
    return points ? { kind: "none" } : null;
  }
  const date = forecast.completion_date;
  if (!dueDate) return { kind: "no_due", date };
  const slack = daysBetween(date, dueDate);
  if (Number.isNaN(slack)) return { kind: "no_due", date };
  if (slack > 0) return { kind: "ahead", date, days: slack };
  if (slack < 0) return { kind: "behind", date, days: -slack };
  return { kind: "on_due", date };
}

export type BreakdownAxis = "assignee" | "label";

export type BreakdownRow =
  | {
      kind: "actor";
      key: string;
      actorType: "member" | "agent" | "squad";
      actorId: string;
      completed: number;
      scope: number;
    }
  | { kind: "unassigned"; key: string; completed: number; scope: number }
  | { kind: "label"; key: string; labelId: string; completed: number; scope: number }
  | { kind: "unlabeled"; key: string; completed: number; scope: number };

/**
 * The rows of one breakdown axis.
 *
 * Both the unassigned row (`assignee_type: null`) and the unlabelled row
 * (`label_id: null`) are REAL rows the server sends, not gaps. Filtering them
 * out is the tempting tidy-up that makes the axis' totals silently disagree
 * with `scope` — the unassigned bucket is 35 of this project's 349 issues, so
 * dropping it hides a tenth of the project.
 */
export function breakdownRows(
  rows: readonly (ProjectProgressAssignee | ProjectProgressLabel)[],
  axis: BreakdownAxis,
): BreakdownRow[] {
  if (axis === "assignee") {
    return (rows as readonly ProjectProgressAssignee[]).map((row) => {
      const { completed, scope } = row;
      if (row.assignee_type && row.assignee_id) {
        return {
          kind: "actor" as const,
          key: `${row.assignee_type}:${row.assignee_id}`,
          actorType: row.assignee_type,
          actorId: row.assignee_id,
          completed,
          scope,
        };
      }
      return { kind: "unassigned" as const, key: "unassigned", completed, scope };
    });
  }
  return (rows as readonly ProjectProgressLabel[]).map((row) => {
    const { completed, scope } = row;
    if (row.label_id) {
      return {
        kind: "label" as const,
        key: `label:${row.label_id}`,
        labelId: row.label_id,
        completed,
        scope,
      };
    }
    return { kind: "unlabeled" as const, key: "unlabeled", completed, scope };
  });
}

/**
 * A breakdown row's mini-bar fraction.
 *
 * Clamped to [0, 1] and 0 on an empty row: a payload that reports more done
 * than it scopes would otherwise draw a bar past its track, and a zero-scope
 * row would produce NaN width, which RN renders as no bar at all (masking the
 * row rather than showing an empty one).
 */
export function breakdownShare(row: { completed: number; scope: number }): number {
  if (row.scope <= 0) return 0;
  const share = row.completed / row.scope;
  if (!Number.isFinite(share)) return 0;
  if (share < 0) return 0;
  if (share > 1) return 1;
  return share;
}
