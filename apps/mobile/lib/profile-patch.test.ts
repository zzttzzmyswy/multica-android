import { describe, expect, it } from "vitest";
import { buildProfilePatch, profileFormDirty } from "./profile-patch";

const SAVED = { name: "Ada", profileDescription: "Compiler person" };

/**
 * `PATCH /api/me` keeps whatever field the body omits. Two defects lived here
 * and neither is visible on the editing device:
 *
 *  1. The screen sent BOTH name and profile_description on every save. With
 *     another device having changed the field you did not touch, the save
 *     writes back the stale value — web fixed this family in #11495
 *     (`account-tab.tsx` autosaves `{ name, profileDescription }` from a
 *     `useEditedValue`-tracked draft).
 *  2. The form's reset effect depended on the whole `user` object, and an
 *     avatar upload calls `setUser(updated)` mid-edit — wiping whatever the
 *     reader was typing. That one is a React-lifecycle fix in the screen; the
 *     payload rules below are what a screenshot cannot catch.
 */
describe("buildProfilePatch", () => {
  it("omits the name when only the description moved", () => {
    const patch = buildProfilePatch(SAVED, {
      ...SAVED,
      profileDescription: "Compiler person, retired",
    });
    expect(patch).toEqual({ profile_description: "Compiler person, retired" });
    expect(patch).not.toHaveProperty("name");
  });

  it("omits the description when only the name moved", () => {
    const patch = buildProfilePatch(SAVED, { ...SAVED, name: "Ada L" });
    expect(patch).toEqual({ name: "Ada L" });
  });

  it("sends nothing when nothing moved", () => {
    expect(buildProfilePatch(SAVED, { ...SAVED })).toEqual({});
  });

  it("compares the name trimmed, because that is what is written", () => {
    expect(buildProfilePatch(SAVED, { ...SAVED, name: "  Ada  " })).toEqual({});
  });

  it("carries a cleared description as an empty string", () => {
    // Clearing must reach the server; `undefined` would be dropped by
    // JSON.stringify and read as "leave it alone".
    expect(
      buildProfilePatch(SAVED, { ...SAVED, profileDescription: "" }),
    ).toEqual({ profile_description: "" });
  });

  it("never sends an empty name", () => {
    // The server rejects an empty name, and the screen already refuses to save
    // one — the builder must not smuggle it in through a whitespace-only edit.
    expect(buildProfilePatch(SAVED, { ...SAVED, name: "   " })).toEqual({});
  });
});

describe("profileFormDirty", () => {
  it("is false for an untouched form", () => {
    expect(profileFormDirty(SAVED, { ...SAVED })).toBe(false);
  });

  it("is true when only the description moved", () => {
    expect(
      profileFormDirty(SAVED, { ...SAVED, profileDescription: "different" }),
    ).toBe(true);
  });

  it("is false for a whitespace-only name with nothing else moved", () => {
    expect(profileFormDirty(SAVED, { ...SAVED, name: "Ada  " })).toBe(false);
  });
});
