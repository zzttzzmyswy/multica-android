/**
 * Pure `@` mention category filter tabs (`all` | `actors` | `objects`) for
 * both `MentionSuggestionBar` and `MentionPickerBody` (aligned with Web
 * `packages/views/editor/extensions/mention-suggestion.tsx` — MUL-11460).
 *
 * Key invariant: user's chosen `MentionFilterTab` persists across query
 * narrowing and async remote search loading — it is never silently reset back
 * to `"all"` while typing.
 */
import type { DocSummary, DocTree, Project } from "@multica/core/types";
import { matchesNameOrPinyin } from "@/lib/name-search";

export type MentionFilterTab = "all" | "actors" | "objects";

export const MENTION_FILTER_TABS: readonly MentionFilterTab[] = [
  "all",
  "actors",
  "objects",
] as const;

export type MentionRowKind =
  | "all"
  | "member"
  | "agent"
  | "squad"
  | "issue"
  | "project"
  | "doc";

export function mentionRowCategory(
  kind: MentionRowKind,
): "actors" | "objects" {
  switch (kind) {
    case "all":
    case "member":
    case "agent":
    case "squad":
      return "actors";
    case "issue":
    case "project":
    case "doc":
      return "objects";
  }
}

export function mentionTabIncludes(
  tab: MentionFilterTab,
  kind: MentionRowKind,
): boolean {
  if (tab === "all") return true;
  return mentionRowCategory(kind) === tab;
}

/**
 * Resolves the active filter tab across query updates or async refreshes.
 * Always preserves the user's explicit selection instead of silently snapping
 * back to `"all"`.
 */
export function retainMentionFilterTab(
  current: MentionFilterTab,
  _nextQuery: string,
  _isSearching: boolean,
): MentionFilterTab {
  return current;
}

const MAX_OBJECT_MENTION_DOCS = 8;
const MAX_OBJECT_MENTION_PROJECTS = 8;

export function filterMentionDocs(
  tree: DocTree | undefined,
  query: string,
  limit = MAX_OBJECT_MENTION_DOCS,
): DocSummary[] {
  const docs = tree?.docs ?? [];
  if (docs.length === 0) return [];
  const q = query.trim();
  const filtered = q
    ? docs.filter((doc) => matchesNameOrPinyin(doc.title, q))
    : docs;
  return [...filtered]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, limit);
}

export function filterMentionProjects(
  projects: readonly Project[],
  query: string,
  limit = MAX_OBJECT_MENTION_PROJECTS,
): Project[] {
  if (projects.length === 0) return [];
  const q = query.trim();
  const active = projects.filter((p) => !p.archived_at);
  const archived = projects.filter((p) => Boolean(p.archived_at));
  const matches = (p: Project) => !q || matchesNameOrPinyin(p.title, q);
  return [...active.filter(matches), ...archived.filter(matches)].slice(
    0,
    limit,
  );
}
