/**
 * Guest project selection — the pure half of web's `GuestProjectsField`
 * (`web/main:packages/views/settings/components/guest-projects.tsx`) and the
 * write it feeds.
 *
 * A guest (MUL-9420) sees ONLY the projects an admin shares with it, and the
 * server enforces a floor and a ceiling that the UI must therefore never let a
 * user cross:
 *
 * ```go
 * // server/internal/handler/guest.go, parseGuestProjectIDs
 * if len(raw) == 0 { "a guest needs at least one project" }   // 400
 * if len(raw) > maxGuestProjects (100) { "too many projects" } // 400
 * ```
 *
 * Those two numbers are the whole validation contract, plus two client-side
 * concerns the server does not cover: reports must not ask for archived
 * projects (web filters `!project.archived_at` — an archived project cannot be
 * shared), and a selection is a SET, so duplicates are dropped rather than
 * inflating the count toward the ceiling.
 */
import type { Project } from "@multica/core/types";

/** Mirrors the server's `maxGuestProjects` (guest.go:29). */
export const MAX_GUEST_PROJECTS = 100;

export type GuestProjectsProblem =
  | "none-selected"
  | "too-many"
  | "unknown-project";

export interface GuestProjectsValidation {
  ok: boolean;
  /** The de-duplicated ids in selection order — what would be sent. */
  projectIds: string[];
  problem: GuestProjectsProblem | null;
}

/** Projects an admin can share: the live ones (web's `useShareableProjects`). */
export function shareableProjects(projects: readonly Project[]): Project[] {
  return projects.filter((project) => !project.archived_at);
}

/**
 * Validate a guest's project selection against what the server accepts.
 *
 * `knownProjectIds` is the shareable set: a selection naming a project outside
 * it would be a stale row (archived between render and submit) or a tampered
 * one, and the server answers "project not found" rather than silently
 * dropping it. Reporting that here keeps the message specific.
 */
export function validateGuestProjects(
  selected: readonly string[],
  knownProjectIds: Iterable<string>,
): GuestProjectsValidation {
  // De-duplicate first: the same project added twice is one project, and
  // counting it twice would trip the ceiling for a legal selection.
  const projectIds = [...new Set(selected.filter((id) => id.length > 0))];
  const known = new Set(knownProjectIds);

  if (projectIds.length === 0) {
    return { ok: false, projectIds, problem: "none-selected" };
  }
  if (projectIds.length > MAX_GUEST_PROJECTS) {
    return { ok: false, projectIds, problem: "too-many" };
  }
  if (projectIds.some((id) => !known.has(id))) {
    return { ok: false, projectIds, problem: "unknown-project" };
  }
  return { ok: true, projectIds, problem: null };
}

/**
 * Whether a guest may be saved with this selection — the confirm button's
 * enablement. Separate from `validateGuestProjects` because the picker shows
 * the "pick at least one" hint only once the user has interacted; a fresh
 * dialog opening on an empty draft should not accuse them of anything.
 */
export function canSaveGuestProjects(
  selected: readonly string[],
  knownProjectIds: Iterable<string>,
): boolean {
  return validateGuestProjects(selected, knownProjectIds).ok;
}

/** Toggle a project in the draft, preserving order (chips read left to right). */
export function toggleProject(
  selected: readonly string[],
  projectId: string,
): string[] {
  return selected.includes(projectId)
    ? selected.filter((id) => id !== projectId)
    : [...selected, projectId];
}

/** The projects still available to add — web's `remaining`. */
export function remainingProjects(
  projects: readonly Project[],
  selected: readonly string[],
): Project[] {
  const chosen = new Set(selected);
  return projects.filter((project) => !chosen.has(project.id));
}
