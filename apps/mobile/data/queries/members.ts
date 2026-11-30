import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";

export const memberListOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: ["members", wsId] as const,
    queryFn: ({ signal }) => api.listMembers(wsId!, { signal }),
    enabled: !!wsId,
  });

/** Workspace's pending invitations (owners/admins see them on the members
 *  page; the server only returns rows the caller may view). */
export const invitationListOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: ["invitations", wsId] as const,
    queryFn: ({ signal }) => api.listWorkspaceInvitations(wsId!, { signal }),
    enabled: !!wsId,
  });

/**
 * The workspace's active share link(s) — admin-only (iteration 305).
 *
 * `canManage` is a hard gate on the REQUEST, not just on the UI: the endpoint
 * sits behind `RequireWorkspaceRoleFromURL(owner, admin)`, so a plain member
 * firing it would get a 403 on every visit to the members page and the query
 * would sit in an error state behind a view they cannot see anyway.
 *
 * `retry: false` for the same reason the route's other admin reads disable it:
 * a 403 is a decision, not a transient failure, and three retries of a
 * decision only delay the (hidden) error.
 *
 * `enabled: false` still yields `data: undefined`, which the caller reads as
 * an empty list — so the tab's count renders 0 rather than a spinner nobody
 * can resolve.
 */
export const shareLinkListOptions = (
  wsId: string | null,
  canManage: boolean,
) =>
  queryOptions({
    queryKey: ["share-links", wsId] as const,
    queryFn: ({ signal }) => api.listShareLinks(wsId!, { signal }),
    enabled: !!wsId && canManage,
    retry: false,
  });
