/**
 * Where an `@` / `/` / `$` starts a suggestion token rather than continuing
 * the word before it (synced from v0.17.4 `packages/core/markdown/mention-boundary.ts`).
 *
 * Uses `Script=` (never `Script_Extensions=`) for Hermes compatibility.
 */

const WORD_CHARACTER = /[\p{L}\p{N}\p{M}_]/u;

const SPACELESS_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\u3099\u309A\u30FC\uFF70\uFF9E\uFF9F]/u;

export function isMentionBoundaryAfter(before: string): boolean {
  const codePoints = [...before];
  const previous = codePoints[codePoints.length - 1];
  if (previous === undefined) return true;
  return SPACELESS_SCRIPT.test(previous) || !WORD_CHARACTER.test(previous);
}

const SLASH_CONTINUATION_CHAR = /[\p{L}\p{N}\p{M}_/:.~-]/u;

export function isSlashTriggerBoundaryAfter(before: string): boolean {
  const codePoints = [...before];
  const previous = codePoints[codePoints.length - 1];
  if (previous === undefined) return true;
  return SPACELESS_SCRIPT.test(previous) || !SLASH_CONTINUATION_CHAR.test(previous);
}

export function isDollarSkillQueryValid(query: string): boolean {
  if (query.length === 0) return true;
  const first = query[0]!;
  if (first >= "0" && first <= "9") return false;
  if (/\s/.test(first)) return false;
  return true;
}
