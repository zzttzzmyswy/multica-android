/**
 * Chat wakeup mutations — cancel (optimistic + rollback), restore (undo cancel),
 * reschedule, retry failed report, and fire immediately ("Wake now").
 *
 * Mirrors web's `packages/core/chat/mutations.ts` (v0.17.4-myswy.1).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChatWakeup, ChatWakeupTiming } from "@multica/core/types";
import { api } from "@/data/api";
import { chatKeys } from "@/data/queries/chat";
import { useWorkspaceStore } from "@/data/workspace-store";
import { WRITE_FAILURE_TITLE_KEY } from "@/lib/write-failure";

/** Pure optimistic patch: marks the cancelled wakeup ended locally while the
 *  mutation is in flight; rolled back on error. */
export function optimisticallyCancelChatWakeup(
  rows: readonly ChatWakeup[] | undefined,
  wakeupId: string,
  endedAt: string,
): ChatWakeup[] | undefined {
  if (!rows) return rows;
  return rows.map((w) =>
    w.id === wakeupId
      ? {
          ...w,
          status: "cancelled",
          end_reason: "cancelled_by_user",
          ended_at: endedAt,
        }
      : w,
  );
}

/**
 * Cancel an active wakeup. Optimistically flips it to cancelled in both the
 * conversation's cache and the workspace cross-conversation cache; rolls back
 * on error, then reconciles on settle.
 */
export function useCancelChatWakeup() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.wakeup.cancelFailed" },
    mutationFn: ({
      sessionId,
      wakeupId,
    }: {
      sessionId: string;
      wakeupId: string;
    }) => api.cancelChatWakeup(sessionId, wakeupId),
    onMutate: async ({ sessionId, wakeupId }) => {
      const keys = [chatKeys.wakeups(sessionId), chatKeys.myWakeups(wsId)];
      await Promise.all(keys.map((queryKey) => qc.cancelQueries({ queryKey })));
      const prev = keys.map(
        (key) => [key, qc.getQueryData<ChatWakeup[]>(key)] as const,
      );
      const endedAt = new Date().toISOString();
      for (const key of keys) {
        qc.setQueryData<ChatWakeup[]>(key, (old) =>
          optimisticallyCancelChatWakeup(old, wakeupId, endedAt),
        );
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      for (const [key, rows] of ctx?.prev ?? []) {
        if (rows !== undefined) qc.setQueryData(key, rows);
      }
    },
    onSettled: (_data, _err, { sessionId }) => {
      qc.invalidateQueries({ queryKey: chatKeys.wakeups(sessionId) });
      qc.invalidateQueries({ queryKey: chatKeys.myWakeups(wsId) });
    },
  });
}

/** Undo a recent cancel; the server enforces the undo window. */
export function useRestoreChatWakeup() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.wakeup.undoFailed" },
    mutationFn: ({
      sessionId,
      wakeupId,
    }: {
      sessionId: string;
      wakeupId: string;
    }) => api.restoreChatWakeup(sessionId, wakeupId),
    onSettled: (_data, _err, { sessionId }) => {
      qc.invalidateQueries({ queryKey: chatKeys.wakeups(sessionId) });
      qc.invalidateQueries({ queryKey: chatKeys.myWakeups(wsId) });
    },
  });
}

/** Reschedule an active wakeup's reminder time, check interval, or deadline. */
export function useRescheduleChatWakeup() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.wakeup.timingFailed" },
    mutationFn: ({
      sessionId,
      wakeupId,
      timing,
    }: {
      sessionId: string;
      wakeupId: string;
      timing: ChatWakeupTiming;
    }) => api.rescheduleChatWakeup(sessionId, wakeupId, timing),
    onSettled: (_data, _err, { sessionId }) => {
      qc.invalidateQueries({ queryKey: chatKeys.wakeups(sessionId) });
      qc.invalidateQueries({ queryKey: chatKeys.myWakeups(wsId) });
    },
  });
}

/** Re-run a wakeup whose report turn failed. */
export function useRetryChatWakeup() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.wakeup.retryFailed" },
    mutationFn: ({
      sessionId,
      wakeupId,
    }: {
      sessionId: string;
      wakeupId: string;
    }) => api.retryChatWakeup(sessionId, wakeupId),
    onSettled: (_data, _err, { sessionId }) => {
      qc.invalidateQueries({ queryKey: chatKeys.wakeups(sessionId) });
      qc.invalidateQueries({ queryKey: chatKeys.myWakeups(wsId) });
      qc.invalidateQueries({ queryKey: chatKeys.pendingTask(sessionId) });
    },
  });
}

/** Trigger an active wakeup immediately ("Wake now"). */
export function useFireChatWakeup() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.wakeup.wakeFailed" },
    mutationFn: ({
      sessionId,
      wakeupId,
    }: {
      sessionId: string;
      wakeupId: string;
    }) => api.fireChatWakeup(sessionId, wakeupId),
    onSettled: (_data, _err, { sessionId }) => {
      qc.invalidateQueries({ queryKey: chatKeys.wakeups(sessionId) });
      qc.invalidateQueries({ queryKey: chatKeys.myWakeups(wsId) });
      qc.invalidateQueries({ queryKey: chatKeys.pendingTask(sessionId) });
    },
  });
}
