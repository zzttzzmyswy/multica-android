/**
 * "A field that follows the saved value until the reader edits it" — the pure
 * state machine behind web's `useEditedValue`
 * (`packages/views/settings/components/use-edited-value.ts`, v0.13.0 #11495).
 *
 * Why this exists at all: a settings form that writes back every field it
 * renders overwrites whatever changed elsewhere while the form was open. Web
 * fixed that family in #11495 / #11499 by tracking, per field, whether *this
 * form* edited it; mobile still submitted whole objects, so a phone save
 * silently reverted a rename made on the web. The hook itself cannot live here
 * (this vitest lane is node-only, no React), so the transition rules are
 * extracted as pure functions and the hook is a thin `useState` wrapper.
 *
 * The four rules, each pinned by `edited-value.test.ts`:
 *
 *   1. Untouched → the saved value is shown.
 *   2. Edited → the typed text wins, even when the saved value moves.
 *   3. Editing ends only once a save landed AND the saved value caught up.
 *      A rolled-back optimistic value must not take the typed text with it,
 *      which is why `markValueSaved` records intent instead of clearing.
 *   4. A different record (`resetKey` change) drops the draft entirely.
 */
import { useCallback, useEffect, useState } from "react";

/** A field's local edit, or `null` when the reader has not touched it. */
export interface EditedValueState {
  /** What the reader typed. */
  value: string;
  /**
   * True once a save carrying `value` has succeeded. The draft is only
   * discarded after the saved value also equals `value` — see rule 3.
   */
  saved: boolean;
}

/** What a field renders. */
export interface ResolvedEditedValue {
  value: string;
  /**
   * Whether this form owns the field right now. Callers use this to decide if
   * the field belongs in a PATCH body at all — the whole point of the module.
   */
  edited: boolean;
}

/** Record a keystroke. Any earlier "saved" mark is void: the text moved. */
export function editValue(value: string): EditedValueState {
  return { value, saved: false };
}

/**
 * Record that a save carrying `savedValue` succeeded.
 *
 * Only marks the draft when it still holds exactly that text — a save response
 * for old text arriving after a newer keystroke must not mark the NEW text as
 * saved, or the next refetch would be allowed to overwrite what is being
 * written. A `null` draft stays `null`: nothing was edited, nothing to mark.
 */
export function markValueSaved(
  state: EditedValueState | null,
  savedValue: string,
): EditedValueState | null {
  if (state === null) return null;
  if (state.value !== savedValue) return state;
  return { value: savedValue, saved: true };
}

/**
 * Resolve what the field shows and whether this form still owns it.
 *
 * A `saved` draft whose text the saved value has caught up with is no longer an
 * edit — it is just the saved value, and collapsing it keeps `edited` false so
 * the field drops out of the next PATCH.
 */
export function resolveEditedValue(
  state: EditedValueState | null,
  savedValue: string,
): ResolvedEditedValue {
  if (state === null) return { value: savedValue, edited: false };
  if (state.saved && state.value === savedValue) {
    return { value: savedValue, edited: false };
  }
  return { value: state.value, edited: true };
}

/**
 * The fields a PATCH body should carry: those this form edited, as raw text.
 *
 * Returns `{}` when nothing was touched, so callers can skip the request
 * entirely rather than send an empty (and therefore meaningless) update.
 */
export function editedFields(
  fields: Record<string, EditedValueState | null>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, state] of Object.entries(fields)) {
    if (state !== null) out[key] = state.value;
  }
  return out;
}

/** Everything `useEditedValue` returns — web's `EditedValue`, plus the reset. */
export interface EditedValueField extends ResolvedEditedValue {
  /**
   * True while this form owns the field. Distinct from `edited` only in that it
   * stays true after `markSaved` until the saved value catches up — which is
   * exactly the window in which the field must still be in the payload.
   */
  dirty: boolean;
  setValue: (value: string) => void;
  /** Call after a save carrying `value` resolved successfully. */
  markSaved: (value: string) => void;
}

/**
 * React binding over the transitions above. Web's `useEditedValue`
 * (`packages/views/settings/components/use-edited-value.ts`) is the same three
 * pieces — a draft, a reset on `resetKey`, and a "drop the draft once saved and
 * caught up" effect — so the two can be compared line for line.
 *
 * `resetKey` should be the RECORD's identity (workspace id, user id), not the
 * saved value: a refetch that replaces the object must not wipe an in-progress
 * edit, but switching records must.
 */
export function useEditedValue(
  savedValue: string,
  resetKey: string | undefined,
): EditedValueField {
  const [state, setState] = useState<EditedValueState | null>(null);

  // A different record starts over. `null` (not "seed from savedValue") because
  // an untouched field is supposed to FOLLOW the saved value — see rule 1.
  useEffect(() => {
    setState(null);
  }, [resetKey]);

  // Collapse a landed draft once the saved value caught up. Kept as an effect
  // rather than computed during render so the collapse is a state change the
  // payload builder also sees; web does the same.
  const resolved = resolveEditedValue(state, savedValue);
  useEffect(() => {
    if (state?.saved && state.value === savedValue) setState(null);
  }, [state, savedValue]);

  const setValue = useCallback((value: string) => {
    setState(editValue(value));
  }, []);

  const markSaved = useCallback((value: string) => {
    setState((current) => markValueSaved(current, value));
  }, []);

  return {
    value: resolved.value,
    edited: resolved.edited,
    dirty: state !== null,
    setValue,
    markSaved,
  };
}

