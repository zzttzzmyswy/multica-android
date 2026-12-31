/**
 * Block-math paragraph detection for the mobile markdown pipeline.
 *
 * Web (`v0.17.4-myswy.2`, commit `6317112916`) renders display math (`$$...$$`)
 * via KaTeX and strict single-dollar inline math (`$...$`) via
 * `packages/ui/markdown/math.ts` (`remarkStrictSingleDollarMath`). Mobile pairs
 * `lib/markdown/math.ts` (`escapeNonMathSingleDollars` in `preprocess.ts`) with
 * `md4c`'s `latexMath` flag so only valid strict single-dollar inline formulas
 * reach the native inline math renderer while currency/shell `$` stays prose.
 *
 * Block math, though, arrives at the splitter as a PARAGRAPH token whose whole
 * body is one `$$` fence — enriched's native md4c span parser does not promote
 * it to the AndroidMath block renderer. The splitter needs to recognise that
 * shape and hand the expression to a dedicated segment so the renderer can draw
 * it as a block equation.
 */
const BLOCK_MATH_RE = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$$/;

export function isStandaloneBlockMath(paragraphRaw: string): boolean {
  return BLOCK_MATH_RE.test(paragraphRaw.trim());
}

export function blockMathExpression(paragraphRaw: string): string {
  const match = paragraphRaw.trim().match(BLOCK_MATH_RE);
  return match?.[1]?.trim() ?? "";
}
