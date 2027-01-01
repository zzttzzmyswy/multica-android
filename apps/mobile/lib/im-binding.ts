/**
 * Pure domain helpers for 5-channel IM account binding redemption
 * (Lark / Slack / DingTalk / WeCom / Telegram, v0.17.4-myswy.2).
 *
 * Kept React-free so URL/token parsing, HTTP error classification, login
 * round-trip paths, and workspace redirect resolution are fully unit tested.
 */
import type { Workspace } from "@multica/core/types";
import { ApiError } from "@/data/api-error";
import { isConnectionError } from "@/lib/auth-error";

export const IM_BINDING_CHANNELS = [
  "lark",
  "slack",
  "dingtalk",
  "wecom",
  "telegram",
] as const;

export type ImBindingChannel = (typeof IM_BINDING_CHANNELS)[number];

export type ImBindingErrorReason =
  | "missing_token"
  | "expired"
  | "already_bound"
  | "not_member"
  | "network"
  | "unknown";

export type ParsedImBindingInput =
  | { ok: true; channel: ImBindingChannel; token: string }
  | { ok: false; error: "empty" | "missing_token" | "unknown_channel" };

export type BoundWorkspaceTarget =
  | { kind: "workspace"; workspace: Workspace }
  | { kind: "picker" };

const CHANNEL_SET = new Set<string>(IM_BINDING_CHANNELS);

export function isImBindingChannel(value: string): value is ImBindingChannel {
  return CHANNEL_SET.has(value);
}

const URL_IN_TEXT_RE =
  /(?:https?:\/\/|multica:\/\/)[^\s<>"'`]+|\/(?:lark|slack|dingtalk|wecom|telegram)\/bind(?:\?[^\s<>"'`]+)?/i;

function extractChannelAndTokenFromUrl(
  rawUrl: string,
): { channel: ImBindingChannel; token: string } | { channel: ImBindingChannel; token: null } | null {
  let normalized = rawUrl.trim();
  // Strip trailing punctuation often copied from chat bubbles (e.g. "." or ")").
  normalized = normalized.replace(/[),.;:!?，。；：！？]+$/, "");
  if (!normalized) return null;

  let pathname = "";
  let searchParams: URLSearchParams;
  try {
    const parsed = normalized.startsWith("/")
      ? new URL(normalized, "https://multica.local")
      : new URL(normalized);
    // Custom scheme `multica://lark/bind?token=...` puts `lark` in `hostname`
    // and `/bind` in `pathname`; HTTPS puts `/lark/bind` in `pathname`.
    pathname =
      parsed.protocol === "multica:" && parsed.hostname
        ? `/${parsed.hostname}${parsed.pathname}`
        : parsed.pathname;
    searchParams = parsed.searchParams;
  } catch {
    return null;
  }

  const segments = pathname
    .split("/")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (segments.length >= 2 && segments[1] === "bind" && isImBindingChannel(segments[0])) {
    const token = (searchParams.get("token") ?? "").trim();
    return {
      channel: segments[0],
      token: token || null,
    };
  }
  return null;
}

/**
 * Parse a user-pasted IM binding link, chat message snippet containing a link,
 * or a bare binding token (when `fallbackChannel` is selected).
 */
export function parseImBindingInput(
  rawInput: string,
  fallbackChannel?: ImBindingChannel,
): ParsedImBindingInput {
  const trimmed = rawInput.trim();
  if (!trimmed) return { ok: false, error: "empty" };

  // 1. Direct URL or relative path
  const direct = extractChannelAndTokenFromUrl(trimmed);
  if (direct) {
    if (!direct.token) return { ok: false, error: "missing_token" };
    return { ok: true, channel: direct.channel, token: direct.token };
  }

  // 2. URL embedded inside a copied bot reply paragraph
  const embeddedMatch = trimmed.match(URL_IN_TEXT_RE);
  if (embeddedMatch) {
    const embedded = extractChannelAndTokenFromUrl(embeddedMatch[0]);
    if (embedded) {
      if (!embedded.token) return { ok: false, error: "missing_token" };
      return { ok: true, channel: embedded.channel, token: embedded.token };
    }
  }

  // 3. Looks like a URL / path to an unknown channel or malformed query
  if (/^(?:https?:\/\/|multica:\/\/|\/)/i.test(trimmed)) {
    return { ok: false, error: "unknown_channel" };
  }

  // 4. Bare token (no whitespace) with an explicit channel selection
  if (!/\s/.test(trimmed)) {
    if (!fallbackChannel) return { ok: false, error: "unknown_channel" };
    return { ok: true, channel: fallbackChannel, token: trimmed };
  }

  return { ok: false, error: "unknown_channel" };
}

/**
 * Map a binding redemption failure to a semantic reason:
 *   410 -> expired / invalid / already consumed
 *   409 -> IM user already bound to another Multica account
 *   403 -> logged-in user is not a member of the workspace
 *   network -> connectivity / timeout error
 */
export function classifyImBindingError(err: unknown): ImBindingErrorReason {
  if (err instanceof ApiError) {
    if (err.status === 410) return "expired";
    if (err.status === 409) return "already_bound";
    if (err.status === 403) return "not_member";
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof (err as { status?: unknown }).status === "number"
  ) {
    const status = (err as { status: number }).status;
    if (status === 410) return "expired";
    if (status === 409) return "already_bound";
    if (status === 403) return "not_member";
  }

  if (isConnectionError(err)) return "network";

  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();
  if (
    lower.includes("invalid") ||
    lower.includes("expired") ||
    lower.includes("410")
  ) {
    return "expired";
  }
  if (lower.includes("already bound") || lower.includes("409")) {
    return "already_bound";
  }
  if (lower.includes("workspace member") || lower.includes("403")) {
    return "not_member";
  }
  return "unknown";
}

export function buildImBindNextPath(
  channel: ImBindingChannel,
  token: string,
): string {
  return `/${channel}/bind?token=${encodeURIComponent(token.trim())}`;
}

export function resolveBoundWorkspaceTarget(
  workspaceId: string,
  workspaces: readonly Workspace[],
): BoundWorkspaceTarget {
  const id = workspaceId.trim();
  if (!id) return { kind: "picker" };
  const match = workspaces.find((ws) => ws.id === id);
  return match ? { kind: "workspace", workspace: match } : { kind: "picker" };
}
