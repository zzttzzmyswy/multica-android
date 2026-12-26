import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "../..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("Workspace Docs end-to-end mobile wiring", () => {
  it("exposes Docs entry in the More popover", () => {
    const src = code("components/nav/more-tab-dropdown.tsx");
    expect(src).toContain('labelKey: "nav.docs"');
    expect(src).toContain('path: "/more/docs"');
  });

  it("mounts useDocsRealtime and registers all Docs routes in workspace layout", () => {
    const layout = code("app/(app)/[workspace]/_layout.tsx");
    expect(layout).toContain("useDocsRealtime()");
    expect(layout).toContain('name="more/docs"');
    expect(layout).toContain('name="docs/[id]"');
    expect(layout).toContain('name="docs/[id]/edit"');
    expect(layout).toContain('name="docs/[id]/comments"');
    expect(layout).toContain('name="docs/[id]/history"');
  });

  it("forwards AbortSignal in every Docs queryFn", () => {
    const queries = code("data/queries/docs.ts");
    expect(queries).not.toMatch(/queryFn:\s*\(\s*\)\s*=>/);
    const signalMatches = queries.match(/queryFn:\s*\(\{\s*signal\s*\}\)/g) ?? [];
    expect(signalMatches.length).toBeGreaterThanOrEqual(6);
  });

  it("routes mention://doc/<id> and same-origin doc links in-app inside Markdown", () => {
    const md = code("lib/markdown/markdown.tsx");
    expect(md).toContain('type === "doc"');
    expect(md).toContain("router.push(`/${wsSlug}/docs/${id}`)");
    expect(md).toContain("parseWorkspaceEntityLink");
    expect(md).toContain("entityRoutePath");
  });

  it("enforces baseRevision + 409 conflict UI in the doc editor without silent overwrite", () => {
    const edit = code("app/(app)/[workspace]/docs/[id]/edit.tsx");
    expect(edit).toContain("baseRevision: openedRevision");
    expect(edit).toContain("isDocRevisionConflict");
    expect(edit).toContain("docs.editor.conflictBanner");
    expect(edit).toContain("docs.editor.reload");
  });

  it("restores versions via PATCH action: restore + actionRef + baseRevision", () => {
    const history = code("app/(app)/[workspace]/docs/[id]/history.tsx");
    expect(history).toContain('action: "restore"');
    expect(history).toContain("actionRef: versionNumber");
    expect(history).toContain("baseRevision:");
  });

  it("uses FlashList on all Docs list surfaces for scroll performance", () => {
    for (const rel of [
      "app/(app)/[workspace]/more/docs.tsx",
      "app/(app)/[workspace]/docs/[id]/comments.tsx",
      "app/(app)/[workspace]/docs/[id]/history.tsx",
      "components/docs/doc-move-modal.tsx",
    ]) {
      expect(code(rel), `${rel} should use FlashList`).toContain("<FlashList");
    }
  });
});
