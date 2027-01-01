/**
 * Mobile inbox cache patchers. Mirrors `packages/core/inbox/ws-updaters.ts`
 * (per CLAUDE.md "Mobile-owned updaters" — copy the design, don't import:
 * key factory binding + cache shape can drift independently).
 *
 * Two cross-cutting events that change inbox state without firing an
 * `inbox:*` event:
 *   - `issue:updated` carrying a new status → the inbox row's StatusIcon
 *     must update inline. Without this patch the row keeps showing the
 *     prior status until the next inbox event triggers a full refetch.
 *   - `issue:deleted` → all inbox items pointing at that issue are gone
 *     server-side (FK ON DELETE CASCADE in the DB); the cache should drop
 *     them too, otherwise tapping an inbox row navigates to a 404 issue.
 *
 * Both patch the MAIN and ARCHIVED lists — archived rows render the same
 * status icon and reference the same issues (mirrors packages/core/inbox/
 * ws-updaters.ts). Listing-level only; use-inbox-realtime wires these into
 * the WS layer.
 */
import type { QueryClient } from "@tanstack/react-query";
import type {
  InboxItem,
  InboxWorkspaceUnread,
  IssueStatus,
} from "@multica/core/types";
import {
  inboxKeys,
  mapArchivedInboxCache,
  type ArchivedInboxCache,
} from "@/data/queries/inbox";
import { markInboxReadFresh } from "@/data/queries/inbox-freshness";
import { deduplicateInboxItems } from "@/lib/inbox-display";

export function patchInboxIssueStatus(
  qc: QueryClient,
  wsId: string,
  issueId: string,
  status: IssueStatus,
) {
  const patch = (old: InboxItem[] | undefined) =>
    old?.map((i) =>
      i.issue_id === issueId ? { ...i, issue_status: status } : i,
    );
  qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), patch);
  // The archive is a paged infinite query, and an `issue:updated` has to
  // reach every cached page under the prefix — a status icon that updates in
  // the main list but not the archive would show two different states for one
  // issue. Prefix-based, so pages cached under other filter selections are
  // patched too (see `mapArchivedInboxCache`).
  for (const [key, data] of qc.getQueriesData<ArchivedInboxCache>({
    queryKey: inboxKeys.archived(wsId),
  })) {
    if (data) qc.setQueryData(key, mapArchivedInboxCache(data, patch));
  }
}

export function dropInboxItemsByIssue(
  qc: QueryClient,
  wsId: string,
  issueId: string,
) {
  const drop = (old: InboxItem[] | undefined) =>
    old?.filter((i) => i.issue_id !== issueId);
  qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), drop);
  for (const [key, data] of qc.getQueriesData<ArchivedInboxCache>({
    queryKey: inboxKeys.archived(wsId),
  })) {
    if (data) qc.setQueryData(key, mapArchivedInboxCache(data, drop));
  }
}

/**
 * Remove a permanently deleted inbox notification (`inbox:deleted`) from both
 * the main and archived inbox caches and reconcile the cross-workspace unread
 * summary immediately without waiting for the debounced refetch.
 */
export function dropInboxItemById(
  qc: QueryClient,
  wsId: string,
  itemId: string,
) {
  if (!wsId || !itemId) return;
  const listKey = inboxKeys.list(wsId);
  const prev = qc.getQueryData<InboxItem[]>(listKey);
  if (prev) {
    const next = prev.filter((i) => i.id !== itemId);
    if (next.length !== prev.length) {
      qc.setQueryData<InboxItem[]>(listKey, next);
      patchUnreadSummaryDelta(
        qc,
        wsId,
        countActiveUnreadGroups(next) - countActiveUnreadGroups(prev),
      );
    }
  }
  const drop = (old: InboxItem[] | undefined) =>
    old?.filter((i) => i.id !== itemId);
  for (const [key, data] of qc.getQueriesData<ArchivedInboxCache>({
    queryKey: inboxKeys.archived(wsId),
  })) {
    if (data) qc.setQueryData(key, mapArchivedInboxCache(data, drop));
  }
}

/**
 * Refresh the cross-workspace unread summary (workspace-switcher dot).
 *
 * Separate from the workspace-scoped list invalidation above because the
 * summary spans EVERY workspace, so it is invalidated on any inbox event
 * regardless of which workspace the event came from — including read/archive
 * events, which the list invalidation alone would leave the dot stale for.
 * Mirrors web's `onInboxSummaryInvalidate`
 * (packages/core/inbox/ws-updaters.ts:71).
 *
 * Note the socket is bound to the ACTIVE workspace, so events raised in
 * another workspace never reach this hook. That gap is covered by the query's
 * own freshness (mobile's 60s staleTime + refetchOnWindowFocus), which is why
 * no extra polling is needed here.
 */
export function invalidateInboxSummary(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: inboxKeys.unreadSummary() });
}

// =====================================================
// Agent question closure / reopen sync (MUL-7067, MUL-11760)
// Mirrors `packages/core/inbox/ws-updaters.ts:404-576`.
// =====================================================

const CLOSED_QUESTION_GUARD_TTL_MS = 30_000;

export type QuestionClosure = "answered" | "dismissed" | "dismissedByMe";

type ClosedQuestions = Map<
  string,
  { expiresAt: number; outcome: QuestionClosure }
>;

interface ClosedQuestionGuardState {
  byWorkspace: Map<string, ClosedQuestions>;
  reconciling: boolean;
}

const closedQuestionGuardByClient = new WeakMap<
  QueryClient,
  ClosedQuestionGuardState
>();

function closedQuestionKey(issueId: string, questionCommentId: string): string {
  return `${issueId}:${questionCommentId}`;
}

function pruneClosedQuestionsForWorkspace(
  state: ClosedQuestionGuardState,
  wsId: string,
  now = Date.now(),
): ClosedQuestions | undefined {
  const wsMap = state.byWorkspace.get(wsId);
  if (!wsMap) return undefined;
  for (const [key, { expiresAt }] of wsMap) {
    if (expiresAt <= now) wsMap.delete(key);
  }
  if (wsMap.size === 0) {
    state.byWorkspace.delete(wsId);
    return undefined;
  }
  return wsMap;
}

function countActiveUnreadGroups(items: InboxItem[]): number {
  return deduplicateInboxItems(items).filter((i) => !i.read).length;
}

function patchUnreadSummaryDelta(
  qc: QueryClient,
  wsId: string,
  delta: number,
): void {
  if (!wsId || delta === 0) return;
  const summaryKey = inboxKeys.unreadSummary();
  const prev = qc.getQueryData<InboxWorkspaceUnread[]>(summaryKey);
  if (!prev) return;
  const invalidated = qc.getQueryState(summaryKey)?.isInvalidated === true;
  qc.setQueryData<InboxWorkspaceUnread[]>(summaryKey, (prevSummary) => {
    if (!prevSummary) return prevSummary;
    const existing = prevSummary.find((entry) => entry.workspace_id === wsId);
    const current = existing?.count ?? 0;
    const clamped = Math.max(0, current + delta);
    if (clamped === 0) {
      return existing
        ? prevSummary.filter((entry) => entry.workspace_id !== wsId)
        : prevSummary;
    }
    if (existing) {
      if (existing.count === clamped) return prevSummary;
      return prevSummary.map((entry) =>
        entry.workspace_id === wsId ? { ...entry, count: clamped } : entry,
      );
    }
    return [...prevSummary, { workspace_id: wsId, count: clamped }];
  });
  if (invalidated) {
    void qc.invalidateQueries({
      queryKey: summaryKey,
      exact: true,
      refetchType: "none",
    });
  }
}

// Only rewrite stale open reminders. An authoritative follow-up row may have
// since been marked unread, archived or restored by its recipient.
function applyClosedQuestions(
  items: InboxItem[],
  wsMap: ClosedQuestions,
): InboxItem[] {
  let changed = false;
  const next = items.map((item): InboxItem => {
    if (
      item.archived ||
      item.type !== "agent_question" ||
      !item.issue_id ||
      !item.details?.comment_id
    ) {
      return item;
    }
    const entry = wsMap.get(
      closedQuestionKey(item.issue_id, item.details.comment_id),
    );
    if (!entry) return item;
    changed = true;
    if (entry.outcome === "answered") return { ...item, archived: true };
    return {
      ...item,
      type: "question_follow_up",
      read: item.read || entry.outcome === "dismissedByMe",
    };
  });
  return changed ? next : items;
}

function ensureClosedQuestionGuard(qc: QueryClient): ClosedQuestionGuardState {
  let state = closedQuestionGuardByClient.get(qc);
  if (state) return state;
  state = {
    byWorkspace: new Map(),
    reconciling: false,
  };
  closedQuestionGuardByClient.set(qc, state);
  const guard = state;

  // Guard active inbox list fetches against stale read-replica snapshots
  // resurrecting a question this client already knows is answered or dismissed.
  qc.getQueryCache().subscribe((event) => {
    if (guard.reconciling || guard.byWorkspace.size === 0) return;
    if (
      event.type !== "updated" ||
      event.action.type !== "success" ||
      event.action.manual
    ) {
      return;
    }
    const queryKey = event.query.queryKey;
    if (
      queryKey.length !== 3 ||
      queryKey[0] !== "inbox" ||
      typeof queryKey[1] !== "string" ||
      queryKey[2] !== "list"
    ) {
      return;
    }
    const wsId = queryKey[1];
    const wsMap = pruneClosedQuestionsForWorkspace(guard, wsId);
    if (!wsMap) return;
    const items = event.query.state.data as InboxItem[] | undefined;
    if (!Array.isArray(items)) return;
    const next = applyClosedQuestions(items, wsMap);
    if (next === items) return;
    guard.reconciling = true;
    try {
      const invalidated = event.query.state.isInvalidated === true;
      qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), next);
      if (invalidated) {
        void qc.invalidateQueries({
          queryKey: inboxKeys.list(wsId),
          exact: true,
          refetchType: "none",
        });
      }
    } finally {
      guard.reconciling = false;
    }
  });

  return guard;
}

/**
 * Re-reads the inbox lists and unread summary from the primary (`?fresh=1`)
 * after a question closed or reopened. Cancels stale in-flight fetches first.
 */
export async function refreshInboxFromPrimary(
  qc: QueryClient,
  wsId: string,
): Promise<void> {
  if (!wsId) return;
  markInboxReadFresh(qc, wsId);
  await Promise.all([
    qc.cancelQueries({ queryKey: inboxKeys.list(wsId) }),
    qc.cancelQueries({ queryKey: inboxKeys.archived(wsId) }),
    qc.cancelQueries({ queryKey: inboxKeys.unreadSummary() }),
  ]);
  await Promise.all([
    qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) }),
    qc.invalidateQueries({ queryKey: inboxKeys.archived(wsId) }),
    qc.invalidateQueries({ queryKey: inboxKeys.unreadSummary() }),
  ]);
}

/**
 * Clears the closed-question stale-refetch guard when an answered question is
 * reopened (e.g. its answer comment is deleted) and switches subsequent inbox
 * reads to primary consistency so the restored reminder is visible right away.
 */
export function onInboxQuestionReopened(
  qc: QueryClient,
  wsId: string,
  issueId: string,
  questionCommentId: string,
): void {
  if (!wsId || !issueId || !questionCommentId) return;
  markInboxReadFresh(qc, wsId);
  const guard = closedQuestionGuardByClient.get(qc);
  const wsMap = guard?.byWorkspace.get(wsId);
  if (!wsMap) return;
  wsMap.delete(closedQuestionKey(issueId, questionCommentId));
  if (wsMap.size === 0) {
    guard?.byWorkspace.delete(wsId);
  }
}

/**
 * An answer retires the request (`archived: true`). A dismissal converts it to
 * a personal `question_follow_up`, marked read only for the dismisser
 * (`dismissedByMe`). Returns true when the cached list changed.
 */
export function onInboxQuestionClosed(
  qc: QueryClient,
  wsId: string,
  issueId: string,
  questionCommentId: string,
  outcome: QuestionClosure = "answered",
): boolean {
  if (!wsId || !issueId || !questionCommentId) return false;
  markInboxReadFresh(qc, wsId);
  const guard = ensureClosedQuestionGuard(qc);
  const wsMap: ClosedQuestions =
    pruneClosedQuestionsForWorkspace(guard, wsId) ?? new Map();
  const key = closedQuestionKey(issueId, questionCommentId);
  // A WS broadcast carries no personal read state: never downgrade our own
  // `dismissedByMe` entry back to `dismissed`.
  if (outcome === "dismissed" && wsMap.get(key)?.outcome === "dismissedByMe") {
    return false;
  }
  wsMap.set(key, {
    outcome,
    expiresAt: Date.now() + CLOSED_QUESTION_GUARD_TTL_MS,
  });
  guard.byWorkspace.set(wsId, wsMap);

  const listKey = inboxKeys.list(wsId);
  const prev = qc.getQueryData<InboxItem[]>(listKey);
  if (!prev) return false;
  const next = applyClosedQuestions(prev, wsMap);
  if (next === prev) return false;
  const invalidated = qc.getQueryState(listKey)?.isInvalidated === true;
  qc.setQueryData<InboxItem[]>(listKey, next);
  if (invalidated) {
    void qc.invalidateQueries({
      queryKey: listKey,
      exact: true,
      refetchType: "none",
    });
  }
  patchUnreadSummaryDelta(
    qc,
    wsId,
    countActiveUnreadGroups(next) - countActiveUnreadGroups(prev),
  );
  return true;
}
