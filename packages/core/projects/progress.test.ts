import { describe, expect, it } from "vitest";
import {
  forecastSlackDays,
  getProjectProgress,
  isForecastBehind,
  progressShare,
} from "./progress";

/**
 * The project's progress summary. Web's rule (`project-issue-metrics.ts`): a
 * server that sends `progress` is authoritative; a server that predates it
 * only sends `issue_count` / `done_count`, and there `done_count` also counts
 * cancelled issues — so the fallback ratio is the best available, not the
 * same number.
 *
 * The whole point of the module is that these two paths are NOT
 * interchangeable: `scope` excludes cancelled issues while `issue_count`
 * includes them. Deriving the percentage locally from `done_count /
 * issue_count` on a server that DOES send `progress` produces a different
 * number for the same project, which is the parity break this pins.
 */
describe("getProjectProgress", () => {
  it("uses the server's progress verbatim when it is present", () => {
    const progress = getProjectProgress({
      issue_count: 364,
      done_count: 354,
      progress: {
        unit: "issues",
        scope: 348,
        completed: 338,
        started: 10,
        unstarted: 0,
        cancelled: 16,
        percent: 97,
      },
    });
    // The server's own numbers, not a local derivation.
    expect(progress).toMatchObject({ scope: 348, completed: 338, cancelled: 16, percent: 97 });
  });

  it("does NOT re-derive the percentage from done_count / issue_count", () => {
    // 354/364 rounds to 97 by coincidence here, so use a project where the two
    // disagree: 3 of 10 done, but 4 of those 10 were cancelled, so scope is 6
    // and the server says 50%.
    const progress = getProjectProgress({
      issue_count: 10,
      done_count: 3,
      progress: {
        unit: "issues",
        scope: 6,
        completed: 3,
        started: 1,
        unstarted: 2,
        cancelled: 4,
        percent: 50,
      },
    });
    expect(progress.percent).toBe(50);
    // Local division would have said 30%.
    expect(progress.percent).not.toBe(Math.round((3 / 10) * 100));
  });

  it("falls back to issue_count / done_count when the server omits progress", () => {
    const progress = getProjectProgress({ issue_count: 10, done_count: 4 });
    expect(progress).toMatchObject({
      unit: "issues",
      scope: 10,
      completed: 4,
      started: 0,
      unstarted: 6,
      cancelled: 0,
      percent: 40,
    });
  });

  it("treats an ABSENT progress field as missing, and a zeroed one as real", () => {
    // Absent: fall back to the counts.
    expect(getProjectProgress({ issue_count: 8, done_count: 2 }).percent).toBe(25);
    // Present but all zeros: the server answered "this project has no issues",
    // which is an answer, not a missing field. Falling back here would read a
    // stale done_count.
    expect(
      getProjectProgress({
        issue_count: 8,
        done_count: 2,
        progress: {
          unit: "issues",
          scope: 0,
          completed: 0,
          started: 0,
          unstarted: 0,
          cancelled: 0,
          percent: 0,
        },
      }).scope,
    ).toBe(0);
  });

  it("never reports a percentage below 0 or above 100 from a malformed payload", () => {
    const progress = getProjectProgress({
      issue_count: 5,
      done_count: 5,
      progress: {
        unit: "issues",
        scope: 5,
        completed: 9,
        started: 0,
        unstarted: 0,
        cancelled: 0,
        percent: 180,
      },
    });
    expect(progress.percent).toBe(100);
  });

  it("clamps a negative percentage to 0", () => {
    const progress = getProjectProgress({
      issue_count: 5,
      done_count: 5,
      progress: {
        unit: "issues",
        scope: 5,
        completed: 1,
        started: 0,
        unstarted: 0,
        cancelled: 0,
        percent: -20,
      },
    });
    expect(progress.percent).toBe(0);
  });

  it("ignores done_count above issue_count in the fallback", () => {
    // A stale done_count (issues deleted after completion) must not draw a
    // bar past 100%.
    const progress = getProjectProgress({ issue_count: 4, done_count: 9 });
    expect(progress.completed).toBe(4);
    expect(progress.percent).toBe(100);
    expect(progress.unstarted).toBe(0);
  });

  it("is 0% for a project with no issues at all", () => {
    expect(getProjectProgress({ issue_count: 0, done_count: 0 })).toMatchObject({
      scope: 0,
      completed: 0,
      percent: 0,
    });
  });

  it("reads a missing project as an empty progress rather than throwing", () => {
    expect(getProjectProgress(null).percent).toBe(0);
    expect(getProjectProgress(undefined).scope).toBe(0);
  });
});

describe("progressShare", () => {
  it("is the fraction of scope each band occupies", () => {
    const p = {
      unit: "issues" as const,
      scope: 10,
      completed: 6,
      started: 2,
      unstarted: 2,
      cancelled: 0,
      percent: 60,
    };
    expect(progressShare(p, p.completed)).toBeCloseTo(0.6);
    expect(progressShare(p, p.started)).toBeCloseTo(0.2);
    expect(progressShare(p, p.unstarted)).toBeCloseTo(0.2);
  });

  it("is 0 for an empty project instead of NaN", () => {
    const p = {
      unit: "issues" as const,
      scope: 0,
      completed: 0,
      started: 0,
      unstarted: 0,
      cancelled: 0,
      percent: 0,
    };
    expect(progressShare(p, 0)).toBe(0);
  });

  it("never exceeds 1 for a payload whose bands exceed scope", () => {
    const p = {
      unit: "issues" as const,
      scope: 4,
      completed: 9,
      started: 9,
      unstarted: 9,
      cancelled: 0,
      percent: 100,
    };
    expect(progressShare(p, p.completed)).toBe(1);
  });
});

/**
 * How far the forecast lands from the due date. Positive = ahead of
 * schedule, negative = behind, 0 = on the day. `null` when either side is
 * missing or unparseable — the caller then says nothing rather than showing
 * "0 days".
 */
describe("forecastSlackDays", () => {
  it("is positive when the forecast lands before the due date", () => {
    expect(forecastSlackDays("2026-12-01", "2026-12-14")).toBe(13);
  });

  it("is negative when the forecast lands after the due date", () => {
    expect(forecastSlackDays("2026-12-20", "2026-12-14")).toBe(-6);
  });

  it("is 0 on the due date", () => {
    expect(forecastSlackDays("2026-12-14", "2026-12-14")).toBe(0);
  });

  it("is null when either date is missing", () => {
    expect(forecastSlackDays(null, "2026-12-14")).toBeNull();
    expect(forecastSlackDays("2026-12-14", null)).toBeNull();
    expect(forecastSlackDays(undefined, undefined)).toBeNull();
  });

  it("is null for an unparseable date rather than NaN", () => {
    // NaN would flow into every comparison as false and render as
    // "NaN days" in the sentence.
    expect(forecastSlackDays("not-a-date", "2026-12-14")).toBeNull();
  });
});

describe("isForecastBehind", () => {
  it("is true only when the forecast lands after the due date", () => {
    expect(isForecastBehind({ completion_date: "2026-12-20" }, "2026-12-14")).toBe(true);
    expect(isForecastBehind({ completion_date: "2026-12-01" }, "2026-12-14")).toBe(false);
    expect(isForecastBehind({ completion_date: "2026-12-14" }, "2026-12-14")).toBe(false);
  });

  it("is false with no forecast or no due date — nothing to be behind", () => {
    expect(isForecastBehind(null, "2026-12-14")).toBe(false);
    expect(isForecastBehind({ completion_date: "2026-12-20" }, null)).toBe(false);
  });
});
