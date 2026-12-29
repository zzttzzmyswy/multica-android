/**
 * Mobile auth store — Zustand. Logic mirrors packages/core/auth/store.ts:
 *   - Token written ONLY on successful verifyCode
 *   - 401 → clear token; non-401 (5xx / network blip) → preserve token so
 *     the next launch can retry
 *   - logout = clear token + clear in-memory user + setToken(null)
 *
 * NOT shared with web/desktop (per Sharing Principles in root CLAUDE.md).
 * Storage backend is expo-secure-store (mobile only); web uses HttpOnly
 * cookies, desktop uses localStorage via StorageAdapter.
 */
import { create } from "zustand";
import { resetAllRegisteredDrafts } from "@multica/core/drafts";
import type {
  TwoFactorVerification,
  User,
  Workspace,
} from "@multica/core/types";
import { api, ApiError } from "./api";
import { clearToken, getToken, setToken } from "./secure-storage";
import { useWorkspaceStore } from "./workspace-store";
import { useTwoFactorChallengeStore } from "./stores/two-factor-challenge-store";
import { getDisplayBaseUrl } from "./server-config";
import {
  clearDiskCache,
  readSessionSnapshotSync,
  writeSessionSnapshot,
} from "./disk-cache";
import { clearNativeNotificationSession } from "@/lib/native-notifications";

export interface AuthInitializeOptions {
  /** Optional hook to pre-seed TanStack Query's workspace list cache when a
   *  fresh disk session snapshot is available on cold start. */
  onHydrateWorkspaces?: (workspaces: Workspace[]) => void;
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  initialize: (opts?: AuthInitializeOptions) => Promise<void>;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<User>;
  verifyTwoFactorLogin: (
    data: { challenge: string } & TwoFactorVerification,
  ) => Promise<User>;
  logout: () => Promise<void>;
  /** Overwrite the in-memory user — call after PATCH /api/me so name/avatar
   *  edits land without a refetch. Server response is the source of truth. */
  setUser: (user: User) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: true,

  initialize: async (opts) => {
    // Restore persisted workspace slug and auth token in parallel so cold
    // start avoids serial SecureStore IPC round-trips.
    const [restoredSlug, token] = await Promise.all([
      useWorkspaceStore.getState().restoreSlug(),
      getToken(),
    ]);

    if (!token) {
      set({ isLoading: false });
      return;
    }
    api.setToken(token);

    const baseUrl = getDisplayBaseUrl();
    const cachedSession = baseUrl ? readSessionSnapshotSync(baseUrl) : null;

    if (cachedSession?.user) {
      // Optimistic cold-start hydration: unlock the app & workspace layout
      // immediately while revalidating the session against `GET /api/me` in
      // the background. Any 401 still clears the token & disk cache and kicks
      // the user back to `/login`.
      if (cachedSession.workspaces && cachedSession.workspaces.length > 0) {
        opts?.onHydrateWorkspaces?.(cachedSession.workspaces);
        const slugToMatch =
          restoredSlug ?? useWorkspaceStore.getState().currentWorkspaceSlug;
        const matched = slugToMatch
          ? cachedSession.workspaces.find((w) => w.slug === slugToMatch)
          : undefined;
        if (matched) {
          useWorkspaceStore.setState({
            currentWorkspaceId: matched.id,
            currentWorkspaceSlug: matched.slug,
          });
        }
      }
      set({ user: cachedSession.user, isLoading: false });

      void (async () => {
        try {
          const freshUser = await api.getMe();
          set({ user: freshUser });
          if (baseUrl) writeSessionSnapshot(baseUrl, { user: freshUser });
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            await clearToken();
            clearDiskCache();
            resetAllRegisteredDrafts();
            api.setToken(null);
            set({ user: null, isLoading: false });
          }
        }
      })();
      return;
    }

    try {
      const user = await api.getMe();
      set({ user, isLoading: false });
      if (baseUrl) writeSessionSnapshot(baseUrl, { user });
    } catch (err) {
      // Only clear token on a genuine 401. Network blips / 5xx keep the
      // token so the next launch (or a manual refresh) can retry.
      if (err instanceof ApiError && err.status === 401) {
        await clearToken();
        clearDiskCache();
        resetAllRegisteredDrafts();
        api.setToken(null);
      }
      set({ user: null, isLoading: false });
    }
  },

  sendCode: async (email) => {
    await api.sendCode(email);
  },

  verifyCode: async (email, code) => {
    const { token, user } = await api.verifyCode(email, code);
    await setToken(token);
    api.setToken(token);
    set({ user });
    useTwoFactorChallengeStore.getState().clear();
    const baseUrl = getDisplayBaseUrl();
    if (baseUrl) writeSessionSnapshot(baseUrl, { user });
    return user;
  },

  verifyTwoFactorLogin: async (data) => {
    const { token, user } = await api.verifyTwoFactorLogin(data);
    await setToken(token);
    api.setToken(token);
    set({ user });
    useTwoFactorChallengeStore.getState().clear();
    const baseUrl = getDisplayBaseUrl();
    if (baseUrl) writeSessionSnapshot(baseUrl, { user });
    return user;
  },

  logout: async () => {
    useTwoFactorChallengeStore.getState().clear();
    await clearToken();
    void clearNativeNotificationSession();
    clearDiskCache();
    resetAllRegisteredDrafts();
    api.setToken(null);
    set({ user: null });
  },

  setUser: (user) => {
    set({ user });
    const baseUrl = getDisplayBaseUrl();
    if (baseUrl) writeSessionSnapshot(baseUrl, { user });
  },
}));
