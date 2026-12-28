/**
 * Pure `$skill` trigger, ranking, grouping, and serialization logic for mobile
 * composers (aligned with Web `packages/views/editor/extensions/skill-suggestion.tsx`
 * — MUL-11460 / 59f13c148e).
 *
 * Zero React Native imports so vitest runs all cases in Node.
 */
import {
  isDollarSkillQueryValid,
  isMentionBoundaryAfter,
} from "@multica/core/markdown";
import { matchesNameOrPinyin } from "@/lib/name-search";

export const MAX_SKILL_PICKER_ITEMS = 24;

export interface SkillTriggerSourceItem {
  id: string;
  name: string;
  description?: string | null;
}

export interface SkillPickerItem {
  id: string;
  label: string;
  description: string;
  /** "agent" = bound to the target agent; "workspace" = available for ephemeral mount. */
  group: "agent" | "workspace";
}

export interface SkillTriggerMatch {
  /** Index in `draft` where `$` starts. */
  from: number;
  /** Text after `$` up to the end of the draft. */
  query: string;
}

export type SkillPickerMode = "execute" | "reference";

/**
 * Checks whether the end of `draft` sits inside an unclosed fenced code block
 * (```` ``` ```` or `~~~`) or an unclosed inline code span (`` ` ``).
 */
export function isInsideCodeContext(draft: string): boolean {
  const lines = draft.split(/\r?\n/);
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fenceChar !== null) {
      const closeMatch = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
      if (
        closeMatch &&
        closeMatch[1]![0] === fenceChar &&
        closeMatch[1]!.length >= fenceLen
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    const openMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (openMatch) {
      const marker = openMatch[1]!;
      if (!(marker[0] === "`" && line.slice(openMatch[0].length).includes("`"))) {
        fenceChar = marker[0] as "`" | "~";
        fenceLen = marker.length;
      }
    }
  }
  if (fenceChar !== null) return true;

  // Check for unclosed inline code backticks on the trailing line.
  const lastLine = lines[lines.length - 1] ?? "";
  let i = 0;
  let openTicks = 0;
  while (i < lastLine.length) {
    if (lastLine[i] === "`") {
      let ticks = 1;
      while (i + ticks < lastLine.length && lastLine[i + ticks] === "`") {
        ticks++;
      }
      if (openTicks === 0) {
        openTicks = ticks;
      } else if (openTicks === ticks) {
        openTicks = 0;
      }
      i += ticks;
    } else {
      i++;
    }
  }
  return openTicks > 0;
}

const DISALLOWED_QUERY_RE = /[\s$\\/`]/;

/**
 * Matches a trailing `$<query>` skill trigger at the end of `draft`.
 *
 * Guards:
 * - Guest role is excluded (`options.isGuest === true` → `null`).
 * - Inside fenced code blocks or unclosed inline code spans → `null`.
 * - Block math `$$` → `null`.
 * - Currency (`$100`, `$50k`) & path/whitespace tokens → `null`.
 * - Supports CJK / spaceless scripts immediately preceding `$` (e.g. `请用$review`).
 */
export function matchSkillTrigger(
  draft: string,
  options?: { isGuest?: boolean },
): SkillTriggerMatch | null {
  if (options?.isGuest) return null;
  if (!draft.includes("$")) return null;
  if (isInsideCodeContext(draft)) return null;

  // Locate the last `$` on the trailing line.
  const lastNewline = draft.lastIndexOf("\n");
  const dollarIdx = draft.lastIndexOf("$");
  if (dollarIdx < 0 || dollarIdx < lastNewline) return null;

  const before = draft.slice(0, dollarIdx);
  // Never trigger on `$$` block math syntax.
  if (before.endsWith("$")) return null;
  // Never trigger inside an already-serialized skill link `[$foo](slash://...)`
  // or after a path separator like `foo/$bar`.
  if (before.endsWith("/") || before.endsWith("\\") || before.endsWith("[")) {
    return null;
  }
  if (!isMentionBoundaryAfter(before.slice(-2))) return null;

  const query = draft.slice(dollarIdx + 1);
  if (DISALLOWED_QUERY_RE.test(query)) return null;
  if (!isDollarSkillQueryValid(query)) return null;

  return { from: dollarIdx, query };
}

const NO_MATCH = 5;

function skillMatchRank(
  item: { label: string; description: string },
  rawQuery: string,
): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;
  const name = item.label.toLowerCase();
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  if (matchesNameOrPinyin(item.label, rawQuery)) return 3;
  const desc = item.description.toLowerCase();
  if (desc.includes(q) || matchesNameOrPinyin(item.description, rawQuery)) {
    return 4;
  }
  return NO_MATCH;
}

/**
 * Builds grouped & ranked `$skill` suggestions:
 *   1. `"agent"` — skills already bound to the target agent.
 *   2. `"workspace"` — remaining visible workspace skills for ephemeral mount.
 */
export function buildSkillPickerItems(
  targetSkills: readonly SkillTriggerSourceItem[],
  workspaceSkills: readonly SkillTriggerSourceItem[],
  query: string,
): SkillPickerItem[] {
  const q = query.trim();
  const descriptions = new Map<string, string>();
  for (const s of workspaceSkills) {
    if (s.description) descriptions.set(s.id, s.description);
  }

  const seen = new Set<string>();
  const agentItems: SkillPickerItem[] = [];
  for (const s of targetSkills) {
    if (!s.id || !s.name?.trim() || seen.has(s.id)) continue;
    seen.add(s.id);
    agentItems.push({
      id: s.id,
      label: s.name.trim(),
      description: s.description?.trim() || descriptions.get(s.id) || "",
      group: "agent",
    });
  }

  const workspaceItems: SkillPickerItem[] = [];
  for (const s of workspaceSkills) {
    if (!s.id || !s.name?.trim() || seen.has(s.id)) continue;
    seen.add(s.id);
    workspaceItems.push({
      id: s.id,
      label: s.name.trim(),
      description: s.description?.trim() || "",
      group: "workspace",
    });
  }

  const rankGroup = (list: SkillPickerItem[]): SkillPickerItem[] => {
    if (!q) return list;
    return list
      .map((item) => ({ item, rank: skillMatchRank(item, q) }))
      .filter((entry) => entry.rank !== NO_MATCH)
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.item);
  };

  return [...rankGroup(agentItems), ...rankGroup(workspaceItems)].slice(
    0,
    MAX_SKILL_PICKER_ITEMS,
  );
}

function escapeMarkdownSkillLabel(label: string): string {
  return label.replace(/([\\[\]])/g, "\\$1");
}

/**
 * Serializes a chosen skill into the canonical `[$label](slash://skill/<id>)`
 * markdown link recognized by server Goldmark AST (`util.HasActiveSkillRef`).
 */
export function serializeSkillRef(id: string, label: string): string {
  return `[$${escapeMarkdownSkillLabel(label)}](slash://skill/${id})`;
}

/**
 * Replaces the trailing `$<query>` trigger with `[$label](slash://skill/<id>) `.
 * Guards mid-flight text drift: returns `draft` unchanged if the text at `from`
 * no longer matches `$${query}`.
 */
export function replaceSkillTrigger(
  draft: string,
  from: number,
  query: string,
  item: Pick<SkillPickerItem, "id" | "label">,
): string {
  const token = `$${query}`;
  if (draft.slice(from, from + token.length) !== token) return draft;
  return `${draft.slice(0, from)}${serializeSkillRef(item.id, item.label)} `;
}
