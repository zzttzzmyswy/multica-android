/**
 * Cache patch shared by the archive and restore mutations (iteration 302).
 *
 * One function for both directions because they write the same three fields:
 * `archived_at` plus whoever stamped it. Splitting them would let the two drift
 * — the classic result being a restore that clears the timestamp but leaves
 * `archived_by_id`, so the row claims someone archived a project nobody has.
 *
 * `status` is deliberately untouched. Archive is orthogonal to status
 * (MUL-8861): archiving a `completed` project leaves it `completed`, and the
 * list's scope switch reads `archived_at`, never status, to decide which scope
 * a row belongs to.
 *
 * Pure: the mutations apply this to the list cache and the detail cache, so the
 * Node vitest lane can pin both directions without a render.
 */
import type { Project } from "@multica/core/types";

export interface ArchiveState {
  archived: boolean;
  /** When it was archived. Required when `archived` is true; the server sends
   *  the authoritative value in the response, which overwrites this patch. */
  at?: string | null;
  byType?: "member" | "agent" | null;
  byId?: string | null;
}

export function applyArchiveState(project: Project, state: ArchiveState): Project {
  if (!state.archived) {
    return {
      ...project,
      archived_at: null,
      archived_by_type: null,
      archived_by_id: null,
    };
  }
  return {
    ...project,
    // `?? null` rather than a local `new Date()`: an optimistic patch that
    // invents its own timestamp disagrees with the server's and makes the
    // "archived 2 minutes ago" line jump on refetch. When the caller has no
    // timestamp the flag is still set and the next read fills it in.
    archived_at: state.at ?? null,
    archived_by_type: state.byType ?? null,
    archived_by_id: state.byId ?? null,
  };
}

/** The same patch across a list, preserving order and every other field. */
export function applyArchiveStateToList(
  projects: readonly Project[],
  projectId: string,
  state: ArchiveState,
): Project[] {
  return projects.map((p) => (p.id === projectId ? applyArchiveState(p, state) : p));
}
