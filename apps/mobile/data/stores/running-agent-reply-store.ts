/**
 * Mobile-owned default running-agent reply preference (MUL-11633).
 *
 * Mirrors Web/Desktop's `runningAgentReply` ("steer" | "after_run") so mobile
 * chat honors the same default-plus-per-message-override model with
 * `expo-secure-store` persistence.
 */
import { create } from "zustand";

export type RunningAgentReply = "steer" | "after_run";

export const RUNNING_AGENT_REPLY_STORAGE_KEY = "running-agent-reply";

async function loadSecureStore() {
  return import("expo-secure-store");
}

interface MobileRunningAgentReplyState {
  runningAgentReply: RunningAgentReply;
  prefHydrated: boolean;
  hydratePreference: () => Promise<void>;
  setRunningAgentReply: (value: RunningAgentReply) => void;
}

export const useMobileRunningAgentReplyStore =
  create<MobileRunningAgentReplyState>((set, get) => ({
    runningAgentReply: "steer",
    prefHydrated: false,
    hydratePreference: async () => {
      if (get().prefHydrated) return;
      set({ prefHydrated: true });
      try {
        const SecureStore = await loadSecureStore();
        const saved = await SecureStore.getItemAsync(
          RUNNING_AGENT_REPLY_STORAGE_KEY,
        );
        if (saved === "after_run" || saved === "steer") {
          set({ runningAgentReply: saved });
        }
      } catch {
        // Non-fatal; keep default "steer".
      }
    },
    setRunningAgentReply: (value) => {
      if (get().runningAgentReply === value && get().prefHydrated) return;
      set({ runningAgentReply: value, prefHydrated: true });
      void loadSecureStore()
        .then((SecureStore) =>
          SecureStore.setItemAsync(RUNNING_AGENT_REPLY_STORAGE_KEY, value),
        )
        .catch(() => {});
    },
  }));
