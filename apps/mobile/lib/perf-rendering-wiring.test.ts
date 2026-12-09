/**
 * Performance regression guard for iteration 313 (MYS-3385).
 *
 * Pins the architectural invariants that keep ultra-long issues (MYS-2293:
 * 97 sub-issues + 249 timeline entries + 100 attachments) smooth on device:
 *
 *   1. Sub-issues are virtualized inside FlashList rather than mounted all at
 *      once inside `ListHeaderComponent`.
 *   2. FlashList bounds its recycle pool (`maxItemsInRecyclePool`) and wraps
 *      rows in `TimelineSharedProvider` so per-row hooks do not mount 16–35
 *      TanStack Query / Mutation observers per comment cell.
 *   3. Closed modal sheets (`ThreadNavSheet`, `DeliverablesOverviewSheet`,
 *      `FullscreenPreview`) short-circuit before computing lists or building
 *      offscreen element trees.
 *   4. Hot list-row and markdown components stay wrapped in `React.memo`.
 *   5. `activityBlockIndex` stays inside `createLazyFindIndex` (off the open
 *      path), and `ImageSequenceProvider` evaluates lazily on tap.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("issue detail performance guards (iter 313)", () => {
  it("virtualizes sub-issues inside TimelineList FlashList and bounds recycle pool", () => {
    const timeline = code("components/issue/timeline-list.tsx");
    expect(timeline).toContain('kind: "subissue-row"');
    expect(timeline).toContain('kind: "subissue-stage"');
    expect(timeline).toContain('kind: "subissue-header"');
    expect(timeline).toContain("maxItemsInRecyclePool={");
    expect(timeline).toContain("drawDistance={");
    expect(timeline).toContain("<TimelineSharedProvider");
    // Must not regress to mounting all sub-issues unvirtualized inside ListHeader.
    expect(timeline).not.toContain("<IssueChildrenSection");
  });

  it("short-circuits closed modal sheets before computing rows", () => {
    expect(code("components/issue/thread-nav-sheet.tsx")).toMatch(
      /if\s*\(!props\.visible\)\s*return null;/,
    );
    expect(code("components/issue/deliverables-overview-sheet.tsx")).toMatch(
      /if\s*\(!props\.visible\)\s*return null;/,
    );
    expect(code("lib/rich-content/fullscreen-preview.tsx")).toMatch(
      /if\s*\(!visible\)\s*return null;/,
    );
  });

  it("keeps activityBlockIndex lazy via buildActivityBlocks inside createLazyFindIndex", () => {
    const screen = code("app/(app)/[workspace]/issue/[id].tsx");
    expect(screen).toMatch(
      /const buildActivityBlocks = useCallback\(\s*\(\)\s*=>\s*activityBlockIndex\(/,
    );
    expect(screen).toMatch(
      /createLazyFindIndex\(\(\)\s*=>\s*\{[\s\S]*?buildActivityBlocks\(\)/,
    );
  });

  it("keeps ImageSequenceProvider lazy via useImageSequenceGetter", () => {
    expect(code("lib/markdown/image-sequence.tsx")).toContain(
      "export function useImageSequenceGetter",
    );
    expect(code("lib/markdown/markdown-image.tsx")).toContain(
      "useImageSequenceGetter()",
    );
  });

  it("keeps hot list-row and markdown components wrapped in React.memo", () => {
    const files = [
      "components/issue/comment-card.tsx",
      "components/issue/activity-row.tsx",
      "components/issue/reaction-bar.tsx",
      "components/issue/comment-attachment-list.tsx",
      "components/issue/issue-row.tsx",
      "components/ui/actor-avatar.tsx",
      "lib/markdown/markdown.tsx",
      "lib/markdown/code-block.tsx",
      "lib/markdown/markdown-image.tsx",
    ];
    for (const rel of files) {
      expect(code(rel), `${rel} should use memo()`).toMatch(/=\s*memo\(/);
    }
  });
});
