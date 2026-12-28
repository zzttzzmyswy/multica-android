/**
 * Pure client-side in-session history search for Direct Chat & Project Chat.
 *
 * Important protocol boundary: `GET /api/chat/history/search` is gated by
 * `h.chatHistorySession` for Agent task-tokens only (`multica chat search`),
 * never human clients. Human clients search over loaded session messages
 * (`GET /api/chat/sessions/{id}/messages` + cursor pagination `/messages/page`)
 * and can pull additional older pages on demand without loading huge sessions
 * all at once.
 *
 * Zero React Native imports so vitest exercises every branch in Node.
 */
import type { ChatMessage } from "@multica/core/types";

export interface ChatFindOptions {
  /** Exclude automated Project Chat check-in / wakeup turns from matches. */
  excludeCheckins?: boolean;
}

export interface ChatFindSnippet {
  /** Compact one-line excerpt around the first matched term. */
  text: string;
  /** 0-based start offset of the first matched term inside `text` (-1 if none). */
  matchStart: number;
  /** Length of the highlighted term inside `text` (0 if none). */
  matchLength: number;
}

export interface ChatFindMatch {
  messageId: string;
  /** 0-based index in the visible message list passed to `findInChatMessages`. */
  messageIndex: number;
  role: ChatMessage["role"];
  createdAt: string;
  snippet: ChatFindSnippet;
}

export interface ChatFindCounter {
  kind: "none" | "no_matches" | "count";
  /** 1-based position of the active match (0 when not "count"). */
  current: number;
  total: number;
}

/**
 * Splits a search query into normalized non-empty AND terms.
 * Handles ASCII spaces, tabs, newlines, and full-width CJK spaces (`\u3000`).
 */
export function tokenizeChatFindQuery(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const raw = trimmed.split(/[\s\u3000]+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw) {
    const lower = part.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
    }
  }
  return out;
}

/**
 * Identifies automated check-in / scheduled wakeup turns so Project Chat users
 * can toggle "Exclude check-ins" to focus on human-driven conversation.
 */
export function isChatCheckinMessage(
  message: Pick<ChatMessage, "message_kind" | "wakeup_id">,
): boolean {
  return (
    message.message_kind === "project_checkin" ||
    message.message_kind === "wakeup" ||
    Boolean(message.wakeup_id)
  );
}

function collapseForSnippet(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function extractChatFindSnippet(
  rawText: string,
  tokens: readonly string[],
  maxLen = 96,
): ChatFindSnippet {
  const text = collapseForSnippet(rawText);
  if (!text) return { text: "", matchStart: -1, matchLength: 0 };
  if (tokens.length === 0) {
    return {
      text: text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text,
      matchStart: -1,
      matchLength: 0,
    };
  }

  const lower = text.toLowerCase();
  let bestPos = -1;
  let bestLen = 0;
  for (const token of tokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
      bestPos = idx;
      bestLen = token.length;
    }
  }

  if (bestPos === -1) {
    return {
      text: text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text,
      matchStart: -1,
      matchLength: 0,
    };
  }

  if (text.length <= maxLen) {
    return { text, matchStart: bestPos, matchLength: bestLen };
  }

  const leadContext = Math.floor((maxLen - bestLen) * 0.35);
  let sliceStart = Math.max(0, bestPos - Math.max(0, leadContext));
  let sliceEnd = Math.min(text.length, sliceStart + maxLen);
  if (sliceEnd - sliceStart < maxLen) {
    sliceStart = Math.max(0, sliceEnd - maxLen);
  }

  const hasPrefix = sliceStart > 0;
  const hasSuffix = sliceEnd < text.length;
  const body = text.slice(sliceStart, sliceEnd);
  const excerpt = `${hasPrefix ? "…" : ""}${body}${hasSuffix ? "…" : ""}`;
  const adjustedStart = bestPos - sliceStart + (hasPrefix ? 1 : 0);

  return {
    text: excerpt,
    matchStart: adjustedStart,
    matchLength: Math.min(bestLen, excerpt.length - adjustedStart),
  };
}

function messageSearchHaystack(message: ChatMessage): string {
  const parts: string[] = [];
  if (message.content) parts.push(message.content);
  if (message.attachments?.length) {
    for (const att of message.attachments) {
      if (att.filename) parts.push(att.filename);
    }
  }
  return parts.join("\n");
}

/**
 * Returns every matching message in chronological order (oldest → newest)
 * where ALL whitespace-separated tokens match case-insensitively.
 */
export function findInChatMessages(
  messages: readonly ChatMessage[],
  query: string,
  options: ChatFindOptions = {},
): ChatFindMatch[] {
  const tokens = tokenizeChatFindQuery(query);
  if (tokens.length === 0) return [];

  const excludeCheckins = options.excludeCheckins === true;
  const matches: ChatFindMatch[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (excludeCheckins && isChatCheckinMessage(msg)) continue;
    const haystack = messageSearchHaystack(msg);
    if (!haystack) continue;
    const lower = haystack.toLowerCase();
    if (tokens.every((token) => lower.includes(token))) {
      matches.push({
        messageId: msg.id,
        messageIndex: i,
        role: msg.role,
        createdAt: msg.created_at,
        snippet: extractChatFindSnippet(haystack, tokens),
      });
    }
  }

  return matches;
}

/**
 * Steps through `total` matches with wrap-around.
 * `"prev"` moves toward older messages (decreasing index); `"next"` moves
 * toward newer messages (increasing index).
 */
export function stepChatFindIndex(
  current: number,
  total: number,
  direction: "prev" | "next",
): number {
  if (total <= 0) return -1;
  const safe = current >= 0 && current < total ? current : total - 1;
  return direction === "next"
    ? (safe + 1) % total
    : (safe - 1 + total) % total;
}

export function chatFindCounter(
  query: string,
  matchCount: number,
  activeIndex: number,
): ChatFindCounter {
  if (query.trim().length === 0) {
    return { kind: "none", current: 0, total: 0 };
  }
  if (matchCount <= 0) {
    return { kind: "no_matches", current: 0, total: 0 };
  }
  const clamped = Math.min(Math.max(activeIndex, 0), matchCount - 1);
  return {
    kind: "count",
    current: clamped + 1,
    total: matchCount,
  };
}
