import { describe, expect, it } from "vitest";
import { isProjectArchived, selectableProjects } from "./archive";

/**
 * Archive is ORTHOGONAL to status (web `projects/archive.ts`, MUL-8861): a
 * `completed` project may be archived or not, and a `planned` one can be
 * archived too. The only predicate is `archived_at`. These cases pin that,
 * because the tempting substitute — `status === "completed"` — silently
 * hides projects that are finished but still in use.
 */
describe("isProjectArchived", () => {
  it("is true only when archived_at carries a timestamp", () => {
    expect(isProjectArchived({ archived_at: "2026-11-01T00:00:00Z" })).toBe(true);
  });

  it("is false for null, undefined and a missing project", () => {
    expect(isProjectArchived({ archived_at: null })).toBe(false);
    expect(isProjectArchived({ archived_at: undefined })).toBe(false);
    expect(isProjectArchived(null)).toBe(false);
    expect(isProjectArchived(undefined)).toBe(false);
  });

  it("does not infer archive state from status", () => {
    // A completed-but-live project. Reading status here would hide it from
    // every list the picker feeds.
    expect(isProjectArchived({ archived_at: null, status: "completed" } as never)).toBe(false);
    // A planned project can be archived; reading status would keep offering it.
    expect(isProjectArchived({ archived_at: "2026-11-01T00:00:00Z", status: "planned" } as never)).toBe(
      true,
    );
  });
});

/**
 * The picker rule. Archived projects are no longer a choice, EXCEPT the one
 * already selected: without that exception an issue sitting in an archived
 * project opens its project picker showing "no project", and confirming that
 * picker would clear the field.
 */
describe("selectableProjects", () => {
  const live = { id: "live", archived_at: null };
  const archived = { id: "old", archived_at: "2026-11-01T00:00:00Z" };

  it("drops archived projects when nothing is selected", () => {
    expect(selectableProjects([live, archived]).map((p) => p.id)).toEqual(["live"]);
    expect(selectableProjects([live, archived], null).map((p) => p.id)).toEqual(["live"]);
  });

  it("keeps the selected archived project so the current value stays visible", () => {
    expect(selectableProjects([live, archived], "old").map((p) => p.id)).toEqual(["live", "old"]);
  });

  it("does not duplicate a live selection", () => {
    expect(selectableProjects([live, archived], "live").map((p) => p.id)).toEqual(["live"]);
  });

  it("preserves input order", () => {
    const a = { id: "a", archived_at: null };
    const b = { id: "b", archived_at: null };
    expect(selectableProjects([b, a]).map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("returns an empty list when every project is archived and none is selected", () => {
    expect(selectableProjects([archived])).toEqual([]);
  });
});
