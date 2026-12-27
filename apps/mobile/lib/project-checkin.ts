/**
 * Pure domain helpers for proactive Project Check-ins: schedule intervals,
 * quiet-hours inheritance, error-code mapping, instruction normalization, and
 * timezone clock formatting. Mirrors web's `project-checkin-control.tsx`,
 * `project-checkin-instructions.tsx`, and `automation-settings.ts`.
 */
import type {
  CheckinQuietHours,
  Project,
  ProjectCheckinStatus,
} from "@multica/core/types";
import { apiErrorCode } from "@/data/api";

export const CHECKIN_INTERVALS = [1800, 3600, 14400, 86400] as const;
export type CheckinIntervalSeconds = (typeof CHECKIN_INTERVALS)[number];

export const CHECKIN_DAILY = 86400 as const;
export const CHECKIN_DEFAULT_INTERVAL: CheckinIntervalSeconds = 14400;
export const CHECKIN_DEFAULT_DAILY_TIME = "10:00";
export const CHECKIN_DEFAULT_QUIET_START = "22:00";
export const CHECKIN_DEFAULT_QUIET_END = "08:00";
export const CHECKIN_INSTRUCTIONS_MAX = 4000;
export const AUTOMATION_QUIET_HOURS_KEY = "automation_quiet_hours";

const CLOCK_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidClockHHMM(value: string): boolean {
  return CLOCK_HHMM_RE.test(value);
}

export function isValidQuietHours(value: unknown): value is CheckinQuietHours {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CheckinQuietHours>;
  return (
    typeof candidate.enabled === "boolean" &&
    typeof candidate.start === "string" &&
    typeof candidate.end === "string" &&
    typeof candidate.timezone === "string" &&
    isValidClockHHMM(candidate.start) &&
    isValidClockHHMM(candidate.end) &&
    candidate.start !== candidate.end &&
    candidate.timezone.trim().length > 0
  );
}

/** Extract workspace-level default quiet hours from `workspace.settings`. */
export function parseWorkspaceQuietHours(
  settings: Record<string, unknown> | null | undefined,
): CheckinQuietHours | null {
  const raw = settings?.[AUTOMATION_QUIET_HOURS_KEY];
  return isValidQuietHours(raw) ? raw : null;
}

/**
 * Resolve a project's effective quiet hours against the workspace default.
 * An explicit non-null override (including `enabled: false`) takes precedence
 * so a project can opt out to 24/7 operation.
 */
export function resolveEffectiveQuietHours(
  override: CheckinQuietHours | null | undefined,
  workspaceDefault: CheckinQuietHours | null | undefined,
): { hours: CheckinQuietHours | null; inherited: boolean } {
  if (override && isValidQuietHours(override)) {
    return { hours: override, inherited: false };
  }
  if (
    workspaceDefault &&
    workspaceDefault.enabled &&
    isValidQuietHours(workspaceDefault)
  ) {
    return { hours: workspaceDefault, inherited: true };
  }
  return { hours: null, inherited: false };
}

export function checkinIntervalOf(
  project: Pick<Project, "checkin_interval_seconds">,
): CheckinIntervalSeconds {
  const match = CHECKIN_INTERVALS.find(
    (seconds) => seconds === project.checkin_interval_seconds,
  );
  return match ?? CHECKIN_DEFAULT_INTERVAL;
}

export function checkinIntervalLabelKey(seconds: CheckinIntervalSeconds): string {
  switch (seconds) {
    case 1800:
      return "project.checkin.interval1800";
    case 3600:
      return "project.checkin.interval3600";
    case 14400:
      return "project.checkin.interval14400";
    case 86400:
      return "project.checkin.interval86400";
  }
}

/** Archived, completed, or cancelled projects disable check-in controls and polling. */
export function isProjectCheckinClosed(
  project: Pick<Project, "archived_at" | "status">,
): boolean {
  return (
    Boolean(project.archived_at) ||
    project.status === "completed" ||
    project.status === "cancelled"
  );
}

export type CheckinErrorTone = "muted" | "warning" | "destructive";

/** Map structured server error codes from `POST /api/projects/{id}/checkin/run` to i18n keys. */
export function checkinErrorCodeToKey(error: unknown): string {
  switch (apiErrorCode(error)) {
    case "chat_busy":
      return "project.checkin.errorBusy";
    case "lead_offline":
      return "project.checkin.errorOffline";
    case "checkin_unavailable":
      return "project.checkin.errorUnavailable";
    case "checkin_forbidden":
      return "project.checkin.errorNoPermission";
    default:
      return "project.checkin.errorFailed";
  }
}

export function checkinErrorTone(error: unknown): CheckinErrorTone {
  const code = apiErrorCode(error);
  if (code === "lead_offline") return "warning";
  if (code === "chat_busy") return "muted";
  return "destructive";
}

export type CheckinInstructionsSnapshot = Pick<
  ProjectCheckinStatus,
  "instructions" | "default_instructions"
>;

/**
 * Normalize check-in instruction draft for persistence:
 * returns `""` (sent as `null` to restore default) when blank or identical to
 * the server's `default_instructions`, otherwise returns the trimmed text
 * capped at `CHECKIN_INSTRUCTIONS_MAX`.
 */
export function normalizeCheckinInstructions(
  text: string,
  defaultInstructions: string | undefined,
): string {
  const trimmed = text.trim().slice(0, CHECKIN_INSTRUCTIONS_MAX);
  const defaultTrimmed = (defaultInstructions ?? "").trim();
  return trimmed === defaultTrimmed ? "" : trimmed;
}

export function isCheckinInstructionsUnsaved(
  draft: string | undefined,
  saved: CheckinInstructionsSnapshot,
): draft is string {
  if (draft === undefined) return false;
  return (
    normalizeCheckinInstructions(draft, saved.default_instructions) !==
    (saved.instructions ?? "").trim()
  );
}

/** Extract `HH:MM` (24-hour) of an ISO timestamp in an IANA timezone; "" when invalid. */
export function clockInTimeZone(iso: string | null | undefined, timeZone: string): string {
  if (!iso || !timeZone) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(ms));
    const hour = parts.find((p) => p.type === "hour")?.value;
    const minute = parts.find((p) => p.type === "minute")?.value;
    if (!hour || !minute) return "";
    const normalizedHour = hour === "24" ? "00" : hour;
    const result = `${normalizedHour}:${minute}`;
    return isValidClockHHMM(result) ? result : "";
  } catch {
    return "";
  }
}

/** Compact wall-clock label for a check-in timestamp (today → HH:MM; other day → MM/DD HH:MM). */
export function formatCheckinClock(
  iso: string | null | undefined,
  locale: string,
  timeZone?: string,
  nowMs: number = Date.now(),
): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const target = new Date(ms);
  const now = new Date(nowMs);
  try {
    const dayFormatter = new Intl.DateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const sameDay = dayFormatter.format(target) === dayFormatter.format(now);
    const formatter = new Intl.DateTimeFormat(
      locale,
      sameDay
        ? {
            ...(timeZone ? { timeZone } : {}),
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }
        : {
            ...(timeZone ? { timeZone } : {}),
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          },
    );
    return formatter.format(target);
  } catch {
    return "";
  }
}

export function formatQuietHoursWindow(hours: CheckinQuietHours): string {
  return `${hours.start} – ${hours.end}`;
}
