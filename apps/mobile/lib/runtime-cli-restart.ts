/**
 * Pure logic for local CLI daemon remote restart (iteration 333).
 *
 * Mirrors web `packages/views/runtimes/components/cli-restart-section.tsx` and
 * `restart-guide.tsx` in a zero-RN module so the Node vitest lane verifies
 * eligibility, timeout, polling cadence, state derivation, and shell-safe
 * profile validation.
 */
import type {
  AgentRuntime,
  RuntimeRestart,
  RuntimeRestartOperation,
} from "@multica/core/types";

export const CLI_RESTART_TIMEOUT_MS = 60_000;
export const CLI_RESTART_ACTIVE_POLL_MS = 2_000;
export const CLI_RESTART_IDLE_POLL_MS = 20_000;

export const CLI_RESTART_PROFILE_RE = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/;

export interface RestartMachineCandidate {
  mode: "local" | "cloud";
  launchedBy?: string | null;
  runtimes: readonly AgentRuntime[];
}

/**
 * Picks the runtime command channel allowed to remotely restart a local CLI
 * daemon. Only the runtime's own owner on a local, non-Qoder, CLI-launched
 * daemon may trigger remote restart (matching web `cliRestartRuntime`).
 */
export function cliRestartRuntime(
  machine: RestartMachineCandidate | null | undefined,
  userId?: string | null,
): AgentRuntime | null {
  if (
    !machine ||
    !userId ||
    machine.mode !== "local" ||
    (machine.launchedBy && machine.launchedBy !== "cli")
  ) {
    return null;
  }
  const owned = machine.runtimes.filter(
    (rt) =>
      rt.owner_id === userId &&
      rt.runtime_mode === "local" &&
      rt.provider !== "qoder_cloud" &&
      !rt.daemon_id?.startsWith("qoder-managed-") &&
      (!rt.metadata?.launched_by || rt.metadata.launched_by === "cli"),
  );
  return owned.find((rt) => rt.status === "online") ?? owned[0] ?? null;
}

export function isRestartTimedOut(
  op: RuntimeRestartOperation | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!op || op.status !== "restarting") return false;
  const updated = Date.parse(op.updated_at);
  if (Number.isNaN(updated)) return false;
  return nowMs - updated >= CLI_RESTART_TIMEOUT_MS;
}

export function isRestartCompletedWithResult(
  op: RuntimeRestartOperation | null | undefined,
): boolean {
  return Boolean(
    op &&
      op.status === "completed" &&
      op.successor &&
      op.successor.id !== op.source.id &&
      op.registration,
  );
}

export function hasRestartCompletionWarning(
  op: RuntimeRestartOperation | null | undefined,
): boolean {
  if (!isRestartCompletedWithResult(op) || !op?.registration) return false;
  const reg = op.registration;
  return (
    reg.incomplete || reg.failed.length > 0 || reg.fallback.length > 0
  );
}

/**
 * Polling interval for `GET /api/runtimes/:id/restart`:
 * - 2s while `queued` or non-timed-out `restarting`
 * - `false` on error, `unconfirmed`, or timed-out `restarting`
 * - 20s idle poll otherwise
 */
export function restartPollIntervalMs(
  data: RuntimeRestart | undefined,
  hasError: boolean,
  nowMs: number = Date.now(),
): number | false {
  const op = data?.operation;
  if (
    op?.status === "queued" ||
    (op?.status === "restarting" && !isRestartTimedOut(op, nowMs))
  ) {
    return CLI_RESTART_ACTIVE_POLL_MS;
  }
  if (hasError || op?.status === "unconfirmed" || isRestartTimedOut(op, nowMs)) {
    return false;
  }
  return CLI_RESTART_IDLE_POLL_MS;
}

export type CliRestartDisplayState =
  | "uncertain"
  | "conflict"
  | "waiting"
  | "restarting"
  | "completed"
  | "completed_warning"
  | "preflight_failed"
  | "unavailable"
  | "expired"
  | "cancelled"
  | "ambiguous"
  | "ready"
  | "guide_only";

export function deriveCliRestartDisplayState(input: {
  online: boolean;
  data: RuntimeRestart | null | undefined;
  queryError: boolean;
  actionErrorStatus?: number | null;
  actionErrored?: boolean;
  actionSucceededWithoutData?: boolean;
  nowMs?: number;
}): CliRestartDisplayState {
  const {
    online,
    data,
    queryError,
    actionErrorStatus,
    actionErrored = false,
    actionSucceededWithoutData = false,
    nowMs = Date.now(),
  } = input;

  const op = data?.operation ?? null;
  const waiting = op?.status === "queued";
  const restarting = op?.status === "restarting";
  const completed = isRestartCompletedWithResult(op);
  const uncertain =
    actionErrored ||
    actionSucceededWithoutData ||
    (!!op &&
      (isRestartTimedOut(op, nowMs) ||
        (op.status === "completed" && !completed) ||
        (queryError && (waiting || restarting))));

  if (uncertain || op?.status === "unconfirmed") {
    return actionErrorStatus === 409 ? "conflict" : "uncertain";
  }
  if (waiting) return "waiting";
  if (restarting) return "restarting";
  if (op && completed) {
    return hasRestartCompletionWarning(op) ? "completed_warning" : "completed";
  }
  if (op?.status === "preflight_failed") return "preflight_failed";
  if (op?.status === "unavailable") return "unavailable";
  if (op?.status === "expired") return "expired";
  if (op?.status === "cancelled") return "cancelled";
  if (data?.ambiguous) return "ambiguous";
  if (!queryError && !data?.ambiguous && online && data?.instance) {
    return "ready";
  }
  return "guide_only";
}

export function isValidRestartProfileName(profile: string): boolean {
  return CLI_RESTART_PROFILE_RE.test(profile);
}

/**
 * Builds shell-safe manual restart commands for the terminal guide.
 * Returns null if `kind === "named"` with an invalid profile name so
 * arbitrary input can never be interpolated into shell commands.
 */
export function buildManualRestartCommands(
  kind: "default" | "named",
  profileName: string,
): { statusCmd: string; restartCmd: string; profileLabel: string } | null {
  if (kind === "named") {
    if (!isValidRestartProfileName(profileName)) return null;
    const args = ` --profile ${profileName}`;
    return {
      statusCmd: `multica daemon status${args} --output json`,
      restartCmd: `multica daemon restart${args}`,
      profileLabel: profileName,
    };
  }
  return {
    statusCmd: "multica daemon status --output json",
    restartCmd: "multica daemon restart",
    profileLabel: '""',
  };
}
