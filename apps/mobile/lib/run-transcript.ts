/**
 * Pure execution-transcript domain helpers (aligns with v0.17.4-myswy.1
 * `apps/mobile/lib/run-transcript.ts`).
 *
 * Kept free of React Native and i18n runtime imports so every transformation
 * (fragment coalescing, post-coalesce secret redaction, `call_id` pairing,
 * cancellable status check, diagnostics extraction, output clipping) is tested
 * directly in the Node vitest lane.
 */
import type { AgentTask, TaskMessagePayload } from "@multica/core/types";
import { redactSecrets } from "@multica/core/task-transcript";
import { runOutcomeLabel } from "./task-outcome";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RUN_TRANSCRIPT_PATHNAME =
  "/[workspace]/issue/[id]/run/[taskId]" as const;

export const TRANSCRIPT_DISPLAY_CLIP_CHARS = 8_000;

export function runTranscriptRoute(
  workspace: string,
  issueId: string,
  taskId: string,
) {
  return {
    pathname: RUN_TRANSCRIPT_PATHNAME,
    params: { workspace, id: issueId, taskId },
  } as const;
}

export function isRunTranscriptTaskId(taskId: unknown): taskId is string {
  return typeof taskId === "string" && UUID_PATTERN.test(taskId);
}

/**
 * Every non-terminal run status that the cancel endpoint accepts. Includes
 * `deferred` (retry parked on backoff) and `waiting_local_directory`.
 */
export function isCancellableRunStatus(status: AgentTask["status"]): boolean {
  return (
    status === "queued" ||
    status === "deferred" ||
    status === "dispatched" ||
    status === "waiting_local_directory" ||
    status === "running"
  );
}

/**
 * Sort messages by `seq`, coalesce adjacent `text` and `thinking` fragments
 * emitted across daemon flushes, and redact secrets AFTER coalescing so a
 * credential split across two flushes cannot leak.
 */
export function buildRunTranscript(
  messages: readonly TaskMessagePayload[],
): TaskMessagePayload[] {
  const items: TaskMessagePayload[] = [];
  for (const message of [...messages].sort((a, b) => a.seq - b.seq)) {
    const previous = items[items.length - 1];
    if (
      previous &&
      (message.type === "text" || message.type === "thinking") &&
      previous.type === message.type
    ) {
      previous.content = `${previous.content ?? ""}${message.content ?? ""}`;
      previous.created_at = message.created_at ?? previous.created_at;
    } else {
      items.push({ ...message });
    }
  }
  return items.map((item) => ({
    ...item,
    content: item.content ? redactSecrets(item.content) : item.content,
    output: item.output ? redactSecrets(item.output) : item.output,
  }));
}

export type RunTranscriptEntry =
  | {
      kind: "message";
      task_id: string;
      seq: number;
      message: TaskMessagePayload;
    }
  | {
      kind: "tool";
      task_id: string;
      seq: number;
      call?: TaskMessagePayload;
      result?: TaskMessagePayload;
    };

/**
 * Pair `tool_use` and `tool_result` strictly by opaque `(task_id, call_id)`.
 * Missing IDs stay unpaired rather than guessing which parallel call won.
 */
export function buildRunTranscriptEntries(
  messages: readonly TaskMessagePayload[],
): RunTranscriptEntry[] {
  const entries: RunTranscriptEntry[] = [];
  const pending = new Map<
    string,
    Extract<RunTranscriptEntry, { kind: "tool" }>
  >();

  for (const message of buildRunTranscript(messages)) {
    const key = message.call_id ? `${message.task_id}:${message.call_id}` : null;
    if (message.type === "tool_use") {
      const entry: Extract<RunTranscriptEntry, { kind: "tool" }> = {
        kind: "tool",
        task_id: message.task_id,
        seq: message.seq,
        call: message,
      };
      entries.push(entry);
      if (key) pending.set(key, entry);
    } else if (message.type === "tool_result") {
      const call = key ? pending.get(key) : undefined;
      if (call && key) {
        call.result = message;
        pending.delete(key);
      } else {
        entries.push({
          kind: "tool",
          task_id: message.task_id,
          seq: message.seq,
          result: message,
        });
      }
    } else {
      entries.push({
        kind: "message",
        task_id: message.task_id,
        seq: message.seq,
        message,
      });
    }
  }
  return entries;
}

export function runToolContext(
  call: TaskMessagePayload | undefined,
): string | undefined {
  const input = call?.input;
  const context = [
    input?.command,
    input?.file_path,
    input?.path,
    input?.pattern,
    input?.query,
  ].find((value): value is string => typeof value === "string" && value.length > 0);
  return context ? redactSecrets(context) : undefined;
}

export interface RunDiagnostics {
  /** Localized failure/cancel reason label, if any. */
  reasonLabel: string | null;
  /** Redacted raw error detail, if any. */
  error: string | null;
}

export function getRunDiagnostics(
  task: Pick<
    AgentTask,
    "status" | "failure_reason" | "error" | "cancelled_by"
  >,
  t?: (id: string, vars?: Record<string, string>) => string,
): RunDiagnostics | null {
  const reasonLabel =
    t && (task.status === "failed" || task.status === "cancelled")
      ? runOutcomeLabel(task, t)
      : task.status === "failed" && task.failure_reason
        ? task.failure_reason
        : null;
  const error = task.error?.trim() ? redactSecrets(task.error.trim()) : null;
  return reasonLabel || error ? { reasonLabel, error } : null;
}

export function clipTranscriptOutput(
  output: string | undefined,
  expanded: boolean,
  limit = TRANSCRIPT_DISPLAY_CLIP_CHARS,
): { text: string; clipped: boolean } {
  const value = output ?? "";
  if (value.length <= limit) {
    return { text: value, clipped: false };
  }
  return {
    text: expanded ? value : `${value.slice(0, limit)}...`,
    clipped: true,
  };
}

export interface CancelButtonViewState {
  disabled: boolean;
  labelKey:
    | "runs.cancelWaitingConnection"
    | "runs.cancelling"
    | "runs.cancel";
  showError: boolean;
}

/** Pure state derivation for `RunCancelButton` (shared with Node unit tests). */
export function deriveCancelButtonState(input: {
  isPending: boolean;
  isSuccess: boolean;
  isPaused: boolean;
  isError: boolean;
}): CancelButtonViewState {
  const disabled = input.isPending || input.isSuccess;
  const labelKey = input.isPaused
    ? "runs.cancelWaitingConnection"
    : disabled
      ? "runs.cancelling"
      : "runs.cancel";
  return {
    disabled,
    labelKey,
    showError: input.isError,
  };
}
