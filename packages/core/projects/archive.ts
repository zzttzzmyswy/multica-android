/**
 * Project archive rules — mobile's own copy of web's `projects/archive.ts`.
 *
 * Archive is **orthogonal to `status`** (MUL-8861). A `completed` project can
 * be archived or still live, and a `planned` one can be archived too. The only
 * predicate is `archived_at`: reading `status === "completed"` instead is the
 * edit that silently hides projects that are finished but still in use, and
 * keeps offering ones that were explicitly put away.
 *
 * Pure module, no React: the list scope filter, the picker and the detail
 * screen's notice all read it, and they must agree. The Node vitest lane covers
 * `packages/core` directly.
 *
 * Note the asymmetry with `blocked_by` ("absent is not the same as empty"):
 * there is no third state here. An old backend that omits `archived_at` means
 * "not archived" — a project cannot be archived invisibly, because archiving is
 * exactly what writes that column.
 */
import type { Project } from "../types";

/** An archived project stays readable but is no longer offered as a choice. */
export function isProjectArchived(
  project: Pick<Project, "archived_at"> | null | undefined,
): boolean {
  return !!project?.archived_at;
}

/**
 * The projects a picker should offer: everything not archived, plus the
 * currently selected one so an issue already in an archived project still
 * shows its value.
 *
 * The `selectedId` branch is not optional. Without it an issue sitting in an
 * archived project opens its picker reading "no project"; confirming that
 * picker would then clear the field — a read that lies about the current value
 * and invites the user to destroy it.
 */
export function selectableProjects<T extends Pick<Project, "id" | "archived_at">>(
  projects: readonly T[],
  selectedId?: string | null,
): T[] {
  return projects.filter((p) => !isProjectArchived(p) || p.id === selectedId);
}
