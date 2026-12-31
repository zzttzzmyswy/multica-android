import { describe, expect, it } from "vitest";
import {
  escapeNonMathSingleDollars,
  findStrictSingleDollarMathRanges,
  maskInlineMathForEmStrong,
  matchSingleDollarMathAt,
} from "./math";
import { findCodeRanges, isInsideCode } from "./linkify";
import { preprocessIssueIdentifiers } from "./issue-identifiers";
import { preprocessMobileMarkdown } from "./preprocess";

describe("matchSingleDollarMathAt (parity with web v0.17.4-myswy.2)", () => {
  it.each([
    ["$\\text{BW}_{\\text{DDR}}$", 0, "\\text{BW}_{\\text{DDR}}"],
    ["$C_{\\text{TIU}}$", 0, "C_{\\text{TIU}}"],
    ["$B^*$", 0, "B^*"],
    ["$B^* \\approx \\mathbf{89}$", 0, "B^* \\approx \\mathbf{89}"],
    ["带宽$\\text{BW}$测试", 2, "\\text{BW}"],
    ["**固定开销 $T_{\\text{oh}}$ / 拐点 $B^*$**", 7, "T_{\\text{oh}}"],
    ["Price $\\$5 + \\$3 = \\$8$ total", 6, "\\$5 + \\$3 = \\$8"],
    ["Line break $a\\\\$ ok", 11, "a\\\\"],
    ["Italic _$x$_ ok", 8, "x"],
    ["Ratio $x$/$y$", 6, "x"],
    ["Ratio $x$/$y$", 10, "y"],
  ])("matches valid single-dollar math in %j at %i", (text, index, expected) => {
    const match = matchSingleDollarMathAt(text, index);
    expect(match).not.toBeNull();
    expect(match?.expression).toBe(expected);
  });

  it.each([
    ["Revenue ≈ $120/mo gross (~$85 net of fees)", 10],
    ["Revenue increased from $100~$120 in Q1", 23],
    ["Budget is $50 and $60", 10],
    ["European 100$, 200$", 12],
    ["Currency US$100 to US$200", 11],
    ["echo $HOME/$PATH", 5],
    ["PATH=$HOME/bin:$PATH", 5],
    ['echo "$HOME" "$PATH"', 6],
    ['echo "${HOME}/${PATH}"', 6],
    ["echo $A/$_VAR", 5],
    ["Budget $100（$\\alpha$）", 7],
    ["Costs $100 when $x = 1$", 6],
    ["Spaces $ x + y $", 7],
    ["Double $$x$$", 7],
    ["Trailing double $x$$", 16],
    ["Escaped \\$x$", 9],
    ["Multiline $x\ny$", 10],
    ["Identifier foo$bar$", 14],
  ])("rejects non-math or boundary-invalid dollar in %j at %i", (text, index) => {
    expect(matchSingleDollarMathAt(text, index)).toBeNull();
  });

  it("respects prevChar when matching from a sliced tail at index 0", () => {
    expect(matchSingleDollarMathAt("$x$", 0, "o")).toBeNull();
    expect(matchSingleDollarMathAt("$x$", 0, "0")).toBeNull();
    expect(matchSingleDollarMathAt("$x$", 0, "$")).toBeNull();
    expect(matchSingleDollarMathAt("$x$", 0, "宽")).toEqual({
      end: 3,
      expression: "x",
    });
    expect(matchSingleDollarMathAt("$x$", 0, " ")).toEqual({
      end: 3,
      expression: "x",
    });
    expect(matchSingleDollarMathAt("$x$", 0, "*")).toEqual({
      end: 3,
      expression: "x",
    });
  });
});

describe("maskInlineMathForEmStrong", () => {
  it("masks inner math characters while keeping string length and outer $ intact", () => {
    const input = "**固定开销 $T_{\\text{oh}}$ / 拐点 $B^*$**";
    const masked = maskInlineMathForEmStrong(input);
    expect(masked.length).toBe(input.length);
    expect(masked).toBe("**固定开销 $aaaaaaaaaaaaa$ / 拐点 $aaa$**");
  });

  it("leaves currency and shell text unchanged", () => {
    const input = "Costs $100~$120 with $HOME/$PATH";
    expect(maskInlineMathForEmStrong(input)).toBe(input);
  });
});

describe("findStrictSingleDollarMathRanges", () => {
  it("returns only strict single-dollar math ranges and respects excludedRanges", () => {
    const text = "Cost $100~$200, code `$z$`, formula $x + y$ and $\\alpha$";
    const codeStart = text.indexOf("`$z$`");
    const ranges = findStrictSingleDollarMathRanges(text, [
      { start: codeStart, end: codeStart + 5 },
    ]);
    expect(ranges.map((r) => text.slice(r.start, r.end))).toEqual([
      "$x + y$",
      "$\\alpha$",
    ]);
  });
});

describe("escapeNonMathSingleDollars", () => {
  it("preserves valid strict single-dollar math verbatim", () => {
    const cases = [
      "带宽$\\text{BW}$测试",
      "**固定开销 $T_{\\text{oh}}$ / 拐点 $B^*$**",
      "Price $\\$5 + \\$3 = \\$8$ total",
      "Italic _$x$_ ok",
      "Ratio $x$/$y$",
      "Line break $a\\\\$ ok",
      "| 列 | $B^* \\approx \\mathbf{89}$ |",
    ];
    for (const input of cases) {
      expect(escapeNonMathSingleDollars(input)).toBe(input);
    }
  });

  it("escapes currency and shell variable single dollars so md4c does not pair them", () => {
    expect(escapeNonMathSingleDollars("Revenue increased from $100~$120 in Q1")).toBe(
      "Revenue increased from \\$100~\\$120 in Q1",
    );
    expect(escapeNonMathSingleDollars("Budget is $50 and $60")).toBe(
      "Budget is \\$50 and \\$60",
    );
    expect(escapeNonMathSingleDollars("Currency US$100 to US$200")).toBe(
      "Currency US\\$100 to US\\$200",
    );
    expect(escapeNonMathSingleDollars("European 100$, 200$")).toBe(
      "European 100\\$, 200\\$",
    );
    expect(escapeNonMathSingleDollars("echo $HOME/$PATH")).toBe(
      "echo \\$HOME/\\$PATH",
    );
    expect(escapeNonMathSingleDollars('echo "${HOME}/${PATH}"')).toBe(
      'echo "\\${HOME}/\\${PATH}"',
    );
    expect(escapeNonMathSingleDollars('echo "$A" "$B"')).toBe(
      'echo "\\$A" "\\$B"',
    );
    expect(escapeNonMathSingleDollars("echo $A/$_VAR")).toBe(
      "echo \\$A/\\$_VAR",
    );
  });

  it("escapes preceding currency while preserving following valid inline math", () => {
    expect(escapeNonMathSingleDollars("Budget $100（$\\alpha$）")).toBe(
      "Budget \\$100（$\\alpha$）",
    );
    expect(escapeNonMathSingleDollars("Costs $100 when $x = 1$")).toBe(
      "Costs \\$100 when $x = 1$",
    );
    expect(escapeNonMathSingleDollars("| 价格 | $100~$120 | 公式 | $x^2$ |")).toBe(
      "| 价格 | \\$100~\\$120 | 公式 | $x^2$ |",
    );
  });

  it("leaves fenced code blocks, inline code, display math, and URLs untouched", () => {
    const fenced = "```bash\necho $HOME/$PATH\necho $100 and $200\n```";
    expect(escapeNonMathSingleDollars(fenced)).toBe(fenced);

    const tildeFence = "~~~\necho $HOME/$PATH\n~~~";
    expect(escapeNonMathSingleDollars(tildeFence)).toBe(tildeFence);

    const inlineCode = "Run `echo $HOME/$PATH` and `` $100 and $200 `` now";
    expect(escapeNonMathSingleDollars(inlineCode)).toBe(inlineCode);

    const displayMath = "$$\nE = mc^2\n$$\ninline $$a + b$$";
    expect(escapeNonMathSingleDollars(displayMath)).toBe(displayMath);

    const bareUrl = "Visit https://example.com/$foo/$bar for details";
    expect(escapeNonMathSingleDollars(bareUrl)).toBe(bareUrl);

    const mdLink = "See [cost $100 and $200](https://example.com/$a/$b) now";
    expect(escapeNonMathSingleDollars(mdLink)).toBe(
      "See [cost \\$100 and \\$200](https://example.com/$a/$b) now",
    );
  });

  it("is strictly idempotent and never double-escapes already-escaped \\$", () => {
    const inputs = [
      "Revenue $100~$120 and $x + y$ and \\$50",
      "Budget $100（$\\alpha$） and echo $HOME/$PATH",
      "Price $\\$5 + \\$3 = \\$8$ and \\$100",
      "```sh\necho $HOME\n```\n`$A` $100 vs $200 $$x$$",
    ];
    for (const input of inputs) {
      const once = escapeNonMathSingleDollars(input);
      const twice = escapeNonMathSingleDollars(once);
      expect(twice).toBe(once);
    }
  });

  it("does not touch strings without $ (fast path)", () => {
    const plain = "Plain markdown **bold** and `code`";
    expect(escapeNonMathSingleDollars(plain)).toBe(plain);
  });
});

describe("linkify / issue-identifiers / preprocessMobileMarkdown integration", () => {
  const ID = "01a12e65-9ed5-7e40-a2f1-363fdea817bc";
  const resolved = new Map([["MUL-123", ID], ["DDR-4", ID]]);

  it("autolinks issue identifiers between currency amounts while protecting identifiers inside strict math", () => {
    expect(
      preprocessIssueIdentifiers(
        "Cost $100 for MUL-123 vs $200 and $\\text{DDR-4}$",
        resolved,
      ),
    ).toBe(
      `Cost $100 for [MUL-123](mention://issue/${ID}) vs $200 and $\\text{DDR-4}$`,
    );
  });

  it("does not treat inline code containing $ as math in findCodeRanges", () => {
    const text = "Run `$x$` then MUL-123";
    const ranges = findCodeRanges(text);
    expect(isInsideCode(text.indexOf("x"), ranges)).toBe(true);
    expect(isInsideCode(text.indexOf("MUL-123"), ranges)).toBe(false);
  });

  it("runs preprocessSkillLinks before escapeNonMathSingleDollars so skill links stay backticked", () => {
    const md = "Use [$deploy](slash://skill/s1) for $100~$200 with $E=mc^2$";
    expect(preprocessMobileMarkdown(md)).toBe(
      "Use [`$deploy`](slash://skill/s1) for \\$100~\\$200 with $E=mc^2$",
    );
  });
});
