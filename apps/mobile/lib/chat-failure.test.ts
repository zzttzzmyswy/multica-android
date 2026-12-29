import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@multica/core/types";
import {
  CHAT_FAILURE_COPY_KEYS,
  findRetryTargetForFailure,
  formatRawErrorForDisplay,
  isStoppedFailureReason,
  latestRetryableFailureId,
  resolveChatFailureMeta,
} from "./chat-failure";

describe("resolveChatFailureMeta three-tier taxonomy (35+ reasons)", () => {
  it("classifies manual / cancelled / user_cancelled as quiet stopped tier", () => {
    for (const reason of ["manual", "cancelled", "user_cancelled"]) {
      expect(isStoppedFailureReason(reason)).toBe(true);
      expect(resolveChatFailureMeta(reason)).toEqual({
        copyKey: "manual",
        category: "stopped",
        recovery: "retry",
        allowSecondaryRetry: false,
      });
    }
    expect(isStoppedFailureReason("timeout")).toBe(false);
    expect(isStoppedFailureReason(null)).toBe(false);
  });

  it("classifies agent/runtime configuration blockers as action -> agent_settings with secondary retry", () => {
    const cases: [string, string][] = [
      ["agent_error.model_not_found_or_unavailable", "model_not_found_or_unavailable"],
      ["agent_error.provider_auth_or_access", "provider_auth_or_access"],
      ["agent_error.provider_quota_limit", "provider_quota_limit"],
      ["agent_error.missing_config", "missing_config"],
      ["runtime_access_denied", "runtime_access_denied"],
      ["runtime_access_revoked", "runtime_access_revoked"],
      ["agent_error.runtime_missing_executable", "runtime_missing_executable"],
      ["agent_error.runtime_version_unsupported", "runtime_version_unsupported"],
    ];
    for (const [wire, copyKey] of cases) {
      expect(resolveChatFailureMeta(wire)).toEqual({
        copyKey,
        category: "action",
        recovery: "agent_settings",
        allowSecondaryRetry: true,
      });
    }
  });

  it("classifies context-overflow / oversized / invalid payload as action -> new_chat without secondary retry", () => {
    const cases: [string, string][] = [
      ["agent_error.context_overflow", "context_overflow"],
      ["codex_resume_oversized", "codex_resume_oversized"],
      ["api_invalid_request", "api_invalid_request"],
    ];
    for (const [wire, copyKey] of cases) {
      expect(resolveChatFailureMeta(wire)).toEqual({
        copyKey,
        category: "action",
        recovery: "new_chat",
        allowSecondaryRetry: false,
      });
    }
  });

  it("classifies host-env / content-filter blockers as action -> none with strict allowSecondaryRetry", () => {
    const nonRetryable: [string, string][] = [
      ["agent_error.provider_content_filter", "provider_content_filter"],
      ["cleanup_unconfirmed", "cleanup_unconfirmed"],
      ["cleanup_blocked", "cleanup_blocked"],
    ];
    for (const [wire, copyKey] of nonRetryable) {
      expect(resolveChatFailureMeta(wire)).toEqual({
        copyKey,
        category: "action",
        recovery: "none",
        allowSecondaryRetry: false,
      });
    }

    const retryable: [string, string][] = [
      ["runtime_cli_timeout", "runtime_cli_timeout"],
      ["environment_prepare_failed", "environment_prepare_failed"],
      ["local_directory_missing", "local_directory_missing"],
      ["local_directory_error", "local_directory_error"],
    ];
    for (const [wire, copyKey] of retryable) {
      expect(resolveChatFailureMeta(wire)).toEqual({
        copyKey,
        category: "action",
        recovery: "none",
        allowSecondaryRetry: true,
      });
    }
  });

  it("classifies transient faults as transient -> retry and degrades unknown reasons cleanly", () => {
    const transients: [string, string][] = [
      ["agent_error", "agent_error"],
      ["timeout", "timeout"],
      ["codex_semantic_inactivity", "codex_semantic_inactivity"],
      ["runtime_offline", "runtime_offline"],
      ["runtime_reconnect_timeout", "runtime_reconnect_timeout"],
      ["runtime_recovery", "runtime_recovery"],
      ["skill_bundle_unavailable", "skill_bundle_unavailable"],
      ["queued_expired", "queued_expired"],
      ["iteration_limit", "iteration_limit"],
      ["agent_error.provider_network", "provider_network"],
      ["agent_error.provider_capacity_or_rate_limit", "provider_capacity_or_rate_limit"],
      ["agent_error.provider_server_error", "provider_server_error"],
      ["agent_error.process_failure", "process_failure"],
      ["agent_error.empty_or_unparseable_output", "empty_or_unparseable_output"],
      ["agent_error.agent_timeout", "agent_timeout"],
    ];
    for (const [wire, copyKey] of transients) {
      expect(resolveChatFailureMeta(wire)).toEqual({
        copyKey,
        category: "transient",
        recovery: "retry",
        allowSecondaryRetry: false,
      });
    }

    // Unknown refined agent_error.* degrades to coarse agent_error.
    expect(resolveChatFailureMeta("agent_error.future_unknown").copyKey).toBe("agent_error");
    expect(resolveChatFailureMeta("agent_error.future_unknown").category).toBe("transient");

    // Unknown coarse / null / undefined degrades to fallback.
    expect(resolveChatFailureMeta("brand_new_reason").copyKey).toBe("fallback");
    expect(resolveChatFailureMeta(null).copyKey).toBe("fallback");
    expect(resolveChatFailureMeta(undefined).copyKey).toBe("fallback");
    expect(CHAT_FAILURE_COPY_KEYS).toHaveLength(35);
  });
});

describe("formatRawErrorForDisplay & retry target resolution", () => {
  it("deduplicates redundant stderr echo while preserving distinct diagnostics", () => {
    expect(
      formatRawErrorForDisplay("rate limit exceeded; claude stderr: error: rate limit exceeded"),
    ).toBe("rate limit exceeded");
    expect(
      formatRawErrorForDisplay("exit 1; codex stderr: missing OPENAI_API_KEY"),
    ).toBe("exit 1; codex stderr: missing OPENAI_API_KEY");
    expect(formatRawErrorForDisplay("   ")).toBe("");
  });

  it("finds user prompt (with quote & attachments) or wakeup input for failed assistant message", () => {
    const messages: ChatMessage[] = [
      {
        id: "u-1",
        chat_session_id: "s1",
        role: "user",
        content: "Summarize the diff",
        task_id: "t-1",
        created_at: "2026-12-29T10:00:00Z",
        attachments: [{ id: "att-1", filename: "a.diff" } as never],
        quoted_message: { id: "m-0" },
      },
      {
        id: "a-1",
        chat_session_id: "s1",
        role: "assistant",
        content: "network reset",
        task_id: "t-retry-1",
        input_task_id: "t-1",
        failure_reason: "agent_error.provider_network",
        created_at: "2026-12-29T10:00:10Z",
      },
    ];
    expect(findRetryTargetForFailure(messages, messages[1]!)).toEqual({
      kind: "user",
      content: "Summarize the diff",
      attachmentIds: ["att-1"],
      quotedMessageId: "m-0",
    });
    expect(latestRetryableFailureId(messages)).toBe("a-1");

    const wakeupMsgs: ChatMessage[] = [
      {
        id: "w-in",
        chat_session_id: "s1",
        role: "user",
        content: "",
        task_id: "t-wk",
        message_kind: "wakeup",
        wakeup_id: "wk-42",
        created_at: "2026-12-29T10:01:00Z",
      },
      {
        id: "w-fail",
        chat_session_id: "s1",
        role: "assistant",
        content: "timeout",
        task_id: "t-wk",
        failure_reason: "timeout",
        created_at: "2026-12-29T10:01:30Z",
      },
    ];
    expect(findRetryTargetForFailure(wakeupMsgs, wakeupMsgs[1]!)).toEqual({
      kind: "wakeup",
      wakeupId: "wk-42",
    });
  });
});
