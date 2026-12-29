/**
 * Pure Chat Wakeup timing, countdown, running-out, report-state, and
 * reschedule-diff helpers.
 *
 * Mirrors web's `packages/views/chat/components/chat-wakeup-timing.ts` and
 * `chat-wakeups.tsx` pure selectors with zero React Native dependencies so
 * the Node vitest lane exercises every branch directly.
 */
import type {
  ChatMessage,
  ChatWakeup,
  ChatWakeupTiming,
} from "@multica/core/types";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

// Server-enforced limits for chat wakeups (`server/internal/service/chat_wakeup.go`).
export const WAKEUP_MAX_CHECKS = 100;
export const WAKEUP_MAX_WAIT_MS = 7 * DAY_MS;
export const WAKEUP_MAX_REMINDER_MS = 30 * DAY_MS;

export const INTERVAL_PRESETS_S = [600, 900, 1800, 3600] as const;
export const DEADLINE_PRESETS_MS = [4 * HOUR_MS, DAY_MS, 3 * DAY_MS] as const;

/** A deadline or reminder choice: keep as-is, or a specific epoch-ms timestamp. */
export type TimingChoice = { kind: "keep" } | { kind: "at"; at: number };

export const KEEP: TimingChoice = { kind: "keep" };

/** A one-click preset: a relative offset (`inMs`) or a wall-clock target (`at`). */
export interface TimingPreset {
  at: number;
  inMs?: number;
}

export function deadlinePresets(now: number): TimingPreset[] {
  return DEADLINE_PRESETS_MS.map((inMs) => ({ at: now + inMs, inMs }));
}

/**
 * One-click reminder times: +1h, +3h, today 18:00 while >3h away, and
 * tomorrow 09:00.
 */
export function reminderPresets(now: number): TimingPreset[] {
  const today = new Date(now);
  const evening = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
    18,
  ).getTime();
  const morning = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 1,
    9,
  ).getTime();
  const presets: TimingPreset[] = [
    { at: now + HOUR_MS, inMs: HOUR_MS },
    { at: now + 3 * HOUR_MS, inMs: 3 * HOUR_MS },
  ];
  if (evening - now > 3 * HOUR_MS) presets.push({ at: evening });
  presets.push({ at: morning });
  return presets;
}

export interface CheckTiming {
  intervalSeconds: number;
  deadline: number;
  /** True when the deadline was pulled earlier to fit within WAKEUP_MAX_CHECKS. */
  limited: boolean;
}

/**
 * Compute effective check schedule under the server's max-check ceiling.
 */
export function checkTiming(
  wakeup: Pick<ChatWakeup, "interval_seconds" | "expires_at">,
  interval: number | null,
  deadline: TimingChoice,
  now: number,
): CheckTiming {
  const intervalSeconds =
    interval ?? wakeup.interval_seconds ?? INTERVAL_PRESETS_S[0];
  const chosen =
    deadline.kind === "at" ? deadline.at : Date.parse(wakeup.expires_at);
  const limit = now + WAKEUP_MAX_CHECKS * intervalSeconds * 1000;
  return chosen > limit
    ? { intervalSeconds, deadline: limit, limited: true }
    : { intervalSeconds, deadline: chosen, limited: false };
}

/**
 * Compute the minimal PATCH body for `PATCH /api/chat/sessions/:id/wakeups/:wakeupId`,
 * or `null` when nothing actually changed.
 */
export function timingChange(
  wakeup: Pick<ChatWakeup, "kind" | "interval_seconds" | "expires_at">,
  choice: {
    interval: number | null;
    deadline: TimingChoice;
    reminder: TimingChoice;
  },
  now: number,
): ChatWakeupTiming | null {
  switch (wakeup.kind) {
    case "at":
      return choice.reminder.kind === "at"
        ? { at: new Date(choice.reminder.at).toISOString() }
        : null;
    case "condition":
      return choice.deadline.kind === "at"
        ? { expires_at: new Date(choice.deadline.at).toISOString() }
        : null;
    case "check": {
      const interval =
        choice.interval !== null && choice.interval !== wakeup.interval_seconds
          ? choice.interval
          : null;
      const plan = checkTiming(wakeup, interval, choice.deadline, now);
      const change: ChatWakeupTiming = {};
      if (interval !== null) change.interval_seconds = interval;
      if (choice.deadline.kind === "at" || plan.limited) {
        change.expires_at = new Date(plan.deadline).toISOString();
      }
      return Object.keys(change).length > 0 ? change : null;
    }
  }
}

/** Validate a custom timestamp is strictly within `(now, now + maxMs]`. */
export function clampPickedWakeupTime(
  at: number,
  now: number,
  maxMs: number,
): number | null {
  if (!Number.isFinite(at)) return null;
  return at > now && at <= now + maxMs ? at : null;
}

/** Under 30 minutes left, or within the last 20% of its window, a wait is running out. */
export function isWakeupRunningOut(
  w: Pick<ChatWakeup, "status" | "kind" | "expires_at" | "created_at">,
  now: number,
): boolean {
  if (w.status !== "active" || w.kind === "at") return false;
  const expires = Date.parse(w.expires_at);
  const created = Date.parse(w.created_at);
  if (Number.isNaN(expires)) return false;
  const left = expires - now;
  if (left < 30 * MINUTE_MS) return true;
  const total = expires - created;
  return total > 0 && left / total < 0.2;
}

export type WakeupReportState = "waiting" | "running" | "failed";

/**
 * Derive the report-turn state for a wakeup that already fired/expired.
 * Returns `null` once reported, or when the wakeup has not triggered yet.
 */
export function wakeupReportState(
  w: Pick<ChatWakeup, "status" | "last_task_id" | "last_task_status">,
): WakeupReportState | null {
  if ((w.status !== "fired" && w.status !== "expired") || !w.last_task_id) {
    return null;
  }
  switch (w.last_task_status) {
    case undefined:
    case "":
    case "completed":
      return null;
    case "running":
      return "running";
    case "failed":
    case "cancelled":
      return "failed";
    default:
      return "waiting";
  }
}

export function activeWakeupsByDeadline(
  wakeups: readonly ChatWakeup[],
): ChatWakeup[] {
  return wakeups
    .filter((w) => w.status === "active")
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at));
}

/** Everything still owed: failed reports first, then active/reporting by deadline. */
export function openWakeups(wakeups: readonly ChatWakeup[]): ChatWakeup[] {
  const failed = (w: ChatWakeup) => Number(wakeupReportState(w) === "failed");
  return wakeups
    .filter((w) => w.status === "active" || wakeupReportState(w) !== null)
    .sort(
      (a, b) =>
        failed(b) - failed(a) ||
        Date.parse(a.expires_at) - Date.parse(b.expires_at),
    );
}

/** True only when at least one active wakeup needs a 30s coarse countdown clock. */
export function hasActiveWakeups(wakeups: readonly ChatWakeup[]): boolean {
  return wakeups.some((w) => w.status === "active");
}

/** Format a target ISO time relative to `now` (e.g. "in 2 hours", "2 小时后"). */
export function formatWakeupRelativeTime(
  locale: string,
  targetIso: string | null | undefined,
  now: number,
): string {
  const target = targetIso ? Date.parse(targetIso) : NaN;
  if (Number.isNaN(target)) return "";
  const diff = target - now;
  const abs = Math.abs(diff);
  const isZh = locale.toLowerCase().startsWith("zh");

  try {
    if (typeof Intl !== "undefined" && typeof Intl.RelativeTimeFormat === "function") {
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
      if (abs < 60 * MINUTE_MS) {
        return rtf.format(Math.round(diff / MINUTE_MS), "minute");
      }
      if (abs < 48 * HOUR_MS) {
        return rtf.format(Math.round(diff / HOUR_MS), "hour");
      }
      return rtf.format(Math.round(diff / DAY_MS), "day");
    }
  } catch {
    // Fall through to deterministic formatting below on minimal Intl builds.
  }

  if (abs < 60 * MINUTE_MS) {
    const mins = Math.max(0, Math.round(abs / MINUTE_MS));
    if (mins === 0) return isZh ? "现在" : "now";
    return diff >= 0
      ? isZh
        ? `${mins} 分钟后`
        : `in ${mins}m`
      : isZh
        ? `${mins} 分钟前`
        : `${mins}m ago`;
  }
  if (abs < 48 * HOUR_MS) {
    const hours = Math.round(abs / HOUR_MS);
    return diff >= 0
      ? isZh
        ? `${hours} 小时后`
        : `in ${hours}h`
      : isZh
        ? `${hours} 小时前`
        : `${hours}h ago`;
  }
  const days = Math.round(abs / DAY_MS);
  return diff >= 0
    ? isZh
      ? `${days} 天后`
      : `in ${days}d`
    : isZh
      ? `${days} 天前`
      : `${days}d ago`;
}

/** Format deadline clock as HH:mm (same day) or "M/D HH:mm" (other days). */
export function formatWakeupDeadlineClock(
  iso: string | null | undefined,
  nowMs: number,
  locale?: string,
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date(nowMs);
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const clock = `${hh}:${mm}`;
  if (sameDay) return clock;
  const isZh = (locale ?? "").toLowerCase().startsWith("zh");
  const month = d.getMonth() + 1;
  const day = d.getDate();
  return isZh ? `${month}月${day}日 ${clock}` : `${month}/${day} ${clock}`;
}

/** Human label for a check interval in seconds (e.g. "10 minutes" / "10 分钟"). */
export function formatWakeupInterval(seconds: number, locale: string): string {
  const isZh = locale.toLowerCase().startsWith("zh");
  if (seconds % 3600 === 0) {
    const h = seconds / 3600;
    return isZh ? `${h} 小时` : h === 1 ? "1 hour" : `${h} hours`;
  }
  const m = Math.max(1, Math.round(seconds / 60));
  return isZh ? `${m} 分钟` : m === 1 ? "1 minute" : `${m} minutes`;
}

/** Format relative duration preset (e.g. "in 4 hours" / "4 小时后"). */
export function formatWakeupPresetLabel(
  preset: TimingPreset,
  nowMs: number,
  locale: string,
): string {
  if (preset.inMs) {
    const isZh = locale.toLowerCase().startsWith("zh");
    if (preset.inMs % DAY_MS === 0) {
      const d = preset.inMs / DAY_MS;
      return isZh ? `${d} 天后` : d === 1 ? "in 1 day" : `in ${d} days`;
    }
    const h = Math.round(preset.inMs / HOUR_MS);
    return isZh ? `${h} 小时后` : h === 1 ? "in 1 hour" : `in ${h} hours`;
  }
  return formatWakeupDeadlineClock(new Date(preset.at).toISOString(), nowMs, locale);
}

/** Known wakeup failure end reasons mapped to `chat.wakeup.failure.<key>`. */
export type ChatWakeupFailureReasonKey =
  | "permission_revoked"
  | "access_lost"
  | "dispatch_failed";

export function resolveWakeupFailureReasonKey(
  w: Pick<ChatWakeup, "status" | "end_reason">,
): ChatWakeupFailureReasonKey | null {
  if (w.status !== "failed") return null;
  if (
    w.end_reason === "permission_revoked" ||
    w.end_reason === "access_lost" ||
    w.end_reason === "dispatch_failed"
  ) {
    return w.end_reason;
  }
  return null;
}

export type ChatWakeupDividerReason =
  | "manual"
  | "condition"
  | "at"
  | "check"
  | "expired"
  | "generic";

/** Determine the divider label reason for a `message_kind === "wakeup"` message. */
export function resolveWakeupDividerReason(
  message: Pick<ChatMessage, "task_id" | "message_kind">,
  wakeup: ChatWakeup | undefined,
): ChatWakeupDividerReason {
  if (!wakeup) return "generic";
  const isLastTurn = Boolean(message.task_id) && wakeup.last_task_id === message.task_id;
  if (isLastTurn && wakeup.end_reason === "manual") return "manual";
  if (isLastTurn && wakeup.status === "expired") return "expired";
  return wakeup.kind;
}

/**
 * Re-insert `message_kind === "wakeup"` messages in chronological position
 * alongside the filtered visible list so `ChatMessageList` renders lightweight
 * wakeup dividers without exposing `project_checkin` / `project_kickoff` or
 * mutating `filterVisibleChatMessages`.
 */
export function includeWakeupDividerMessages<
  T extends Pick<ChatMessage, "id" | "message_kind">,
>(allMessages: readonly T[], filteredVisible: readonly T[]): T[] {
  const hasWakeup = allMessages.some((m) => m.message_kind === "wakeup");
  if (!hasWakeup) return filteredVisible as T[];
  const visibleIds = new Set(filteredVisible.map((m) => m.id));
  return allMessages.filter(
    (m) => visibleIds.has(m.id) || m.message_kind === "wakeup",
  );
}
