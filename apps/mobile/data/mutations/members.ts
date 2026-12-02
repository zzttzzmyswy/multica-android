/**
 * Workspace member mutations (role change / removal / invite). Mirrors the
 * semantics of packages/core/api/client.ts member methods backed by the
 * server's own permission checks — mobile enforces the same coarse guards
 * (self-protection, owner protection) in the UI, but the server is the
 * real gate.
 *
 * Deliberately NO optimistic patching: a role change's authoritative shape
 * is the server's MemberWithUser response (the iteration-24 lesson — patch
 * with the response object, not the request), and a removal navigates away.
 * Both settle with an invalidate of the members list so the row re-reads
 * truth. Only the list cache is invalidated — the row pages read the same
 * `memberListOptions` cache, so a refreshed list refreshes them too.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CreateShareLinkRequest, MemberRole } from "@multica/core/types";
import { api } from "@/data/api";
import {
  memberListOptions,
  invitationListOptions,
  shareLinkListOptions,
} from "@/data/queries/members";
import { useWorkspaceStore } from "@/data/workspace-store";

export function useUpdateMemberRole() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({
      memberId,
      role,
      projectIds,
    }: {
      memberId: string;
      role: MemberRole;
      /**
       * Required when the target BECOMES a guest (iteration 309) — the server
       * rejects a guest with no projects, and the same request is what carries
       * them (web's `UpdateMemberRequest.project_ids`).
       */
      projectIds?: string[];
    }) =>
      api.updateMemberRole(wsId!, memberId, {
        role,
        ...(projectIds ? { project_ids: projectIds } : {}),
      }),
    onSettled: () => {
      if (!wsId) return;
      void qc.invalidateQueries({ queryKey: memberListOptions(wsId).queryKey });
    },
  });
}

/**
 * Replace the projects a guest can see (iteration 309).
 *
 * Separate from `useUpdateMemberRole` because the server exposes it as its own
 * endpoint and its own permission path: a role change moves a seat, this only
 * widens or narrows an existing guest's visibility. Web keeps them separate for
 * the same reason (`api.setMemberProjects` vs `api.updateMember`).
 */
export function useSetMemberProjects() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({
      memberId,
      projectIds,
    }: {
      memberId: string;
      projectIds: string[];
    }) => api.setMemberProjects(wsId!, memberId, projectIds),
    onSettled: () => {
      if (!wsId) return;
      void qc.invalidateQueries({ queryKey: memberListOptions(wsId).queryKey });
    },
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (memberId: string) => api.removeMember(wsId!, memberId),
    onSettled: () => {
      if (!wsId) return;
      void qc.invalidateQueries({ queryKey: memberListOptions(wsId).queryKey });
    },
  });
}

export function useInviteMember() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({ email, role }: { email: string; role: MemberRole }) =>
      api.inviteMember(wsId!, { email, role }),
    onSettled: () => {
      if (!wsId) return;
      void qc.invalidateQueries({ queryKey: memberListOptions(wsId).queryKey });
      void qc.invalidateQueries({
        queryKey: invitationListOptions(wsId).queryKey,
      });
    },
  });
}

export function useRevokeInvitation() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (invitationId: string) =>
      api.revokeInvitation(wsId!, invitationId),
    onSettled: () => {
      if (!wsId) return;
      void qc.invalidateQueries({ queryKey: memberListOptions(wsId).queryKey });
      void qc.invalidateQueries({
        queryKey: invitationListOptions(wsId).queryKey,
      });
    },
  });
}
/**
 * The cache keys a share-link write must invalidate (iteration 305).
 *
 * Extracted as a pure function for the same reason
 * `project-access.ts`'s `projectAccessInvalidationKeys` is: the choice of which
 * cache to drop is the part that can silently go wrong, and the mobile vitest
 * lane is Node-only (`vitest.config.ts`), so it has no renderer to observe a
 * hook through.
 *
 * **Why invalidate instead of patching — the whole point of this list.**
 * `POST /api/workspaces/{id}/share-links` deactivates the workspace's previous
 * link in the same transaction that inserts the new one
 * (`DeactivateWorkspaceShareLinks` plus the partial unique index on
 * `WHERE is_active`). An optimistic append would therefore leave the cached
 * array holding the OLD row — already dead on the server — beside the new one,
 * so the UI would show two links that both look usable when only one is. Web
 * reaches the same conclusion (`invalidateQueries(workspaceKeys.shareLinks)`).
 */
export function shareLinkInvalidationKeys(wsId: string) {
  return [shareLinkListOptions(wsId, true).queryKey];
}

/**
 * Create a workspace share link (iteration 305).
 *
 * No optimistic write, and not the usual "patch with the response" either —
 * see `shareLinkInvalidationKeys` for why the rotation makes both wrong. The
 * settle invalidates and lets the list re-read the server's truth, which is
 * also why the create dialog can close immediately: both the row and the tab's
 * count come back from that one refetch.
 */
export function useCreateShareLink() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (data: CreateShareLinkRequest) =>
      api.createShareLink(wsId!, data),
    onSettled: () => {
      if (!wsId) return;
      for (const queryKey of shareLinkInvalidationKeys(wsId)) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Revoke a share link. Idempotent on the server, so a repeat from a second
 *  admin is a success; the list is re-read either way. */
export function useRevokeShareLink() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (linkId: string) => api.revokeShareLink(wsId!, linkId),
    onSettled: () => {
      if (!wsId) return;
      for (const queryKey of shareLinkInvalidationKeys(wsId)) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}
