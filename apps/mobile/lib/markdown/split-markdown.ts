/**
 * Hybrid-render segment splitter.
 *
 * react-native-enriched-markdown gives us native-quality rendering of
 * prose (paragraphs / headings / lists / quotes / tables / inline code /
 * links / mentions) but does NOT let us inject React for any leaf node
 * (see issues #54, #232, #246 — maintainer's stance is "no custom
 * renderers, ever, by design"). That blocks three product needs:
 *
 *   1. Shiki syntax-highlighted code blocks (web parity).
 *   2. Tap-to-lightbox on images.
 *   3. Horizontal scroll + copy button on code.
 *
 * Maintainer-endorsed workaround (issue #246): split the markdown at
 * those boundaries, render each fragment as its own enriched instance
 * for prose and as React for the rest. This file is that splitter.
 *
 * Strategy:
 *
 *   - Run `marked.lexer` (we already depend on it for preprocess).
 *   - Walk the top-level token list.
 *   - `code` token → emit a `code` segment.
 *   - `paragraph` token containing image tokens → split the paragraph
 *     at each image boundary. Each image becomes its own `image`
 *     segment; the surrounding text rejoins the prose stream. (RN's
 *     <Image> can't be inline in a <Text>, and tap-to-lightbox needs a
 *     Pressable wrapper that's not viable inside an attributed string
 *     anyway. GitHub mobile and Linear iOS both promote inline images
 *     to block-level — we follow.)
 *   - Every other block stays in the prose buffer and is handed to
 *     enriched verbatim via `token.raw`.
 *
 * Why not regex: code inside lists, indented code, paragraph-embedded
 * images, and consecutive code blocks without a blank line all have
 * boundaries regex can't reliably detect. marked.lexer already knows;
 * reuse it.
 *
 * Known trade-off: code blocks nested inside a list item stay with the
 * list and render via enriched (no Shiki). That's because the splitter
 * only inspects top-level tokens — descending into list/quote children
 * would force us to also re-serialise their surrounding markdown,
 * complicating prose reconstruction. Top-level code is the >95% case
 * for issue descriptions / comments; revisit if real content shows
 * otherwise.
 */
import { marked, type Tokens } from "marked";
import { LruCache } from "@/lib/lru-cache";
import { isStandaloneBlockMath, blockMathExpression } from "./block-math";

export type MarkdownSegment =
  | { type: "prose"; content: string }
  | { type: "code"; lang: string | undefined; code: string }
  | { type: "image"; uri: string; alt: string }
  | { type: "math"; code: string };

// Bounded cache for parsed segments: avoids re-running `marked.lexer` across
// FlashList cell recycles, issue re-entries, and repeated calls from find.
const SPLIT_CACHE_MAX = 512;
const SPLIT_CACHE_MAX_INPUT_LEN = 65_536;
const splitCache = new LruCache<string, readonly MarkdownSegment[]>(SPLIT_CACHE_MAX);

// Indented code block detector (4 leading spaces or a leading tab on any line).
const INDENTED_CODE_LINE_RE = /^(?: {4}|\t)/m;

/** Clear the splitMarkdown LRU cache (for tests and benchmarks). */
export function clearSplitMarkdownCache(): void {
  splitCache.clear();
}

/**
 * Uncached implementation of `splitMarkdown` (also exported for parity tests
 * against the fast-path + LRU wrapper).
 */
export function splitMarkdownUncached(input: string): MarkdownSegment[] {
  if (!input) return [];

  // Fast path: when input contains none of the constructs that can carve out a
  // non-prose segment (fenced code ``` / ~~~, indented code, display math $$,
  // or inline/block image ![), marked.lexer emits exclusively tokens whose raw
  // text rejoins the single prose buffer verbatim (after CRLF -> LF).
  if (
    !input.includes("```") &&
    !input.includes("~~~") &&
    !input.includes("$$") &&
    !input.includes("![") &&
    !INDENTED_CODE_LINE_RE.test(input)
  ) {
    const normalized = input.includes("\r")
      ? input.replace(/\r\n|\r/g, "\n")
      : input;
    const trimmed = normalized.replace(/^\s+|\s+$/g, "");
    return trimmed.length > 0 ? [{ type: "prose", content: trimmed }] : [];
  }

  const tokens = marked.lexer(input);
  const out: MarkdownSegment[] = [];
  let proseBuffer = "";

  const flushProse = () => {
    const trimmed = proseBuffer.replace(/^\s+|\s+$/g, "");
    if (trimmed.length > 0) {
      out.push({ type: "prose", content: trimmed });
    }
    proseBuffer = "";
  };

  for (const token of tokens) {
    if (token.type === "code") {
      flushProse();
      const t = token as Tokens.Code;
      // ```math fences upgrade to a math segment rendered through KaTeX
      // (MathBlock). Superset of web's fence map — web's isRichFenceLanguage
      // only knows mermaid/html and renders ```math as highlighted source —
      // but still whole-token exact: ```mathlib stays ordinary code.
      if (t.lang === "math") {
        out.push({ type: "math", code: t.text });
        continue;
      }
      out.push({
        type: "code",
        lang: t.lang ? t.lang : undefined,
        code: t.text,
      });
      continue;
    }

    if (token.type === "paragraph") {
      const para = token as Tokens.Paragraph;

      // A paragraph whose entire body is a `$$…$$` fence upgrades to a
      // block-math segment (mobile twin of web's blockMath tokenizer,
      // packages/views/editor/extensions/math.tsx:138-158). Inline `$$`
      // mixed with other text stays in prose — md4c renders it through the
      // latexMath span path, matching web's inline MathSpan behaviour.
      if (isStandaloneBlockMath(para.raw)) {
        flushProse();
        out.push({ type: "math", code: blockMathExpression(para.raw) });
        continue;
      }

      const inline = para.tokens ?? [];
      const hasImage = inline.some((t) => t.type === "image");

      if (!hasImage) {
        proseBuffer += para.raw;
        continue;
      }

      // Split paragraph at each image. Text fragments before/after each
      // image rejoin the prose buffer as their own short paragraph.
      let textBuffer = "";
      const flushText = () => {
        const trimmed = textBuffer.trim();
        if (trimmed.length > 0) {
          // Append as its own paragraph so enriched treats consecutive
          // fragments as separate blocks rather than running them together.
          proseBuffer += trimmed + "\n\n";
        }
        textBuffer = "";
      };

      for (const t of inline) {
        if (t.type === "image") {
          flushText();
          flushProse();
          const img = t as Tokens.Image;
          out.push({
            type: "image",
            uri: img.href,
            alt: img.text ?? "",
          });
        } else {
          textBuffer += (t as { raw?: string }).raw ?? "";
        }
      }
      flushText();
      continue;
    }

    // Every other top-level block (heading, list, blockquote, table,
    // hr, html, space, def, …) goes to prose verbatim via token.raw.
    proseBuffer += (token as { raw?: string }).raw ?? "";
  }

  flushProse();
  return out;
}

export function splitMarkdown(input: string): MarkdownSegment[] {
  if (!input) return [];

  if (input.length <= SPLIT_CACHE_MAX_INPUT_LEN) {
    const cached = splitCache.get(input);
    if (cached !== undefined) {
      return cached as MarkdownSegment[];
    }
    const result = splitMarkdownUncached(input);
    splitCache.set(input, result);
    return result;
  }

  return splitMarkdownUncached(input);
}
