import { describe, expect, it } from "vitest";
import type { Project } from "@multica/core/types";
import { applyArchiveState } from "./project-archive-cache";

/**
 * Archive / restore cache patches (iteration 302).
 *
 * Both directions write ONE field — `archived_at` — and that is the whole
 * contract: `status` is untouched because archive is orthogonal to it, and
 * `archived_by_*` is set/cleared alongside so a row's "who put this away" line
 * does not outlive the archive.
 *
 * Pure so the Node vitest lane covers it: the mutations below apply the same
 * function to the list and the detail cache, and a regression here would show
 * up as a project that stays visible after archiving until the next refetch
 * (or worse, disappears and never comes back after restore).
 */
function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "p1",
    workspace_id: "ws",
    title: "Project",
    description: null,
    icon: null,
    status: "in_progress",
    priority: "none",
    lead_type: null,
    lead_id: null,
    start_date: null,
    due_date: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    issue_count: 3,
    done_count: 1,
    resource_count: 0,
    archived_at: null,
    archived_by_type: null,
    archived_by_id: null,
    ...overrides,
  };
}

describe("applyArchiveState — archiving", () => {
  it("stamps archived_at and the actor, leaving status alone", () => {
    const out = applyArchiveState(
      project({ status: "completed" }),
      { archived: true, at: "2026-11-29T00:00:00Z", byType: "member", byId: "u1" },
    );
    expect(out.archived_at).toBe("2026-11-29T00:00:00Z");
    expect(out.archived_by_type).toBe("member");
    expect(out.archived_by_id).toBe("u1");
    // Archive is orthogonal to status (MUL-8861) — a `completed` project that
    // is archived is still `completed`.
    expect(out.status).toBe("completed");
  });

  it("does not mutate the input project", () => {
    const before = project();
    applyArchiveState(before, {
      archived: true,
      at: "2026-11-29T00:00:00Z",
      byType: "member",
      byId: "u1",
    });
    expect(before.archived_at).toBeNull();
  });

  it("re-archiving an already-archived project keeps the new timestamp", () => {
    const out = applyArchiveState(
      project({ archived_at: "2026-01-01T00:00:00Z" }),
      { archived: true, at: "2026-11-29T00:00:00Z", byType: "agent", byId: "a1" },
    );
    expect(out.archived_at).toBe("2026-11-29T00:00:00Z");
    expect(out.archived_by_type).toBe("agent");
  });
});

describe("applyArchiveState — restoring", () => {
  it("clears archived_at and the actor but keeps status", () => {
    const out = applyArchiveState(
      project({
        status: "completed",
        archived_at: "2026-11-01T00:00:00Z",
        archived_by_type: "member",
        archived_by_id: "u1",
      }),
      { archived: false },
    );
    expect(out.archived_at).toBeNull();
    // A stale `archived_by_id` would make the restored row claim someone put
    // it away when nobody has, so it must be cleared with the flag.
    expect(out.archived_by_type).toBeNull();
    expect(out.archived_by_id).toBeNull();
    expect(out.status).toBe("completed");
  });

  it("restoring a live project is a no-op on archive fields", () => {
    const out = applyArchiveState(project(), { archived: false });
    expect(out.archived_at).toBeNull();
    expect(out.archived_by_type).toBeNull();
    expect(out.archived_by_id).toBeNull();
  });

  it("does not resurrect paused autopilots or touch counts", () => {
    // Restore only clears the flag. The mutation deliberately carries no
    // autopilot state, so nothing here can imply they resumed.
    const out = applyArchiveState(
      project({ archived_at: "2026-11-01T00:00:00Z", issue_count: 5, done_count: 2 }),
      { archived: false },
    );
    expect(out.issue_count).toBe(5);
    expect(out.done_count).toBe(2);
  });
});
