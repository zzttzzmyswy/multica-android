/**
 * Issue read/unread mutations (`POST /api/issues/:id/read`,
 * `POST /api/issues/:id/unread`).
 *
 * Mirrors `packages/core/issues/unread.ts`:
 *   - Optimistic cache patch in `onMutate`, rollback on error, invalidate on settle;
 *   - Idempotent retry up to 2 times for network/timeout (`status === undefined`
 *     or `status === 0`) and `5xx`; never retries `4xx`.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IssueUnread } from "@multica/core/types";
import { api } from "@/data/api";
import { issueUnreadKeys } from "@/data/queries/issue-unread";

/** Pure optimistic patch for the `issue-unread` list cache. */
export function applyIssueUnreadOptimistic(
  old: IssueUnread[] | undefined,
  issueId: string,
  unread: boolean,
  nowIso: string = new Date().toISOString(),
): IssueUnread[] | undefined {
  if (!old) return old;
  const has = old.some((item) => item.issue_id === issueId);
  if (!unread) {
    return has ? old.filter((item) => item.issue_id !== issueId) : old;
  }
  if (has) return old;
  return [
    {
      issue_id: issueId,
      outcome: "manual",
      agent_id: null,
      task_id: null,
      comment_id: null,
      created_at: nowIso,
    },
    ...old,
  ];
}

/** Retry at most twice for transport errors (undefined / status 0) or 5xx. */
export function shouldRetryIssueUnreadMutation(
  failures: number,
  err: unknown,
): boolean {
  const status = (err as { status?: number } | null | undefined)?.status;
  return failures < 2 && (status === undefined || status === 0 || status >= 500);
}

function useSetIssueUnread(wsId: string | null, unread: boolean) {
  const qc = useQueryClient();
  const key = issueUnreadKeys.all(wsId);

  return useMutation({
    mutationFn: (issueId: string) =>
      unread ? api.markIssueUnread(issueId) : api.markIssueRead(issueId),
    retry: shouldRetryIssueUnreadMutation,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    onMutate: async (issueId) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<IssueUnread[]>(key);
      qc.setQueryData<IssueUnread[]>(key, (old) =>
        applyIssueUnreadOptimistic(old, issueId, unread),
      );
      return { prev };
    },
    onError: (_err, _issueId, ctx) => {
      if (ctx?.prev !== undefined) qc.setQueryData(key, ctx.prev);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export function useMarkIssueRead(wsId: string | null) {
  return useSetIssueUnread(wsId, false);
}

export function useMarkIssueUnread(wsId: string | null) {
  return useSetIssueUnread(wsId, true);
}
