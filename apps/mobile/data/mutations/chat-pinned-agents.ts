/**
 * Chat pinned quick-agent mutations — optimistic pin & unpin with error rollback.
 *
 * Mirrors `usePinChatAgent` / `useUnpinChatAgent` in web's
 * `packages/core/chat/mutations.ts` (v0.17.4-myswy.1).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChatPinnedAgent } from "@multica/core/types";
import { api } from "@/data/api";
import { chatKeys } from "@/data/queries/chat";
import { useWorkspaceStore } from "@/data/workspace-store";
import { WRITE_FAILURE_TITLE_KEY } from "@/lib/write-failure";
import {
  optimisticallyPinChatAgent,
  optimisticallyUnpinChatAgent,
} from "@/lib/chat-pinned-agents";

export function usePinChatAgent() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.pinnedAgents.updateFailed" },
    mutationFn: (agentId: string) => api.pinChatAgent(agentId),
    onMutate: async (agentId) => {
      const key = chatKeys.pinnedAgents(wsId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ChatPinnedAgent[]>(key);
      qc.setQueryData<ChatPinnedAgent[]>(key, (old) =>
        optimisticallyPinChatAgent(old, agentId),
      );
      return { prev, key };
    },
    onError: (_err, _agentId, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(ctx.key, ctx.prev);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: chatKeys.pinnedAgents(wsId) });
    },
  });
}

export function useUnpinChatAgent() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "chat.pinnedAgents.updateFailed" },
    mutationFn: (agentId: string) => api.unpinChatAgent(agentId),
    onMutate: async (agentId) => {
      const key = chatKeys.pinnedAgents(wsId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ChatPinnedAgent[]>(key);
      qc.setQueryData<ChatPinnedAgent[]>(key, (old) =>
        optimisticallyUnpinChatAgent(old, agentId),
      );
      return { prev, key };
    },
    onError: (_err, _agentId, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(ctx.key, ctx.prev);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: chatKeys.pinnedAgents(wsId) });
    },
  });
}
