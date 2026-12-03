/**
 * Workspace General form → `PATCH /api/workspaces/{id}` body, carrying only
 * the fields this form changed.
 *
 * The server keeps whatever field the body omits, so sending the whole form
 * reverts anything edited elsewhere while the tab was open. Web fixed this
 * family in #11495 (`packages/views/settings/components/workspace-tab.tsx` gates
 * each field on `nameField.edited` / `descriptionField.edited` /
 * `contextField.edited`); mobile sent `name` unconditionally and gated only the
 * other two, so a description-only save on the phone reverted a rename made on
 * the web.
 *
 * Kept pure (no React, no API) so the payload — the part no screenshot can
 * show — is pinned by `workspace-details-patch.test.ts`.
 */
import type { UpdateWorkspaceRequest } from "@/data/api";

/** The three editable text fields of the General section. */
export interface WorkspaceDetailsDraft {
  name: string;
  description: string;
  context: string;
}

/** The saved shape those fields are compared against (nulls normalized). */
export interface SavedWorkspaceDetails {
  name: string | null | undefined;
  description: string | null | undefined;
  context: string | null | undefined;
}

/**
 * Build the PATCH body from the draft and what is currently saved.
 *
 * - `name` is written trimmed (the server trims and rejects an empty one), so
 *   the comparison uses the trimmed form: typing then deleting a trailing
 *   space is not a change.
 * - `description` / `context` are written verbatim, and a cleared field must
 *   travel as `""` — `undefined` would be dropped by `JSON.stringify` and read
 *   by the server as "leave this alone", silently discarding the clear.
 */
export function buildWorkspaceDetailsPatch(
  saved: SavedWorkspaceDetails,
  draft: WorkspaceDetailsDraft,
): UpdateWorkspaceRequest {
  const patch: UpdateWorkspaceRequest = {};

  const nextName = draft.name.trim();
  if (nextName !== (saved.name ?? "")) patch.name = nextName;

  if (draft.description !== (saved.description ?? "")) {
    patch.description = draft.description;
  }

  if (draft.context !== (saved.context ?? "")) {
    patch.context = draft.context;
  }

  return patch;
}

/** True when `buildWorkspaceDetailsPatch` would send nothing. */
export function workspaceDetailsUnchanged(
  saved: SavedWorkspaceDetails,
  draft: WorkspaceDetailsDraft,
): boolean {
  return Object.keys(buildWorkspaceDetailsPatch(saved, draft)).length === 0;
}
