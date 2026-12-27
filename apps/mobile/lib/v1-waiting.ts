/**
 * Continuation-wakeup waiting helpers for Multica 1.0 Inbox Waiting tab
 * (port of `packages/views/issues/surface/use-issue-agent-state.ts` and
 * `packages/views/inbox/components/use-v1-waiting-issues.ts`).
 *
 * Pure Node-testable module — no React Native imports.
 */
import type {
  IssueWaitingSummaryRow,
  IssueWakeup,
} from "@multica/core/types";
import { formatSnoozeTime } from "./snooze-time";
import {
  wakeupWaitingText,
  type WakeupTextDeps,
} from "./wakeup-presentation";

export type ContinuationWakeupCandidate = {
  mode: IssueWakeup["mode"];
  expires_at?: string | null;
  kind?: IssueWakeup["kind"];
  next_fire_at?: string | null;
  condition?: IssueWakeup["condition"];
  created_by_agent?: boolean;
  created_at?: string | null;
  waiting_source?: IssueWaitingSummaryRow["waiting_source"];
  waiting_until?: string | null;
};

/**
 * Wall-clock timestamp (ms) when THIS specific wakeup row's own schedule /
 * expiry passes (ignoring any longer aggregate `waiting_until`).
 */
export function wakeupOwnEndMs(
  wakeup: ContinuationWakeupCandidate,
): number | null {
  if (
    wakeup.waiting_source === "child_done" ||
    wakeup.waiting_source === "blockers_done"
  ) {
    return Number.POSITIVE_INFINITY;
  }
  if (wakeup.mode !== "once") return null;
  if (wakeup.expires_at) {
    const expiresMs = Date.parse(wakeup.expires_at);
    return Number.isFinite(expiresMs) ? expiresMs : null;
  }
  if (wakeup.kind === "at" && wakeup.next_fire_at) {
    const fireMs = Date.parse(wakeup.next_fire_at);
    return Number.isFinite(fireMs) ? fireMs : null;
  }
  if (
    wakeup.kind === "event" &&
    wakeup.condition != null &&
    wakeup.created_by_agent
  ) {
    return Number.POSITIVE_INFINITY;
  }
  return null;
}

/**
 * Wall-clock timestamp (ms) when a continuation wakeup stops counting as
 * active autonomous work, `Infinity` when unbounded, or `null` when it is not
 * a continuation wakeup.
 */
export function continuationWakeupEndMs(
  wakeup: ContinuationWakeupCandidate,
): number | null {
  if (
    wakeup.waiting_source === "child_done" ||
    wakeup.waiting_source === "blockers_done"
  ) {
    return Number.POSITIVE_INFINITY;
  }
  if (wakeup.waiting_until === null) {
    return Number.POSITIVE_INFINITY;
  }
  if (typeof wakeup.waiting_until === "string" && wakeup.waiting_until) {
    const untilMs = Date.parse(wakeup.waiting_until);
    if (Number.isFinite(untilMs)) return untilMs;
  }
  return wakeupOwnEndMs(wakeup);
}

/**
 * Reports whether a wakeup summary represents an active autonomous continuation
 * at `now`.
 */
export function isContinuationWakeup(
  wakeup: ContinuationWakeupCandidate,
  now = Date.now(),
): boolean {
  const endMs = continuationWakeupEndMs(wakeup);
  return endMs !== null && endMs > now;
}

const EMPTY_WAITING_MAP: ReadonlyMap<string, IssueWaitingSummaryRow> =
  new Map();

/**
 * Indexes active continuation waiting rows by `issue_id`, dropping any row
 * whose aggregate wait horizon has already passed at `now`.
 */
export function buildActiveWaitingMap(
  rows: readonly IssueWaitingSummaryRow[] | null | undefined,
  now = Date.now(),
): ReadonlyMap<string, IssueWaitingSummaryRow> {
  if (!rows || rows.length === 0) return EMPTY_WAITING_MAP;
  let map: Map<string, IssueWaitingSummaryRow> | null = null;
  for (const row of rows) {
    if (!row.issue_id || !isContinuationWakeup(row, now)) continue;
    if (!map) map = new Map();
    if (!map.has(row.issue_id)) {
      map.set(row.issue_id, row);
    }
  }
  return map ?? EMPTY_WAITING_MAP;
}

/**
 * Computes the single earliest finite wait boundary across all active rows
 * (so the UI runs ONE timer rather than per-row timers), plus a stable key of
 * rows whose displayed rule already passed while aggregate `waiting_until`
 * stays live (triggering one summary refetch).
 */
export function computeWaitingTimerState(
  waitingByIssueId: ReadonlyMap<string, IssueWaitingSummaryRow>,
  now: number,
): { nextBoundaryMs: number | null; expiredDisplayKey: string | null } {
  let earliest: number | null = null;
  const expiredIds: string[] = [];
  for (const row of waitingByIssueId.values()) {
    const own = wakeupOwnEndMs(row);
    const overall = continuationWakeupEndMs(row);
    if (own !== null && Number.isFinite(own)) {
      if (own > now) {
        earliest = earliest === null ? own : Math.min(earliest, own);
      } else {
        expiredIds.push(row.id);
      }
    }
    if (overall !== null && Number.isFinite(overall) && overall > now) {
      earliest = earliest === null ? overall : Math.min(earliest, overall);
    }
  }
  return {
    nextBoundaryMs: earliest,
    expiredDisplayKey:
      expiredIds.length > 0 ? expiredIds.sort().join(",") : null,
  };
}

/**
 * Formats what a Waiting row is waiting on, aligning with web's
 * `WaitingInboxList` `useWaitReason` using Hermes-safe date formatting.
 */
export function formatWaitingReason(
  wait: IssueWaitingSummaryRow,
  deps: WakeupTextDeps,
  now = new Date(),
): string {
  if (wait.waiting_source === "blockers_done") {
    return deps.t("wakeups.wait.blockersDone");
  }
  if (wait.condition) {
    return wakeupWaitingText(deps, wait);
  }
  if (wait.waiting_source === "child_done") {
    return deps.t("wakeups.wait.childrenAll");
  }
  if (wait.kind === "at" && wait.next_fire_at) {
    const date = new Date(wait.next_fire_at);
    const formatted = Number.isNaN(date.getTime())
      ? wait.next_fire_at
      : formatSnoozeTime(
          date,
          now,
          deps.locale,
          deps.t("inbox.snooze.tomorrow"),
        );
    return deps.t("inbox.waiting.resumesAt", { time: formatted });
  }
  return wakeupWaitingText(deps, wait);
}
