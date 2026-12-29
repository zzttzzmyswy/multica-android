/**
 * Account deletion mutations and pure preflight cache-sync helper.
 *
 * Mirrors `packages/core/account-deletion/mutations.ts` (v0.17.4-myswy.1):
 *  - On 409 `account_deletion_changed` / `account_deletion_blocked`, updates
 *    only the requesting `userId`'s cached preflight, and ONLY when that
 *    account is still signed in and cached (guards against cross-account
 *    cache pollution when a user signs out or switches accounts mid-flight).
 */
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { AccountDeletionPreflight } from "@multica/core/types";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { accountDeletionKeys } from "@/data/queries/account-deletion";
import { classifyAccountDeletionError } from "@/lib/account-deletion-errors";

export function syncPreflightFromError(
  qc: QueryClient,
  userId: string,
  err: unknown,
  activeUserId?: string | null,
): void {
  if (activeUserId !== undefined && activeUserId !== userId) return;
  const key = accountDeletionKeys.preflight(userId);
  if (!qc.getQueryState(key)) return;
  const failure = classifyAccountDeletionError(err);
  if (failure.kind === "changed") {
    if (failure.preflight) {
      qc.setQueryData(key, failure.preflight);
    } else {
      void qc.invalidateQueries({ queryKey: key });
    }
    return;
  }
  if (failure.kind === "blocked") {
    qc.setQueryData<AccountDeletionPreflight>(key, (old) =>
      old ? { ...old, blockers: failure.blockers, can_delete: false } : old,
    );
  }
}

const currentUserId = () => useAuthStore.getState().user?.id ?? null;

export function useSendAccountDeletionCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ email }: { userId: string; email: string }) =>
      api.sendAccountDeletionCode(email),
    onError: (err, { userId }) =>
      syncPreflightFromError(qc, userId, err, currentUserId()),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      email,
      code,
      workspace_ids_to_delete,
    }: {
      userId: string;
      email: string;
      code: string;
      workspace_ids_to_delete: string[];
    }) => api.deleteAccount({ email, code, workspace_ids_to_delete }),
    onError: (err, { userId }) =>
      syncPreflightFromError(qc, userId, err, currentUserId()),
  });
}
