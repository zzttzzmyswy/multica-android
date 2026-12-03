/**
 * Wiring ratchet for the "only write the fields this form changed" family
 * (iteration 310, MYS-3222).
 *
 * `edited-value.test.ts`, `workspace-details-patch.test.ts`,
 * `profile-patch.test.ts` and the `buildAutopilotChanges` block in
 * `autopilot-form-values.test.ts` prove the payload builders answer correctly.
 * None of that reaches a user unless the three screens actually call them — and
 * all three defects were exactly that: a correct-looking form writing back
 * fields nobody touched.
 *
 * Each assertion is paired with its negative, because presence alone passes on a
 * file that kept the old whole-form path beside the new one. Source-level, since
 * this vitest lane is Node-only (`vitest.config.ts`) — the convention the repo
 * already uses for wiring (`autopilot-list-wiring.test.ts`, `iter261-wiring.test.ts`).
 * Comments are stripped so a comment describing the wiring cannot satisfy it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const WORKSPACE_SETTINGS = "app/(app)/[workspace]/more/settings/workspace.tsx";
const PROFILE_SETTINGS = "app/(app)/[workspace]/more/settings/profile.tsx";
const AUTOPILOT_EDIT = "app/(app)/[workspace]/more/autopilots/[id]/edit.tsx";

describe("workspace General settings — partial PATCH wiring", () => {
  const src = code(WORKSPACE_SETTINGS);

  it("builds the body with buildWorkspaceDetailsPatch", () => {
    expect(src).toContain("buildWorkspaceDetailsPatch(");
  });

  it("no longer hand-assembles a patch that names every field", () => {
    // The defect, verbatim: `name` inside the inline patch literal. The builder
    // is the only place allowed to decide what the body carries.
    expect(src).not.toMatch(/patch:\s*\{[^}]*\bname:\s*name\.trim\(\)/s);
  });

  it("does not inline the old per-field diff for description/context", () => {
    expect(src).not.toMatch(/description\s*!==\s*\(workspace\.description/);
  });

  it("tracks each field with useEditedValue and gates Save on the edit flags", () => {
    expect(src).toContain("useEditedValue(");
    // Save reads the SAME patch object the request sends, so the button and
    // the body cannot disagree.
    expect(src).toMatch(/const dirty = !!workspace && Object\.keys\(detailsPatch\)\.length > 0/);
  });
});

describe("Profile settings — partial PATCH wiring", () => {
  const src = code(PROFILE_SETTINGS);

  it("builds the body with buildProfilePatch", () => {
    expect(src).toContain("buildProfilePatch(");
  });

  it("no longer sends both fields in one literal", () => {
    // The defect: a literal `{ name: …, profile_description: … }` handed
    // straight to updateMe, which resubmits the untouched field's stale value.
    expect(src).not.toMatch(/updateMe\(\s*\{[^}]*profile_description/s);
  });

  it("keys both tracked fields on the user ID, not the whole user object", () => {
    // The other half of the same bug: `setUser(updated)` from an avatar upload
    // gave `user` a new identity mid-edit and wiped the typed text. `useEditedValue`
    // takes the record identity as its reset key, so `user?.id` must be there.
    const resetKeys = src.match(/useEditedValue\([\s\S]*?user\?\.id,?\s*\)/g) ?? [];
    expect(resetKeys.length).toBe(2);
    expect(src).not.toMatch(/\},\s*\[user\]\)/);
  });

  it("feeds the payload builder the edited fields as the saved baseline", () => {
    // The baseline handed to the builder must be the saved value for edited
    // fields (so only those can differ) — that is what keeps Save disabled for
    // a whitespace-only name and lets a cleared field through.
    expect(src).toContain("profileFormDirty(");
    expect(src).toMatch(/nameField\.edited \? user\?\.name : name/);
    expect(src).toMatch(/descriptionField\.edited[\s\S]{0,60}user\?\.profile_description/);
  });
});

describe("Autopilot edit — partial PATCH wiring", () => {
  const src = code(AUTOPILOT_EDIT);

  it("builds the PATCH with buildAutopilotChanges against the opened snapshot", () => {
    expect(src).toContain("buildAutopilotChanges(initial,");
  });

  it("no longer submits the whole form", () => {
    expect(src).not.toContain("buildUpdateAutopilotRequest");
  });

  it("skips the request when nothing moved", () => {
    expect(src).toMatch(/Object\.keys\(changes\)\.length\s*===\s*0/);
  });
});

describe("the whole-form autopilot builder is gone, not just unused", () => {
  it("is not exported from the module", () => {
    // Leaving it around is how the bug comes back: the next screen that needs
    // "an update body" reaches for it and silently reintroduces the overwrite.
    expect(code("lib/autopilot-form-values.ts")).not.toContain(
      "export function buildUpdateAutopilotRequest",
    );
  });
});
