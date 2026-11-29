/**
 * Project progress rules — mobile's own copy of web's
 * `projects/components/project-issue-metrics.ts` plus the few derived values
 * the phone renders (band shares, forecast slack).
 *
 * Why this is a module and not inline arithmetic in the screen: the percentage
 * is a **parity number**. Web reads `project.progress.percent` when the server
 * sends it and only derives a ratio from `issue_count` / `done_count` when the
 * server predates the field. Those two paths are not interchangeable —
 * `progress.scope` excludes cancelled issues while `issue_count` includes
 * them — so a client that always divides locally reports a different number
 * for the same project than the browser does. Pinning both paths here is what
 * keeps the two clients agreeing.
 *
 * Pure module, no React: the detail header, the progress tab and the row
 * summary all read it, and they must agree. The Node vitest lane covers
 * `packages/core` directly.
 */
import type {
  Project,
  ProjectProgress,
  ProjectProgressForecast,
} from "../types";

type ProgressSource = Pick<Project, "issue_count" | "done_count"> & {
  progress?: ProjectProgress;
};

const EMPTY_PROGRESS: ProjectProgress = {
  unit: "issues",
  scope: 0,
  completed: 0,
  started: 0,
  unstarted: 0,
  cancelled: 0,
  percent: 0,
};

function clampPercent(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

/**
 * The project's progress summary.
 *
 * A server that sends `progress` is authoritative — including when every
 * field is zero, because that is the server answering "this project has no
 * issues", not the field being absent. Only a MISSING field falls back to the
 * older `issue_count` / `done_count` ratio (where `done_count` also counts
 * cancelled issues, so the fallback is the best available rather than the same
 * number).
 */
export function getProjectProgress(
  project: ProgressSource | null | undefined,
): ProjectProgress {
  if (!project) return EMPTY_PROGRESS;
  if (project.progress) {
    return {
      ...project.progress,
      // A malformed payload must not draw a bar past the end or below the
      // start; the server's own value is kept otherwise, unrounded.
      percent: clampPercent(project.progress.percent),
    };
  }
  const scope = Math.max(0, project.issue_count);
  // A stale done_count (issues deleted after completion) must not exceed the
  // scope and must not produce a negative "unstarted".
  const completed = Math.min(Math.max(0, project.done_count), scope);
  return {
    unit: "issues",
    scope,
    completed,
    started: 0,
    unstarted: scope - completed,
    cancelled: 0,
    percent: scope > 0 ? Math.floor((completed * 100) / scope) : 0,
  };
}

/**
 * The fraction of the bar one band occupies, clamped to [0, 1].
 *
 * A malformed payload can report bands that sum past `scope`; without the
 * clamp the bar's flex widths overflow their track and the legend disagrees
 * with the drawn bar.
 */
export function progressShare(progress: ProjectProgress, count: number): number {
  if (progress.scope <= 0) return 0;
  const share = count / progress.scope;
  if (!Number.isFinite(share)) return 0;
  if (share < 0) return 0;
  if (share > 1) return 1;
  return share;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A calendar day ("YYYY-MM-DD") as a UTC midnight instant.
 *
 * UTC, not local: the server samples history on calendar days and web compares
 * them on the same clock (`dayValue` in `project-progress-section.tsx`).
 * Parsing in local time shifts every point by a day on any device east or west
 * of UTC, so a weekly sample dated Sunday renders under Saturday.
 */
function dayValue(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

/**
 * Whole days between the forecast's completion date and the project's due
 * date. Positive means ahead of schedule, negative behind, 0 on the day.
 *
 * `null` when either side is missing or unparseable — the caller then omits
 * the sentence rather than rendering "0 days" or "NaN days".
 */
export function forecastSlackDays(
  completionDate: string | null | undefined,
  dueDate: string | null | undefined,
): number | null {
  if (!completionDate || !dueDate) return null;
  const completion = dayValue(completionDate);
  const due = dayValue(dueDate);
  if (Number.isNaN(completion) || Number.isNaN(due)) return null;
  return Math.round((due - completion) / DAY_MS);
}

/** Whether the forecast lands after the due date — the row then carries the
 *  destructive dot web shows. */
export function isForecastBehind(
  forecast: Pick<ProjectProgressForecast, "completion_date"> | null | undefined,
  dueDate: string | null | undefined,
): boolean {
  if (!forecast) return false;
  const slack = forecastSlackDays(forecast.completion_date, dueDate);
  return slack !== null && slack < 0;
}
