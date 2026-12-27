/**
 * Subscribed issue IDs for the current workspace member (`GET /api/issues/subscribed`).
 * Mirrors `packages/core/issues/subscribed.ts`: kept outside `issueKeys.all(wsId)`
 * so broad issue invalidations do not refetch it unnecessarily; it only changes
 * when subscriptions change.
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "@/data/api";

export const subscribedIssueKeys = {
  all: (wsId: string | null) => ["issue-subscribed", wsId] as const,
};

export const subscribedIssueIdsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: subscribedIssueKeys.all(wsId),
    queryFn: ({ signal }) => api.listSubscribedIssueIds({ signal }),
    enabled: !!wsId,
    staleTime: 60_000,
  });

export async function refreshSubscribedIssues(
  qc: QueryClient,
  wsId: string | null,
): Promise<void> {
  if (!wsId) return;
  const queryKey = subscribedIssueKeys.all(wsId);
  await qc.cancelQueries({ queryKey });
  await qc.invalidateQueries({ queryKey });
}
