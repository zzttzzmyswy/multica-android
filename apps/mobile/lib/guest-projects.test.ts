/**
 * Guest project selection — validation and draft algebra (iteration 309).
 *
 * The two bounds asserted here are the server's own
 * (`server/internal/handler/guest.go:29,249`), so a test failure means the two
 * clients disagree about what a legal guest looks like, not merely that a copy
 * changed.
 */
import { describe, expect, it } from "vitest";
import type { Project } from "@multica/core/types";
import {
  MAX_GUEST_PROJECTS,
  canSaveGuestProjects,
  remainingProjects,
  shareableProjects,
  toggleProject,
  validateGuestProjects,
} from "@/lib/guest-projects";

const project = (id: string, archived = false): Project =>
  ({
    id,
    name: id,
    archived_at: archived ? "2026-01-01T00:00:00Z" : null,
  }) as unknown as Project;

const KNOWN = ["p1", "p2", "p3"];

describe("the ceiling matches the server's maxGuestProjects", () => {
  it("is 100", () => {
    // guest.go:29 `const maxGuestProjects = 100`.
    expect(MAX_GUEST_PROJECTS).toBe(100);
  });
});

describe("validateGuestProjects enforces the server's floor", () => {
  it("rejects an empty selection", () => {
    // guest.go: "a guest needs at least one project" → 400.
    const result = validateGuestProjects([], KNOWN);
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("none-selected");
  });

  it("rejects a selection of only empty ids", () => {
    // A picker that yields "" for a cleared row must not count as one project.
    const result = validateGuestProjects(["", ""], KNOWN);
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("none-selected");
  });

  it("accepts one project", () => {
    expect(validateGuestProjects(["p1"], KNOWN)).toEqual({
      ok: true,
      projectIds: ["p1"],
      problem: null,
    });
  });

  it("accepts the whole known set", () => {
    expect(validateGuestProjects(KNOWN, KNOWN).ok).toBe(true);
  });
});

describe("validateGuestProjects enforces the server's ceiling", () => {
  const many = Array.from({ length: MAX_GUEST_PROJECTS + 1 }, (_, i) => `p${i}`);
  const manySet = new Set(many);

  it("rejects one over the ceiling", () => {
    const result = validateGuestProjects(many, manySet);
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("too-many");
  });

  it("accepts exactly the ceiling", () => {
    expect(validateGuestProjects(many.slice(0, MAX_GUEST_PROJECTS), manySet).ok).toBe(
      true,
    );
  });

  it("does not count a duplicated id toward the ceiling", () => {
    // A set of 100 distinct projects, each named twice, is still 100 projects.
    const doubled = many.slice(0, MAX_GUEST_PROJECTS).flatMap((id) => [id, id]);
    const result = validateGuestProjects(doubled, manySet);
    expect(result.ok).toBe(true);
    expect(result.projectIds).toHaveLength(MAX_GUEST_PROJECTS);
  });
});

describe("validateGuestProjects rejects a project the server would not know", () => {
  it("reports unknown-project", () => {
    const result = validateGuestProjects(["p1", "gone"], KNOWN);
    expect(result.ok).toBe(false);
    expect(result.problem).toBe("unknown-project");
  });

  it("de-duplicates while preserving selection order", () => {
    const result = validateGuestProjects(["p3", "p1", "p3"], KNOWN);
    expect(result.projectIds).toEqual(["p3", "p1"]);
  });
});

describe("shareableProjects drops archived ones", () => {
  it("keeps only live projects", () => {
    // Web's `useShareableProjects` filters `!project.archived_at`; an archived
    // project cannot be shared, and offering it would 400 at submit.
    const list = [project("p1"), project("p2", true)];
    expect(shareableProjects(list).map((p) => p.id)).toEqual(["p1"]);
  });
});

describe("toggleProject", () => {
  it("adds at the end", () => {
    expect(toggleProject(["p1"], "p2")).toEqual(["p1", "p2"]);
  });

  it("removes when present", () => {
    expect(toggleProject(["p1", "p2"], "p1")).toEqual(["p2"]);
  });

  it("does not mutate the input", () => {
    const input = ["p1"];
    toggleProject(input, "p2");
    expect(input).toEqual(["p1"]);
  });
});

describe("remainingProjects", () => {
  it("lists what can still be added", () => {
    const list = [project("p1"), project("p2"), project("p3")];
    expect(remainingProjects(list, ["p2"]).map((p) => p.id)).toEqual(["p1", "p3"]);
  });

  it("is empty when everything is chosen", () => {
    const list = [project("p1")];
    expect(remainingProjects(list, ["p1"])).toEqual([]);
  });
});

describe("canSaveGuestProjects is the confirm button's enablement", () => {
  it("is false on an empty draft", () => {
    expect(canSaveGuestProjects([], KNOWN)).toBe(false);
  });

  it("is true once a real project is chosen", () => {
    expect(canSaveGuestProjects(["p1"], KNOWN)).toBe(true);
  });
});
