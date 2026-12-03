import { describe, expect, it } from "vitest";
import {
  buildWorkspaceDetailsPatch,
  type WorkspaceDetailsDraft,
} from "./workspace-details-patch";

const SAVED: WorkspaceDetailsDraft = {
  name: "Acme",
  description: "Shipping things",
  context: "We build widgets.",
};

/**
 * `PATCH /api/workspaces/{id}` keeps whatever field the body omits. The screen
 * used to send `name` unconditionally, so saving a description-only edit
 * reverted a rename made on the web — the same defect web fixed in #11495
 * (`workspace-tab.tsx`: `nameField.edited` / `descriptionField.edited` /
 * `contextField.edited` gate the payload).
 *
 * These cases pin the payload, because the visible UI is identical either way:
 * the field the reader can see looks right, and the damage lands on the other
 * device.
 */
describe("buildWorkspaceDetailsPatch", () => {
  it("omits name when only the description moved", () => {
    const patch = buildWorkspaceDetailsPatch(SAVED, {
      ...SAVED,
      description: "Shipping bigger things",
    });
    expect(patch).toEqual({ description: "Shipping bigger things" });
    expect(patch).not.toHaveProperty("name");
  });

  it("omits description and context when only the name moved", () => {
    const patch = buildWorkspaceDetailsPatch(SAVED, { ...SAVED, name: "Acme 2" });
    expect(patch).toEqual({ name: "Acme 2" });
  });

  it("omits context when only the name moved", () => {
    const patch = buildWorkspaceDetailsPatch(SAVED, { ...SAVED, name: "Acme 2" });
    expect(patch).not.toHaveProperty("context");
  });

  it("returns an empty patch when nothing moved", () => {
    expect(buildWorkspaceDetailsPatch(SAVED, { ...SAVED })).toEqual({});
  });

  it("ignores surrounding whitespace the writer trims away", () => {
    // The name is written trimmed, so a trailing space the reader typed and
    // deleted is not a change — otherwise every focus/blur cycle would PATCH.
    expect(
      buildWorkspaceDetailsPatch(SAVED, { ...SAVED, name: "  Acme  " }),
    ).toEqual({});
  });

  it("carries a cleared description as an empty string, not a dropped field", () => {
    // Clearing is a real change and must reach the server; `undefined` would
    // be omitted from JSON and read as "leave it alone".
    const patch = buildWorkspaceDetailsPatch(SAVED, { ...SAVED, description: "" });
    expect(patch).toEqual({ description: "" });
  });

  it("carries a cleared context as an empty string", () => {
    const patch = buildWorkspaceDetailsPatch(SAVED, { ...SAVED, context: "" });
    expect(patch).toEqual({ context: "" });
  });

  it("sends every field that moved in one patch", () => {
    const patch = buildWorkspaceDetailsPatch(SAVED, {
      name: "New name",
      description: "New description",
      context: "New context",
    });
    expect(patch).toEqual({
      name: "New name",
      description: "New description",
      context: "New context",
    });
  });
});
