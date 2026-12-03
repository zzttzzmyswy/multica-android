/**
 * Profile form → `PATCH /api/me` body, carrying only the fields this form
 * changed. Mirror of web's `account-tab.tsx` save path (`#11495`), where the
 * autosave derives its payload from a `useEditedValue`-tracked draft instead of
 * resubmitting both fields.
 *
 * Why it matters: the server keeps whatever the body omits, so a whole-form
 * PATCH writes the stale value of the field you did not touch back over a change
 * made on another device. Two devices on one account is the normal case for
 * Multica, so this path is walked constantly.
 *
 * Kept pure — no React, no API — so the payload is unit-testable in the node
 * vitest lane. `profile-patch.test.ts` pins it.
 */
import type { UpdateMeRequest } from "@multica/core/types";

/** What the Profile screen's two text fields hold. */
export interface ProfileFormValues {
  name: string;
  profileDescription: string;
}

/** The saved shape those fields are compared against (nulls normalized). */
export interface SavedProfile {
  name: string | null | undefined;
  profileDescription: string | null | undefined;
}

/**
 * Build the PATCH body.
 *
 * - The name is written trimmed (the server trims and rejects an empty one), so
 *   the comparison uses the trimmed form, and a whitespace-only name never
 *   becomes a field — the screen already refuses that save, and sending it
 *   would 400.
 * - The description is written verbatim; clearing it must travel as `""`
 *   because `undefined` is dropped by `JSON.stringify` and read by the server
 *   as "leave it alone".
 */
export function buildProfilePatch(
  saved: SavedProfile,
  values: ProfileFormValues,
): UpdateMeRequest {
  const patch: UpdateMeRequest = {};

  const nextName = values.name.trim();
  if (nextName.length > 0 && nextName !== (saved.name ?? "")) {
    patch.name = nextName;
  }

  if (values.profileDescription !== (saved.profileDescription ?? "")) {
    patch.profile_description = values.profileDescription;
  }

  return patch;
}

/** True when `buildProfilePatch` would send nothing. Drives the Save button. */
export function profileFormDirty(
  saved: SavedProfile,
  values: ProfileFormValues,
): boolean {
  return Object.keys(buildProfilePatch(saved, values)).length > 0;
}
