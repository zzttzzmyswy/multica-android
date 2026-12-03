import { describe, expect, it } from "vitest";
import {
  editValue,
  markValueSaved,
  resolveEditedValue,
  type EditedValueState,
} from "./edited-value";

/**
 * Mirror of web `packages/views/settings/components/use-edited-value.ts`
 * (v0.13.0, #11495). The hook there cannot be imported into the mobile vitest
 * lane (it is React, and this lane is node-only), so the state machine is
 * extracted here as pure transitions and pinned against the same four rules:
 *
 *   1. An untouched field follows the saved value.
 *   2. An edited field keeps the typed text even when the saved value moves.
 *   3. Editing ends only once a save has landed AND the saved value caught up
 *      with what was typed — a rolled-back optimistic value must not take the
 *      typed text with it.
 *   4. A different record (resetKey) drops the draft entirely.
 */
describe("resolveEditedValue", () => {
  it("follows the saved value while untouched", () => {
    expect(resolveEditedValue(null, "server-name").value).toBe("server-name");
    expect(resolveEditedValue(null, "server-name").edited).toBe(false);
  });

  it("keeps typed text when the saved value moves underneath it", () => {
    // The exact defect: the form is open with "Draft", a fetch elsewhere
    // replaces the saved value with "Renamed on web", and the reader's own
    // text must survive.
    const state: EditedValueState = editValue("Draft");
    const resolved = resolveEditedValue(state, "Renamed on web");
    expect(resolved.value).toBe("Draft");
    expect(resolved.edited).toBe(true);
  });

  it("stays edited while a save is in flight", () => {
    // `markValueSaved` records the intent; until the saved value catches up
    // the field is still the reader's, so a slow refetch cannot blank it.
    const state = markValueSaved(editValue("Sent"), "Sent");
    const resolved = resolveEditedValue(state, "Old value");
    expect(resolved.value).toBe("Sent");
    expect(resolved.edited).toBe(true);
  });

  it("ends the edit once the save landed and the saved value caught up", () => {
    const state = markValueSaved(editValue("Sent"), "Sent");
    const resolved = resolveEditedValue(state, "Sent");
    expect(resolved.value).toBe("Sent");
    expect(resolved.edited).toBe(false);
  });

  it("ignores markSaved for text that is no longer in the field", () => {
    // A save response arriving after the reader typed again must not mark the
    // NEW text as saved — that would end the edit and later let a refetch
    // overwrite what they are still writing.
    const stale = markValueSaved(editValue("first"), "second");
    expect(stale).not.toBeNull();
    const resolved = resolveEditedValue(stale, "first");
    expect(resolved.value).toBe("first");
    expect(resolved.edited).toBe(true);
  });

  it("treats a null state as untouched at any saved value", () => {
    expect(resolveEditedValue(null, "").value).toBe("");
    expect(resolveEditedValue(null, "x").value).toBe("x");
  });
});
