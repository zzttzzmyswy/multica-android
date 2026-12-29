/**
 * Three-tier Chat turn failure taxonomy & recovery metadata (MUL-11898).
 *
 * Mirrors web's `packages/views/chat/lib/chat-failure.ts` (v0.17.4-myswy.1):
 * - `stopped`: user-initiated stop / cancel — quiet neutral styling, never red.
 * - `action`: config, auth, quota, model, host-env, or context-overflow blockers
 *   with targeted recovery (`agent_settings`, `new_chat`, or `none`) and strict
 *   `allowSecondaryRetry` gating.
 * - `transient`: network cuts, rate limits, timeouts, runner restarts, or
 *   unknown errors whose primary affordance is Retry.
 */
import { resolveFailureReasonKey } from "@multica/core/agents";
import type { ChatMessage } from "@multica/core/types";

export type ChatFailureCategory = "stopped" | "action" | "transient";

export type ChatFailureRecoveryKind =
  | "agent_settings"
  | "new_chat"
  | "retry"
  | "none";

export const CHAT_FAILURE_COPY_KEYS = [
  "agent_error",
  "timeout",
  "codex_semantic_inactivity",
  "runtime_offline",
  "runtime_reconnect_timeout",
  "runtime_access_denied",
  "runtime_access_revoked",
  "runtime_recovery",
  "manual",
  "skill_bundle_unavailable",
  "runtime_cli_timeout",
  "environment_prepare_failed",
  "local_directory_missing",
  "local_directory_error",
  "cleanup_unconfirmed",
  "cleanup_blocked",
  "queued_expired",
  "iteration_limit",
  "api_invalid_request",
  "codex_resume_oversized",
  "provider_network",
  "provider_content_filter",
  "provider_auth_or_access",
  "provider_quota_limit",
  "provider_capacity_or_rate_limit",
  "provider_server_error",
  "process_failure",
  "empty_or_unparseable_output",
  "agent_timeout",
  "context_overflow",
  "missing_config",
  "model_not_found_or_unavailable",
  "runtime_missing_executable",
  "runtime_version_unsupported",
  "fallback",
] as const;

export type ChatFailureCopyKey = (typeof CHAT_FAILURE_COPY_KEYS)[number];

export interface ChatFailureMeta {
  copyKey: ChatFailureCopyKey;
  category: ChatFailureCategory;
  recovery: ChatFailureRecoveryKind;
  allowSecondaryRetry: boolean;
}

const REASON_TO_COPY_KEY: Record<string, ChatFailureCopyKey> = {
  // Coarse & platform-side reasons.
  agent_error: "agent_error",
  timeout: "timeout",
  codex_semantic_inactivity: "codex_semantic_inactivity",
  runtime_offline: "runtime_offline",
  runtime_reconnect_timeout: "runtime_reconnect_timeout",
  runtime_access_denied: "runtime_access_denied",
  runtime_access_revoked: "runtime_access_revoked",
  runtime_recovery: "runtime_recovery",
  manual: "manual",
  cancelled: "manual",
  user_cancelled: "manual",
  skill_bundle_unavailable: "skill_bundle_unavailable",
  runtime_cli_timeout: "runtime_cli_timeout",
  environment_prepare_failed: "environment_prepare_failed",
  local_directory_missing: "local_directory_missing",
  local_directory_error: "local_directory_error",
  cleanup_unconfirmed: "cleanup_unconfirmed",
  cleanup_blocked: "cleanup_blocked",
  queued_expired: "queued_expired",
  iteration_limit: "iteration_limit",
  api_invalid_request: "api_invalid_request",
  codex_resume_oversized: "codex_resume_oversized",

  // Refined agent_error.* taxonomy.
  "agent_error.provider_network": "provider_network",
  "agent_error.provider_content_filter": "provider_content_filter",
  "agent_error.provider_auth_or_access": "provider_auth_or_access",
  "agent_error.provider_quota_limit": "provider_quota_limit",
  "agent_error.provider_capacity_or_rate_limit": "provider_capacity_or_rate_limit",
  "agent_error.provider_server_error": "provider_server_error",
  "agent_error.process_failure": "process_failure",
  "agent_error.empty_or_unparseable_output": "empty_or_unparseable_output",
  "agent_error.agent_timeout": "agent_timeout",
  "agent_error.context_overflow": "context_overflow",
  "agent_error.missing_config": "missing_config",
  "agent_error.model_not_found_or_unavailable": "model_not_found_or_unavailable",
  "agent_error.runtime_missing_executable": "runtime_missing_executable",
  "agent_error.runtime_version_unsupported": "runtime_version_unsupported",
};

const STOPPED_REASONS: ReadonlySet<string> = new Set([
  "manual",
  "cancelled",
  "user_cancelled",
]);

const AGENT_SETTINGS_KEYS: ReadonlySet<ChatFailureCopyKey> = new Set([
  "model_not_found_or_unavailable",
  "provider_auth_or_access",
  "provider_quota_limit",
  "missing_config",
  "runtime_access_denied",
  "runtime_access_revoked",
  "runtime_missing_executable",
  "runtime_version_unsupported",
]);

const NEW_CHAT_KEYS: ReadonlySet<ChatFailureCopyKey> = new Set([
  "context_overflow",
  "codex_resume_oversized",
  "api_invalid_request",
]);

const EXTERNAL_ACTION_KEYS: ReadonlySet<ChatFailureCopyKey> = new Set([
  "provider_content_filter",
  "runtime_cli_timeout",
  "environment_prepare_failed",
  "local_directory_missing",
  "local_directory_error",
  "cleanup_unconfirmed",
  "cleanup_blocked",
]);

const NON_RETRYABLE_EXTERNAL_KEYS: ReadonlySet<ChatFailureCopyKey> = new Set([
  "provider_content_filter",
  "cleanup_unconfirmed",
  "cleanup_blocked",
]);

/** True when `reason` records a user-initiated stop/cancel, never an error. */
export function isStoppedFailureReason(
  reason: string | null | undefined,
): boolean {
  return Boolean(reason && STOPPED_REASONS.has(reason));
}

/**
 * Resolve a raw wire `failure_reason` into its localized copy key, visual
 * severity tier, and primary recovery action.
 *
 * Unknown `agent_error.*` subtypes degrade cleanly to `agent_error`; unknown
 * non-agent reasons fall back to `fallback`.
 */
export function resolveChatFailureMeta(
  reason: string | null | undefined,
): ChatFailureMeta {
  const matchedWireKey = resolveFailureReasonKey(reason, REASON_TO_COPY_KEY);
  const copyKey: ChatFailureCopyKey = matchedWireKey
    ? REASON_TO_COPY_KEY[matchedWireKey]!
    : "fallback";

  if (copyKey === "manual") {
    return {
      copyKey,
      category: "stopped",
      recovery: "retry",
      allowSecondaryRetry: false,
    };
  }

  if (AGENT_SETTINGS_KEYS.has(copyKey)) {
    return {
      copyKey,
      category: "action",
      recovery: "agent_settings",
      allowSecondaryRetry: true,
    };
  }

  if (NEW_CHAT_KEYS.has(copyKey)) {
    return {
      copyKey,
      category: "action",
      recovery: "new_chat",
      allowSecondaryRetry: false,
    };
  }

  if (EXTERNAL_ACTION_KEYS.has(copyKey)) {
    return {
      copyKey,
      category: "action",
      recovery: "none",
      allowSecondaryRetry: !NON_RETRYABLE_EXTERNAL_KEYS.has(copyKey),
    };
  }

  return {
    copyKey,
    category: "transient",
    recovery: "retry",
    allowSecondaryRetry: false,
  };
}

/**
 * Collapse redundant `<cli> stderr: error: <same text>` echoes appended by
 * runner wrappers without dropping distinct diagnostics.
 */
export function formatRawErrorForDisplay(rawError: string): string {
  const trimmed = rawError.trim();
  if (!trimmed) return "";

  const stderrMatch = /;\s+[a-z0-9_-]+\s+stderr:\s*/i.exec(trimmed);
  if (!stderrMatch || stderrMatch.index <= 0) {
    return trimmed;
  }

  const head = trimmed.slice(0, stderrMatch.index).trim();
  const tail = trimmed.slice(stderrMatch.index + stderrMatch[0].length).trim();
  if (!head || !tail) return trimmed;

  const normalize = (value: string) =>
    value
      .replace(/^error:\s*/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const normHead = normalize(head);
  const normTail = normalize(tail);
  if (normHead === normTail || normHead.includes(normTail)) {
    return head;
  }
  if (normTail.includes(normHead)) {
    return tail.replace(/^error:\s*/i, "");
  }
  return trimmed;
}

export type FailureRetryTarget =
  | {
      kind: "user";
      content: string;
      attachmentIds: string[];
      quotedMessageId?: string;
    }
  | { kind: "wakeup"; wakeupId: string };

/**
 * Find the input turn (user prompt or wakeup) that produced `failedMessage`
 * so Retry can re-send the exact original input (or retry the wakeup report).
 */
export function findRetryTargetForFailure(
  allMessages: readonly ChatMessage[],
  failedMessage: ChatMessage,
): FailureRetryTarget | null {
  const inputTaskId = failedMessage.input_task_id ?? failedMessage.task_id;
  if (inputTaskId) {
    const matched = allMessages.find(
      (m) => m.id !== failedMessage.id && m.role === "user" && m.task_id === inputTaskId,
    );
    if (matched) {
      if (matched.message_kind === "wakeup" && matched.wakeup_id) {
        return { kind: "wakeup", wakeupId: matched.wakeup_id };
      }
      const content = matched.content.trim();
      const attachmentIds = (matched.attachments ?? [])
        .map((a) => a.id)
        .filter(Boolean);
      if (content || attachmentIds.length > 0) {
        return {
          kind: "user",
          content: matched.content,
          attachmentIds,
          quotedMessageId: matched.quoted_message?.id,
        };
      }
      return null;
    }
  }

  // Fallback: look immediately before `failedMessage` in chronological order.
  const idx = allMessages.findIndex((m) => m.id === failedMessage.id);
  if (idx <= 0) return null;
  for (let i = idx - 1; i >= 0; i -= 1) {
    const prev = allMessages[i];
    if (!prev) continue;
    if (prev.role === "assistant") break;
    if (prev.message_kind === "wakeup" && prev.wakeup_id) {
      return { kind: "wakeup", wakeupId: prev.wakeup_id };
    }
    if (
      prev.message_kind === "project_checkin" ||
      prev.message_kind === "project_kickoff" ||
      prev.message_kind === "onboarding_kickoff" ||
      prev.message_kind === "project_notice"
    ) {
      return null;
    }
    const content = prev.content.trim();
    const attachmentIds = (prev.attachments ?? [])
      .map((a) => a.id)
      .filter(Boolean);
    if (content || attachmentIds.length > 0) {
      return {
        kind: "user",
        content: prev.content,
        attachmentIds,
        quotedMessageId: prev.quoted_message?.id,
      };
    }
  }
  return null;
}

/** Return the id of the latest failure message if it is the trailing turn (no newer reply). */
export function latestRetryableFailureId(
  messages: readonly ChatMessage[],
): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (!m) continue;
    if (m.message_kind === "project_notice") continue;
    return m.failure_reason ? m.id : null;
  }
  return null;
}
