/**
 * Workspace-level mutations (update details / leave / delete). Semantics
 * mirror packages/core/workspace/mutations.ts + the settings workspace-tab
 * flows (packages/views/settings/components/workspace-tab.tsx), adapted for
 * mobile:
 *
 *   - `useUpdateWorkspace` invalidates `["workspaces"]` on BOTH success and
 *     failure. The whole app derives the workspace name/slug from that single
 *     cache (tab header, switch-workspace, select-workspace), so a confirmed
 *     rename must re-read server truth everywhere; an ambiguous transport
 *     failure may have committed upstream, so a reconcile refetch is cheap
 *     and correct either way.
 *
 *   - `useLeaveWorkspace` / `useDeleteWorkspace` are fired from a
 *     confirmation dialog, each then invalidate the list. The caller awaits
 *     the mutation BEFORE navigating (mobile/CLAUDE.md: flows that navigate
 *     must await the server; no optimistic removal), clears the workspace
 *     store, and routes to /select-workspace — the store clear matters
 *     because ApiClient.fetch injects X-Workspace-Slug from it, and a stale
 *     slug after leave/delete would leak into later requests.
 *
 * No optimistic patching of the workspace row: the server's returned
 * Workspace is authoritative (the iteration-24 lesson — patch with the
 * response object, not the request), but since the list query re-reads the
 * canonical rows after invalidation, callers get truth without duplicating
 * the patch logic.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Workspace } from "@multica/core/types";
import { api, type UpdateWorkspaceRequest } from "@/data/api";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { getDisplayBaseUrl } from "@/data/server-config";
import { writeSessionSnapshot } from "@/data/disk-cache";
import {
  applyAuthoritativeWorkspacePin,
  applyOptimisticWorkspacePin,
} from "@/lib/workspace-pin-sort";
import { WRITE_FAILURE_TITLE_KEY } from "@/lib/write-failure";

export function useUpdateWorkspace() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({
      workspaceId,
      patch,
    }: {
      workspaceId: string;
      patch: UpdateWorkspaceRequest;
    }) => api.updateWorkspace(workspaceId, patch),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: workspaceListOptions().queryKey });
    },
  });
}

export function useLeaveWorkspace() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (workspaceId: string) => api.leaveWorkspace(workspaceId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: workspaceListOptions().queryKey });
    },
  });
}

export function useDeleteWorkspace() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (workspaceId: string) => api.deleteWorkspace(workspaceId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: workspaceListOptions().queryKey });
    },
  });
}

export function useSetWorkspacePinned() {
  const qc = useQueryClient();
  const listKey = workspaceListOptions().queryKey;

  return useMutation({
    mutationKey: ["setWorkspacePinned"] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "workspacePin.updateFailed" },
    mutationFn: ({
      workspaceId,
      pinned,
    }: {
      workspaceId: string;
      pinned: boolean;
    }) => api.setWorkspacePinned(workspaceId, pinned),
    onMutate: async ({ workspaceId, pinned }) => {
      await qc.cancelQueries({ queryKey: listKey });
      const previous = qc.getQueryData<Workspace[]>(listKey);
      if (previous) {
        const next = applyOptimisticWorkspacePin(previous, workspaceId, pinned);
        qc.setQueryData<Workspace[]>(listKey, next);
      }
      return { previous };
    },
    onSuccess: (data, { workspaceId }) => {
      qc.setQueryData<Workspace[]>(listKey, (old) => {
        if (!old) return old;
        const next = applyAuthoritativeWorkspacePin(
          old,
          workspaceId,
          data.pinned_at,
        );
        const baseUrl = getDisplayBaseUrl();
        if (baseUrl && next.length > 0) {
          writeSessionSnapshot(baseUrl, { workspaces: next });
        }
        return next;
      });
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) {
        qc.setQueryData<Workspace[]>(listKey, ctx.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: listKey });
    },
  });
}