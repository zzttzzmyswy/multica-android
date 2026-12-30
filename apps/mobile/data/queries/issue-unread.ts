/**
 * Viewer's unread issues (`GET /api/issues/unread`).
 *
 * Mirrors `packages/core/issues/unread.ts`: kept outside `issueKeys` so broad
 * issue invalidations do not refetch it; it refreshes only on `issue_unread:changed`
 * realtime events, reconnects, and the viewer's own read/unread writes.
 */
import { useCallback } from "react";
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import type { IssueUnread } from "@multica/core/types";
import { api } from "@/data/api";

export const issueUnreadKeys = {
  all: (wsId: string | null) => ["issue-unread", wsId] as const,
};

export function issueUnreadOptions(wsId: string | null) {
  return queryOptions({
    queryKey: issueUnreadKeys.all(wsId),
    queryFn: ({ signal }) => api.listIssueUnread({ signal }),
    enabled: !!wsId,
  });
}

/**
 * Re-reads the unread list after a server-side change. Cancels in-flight reads
 * first so an earlier response cannot overwrite the fresher change.
 */
export async function refreshIssueUnread(qc: QueryClient, wsId: string) {
  const queryKey = issueUnreadKeys.all(wsId);
  await qc.cancelQueries({ queryKey });
  await qc.invalidateQueries({ queryKey });
}

/**
 * The timeline item an unread mark points at: the last comment its run left,
 * or the run itself when it left none. `null` for a manual mark.
 */
export function issueUnreadTarget(unread: IssueUnread | null): string | null {
  return unread?.comment_id ?? unread?.task_id ?? null;
}

/** The viewer's unread mark on one issue, or `null` when it is read. */
export function useIssueUnread(
  wsId: string | null,
  issueId: string,
): IssueUnread | null {
  const select = useCallback(
    (items: IssueUnread[]) =>
      items.find((item) => item.issue_id === issueId) ?? null,
    [issueId],
  );
  const { data = null } = useQuery({
    ...issueUnreadOptions(wsId),
    select,
    enabled: !!wsId && !!issueId,
  });
  return data;
}

const selectUnreadIssueIds = (items: IssueUnread[]) =>
  items.map((item) => item.issue_id);

/** The ids of the viewer's unread issues. */
export function useIssueUnreadIds(wsId: string | null, enabled = true) {
  const { data, isError, isFetching, refetch } = useQuery({
    ...issueUnreadOptions(wsId),
    select: selectUnreadIssueIds,
    enabled: enabled && !!wsId,
  });
  return {
    data,
    isError: isError && !isFetching && data === undefined,
    refetch,
  };
}
