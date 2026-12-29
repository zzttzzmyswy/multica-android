/**
 * In-memory handoff store for the 2FA login challenge returned by
 * `POST /auth/verify-code` (403 `two_factor_required`).
 *
 * Security invariants:
 *  - Lives strictly in process memory (never written to URL params, SecureStore,
 *    disk cache, or console logs) so the sensitive `challenge` token cannot
 *    leak into navigation history or diagnostics.
 *  - Supports one-shot `consume()` as well as explicit `clear()` on exit,
 *    expiration, successful sign-in, or logout.
 */
import { create } from "zustand";
import type { TwoFactorChallenge } from "@multica/core/types";

export interface PendingTwoFactorChallenge {
  challenge: string;
  methods: TwoFactorChallenge["methods"];
  expiresIn: number | null;
  email: string;
  next: string | null;
}

interface TwoFactorChallengeState {
  pending: PendingTwoFactorChallenge | null;
  setPending: (pending: PendingTwoFactorChallenge) => void;
  /** Returns the pending challenge once and clears it from the store. */
  consume: () => PendingTwoFactorChallenge | null;
  clear: () => void;
}

export const useTwoFactorChallengeStore = create<TwoFactorChallengeState>(
  (set, get) => ({
    pending: null,
    setPending: (pending) => set({ pending }),
    consume: () => {
      const current = get().pending;
      if (!current) return null;
      set({ pending: null });
      return current;
    },
    clear: () => set({ pending: null }),
  }),
);
