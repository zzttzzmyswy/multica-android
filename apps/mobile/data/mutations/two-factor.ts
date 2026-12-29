/**
 * Two-step verification mutations and pure cache-sync helpers.
 *
 * Mirrors `packages/core/two-factor/mutations.ts` (v0.17.4-myswy.1):
 *  - Every cache update is scoped to `userId`, verifies the query is still
 *    cached (logout clears the query cache), and guards against account switch.
 *  - Non-proof failures (such as `409 already_enabled` / `not_enabled` /
 *    `last_method` / `404`) invalidate the status query so UI catches up with
 *    changes made on another device.
 */
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  TwoFactorSetupAuthorization,
  TwoFactorStatus,
  TwoFactorVerification,
} from "@multica/core/types";
import { api } from "@/data/api";
import { ApiError } from "@/data/api-error";
import { useAuthStore } from "@/data/auth-store";
import { twoFactorKeys } from "@/data/queries/two-factor";
import {
  classifyTwoFactorError,
  isTwoFactorProofFailure,
} from "@/lib/two-factor-errors";

export function refreshTwoFactorStatus(
  qc: QueryClient,
  userId: string,
  activeUserId?: string | null,
): void {
  if (activeUserId !== undefined && activeUserId !== userId) return;
  const key = twoFactorKeys.status(userId);
  if (!qc.getQueryState(key)) return;
  void qc.invalidateQueries({ queryKey: key });
}

export function applyTwoFactorStatus(
  qc: QueryClient,
  userId: string,
  status: TwoFactorStatus | null,
  activeUserId?: string | null,
): void {
  if (activeUserId !== undefined && activeUserId !== userId) return;
  const key = twoFactorKeys.status(userId);
  if (!qc.getQueryState(key)) return;
  if (status) qc.setQueryData(key, status);
  else void qc.invalidateQueries({ queryKey: key });
}

export function syncTwoFactorStatusFromError(
  qc: QueryClient,
  userId: string,
  err: unknown,
  activeUserId?: string | null,
): void {
  if (
    !(err instanceof ApiError) ||
    !isTwoFactorProofFailure(classifyTwoFactorError(err))
  ) {
    refreshTwoFactorStatus(qc, userId, activeUserId);
  }
}

export function syncSpentRecoveryCode(
  qc: QueryClient,
  userId: string,
  authorization: TwoFactorSetupAuthorization,
  activeUserId?: string | null,
): void {
  if ("method" in authorization && authorization.method === "recovery_code") {
    refreshTwoFactorStatus(qc, userId, activeUserId);
  }
}

const currentUserId = () => useAuthStore.getState().user?.id ?? null;

export function useSendTwoFactorEmailCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (_vars: { userId: string }) => api.sendTwoFactorEmailCode(),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useSetupTwoFactorTotp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      authorization,
    }: {
      userId: string;
      authorization: TwoFactorSetupAuthorization;
    }) => api.setupTwoFactorTotp(authorization),
    onSuccess: (_setup, { userId, authorization }) =>
      syncSpentRecoveryCode(qc, userId, authorization, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useConfirmTwoFactorTotp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code }: { userId: string; code: string }) =>
      api.confirmTwoFactorTotp(code),
    onSuccess: (_codes, { userId }) =>
      refreshTwoFactorStatus(qc, userId, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useRemoveTwoFactorTotp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ proof }: { userId: string; proof: TwoFactorVerification }) =>
      api.removeTwoFactorTotp(proof),
    onSuccess: (status, { userId }) =>
      applyTwoFactorStatus(qc, userId, status, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useRenameTwoFactorPasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      name,
    }: {
      userId: string;
      id: string;
      name: string;
    }) => api.renameTwoFactorPasskey(id, name),
    onSuccess: (_passkey, { userId }) =>
      refreshTwoFactorStatus(qc, userId, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useRemoveTwoFactorPasskey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      proof,
    }: {
      userId: string;
      id: string;
      proof: TwoFactorVerification;
    }) => api.removeTwoFactorPasskey(id, proof),
    onSuccess: (status, { userId }) =>
      applyTwoFactorStatus(qc, userId, status, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useRegenerateTwoFactorRecoveryCodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ proof }: { userId: string; proof: TwoFactorVerification }) =>
      api.regenerateTwoFactorRecoveryCodes(proof),
    onSuccess: (_codes, { userId }) =>
      refreshTwoFactorStatus(qc, userId, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}

export function useDisableTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ proof }: { userId: string; proof: TwoFactorVerification }) =>
      api.disableTwoFactor(proof),
    onSuccess: (status, { userId }) =>
      applyTwoFactorStatus(qc, userId, status, currentUserId()),
    onError: (err, { userId }) =>
      syncTwoFactorStatusFromError(qc, userId, err, currentUserId()),
  });
}
