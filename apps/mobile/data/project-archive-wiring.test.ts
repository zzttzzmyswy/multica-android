import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Wiring guards for the project-archive round (iteration 302).
 *
 * These read source text rather than render, because what they protect is a
 * property of the CALL SITE that a behavioural test would silently paper over:
 *
 *   1. `projectListOptions` must ask for archived projects. The list cache is
 *      also the id → project lookup for issue rows and breadcrumbs, so dropping
 *      the flag does not "hide archived projects from the browser" — it erases
 *      their names from every issue that belongs to them. A unit test of the
 *      query function with a mocked API cannot see the difference between
 *      "passed the flag" and "the mock returned them anyway".
 *
 *   2. The project picker must route its rows through `selectableProjects`.
 *      Reading `projects` directly keeps offering archived projects as a
 *      choice, which is the bug the flag in (1) makes possible.
 *
 * Both are the "read the file, assert the contract" pattern this repo already
 * uses for wiring (see `data/issue-blockers-wiring.test.ts`).
 */
const MOBILE_ROOT = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(MOBILE_ROOT, rel), "utf8");
}

/**
 * The file with every comment line dropped.
 *
 * Needed because these files DOCUMENT the literal they are required to contain:
 * `projectListOptions`'s docstring literally reads "`include_archived: true` is
 * not a preference". A plain `toMatch` on the raw source therefore passes even
 * after the argument is deleted — verified by mutation, which is how this helper
 * got here. Assertions about CODE run against this text; assertions about the
 * explanation run against the raw source.
 */
function readCode(rel: string): string {
  return read(rel)
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith("//") && !trimmed.startsWith("*") && !trimmed.startsWith("/*");
    })
    .join("\n");
}

describe("projectListOptions wiring", () => {
  const source = read("data/queries/projects.ts");

  it("asks the server for archived projects", () => {
    // The exact literal, against CODE (comments stripped — see `readCode`):
    // `include_archived: false` would satisfy a looser match, and the literal
    // also appears in this file's own docstring.
    expect(readCode("data/queries/projects.ts")).toMatch(/include_archived:\s*true/);
  });

  it("passes it as an argument to listProjects, not as a stray constant", () => {
    expect(source).toMatch(/api\.listProjects\(\{[^}]*include_archived:\s*true[^}]*\}\)/s);
  });

  it("explains why the flag is not optional", () => {
    // A future reader deleting the flag must find the blast radius stated here
    // rather than rediscovering it in production.
    expect(source).toMatch(/id → project lookup|breadcrumb/i);
  });
});

describe("project picker wiring", () => {
  const source = read("components/issue/pickers/project-picker-body.tsx");

  it("routes rows through selectableProjects", () => {
    expect(source).toContain("selectableProjects(");
  });

  it("passes the current value so a selected archived project stays visible", () => {
    // `selectableProjects(projects)` without the second argument hides the
    // selected archived project too, and the picker then reads "no project"
    // over an issue that has one.
    expect(source).toMatch(/selectableProjects\(\s*projects\s*,\s*value\?\.id/);
  });

  it("no longer iterates the raw project list for rows", () => {
    // The regression shape: someone reverts the iteration to `[...projects]`
    // and the archived filter silently disappears while every test passes.
    expect(source).not.toMatch(/\.\.\.projects\]\s*\n?\s*\.filter\(\(p\) =>\s*matchesNameOrPinyin/);
  });
});

describe("archive mutations wiring", () => {
  const source = read("data/mutations/projects.ts");

  it("archives and restores through the dedicated endpoints", () => {
    expect(source).toContain("api.archiveProject(");
    expect(source).toContain("api.restoreProject(");
  });

  it("patches both the list and the detail cache in each direction", () => {
    // Archiving that patches only the detail cache leaves the row sitting in
    // the live scope until the next refetch — the exact symptom this round
    // exists to remove.
    for (const fn of ["useArchiveProject", "useRestoreProject"]) {
      const start = source.indexOf(`export function ${fn}(`);
      expect(start).toBeGreaterThan(-1);
      const body = source.slice(start, source.indexOf("\nexport function", start + 1));
      expect(body).toContain("projectKeys.list(wsId)");
      expect(body).toContain("projectKeys.detail(wsId, projectId)");
      expect(body).toContain("applyArchiveState");
    }
  });

  it("restore does not resume autopilots", () => {
    // Restore clears the flag; the paused autopilots stay paused (web says so
    // in its own copy). A "helpful" autopilot call here would reverse an
    // explicit product decision.
    const start = source.indexOf("export function useRestoreProject(");
    const body = source.slice(start, source.indexOf("\nexport function", start + 1));
    expect(body).not.toMatch(/autopilot/i);
  });
});
