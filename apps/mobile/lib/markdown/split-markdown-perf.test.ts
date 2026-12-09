import { describe, expect, it } from "vitest";
import { marked, type Tokens } from "marked";
import {
  clearSplitMarkdownCache,
  splitMarkdown,
  type MarkdownSegment,
} from "./split-markdown";
import { isStandaloneBlockMath, blockMathExpression } from "./block-math";
import {
  clearIdentifierScanCache,
  collectIssueIdentifiers,
  preprocessIssueIdentifiers,
} from "./issue-identifiers";
import {
  deserializeResolvedPairs,
  serializeResolvedPairs,
  toResolvedMap,
} from "@/lib/issue-identifier-pairs";

/** Reference implementation using unconditional marked.lexer (pre-iter313). */
function referenceSplitMarkdown(input: string): MarkdownSegment[] {
  if (!input) return [];
  const tokens = marked.lexer(input);
  const out: MarkdownSegment[] = [];
  let proseBuffer = "";
  const flushProse = () => {
    const trimmed = proseBuffer.replace(/^\s+|\s+$/g, "");
    if (trimmed.length > 0) out.push({ type: "prose", content: trimmed });
    proseBuffer = "";
  };
  for (const token of tokens) {
    if (token.type === "code") {
      flushProse();
      const t = token as Tokens.Code;
      if (t.lang === "math") {
        out.push({ type: "math", code: t.text });
        continue;
      }
      out.push({ type: "code", lang: t.lang ? t.lang : undefined, code: t.text });
      continue;
    }
    if (token.type === "paragraph") {
      const para = token as Tokens.Paragraph;
      if (isStandaloneBlockMath(para.raw)) {
        flushProse();
        out.push({ type: "math", code: blockMathExpression(para.raw) });
        continue;
      }
      const inline = para.tokens ?? [];
      if (!inline.some((t) => t.type === "image")) {
        proseBuffer += para.raw;
        continue;
      }
      let textBuffer = "";
      const flushText = () => {
        const trimmed = textBuffer.trim();
        if (trimmed.length > 0) proseBuffer += trimmed + "\n\n";
        textBuffer = "";
      };
      for (const t of inline) {
        if (t.type === "image") {
          flushText();
          flushProse();
          const img = t as Tokens.Image;
          out.push({ type: "image", uri: img.href, alt: img.text ?? "" });
        } else {
          textBuffer += (t as { raw?: string }).raw ?? "";
        }
      }
      flushText();
      continue;
    }
    proseBuffer += (token as { raw?: string }).raw ?? "";
  }
  flushProse();
  return out;
}

describe("splitMarkdown fast-path and LRU cache parity", () => {
  const cases = [
    "",
    "   \n\t\n  ",
    "Simple paragraph with **bold** and `inline code`.",
    "# Heading\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- [x] done\n- [ ] todo",
    "Windows\r\nline\r\nendings\r\n\r\n> quote",
    "Before\n\n```ts\nconst x = 1;\n```\n\nAfter",
    "Tilde fence:\n\n~~~py\nprint(1)\n~~~",
    "Indented code:\n\n    const indented = true;\n\nEnd",
    "Tab indented:\n\n\tconst tabbed = true;",
    "Inline image ![alt](https://example.com/a.png) and text.",
    "Math:\n\n$$E = mc^2$$\n\nDone.",
    "Inline math $a+b$ stays prose.",
    "[ref]: https://example.com\n\nSee [ref].",
    "<div>raw html</div>\n\nNext paragraph",
  ];

  it("matches unconditional marked.lexer output byte-for-byte on every shape", () => {
    clearSplitMarkdownCache();
    for (const sample of cases) {
      const expected = referenceSplitMarkdown(sample);
      const cold = splitMarkdown(sample);
      const warm = splitMarkdown(sample);
      expect(cold).toEqual(expected);
      expect(warm).toEqual(expected);
    }
  });

  it("reuses cached identifier scans across collect and preprocess", () => {
    clearIdentifierScanCache();
    const text = "Fixes MYS-100 and MYS-200, ignores `MYS-300` and MYS-100 again.";
    expect(collectIssueIdentifiers(text)).toEqual(["MYS-100", "MYS-200"]);
    const resolved = new Map([
      ["MYS-100", "uuid-100"],
      ["MYS-200", "uuid-200"],
    ]);
    expect(preprocessIssueIdentifiers(text, resolved)).toBe(
      "Fixes [MYS-100](mention://issue/uuid-100) and [MYS-200](mention://issue/uuid-200), ignores `MYS-300` and [MYS-100](mention://issue/uuid-100) again.",
    );
  });

  it("handles empty identifier pair keys safely without JSON.parse throwing", () => {
    expect(serializeResolvedPairs([], [])).toBe("[]");
    expect(deserializeResolvedPairs("[]")).toEqual([]);
    expect(deserializeResolvedPairs("")).toEqual([]);
    expect(toResolvedMap("[]").size).toBe(0);
    expect(toResolvedMap("").size).toBe(0);
  });
});
