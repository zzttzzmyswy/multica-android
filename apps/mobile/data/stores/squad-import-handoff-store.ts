/**
 * Cross-workspace `.squad` export → import handoff store.
 *
 * Mirrors Web's `useSquadImportHandoffStore` (`packages/core/squads/stores`),
 * holding the locally cached `.squad` archive URI and metadata across a
 * workspace switch so the destination Squads page opens `ImportSquadSheet`
 * pre-populated with the exported pack.
 */
import { create } from "zustand";

export interface PendingSquadImportHandoff {
  targetSlug: string;
  uri: string;
  filename: string;
  sizeBytes: number;
  squadName: string;
  sourceWorkspaceName: string;
}

interface SquadImportHandoffState {
  pending: PendingSquadImportHandoff | null;
  setPending: (handoff: PendingSquadImportHandoff) => void;
  consume: (targetSlug: string) => PendingSquadImportHandoff | null;
  clear: () => void;
}

export const useSquadImportHandoffStore = create<SquadImportHandoffState>(
  (set, get) => ({
    pending: null,
    setPending: (handoff) => set({ pending: handoff }),
    consume: (targetSlug) => {
      const current = get().pending;
      if (!current || current.targetSlug !== targetSlug) return null;
      set({ pending: null });
      return current;
    },
    clear: () => set({ pending: null }),
  }),
);
