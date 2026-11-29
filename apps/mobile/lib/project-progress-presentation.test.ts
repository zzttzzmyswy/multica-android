/**
 * Geometry and presentation rules for the project progress panel
 * (iteration 304). Everything here is pure and Node-testable — the mobile
 * vitest lane has no renderer (see vitest.config.ts), so the numbers the
 * chart draws are decided here and the SVG component only emits them.
 *
 * The parity contract with web
 * (`packages/views/projects/components/project-progress-section.tsx`) is the
 * reason this exists as a module: web's chart, forecast sentence and
 * breakdown each carry a handful of boundary rules that are invisible until
 * they are wrong on a real device —
 *
 *   - calendar days parse at UTC midnight, or an east-of-UTC phone shifts
 *     every weekly sample back a day (web's `dayValue`);
 *   - a single history point has no line to draw (web: `history.length >= 2`);
 *   - the axis extends to whichever of today / due date / forecast lands
 *     last, so the forecast line has somewhere to go;
 *   - "no forecast" and "already complete" are different sentences, and
 *     neither is "0 days";
 *   - `label_id: null` is the unlabelled bucket, not a gap.
 */
import { describe, expect, it } from "vitest";
import type {
  ProjectProgress,
  ProjectProgressAssignee,
  ProjectProgressForecast,
  ProjectProgressLabel,
  ProjectProgressPoint,
} from "@multica/core/types";
import {
  breakdownRows,
  breakdownShare,
  chartGeometry,
  CHART_HEIGHT,
  CHART_TOP,
  CHART_WIDTH,
  forecastSentence,
  progressLegend,
  trendOrNull,
} from "./project-progress-presentation";

function point(
  date: string,
  scope: number,
  completed: number,
  started = 0,
): ProjectProgressPoint {
  return { date, scope, completed, started };
}

const HISTORY: ProjectProgressPoint[] = [
  point("2026-08-14", 6, 6, 0),
  point("2026-08-21", 40, 30, 4),
  point("2026-11-29", 349, 338, 11),
];

const FORECAST: ProjectProgressForecast = {
  completion_date: "2026-12-15",
  weekly_velocity: 4.9,
};

describe("trendOrNull", () => {
  it("draws a trend once there are two points to join", () => {
    expect(trendOrNull(HISTORY)).not.toBeNull();
    expect(trendOrNull([HISTORY[0]!, HISTORY[1]!])).not.toBeNull();
  });

  it("draws NOTHING for a single point — one sample is not a trend", () => {
    // Web's guard is `history.length >= 2`. A one-point chart draws a flat
    // line at today's value, which reads as "progress is flat" instead of
    // "we have no history".
    expect(trendOrNull([HISTORY[0]!])).toBeNull();
  });

  it("draws nothing for an empty history", () => {
    expect(trendOrNull([])).toBeNull();
    expect(trendOrNull(null)).toBeNull();
    expect(trendOrNull(undefined)).toBeNull();
  });
});

describe("chartGeometry", () => {
  it("spans from the first sample to today when nothing is further out", () => {
    const g = chartGeometry(HISTORY, null, null);
    expect(g).not.toBeNull();
    expect(g!.firstDate).toBe("2026-08-14");
    expect(g!.todayDate).toBe("2026-11-29");
    // No due date and no forecast → the axis ends at today.
    expect(g!.endDate).toBe("2026-11-29");
    expect(g!.dueDate).toBeNull();
    expect(g!.forecastDate).toBeNull();
  });

  it("extends the axis to the forecast when it lands after today", () => {
    const g = chartGeometry(HISTORY, FORECAST, null);
    expect(g!.endDate).toBe("2026-12-15");
  });

  it("extends the axis to a due date that lands after the forecast", () => {
    const g = chartGeometry(HISTORY, FORECAST, "2027-01-10");
    expect(g!.endDate).toBe("2027-01-10");
  });

  it("IGNORES a due date already in the past relative to the first sample", () => {
    // Web: `dueDate && dayValue(dueDate) >= dayValue(first.date)`. A due date
    // before the chart's own start cannot be plotted — drawing it would put
    // the marker off the left edge and squash the whole series.
    const g = chartGeometry(HISTORY, null, "2026-01-01");
    expect(g!.dueDate).toBeNull();
    expect(g!.endDate).toBe("2026-11-29");
  });

  it("keeps a due date that falls exactly on the first sample", () => {
    const g = chartGeometry(HISTORY, null, "2026-08-14");
    expect(g!.dueDate).toBe("2026-08-14");
  });

  it("parses calendar days in UTC so a +08:00 device does not shift them", () => {
    // 2026-08-14 is a Friday. Parsed locally on a UTC+8 phone, `${date}` would
    // resolve to 2026-08-13T16:00Z and the x-position would land a day early;
    // the whole weekly series drifts left. Asserting the instant pins it.
    const g = chartGeometry(HISTORY, null, null);
    expect(g!.xOfFirst).toBe(0);
    expect(g!.firstInstant).toBe(Date.parse("2026-08-14T00:00:00Z"));
  });

  it("puts the last sample at the right edge when it is the end of the axis", () => {
    const g = chartGeometry(HISTORY, null, null);
    expect(g!.xOfToday).toBeCloseTo(CHART_WIDTH, 5);
  });

  it("never divides by zero on a single-day span", () => {
    const sameDay = [point("2026-11-29", 10, 4), point("2026-11-29", 10, 5)];
    const g = chartGeometry(sameDay, null, null);
    expect(g).not.toBeNull();
    expect(Number.isFinite(g!.xOfToday)).toBe(true);
    // One day of span is the floor, so both points sit at the same x.
    expect(g!.xOfToday).toBe(0);
  });

  it("scales y against the largest scope in the series", () => {
    const g = chartGeometry(HISTORY, null, null);
    // Max scope is 349 (the last sample). It maps to CHART_TOP.
    expect(g!.yOfScope(349)).toBeCloseTo(CHART_TOP, 5);
    // Zero maps to the baseline.
    expect(g!.yOfScope(0)).toBeCloseTo(CHART_HEIGHT, 5);
  });

  it("survives an all-zero series without NaN", () => {
    const zeros = [point("2026-11-01", 0, 0), point("2026-11-29", 0, 0)];
    const g = chartGeometry(zeros, null, null);
    expect(g).not.toBeNull();
    expect(Number.isFinite(g!.yOfScope(0))).toBe(true);
  });

  it("returns null rather than a broken axis when the history has no points", () => {
    expect(chartGeometry([], FORECAST, "2026-12-20")).toBeNull();
  });

  it("maps the forecast and due markers onto the same span", () => {
    const g = chartGeometry(HISTORY, FORECAST, "2026-12-20");
    expect(g!.xOfDate("2026-12-15")).toBeGreaterThan(g!.xOfToday);
    expect(g!.xOfDate("2026-12-20")).toBeGreaterThan(g!.xOfDate("2026-12-15"));
    expect(g!.xOfDate("2026-12-20")).toBeCloseTo(CHART_WIDTH, 5);
  });
});

describe("forecastSentence", () => {
  const progress: ProjectProgress = {
    unit: "issues",
    scope: 10,
    completed: 4,
    started: 2,
    unstarted: 4,
    cancelled: 0,
    percent: 40,
  };

  it("says nothing at all once every issue is done", () => {
    // Web returns null when `completed >= scope`: there is no finish date to
    // predict, and "预计 X 完成" on a finished project is noise.
    const done: ProjectProgress = { ...progress, completed: 10, percent: 100 };
    expect(
      forecastSentence({ progress: done, history: HISTORY, forecast: FORECAST, dueDate: null }),
    ).toBeNull();
  });

  it("distinguishes NO forecast from a forecast", () => {
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: null,
      dueDate: null,
    });
    expect(out).toEqual({ kind: "none" });
  });

  it("says nothing when there is no forecast AND too little history to explain it", () => {
    // Web: with `history.length < 2` it renders nothing rather than the
    // "too few recent completions" line, which would blame the data for what
    // is really a missing series.
    const out = forecastSentence({
      progress,
      history: [HISTORY[0]!],
      forecast: null,
      dueDate: null,
    });
    expect(out).toBeNull();
  });

  it("reports a forecast with no due date", () => {
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: FORECAST,
      dueDate: null,
    });
    expect(out).toEqual({ kind: "no_due", date: "2026-12-15" });
  });

  it("reports the slack in days when it lands ahead of the due date", () => {
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: FORECAST,
      dueDate: "2026-12-20",
    });
    expect(out).toEqual({ kind: "ahead", date: "2026-12-15", days: 5 });
  });

  it("reports the slip in days when it lands behind the due date", () => {
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: FORECAST,
      dueDate: "2026-12-10",
    });
    expect(out).toEqual({ kind: "behind", date: "2026-12-15", days: 5 });
  });

  it("reports landing exactly on the due date", () => {
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: FORECAST,
      dueDate: "2026-12-15",
    });
    expect(out).toEqual({ kind: "on_due", date: "2026-12-15" });
  });

  it("never reports a NEGATIVE day count", () => {
    // A negative `{{count}}` in "早 -3 天" is the failure mode when the sign
    // is not stripped; the kind already carries the direction.
    const out = forecastSentence({
      progress,
      history: HISTORY,
      forecast: FORECAST,
      dueDate: "2026-12-10",
    });
    expect(out && "days" in out ? out.days : 0).toBeGreaterThan(0);
  });
});

describe("progressLegend", () => {
  it("lists the three bands with their counts", () => {
    const progress: ProjectProgress = {
      unit: "issues",
      scope: 10,
      completed: 6,
      started: 2,
      unstarted: 2,
      cancelled: 1,
      percent: 60,
    };
    expect(progressLegend(progress).map((b) => [b.key, b.count])).toEqual([
      ["completed", 6],
      ["started", 2],
      ["unstarted", 2],
    ]);
  });

  it("reports the cancelled count separately — it is out of scope", () => {
    const progress: ProjectProgress = {
      unit: "issues",
      scope: 10,
      completed: 6,
      started: 2,
      unstarted: 2,
      cancelled: 3,
      percent: 60,
    };
    // Not one of the three bands: cancelled issues are excluded from scope,
    // so folding them in would make the bands out-sum the bar. Asserted over
    // the widened key set, since the return type already forbids it — this
    // catches a future widening of the union as much as a change here.
    const keys: string[] = progressLegend(progress).map((b) => b.key);
    expect(keys).not.toContain("cancelled");
    expect(keys).toHaveLength(3);
  });
});

describe("breakdownRows", () => {
  const assignees: ProjectProgressAssignee[] = [
    { assignee_type: "agent", assignee_id: "a1", scope: 313, completed: 307, started: 6 },
    { assignee_type: "member", assignee_id: "m1", scope: 1, completed: 1, started: 0 },
    { assignee_type: null, assignee_id: null, scope: 35, completed: 30, started: 5 },
  ];
  const labels: ProjectProgressLabel[] = [
    { label_id: null, scope: 349, completed: 338, started: 11 },
  ];

  it("keeps the unassigned bucket as a real row", () => {
    const rows = breakdownRows(assignees, "assignee");
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({ kind: "unassigned" });
  });

  it("keeps the unlabelled bucket as a real row", () => {
    // Dropping `label_id: null` makes the label axis total disagree with
    // scope — the exact bug the issue calls out.
    const rows = breakdownRows(labels, "label");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "unlabeled" });
  });

  it("tags agent rows so the UI can mark them", () => {
    const rows = breakdownRows(assignees, "assignee");
    expect(rows[0]).toMatchObject({ kind: "actor", actorType: "agent", actorId: "a1" });
  });

  it("carries the counts through unchanged", () => {
    const rows = breakdownRows(assignees, "assignee");
    expect(rows.map((r) => [r.completed, r.scope])).toEqual([
      [307, 313],
      [1, 1],
      [30, 35],
    ]);
  });
});

describe("breakdownShare", () => {
  it("is completed over scope", () => {
    expect(breakdownShare({ completed: 3, scope: 4 })).toBeCloseTo(0.75);
  });

  it("is 0 for a row with no issues instead of NaN", () => {
    expect(breakdownShare({ completed: 0, scope: 0 })).toBe(0);
  });

  it("never exceeds 1 for a row that reports more done than it scopes", () => {
    expect(breakdownShare({ completed: 9, scope: 4 })).toBe(1);
  });
});
