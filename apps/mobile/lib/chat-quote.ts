/**
 * Pure Chat quote-reply helpers (aligned with MUL-12061 / web `chat-quote.tsx`).
 *
 * Zero React Native imports so unit tests exercise every eligibility rule,
 * excerpt sanitization, 409 detection, and multi-page jump loop in Node vitest.
 */
import type { ChatMessage, ChatQuotedMessage } from "@multica/core/types";

const MAX_QUOTE_EXCERPT_CHARS = 140;

/**
 * Whether a message can be quoted as a reply target:
 * - Excludes optimistic/streaming rows (`optimistic:` or `optimistic-`)
 * - Excludes failure cards (`failure_reason`)
 * - Excludes system notices and withheld system triggers (`project_notice`,
 *   `onboarding_kickoff`, `wakeup`, `project_checkin`, `project_kickoff`,
 *   `no_response`)
 * - Requires non-empty text OR at least one attachment.
 */
export function isQuotableChatMessage(
  message: Pick<
    ChatMessage,
    "id" | "content" | "attachments" | "failure_reason" | "message_kind"
  >,
): boolean {
  if (!message.id) return false;
  if (
    message.id.startsWith("optimistic:") ||
    message.id.startsWith("optimistic-")
  ) {
    return false;
  }
  if (message.failure_reason) return false;
  switch (message.message_kind) {
    case "project_notice":
    case "onboarding_kickoff":
    case "wakeup":
    case "project_checkin":
    case "project_kickoff":
    case "no_response":
      return false;
    default:
      break;
  }
  return Boolean(message.content.trim() || (message.attachments?.length ?? 0) > 0);
}

/** Build the wire/preview `ChatQuotedMessage` snapshot from a delivered message. */
export function toQuotedMessage(
  message: Pick<ChatMessage, "id" | "role" | "content" | "attachments">,
): ChatQuotedMessage {
  const firstAttachment = message.attachments?.[0]?.filename;
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    ...(firstAttachment ? { attachment_name: firstAttachment } : {}),
  };
}

/**
 * Extract a concise, single-line plain-text summary for a quoted message.
 * Strips fenced code markers, markdown links, images, and collapses whitespace;
 * falls back to `attachment_name` for attachment-only messages.
 */
export function extractQuoteExcerpt(
  quoted: Pick<ChatQuotedMessage, "content" | "attachment_name">,
  maxChars = MAX_QUOTE_EXCERPT_CHARS,
): string {
  const raw = quoted.content ?? "";
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, (block) => {
      const inner = block
        .replace(/^```[^\n]*\n?/, "")
        .replace(/```$/, "")
        .trim();
      return inner ? ` ${inner} ` : " ";
    })
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => (alt ? alt : ""))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^[>#*-]+\s+/gm, "")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const text = cleaned || quoted.attachment_name?.trim() || "";
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/**
 * Detect server `409 quoted_message_unavailable` responses regardless of
 * whether the backend returns `{ code }` or `{ reason_code }`.
 */
export function isQuotedMessageUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; body?: unknown };
  const body =
    candidate.body && typeof candidate.body === "object"
      ? (candidate.body as { code?: unknown; reason_code?: unknown })
      : null;
  const code =
    typeof body?.reason_code === "string"
      ? body.reason_code
      : typeof body?.code === "string"
        ? body.code
        : undefined;
  if (code === "quoted_message_unavailable") return true;
  return false;
}

export interface LoadOlderUntilTargetOptions {
  messageId: string;
  getMessages: () => readonly Pick<ChatMessage, "id">[];
  hasMore: () => boolean;
  loadOlder: () => Promise<boolean>;
  /** Optional cancellation check (e.g. newer jump or session switch). */
  isAborted?: () => boolean;
  /** Safety cap so a malformed cursor can never loop forever. */
  maxPages?: number;
}

/**
 * Walk backwards through older message pages on demand until `messageId` is
 * present in the cache, pages are exhausted, or a newer jump aborts this one.
 */
export async function loadOlderUntilMessageFound(
  opts: LoadOlderUntilTargetOptions,
): Promise<boolean> {
  const maxPages = opts.maxPages ?? 20;
  const hasTarget = () =>
    opts.getMessages().some((m) => m.id === opts.messageId);

  if (opts.isAborted?.()) return false;
  if (hasTarget()) return true;

  for (let page = 0; page < maxPages; page += 1) {
    if (opts.isAborted?.()) return false;
    if (!opts.hasMore()) return false;
    let grew: boolean;
    try {
      grew = await opts.loadOlder();
    } catch {
      return false;
    }
    if (opts.isAborted?.()) return false;
    if (hasTarget()) return true;
    if (!grew && !opts.hasMore()) return false;
  }
  return hasTarget();
}
