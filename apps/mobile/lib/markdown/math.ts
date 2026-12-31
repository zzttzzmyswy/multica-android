/**
 * Strict single-dollar inline math (`$...$`) matching and non-math dollar
 * escaping for the mobile Markdown pipeline.
 *
 * Mirrors `web/main:packages/ui/markdown/math.ts` (commit `6317112916`,
 * `v0.17.4-myswy.2`) as mobile's single source of truth across:
 *   - `lib/markdown/linkify.ts` (`findCodeRanges` for links & issue identifiers)
 *   - `lib/markdown/preprocess.ts` (`escapeNonMathSingleDollars` before md4c)
 *
 * Why `escapeNonMathSingleDollars` is needed on mobile:
 * `EnrichedMarkdownText` (`react-native-enriched-markdown`) runs native `md4c`
 * with `MD_FLAG_LATEXMATHSPANS` enabled on Android. `md4c`'s `md_analyze_dollar`
 * pairs ANY two unescaped single `$` marks across prose, which misrenders
 * currency (`$100~$120`, `$50 and $60`) and shell variables (`$HOME/$PATH`)
 * as math spans. Escaping non-math single `$` to `\$` outside code fences,
 * inline code, display math (`$$...$$`), URLs, and valid strict single-dollar
 * math spans makes `md4c` render them as literal `$` while preserving all valid
 * inline LaTeX formulas.
 *
 * Rules (Pandoc `tex_math_dollars` semantics tightened for currency, shell
 * variables, and CJK-adjacent prose):
 *   - Single `$` only (`$$...$$` stays with display/block math).
 *   - Opening `$` must not be escaped, preceded by `$`, or preceded by an ASCII
 *     alphanumeric `[A-Za-z0-9]` (blocks `foo$bar$`, `100$, 200$`, `US$100`
 *     while allowing CJK-adjacent prose like `带宽$\text{BW}$`).
 *   - Opening `$` must not be followed by whitespace, line ending, or `$`.
 *   - Body is non-empty, single-line (no `\r` / `\n`), and contains no unescaped
 *     `$` (escaped `\$` inside TeX such as `$\$5$` is allowed).
 *   - Closing `$` must not be preceded by whitespace.
 *   - Closing `$` must not be followed by:
 *       - `$` (`$x$$`)
 *       - ASCII alphanumeric `[A-Za-z0-9]` (blocks currency `$120...~$85`,
 *         `$100~$120`, `$50 and $60` and shell vars `$HOME/$PATH`, `"$A" "$B"`)
 *       - `{` (blocks shell `${HOME}/${PATH}`)
 *       - `\` followed by `[A-Za-z]` (blocks `$100（$\alpha$）` mis-pairing while
 *         still permitting CommonMark trailing-backslash hard line breaks)
 *       - `_` followed by `[A-Za-z0-9_]` (blocks `$A/$_VAR` while still
 *         permitting underscore emphasis `_$x$_`)
 *
 * PURE — zero dependencies, no React, Hermes-compatible.
 */

const DOLLAR = 36; // '$'
const BACKSLASH = 92; // '\\'
const UNDERSCORE = 95; // '_'
const OPEN_BRACE = 123; // '{'

export interface MathRange {
  start: number;
  end: number;
}

export interface SingleDollarMathMatch {
  /** Exclusive end offset in `text` (just past the closing `$`). */
  end: number;
  /** Raw LaTeX expression between the single `$` delimiters. */
  expression: string;
}

function isAsciiDigitCode(code: number | null): boolean {
  return code !== null && code >= 48 && code <= 57;
}

function isAsciiAlphaCode(code: number | null): boolean {
  return (
    code !== null &&
    ((code >= 65 && code <= 90) || (code >= 97 && code <= 122))
  );
}

function isAsciiAlnumCode(code: number | null): boolean {
  return isAsciiDigitCode(code) || isAsciiAlphaCode(code);
}

function isAsciiIdentCharCode(code: number | null): boolean {
  return isAsciiAlnumCode(code) || code === UNDERSCORE;
}

function isWhitespaceCode(code: number | null): boolean {
  if (code === null) return false;
  if (code <= 0) return true;
  if (code === 9 || code === 10 || code === 13 || code === 32) return true;
  if (code < 128) return false;
  return /\s/.test(String.fromCodePoint(code));
}

function canPrecedeOpenDollar(prevCode: number | null): boolean {
  if (prevCode === null) return true;
  if (prevCode === DOLLAR) return false;
  return !isAsciiAlnumCode(prevCode);
}

function canFollowCloseDollar(
  nextCode: number | null,
  afterNextCode: number | null,
): boolean {
  if (nextCode === null) return true;
  if (nextCode === DOLLAR) return false;
  if (isAsciiAlnumCode(nextCode)) return false;
  if (nextCode === OPEN_BRACE) return false;
  if (nextCode === BACKSLASH && isAsciiAlphaCode(afterNextCode)) return false;
  if (nextCode === UNDERSCORE && isAsciiIdentCharCode(afterNextCode)) {
    return false;
  }
  return true;
}

function isEscaped(text: string, index: number): boolean {
  let slashCount = 0;
  for (let i = index - 1; i >= 0 && text.charCodeAt(i) === BACKSLASH; i--) {
    slashCount++;
  }
  return slashCount % 2 === 1;
}

/**
 * Try to match a strict single-dollar inline math span starting at `index`.
 * When `index === 0`, callers that only have a sliced tail can supply
 * `prevChar` for the preceding-character check.
 */
export function matchSingleDollarMathAt(
  text: string,
  index: number,
  prevChar?: string,
): SingleDollarMathMatch | null {
  if (index < 0 || index >= text.length || text.charCodeAt(index) !== DOLLAR) {
    return null;
  }

  let prevCode: number | null = null;
  if (index > 0) {
    if (isEscaped(text, index)) return null;
    prevCode = text.charCodeAt(index - 1);
  } else if (prevChar && prevChar.length > 0) {
    prevCode = prevChar.charCodeAt(prevChar.length - 1);
  }

  if (!canPrecedeOpenDollar(prevCode)) return null;

  const firstIdx = index + 1;
  if (firstIdx >= text.length) return null;
  const firstCode = text.codePointAt(firstIdx) ?? null;
  if (
    firstCode === null ||
    firstCode === DOLLAR ||
    isWhitespaceCode(firstCode)
  ) {
    return null;
  }

  let backslashStreak = 0;
  let lastWasWhitespace = false;

  for (let j = firstIdx; j < text.length; ) {
    const code = text.codePointAt(j)!;
    const step = code > 0xffff ? 2 : 1;

    if (code === 10 || code === 13) {
      return null;
    }

    if (code === BACKSLASH) {
      backslashStreak++;
      lastWasWhitespace = false;
      j += step;
      continue;
    }

    if (code === DOLLAR) {
      if (backslashStreak % 2 === 1) {
        // Escaped `\$` inside TeX expression (e.g. `$\$5$`).
        backslashStreak = 0;
        lastWasWhitespace = false;
        j += step;
        continue;
      }

      // Unescaped `$`: either a valid closer or an immediate abort so an
      // earlier currency/shell `$` cannot swallow a later valid `$...$`.
      if (lastWasWhitespace) return null;

      const nextCode = j + 1 < text.length ? text.charCodeAt(j + 1) : null;
      const afterNextCode =
        j + 2 < text.length ? text.charCodeAt(j + 2) : null;
      if (!canFollowCloseDollar(nextCode, afterNextCode)) return null;

      return {
        end: j + 1,
        expression: text.slice(firstIdx, j),
      };
    }

    backslashStreak = 0;
    lastWasWhitespace = isWhitespaceCode(code);
    j += step;
  }

  return null;
}

/**
 * Find all strict single-dollar inline math ranges in `text`, skipping any
 * positions inside `excludedRanges` (such as code fences, inline code, or
 * display math `$$...$$`).
 */
export function findStrictSingleDollarMathRanges(
  text: string,
  excludedRanges: readonly MathRange[] = [],
): MathRange[] {
  if (!text.includes("$")) return [];
  const ranges: MathRange[] = [];
  let i = text.indexOf("$");
  while (i !== -1) {
    const inside = excludedRanges.find((r) => i >= r.start && i < r.end);
    if (inside) {
      i = text.indexOf("$", inside.end);
      continue;
    }
    const match = matchSingleDollarMathAt(text, i);
    if (match) {
      ranges.push({ start: i, end: match.end });
      i = text.indexOf("$", match.end);
    } else {
      i = text.indexOf("$", i + 1);
    }
  }
  return ranges;
}

/**
 * Mask strict single-dollar inline math spans while preserving outer `$`
 * delimiters and exact string length (mirrors web's `maskInlineMathForEmStrong`).
 */
export function maskInlineMathForEmStrong(src: string): string {
  if (!src.includes("$")) return src;

  let out = "";
  let cursor = 0;
  let i = src.indexOf("$");
  while (i !== -1) {
    const match = matchSingleDollarMathAt(src, i);
    if (match) {
      out += src.slice(cursor, i);
      out += "$" + "a".repeat(match.end - i - 2) + "$";
      cursor = match.end;
      i = src.indexOf("$", match.end);
    } else {
      i = src.indexOf("$", i + 1);
    }
  }
  if (cursor === 0) return src;
  return out + src.slice(cursor);
}

const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*\r?$/;
const BARE_URL_STOP_RE = /[\s<>()[\]"']/;

/** Find matching inline-code closing backtick run before a blank paragraph break. */
function findInlineCodeEnd(
  text: string,
  openStart: number,
  ticks: number,
): number {
  const len = text.length;
  let i = openStart + ticks;
  while (i < len) {
    const ch = text.charCodeAt(i);
    // CommonMark inline code cannot cross a blank line.
    if (ch === 10) {
      let next = i + 1;
      while (next < len && (text.charCodeAt(next) === 32 || text.charCodeAt(next) === 9)) {
        next++;
      }
      if (next < len && (text.charCodeAt(next) === 10 || text.charCodeAt(next) === 13)) {
        return -1;
      }
      i++;
      continue;
    }
    if (ch === 96) {
      let runEnd = i + 1;
      while (runEnd < len && text.charCodeAt(runEnd) === 96) runEnd++;
      if (runEnd - i === ticks) return runEnd;
      i = runEnd;
      continue;
    }
    i++;
  }
  return -1;
}

/** Find closing unescaped `$$` for a `$$...$$` display math span. */
function findDisplayMathEnd(text: string, openStart: number): number {
  const len = text.length;
  let i = openStart + 2;
  while (i + 1 < len) {
    if (
      text.charCodeAt(i) === DOLLAR &&
      text.charCodeAt(i + 1) === DOLLAR &&
      !isEscaped(text, i)
    ) {
      // Ensure we don't stop inside a 3+ dollar run unless it's the end.
      let runEnd = i + 2;
      while (runEnd < len && text.charCodeAt(runEnd) === DOLLAR) runEnd++;
      if (runEnd - i === 2) return runEnd;
      i = runEnd;
      continue;
    }
    i++;
  }
  return -1;
}

/** Find end of markdown link/image destination `(...)` starting at `openParen`. */
function findLinkDestinationEnd(text: string, openParen: number): number {
  const len = text.length;
  let depth = 0;
  for (let i = openParen; i < len; i++) {
    const ch = text.charCodeAt(i);
    if (ch === BACKSLASH && i + 1 < len) {
      i++;
      continue;
    }
    if (ch === 10 && i + 1 < len && text.charCodeAt(i + 1) === 10) {
      return -1;
    }
    if (ch === 40) {
      depth++;
    } else if (ch === 41) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Escape every single `$` in prose that does NOT open a valid strict
 * single-dollar LaTeX math span into `\$`, so native `md4c` (`MD_FLAG_LATEXMATHSPANS`)
 * never pairs currency or shell variables into math spans.
 *
 * Skips verbatim:
 *   - fenced code blocks (`` ``` `` / `~~~`)
 *   - inline code spans (`` `...` ``)
 *   - display math spans (`$$...$$`)
 *   - valid strict single-dollar math spans (`$...$`)
 *   - markdown link destinations (`](...)`) and bare `http(s)://` URLs
 *   - already-escaped `\$` sequences (idempotent)
 */
export function escapeNonMathSingleDollars(text: string): string {
  // Fast path: the vast majority of comments contain no `$` at all.
  if (!text.includes("$")) return text;

  const len = text.length;
  let out = "";
  let chunkStart = 0;
  let i = 0;
  let atLineStart = true;

  const flushThrough = (end: number) => {
    if (end > chunkStart) {
      out += text.slice(chunkStart, end);
    }
  };

  while (i < len) {
    if (atLineStart) {
      const lineEndIdx = text.indexOf("\n", i);
      const lineEnd = lineEndIdx === -1 ? len : lineEndIdx;
      const line = text.slice(i, lineEnd);
      const openMatch = FENCE_OPEN_RE.exec(line);
      if (openMatch) {
        const marker = openMatch[1]!;
        const fenceChar = marker[0]!;
        const fenceLen = marker.length;
        const rest = line.slice(openMatch[0].length);
        // CommonMark: backtick fence info string cannot contain backticks.
        if (!(fenceChar === "`" && rest.includes("`"))) {
          let cursor = lineEndIdx === -1 ? len : lineEndIdx + 1;
          while (cursor < len) {
            const nextNl = text.indexOf("\n", cursor);
            const curEnd = nextNl === -1 ? len : nextNl;
            const curLine = text.slice(cursor, curEnd);
            const closeMatch = FENCE_CLOSE_RE.exec(curLine);
            cursor = nextNl === -1 ? len : nextNl + 1;
            if (
              closeMatch &&
              closeMatch[1]![0] === fenceChar &&
              closeMatch[1]!.length >= fenceLen
            ) {
              break;
            }
          }
          i = cursor;
          atLineStart = true;
          continue;
        }
      }
      atLineStart = false;
    }

    const ch = text.charCodeAt(i);

    if (ch === 10) {
      i++;
      atLineStart = true;
      continue;
    }

    // Preserve backslash escapes verbatim (`\$`, `` \` ``, `\\`, etc.) so the
    // transform is strictly idempotent and never double-escapes `\$`.
    if (ch === BACKSLASH) {
      if (i + 1 < len) {
        const nextCh = text.charCodeAt(i + 1);
        if (nextCh === 10) {
          i += 2;
          atLineStart = true;
          continue;
        }
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    // Skip inline code spans verbatim.
    if (ch === 96) {
      let ticks = 1;
      while (i + ticks < len && text.charCodeAt(i + ticks) === 96) ticks++;
      const closeEnd = findInlineCodeEnd(text, i, ticks);
      if (closeEnd !== -1) {
        i = closeEnd;
        atLineStart = i > 0 && text.charCodeAt(i - 1) === 10;
      } else {
        i += ticks;
      }
      continue;
    }

    // Skip markdown link/image destinations `](...)` so URLs with `$` stay intact.
    if (ch === 93 && i + 1 < len && text.charCodeAt(i + 1) === 40) {
      const destEnd = findLinkDestinationEnd(text, i + 1);
      if (destEnd !== -1) {
        i = destEnd;
        continue;
      }
    }

    // Skip bare http(s):// URLs so `$` inside query/path segments is never escaped.
    if (
      (ch === 104 || ch === 72) &&
      (text.slice(i, i + 8).toLowerCase() === "https://" ||
        text.slice(i, i + 7).toLowerCase() === "http://")
    ) {
      let urlEnd = i + 7;
      while (urlEnd < len && !BARE_URL_STOP_RE.test(text[urlEnd]!)) urlEnd++;
      i = urlEnd;
      continue;
    }

    if (ch === DOLLAR) {
      // Count consecutive `$` characters.
      let runEnd = i + 1;
      while (runEnd < len && text.charCodeAt(runEnd) === DOLLAR) runEnd++;
      const runLen = runEnd - i;

      if (runLen >= 2) {
        if (runLen === 2) {
          const displayEnd = findDisplayMathEnd(text, i);
          if (displayEnd !== -1) {
            i = displayEnd;
            atLineStart = i > 0 && text.charCodeAt(i - 1) === 10;
            continue;
          }
        }
        // Unclosed `$$` or 3+ `$` run: leave as-is (md4c only pairs equal-length
        // dollar runs, so it cannot pair with a single `$`).
        i = runEnd;
        continue;
      }

      const match = matchSingleDollarMathAt(text, i);
      if (match) {
        i = match.end;
        continue;
      }

      // Non-math single `$`: escape to `\$`.
      flushThrough(i);
      out += "\\$";
      i++;
      chunkStart = i;
      continue;
    }

    i++;
  }

  if (chunkStart === 0) return text;
  flushThrough(len);
  return out;
}
