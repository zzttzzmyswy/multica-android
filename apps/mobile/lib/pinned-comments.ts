/**
 * Pure helpers for pinned issue comments — mirrors web
 * `packages/core/issues/pinned-comments.ts` + compact single-line preview
 * formatting for the mobile pinned comments summary bar.
 */
import type { TimelineEntry } from "@multica/core/types";

/** The issue's pinned comments in thread (creation) order, as the server lists them. */
export function selectPinnedComments(
  entries: readonly TimelineEntry[] | undefined,
): TimelineEntry[] {
  if (!entries || entries.length === 0) return [];
  const out: TimelineEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.type === "comment" && Boolean(e.pinned_at) && !e.deleted_at) {
      out.push(e);
    }
  }
  return out;
}

/**
 * Strip common Markdown noise and collapse whitespace into a single readable
 * line for the pinned comments summary bar.
 */
export function pinnedCommentPreview(
  raw: string | null | undefined,
  maxLength = 120,
): string {
  if (!raw) return "";
  const cleaned = raw
    // Convert mention links `[Name](mention://...)` or `[text](url)` to label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Drop fenced code backticks and inline code ticks while keeping text
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[^\n]*\n?/, "").replace(/```$/, ""),
    )
    .replace(/`([^`]+)`/g, "$1")
    // Strip heading / blockquote / list markers at line starts
    .replace(/^\s*(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)/gm, "")
    // Strip bold/italic/strikethrough emphasis markers
    .replace(/(\*\*|__|~~|\*|_)/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
