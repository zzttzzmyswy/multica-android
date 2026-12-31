/**
 * Pure state machines, error mappers, and channel permission predicates for
 * Weixin QR login, WeCom QR scan install, Telegram BYO bot, and the unified
 * 6-channel permissions matrix (iteration 330).
 *
 * Mirrors `web/main`:
 *   - `packages/core/weixin/{schema,errors}.ts`
 *   - `packages/views/settings/components/weixin-channel-authorization.tsx`
 *   - `packages/views/settings/components/wecom-channel-authorization.tsx`
 *   - `packages/views/settings/components/channels-tab.tsx`
 *   - `packages/views/settings/components/use-messaging-channels.ts`
 *
 * PURE — no React, Hermes & Node vitest compatible.
 */
import {
  isWeixinLoginPending,
  isWeixinVerificationRequired,
} from "@/data/schemas";

export type MessagingChannel =
  | "lark"
  | "slack"
  | "dingtalk"
  | "wecom"
  | "weixin"
  | "telegram";

export const ALL_MESSAGING_CHANNELS: readonly MessagingChannel[] = [
  "lark",
  "slack",
  "dingtalk",
  "wecom",
  "weixin",
  "telegram",
];

/**
 * Channels where an agent owner (not only a workspace owner/admin) can connect
 * and manage their own agent's bot — mirrors `OWNER_OR_ADMIN_CHANNELS` in
 * `web/main:packages/views/settings/components/channels-tab.tsx`.
 */
export const OWNER_OR_ADMIN_CHANNELS: ReadonlySet<MessagingChannel> = new Set([
  "lark",
  "slack",
  "dingtalk",
  "weixin",
]);

export function canManageChannel(
  channel: MessagingChannel,
  role: { isWorkspaceAdmin: boolean; isAgentOwner: boolean },
): boolean {
  if (role.isWorkspaceAdmin) return true;
  return OWNER_OR_ADMIN_CHANNELS.has(channel) && role.isAgentOwner;
}

// ---------------------------------------------------------------------------
// WeChat (Weixin iLink QR login)
// ---------------------------------------------------------------------------

export interface WeixinConflictInfo {
  code: "weixin_already_connected";
  agentId?: string;
  agentName?: string;
}

/**
 * Parse a 409 `weixin_already_connected` API error structurally so callers
 * crossing module boundaries still recognize it.
 */
export function weixinConflictFromError(
  error: unknown,
): WeixinConflictInfo | null {
  if (typeof error !== "object" || error === null) return null;
  const { status, body } = error as { status?: unknown; body?: unknown };
  if (status !== 409 || typeof body !== "object" || body === null) return null;
  const value = body as {
    code?: unknown;
    agent_id?: unknown;
    agent_name?: unknown;
  };
  if (value.code !== "weixin_already_connected") return null;
  return {
    code: "weixin_already_connected",
    agentId:
      typeof value.agent_id === "string" && value.agent_id
        ? value.agent_id
        : undefined,
    agentName:
      typeof value.agent_name === "string" && value.agent_name
        ? value.agent_name
        : undefined,
  };
}

/**
 * True while the Weixin login should continue background polling (every 2s).
 * Stops when verification code input is required or a terminal state is reached.
 */
export function weixinShouldPoll(status?: string): boolean {
  return isWeixinLoginPending(status) && !isWeixinVerificationRequired(status);
}

export type WeixinUiState =
  | "wait"
  | "scanned"
  | "verify_code"
  | "confirmed"
  | "expired"
  | "verify_code_blocked"
  | "binded_redirect"
  | "cancelled"
  | "error";

export function classifyWeixinLoginStatus(status?: string): WeixinUiState {
  if (!status || status === "wait") return "wait";
  if (status === "scaned" || status === "scaned_but_redirect") return "scanned";
  if (isWeixinVerificationRequired(status)) return "verify_code";
  if (status === "confirmed") return "confirmed";
  if (status === "expired") return "expired";
  if (status === "verify_code_blocked") return "verify_code_blocked";
  if (status === "binded_redirect") return "binded_redirect";
  if (status === "cancelled") return "cancelled";
  return "error";
}

// ---------------------------------------------------------------------------
// WeCom QR scan-code install
// ---------------------------------------------------------------------------

export const WECOM_SCAN_ERROR_REASONS = [
  "expired",
  "generate_failed",
  "integration_unconfigured",
  "installation_conflict",
  "bind_failed",
  "wecom_protocol_error",
  "internal_error",
  "session_lost",
  "already_connected",
  "rate_limited",
] as const;

export type WecomScanErrorReason = (typeof WECOM_SCAN_ERROR_REASONS)[number];

const WECOM_SCAN_ERROR_KEY: Record<WecomScanErrorReason, string> = {
  expired: "agents.integrations.wecomScanErrorExpired",
  generate_failed: "agents.integrations.wecomScanErrorGenerateFailed",
  integration_unconfigured: "agents.integrations.wecomScanErrorUnconfigured",
  installation_conflict: "agents.integrations.wecomScanErrorConflict",
  bind_failed: "agents.integrations.wecomScanErrorBindFailed",
  wecom_protocol_error: "agents.integrations.wecomScanErrorProtocol",
  internal_error: "agents.integrations.wecomScanErrorInternal",
  session_lost: "agents.integrations.wecomScanErrorSessionLost",
  already_connected: "agents.integrations.wecomScanErrorAlreadyConnected",
  rate_limited: "agents.integrations.wecomScanErrorRateLimited",
};

export function wecomScanErrorKey(reason?: string | null): string {
  if (reason && reason in WECOM_SCAN_ERROR_KEY) {
    return WECOM_SCAN_ERROR_KEY[reason as WecomScanErrorReason];
  }
  return WECOM_SCAN_ERROR_KEY.internal_error;
}

export function wecomScanBeginHttpErrorReason(
  httpStatus: number,
): WecomScanErrorReason {
  if (httpStatus === 409) return "already_connected";
  if (httpStatus === 429) return "rate_limited";
  if (httpStatus === 503) return "integration_unconfigured";
  return "internal_error";
}

/**
 * Terminal HTTP status during WeCom scan polling → error reason, or `null` for
 * transient failures that should retry on the next poll tick.
 */
export function wecomScanPollHttpErrorReason(
  httpStatus: number,
): WecomScanErrorReason | null {
  if (httpStatus === 404 || httpStatus === 401 || httpStatus === 403) {
    return "session_lost";
  }
  return null;
}

export const WECOM_POLL_FLOOR_MS = 1000;

export function wecomPollIntervalMs(
  pollIntervalSeconds: number | null | undefined,
): number {
  if (pollIntervalSeconds == null || !Number.isFinite(pollIntervalSeconds)) {
    return 2000;
  }
  return Math.max(WECOM_POLL_FLOOR_MS, Math.round(pollIntervalSeconds * 1000));
}

// ---------------------------------------------------------------------------
// Telegram BYO Bot validation
// ---------------------------------------------------------------------------

/** Validate pasted BotFather token; returns i18n error key or `null`. */
export function telegramBotTokenError(rawToken: string): string | null {
  const token = rawToken.trim();
  if (!token) return "agents.integrations.byoRequired";
  if (!token.includes(":")) return "agents.integrations.telegramTokenFormat";
  return null;
}
