/**
 * Mobile inbox mutations. Mirrors the optimistic-update + invalidate pattern
 * of packages/core/inbox/mutations.ts — written here in mobile-owned code
 * per Sharing Principles (no runtime imports from @multica/core mutations).
 *
 * Behavioral parity:
 *   - mark-read: flip `read` to true locally; rollback on error; settle invalidate.
 *     `onMutate` writes setQueryData BEFORE awaiting cancelQueries — this is
 *     load-bearing for iOS Stack push transitions: when the user taps an
 *     inbox row and we router.push to issue/[id], iOS captures a snapshot of
 *     the source view for the slide animation; if the read-state flip hadn't
 *     landed in cache by that snapshot, the row appears unread frozen in
 *     the animation. Synchronous setQueryData ensures the next paint already
 *     has the flipped state. (Previously the caller did this hack at tap
 *     site; moved into the mutation so every caller benefits.)
 *   - archive single: flip `archived` to true on the item AND on every other
 *     inbox row that shares the same `issue_id` (web does the same — see
 *     packages/core/inbox/mutations.ts:37-46). Visually the row disappears
 *     because `deduplicateInboxItems` (apps/mobile/lib/inbox-display.ts)
 *     filters archived items out before render.
 *   - mark-all-read: flip `read` to true on every non-archived row (matches
 *     web; the server-side query does the same predicate).
 *   - archive batch (all / all-read / completed): no optimistic patch — the
 *     row predicates depend on server-side state (e.g. issue.status="done"
 *     isn't carried on every row, and mobile shouldn't re-derive the filter).
 *     Just invalidate on settle. Matches web.
 */
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  InboxItem,
  InboxWorkspaceUnread,
  SnoozedInboxIssue,
} from "@multica/core/types";
import { isInboxRowListed } from "@multica/core/inbox/snooze";
import { api } from "@/data/api";
import { inboxKeys } from "@/data/queries/inbox";
import { issueKeys } from "@/data/queries/issue-keys";
import { refreshSubscribedIssues } from "@/data/queries/subscribed-issues";
import { invalidateInboxSummary } from "@/data/realtime/inbox-ws-updaters";
import { useWorkspaceStore } from "@/data/workspace-store";
import { deduplicateInboxItems } from "@/lib/inbox-display";
import {
  acquireInboxWrite,
  patchInboxFields,
  patchInboxSnooze,
  resolveInboxIssue,
  rollbackInboxFields,
  rollbackInboxSnooze,
} from "./inbox-optimistic";
import {
  WRITE_FAILURE_TITLE_KEY,
  WRITE_FAILURE_CONFLICT_KEY,
  WRITE_FAILURE_CONFLICT_CODE_KEY,
} from "@/lib/write-failure";

const pendingFeedback = {
  [WRITE_FAILURE_CONFLICT_KEY]: "inbox.actionPending",
  [WRITE_FAILURE_CONFLICT_CODE_KEY]: "inbox_action_pending",
};

export function useMarkInboxRead() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.markReadFailed" },
    mutationFn: (id: string) => api.markInboxRead(id),
    onMutate: async (id) => {
      const key = inboxKeys.list(wsId);
      const release = acquireInboxWrite(qc, wsId, [`read:${id}`]);
      // Capture before the synchronous navigation-critical read flip.
      const undo = patchInboxFields(qc, [key], "read", true, (item) => item.id === id);
      try {
        await qc.cancelQueries({ queryKey: key }, { revert: false });
        return { undo, release };
      } catch (error) {
        rollbackInboxFields(qc, undo);
        release();
        throw error;
      }
    },
    onError: (_err, _id, ctx) => rollbackInboxFields(qc, ctx?.undo),
    onSettled: async (_data, _error, _variables, ctx) => {
      if (!ctx) return;
      try {
        // A failed refresh must not turn a successful write into a rollback.
        await qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) }).catch(() => undefined);
      } finally {
        ctx.release();
      }
    },
  });
}

/**
 * Flip a notification back to unread — the inverse of useMarkInboxRead.
 *
 * Mirrors web's useMarkInboxUnread (packages/core/inbox/mutations.ts): same
 * optimistic shape as marking read (predictable outcome, no navigation, trivial
 * rollback). The unread tab badge derives from the main list's cache
 * (lib/unread-counts.ts), so the optimistic patch raises the badge without
 * waiting for the round-trip; onSettled invalidates for convergence.
 */
export function useMarkInboxUnread() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.markUnreadFailed" },
    mutationFn: (id: string) => api.markInboxUnread(id),
    onMutate: async (id) => {
      const key = inboxKeys.list(wsId);
      const release = acquireInboxWrite(qc, wsId, [`read:${id}`]);
      const undo = patchInboxFields(qc, [key], "read", false, (item) => item.id === id);
      try {
        await qc.cancelQueries({ queryKey: key }, { revert: false });
        return { undo, release };
      } catch (error) {
        rollbackInboxFields(qc, undo);
        release();
        throw error;
      }
    },
    onError: (_err, _id, ctx) => rollbackInboxFields(qc, ctx?.undo),
    onSettled: async (_data, _error, _variables, ctx) => {
      if (!ctx) return;
      try {
        // A failed refresh must not turn a successful write into a rollback.
        await qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) }).catch(() => undefined);
        // The switcher dot must light again when this workspace goes back to
        // having unread items — that count lives on the server. Mirrors web's
        // useMarkInboxUnread (packages/core/inbox/mutations.ts:71).
        invalidateInboxSummary(qc);
      } finally {
        ctx.release();
      }
    },
  });
}

export function useArchiveInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.archiveFailed" },
    mutationFn: (id: string) => api.archiveInbox(id),
    onMutate: async (id) => {
      // Resolve once across all pages BEFORE patching any page: siblings can
      // live on a page that does not contain the tapped notification.
      const issueId = resolveInboxIssue(qc, wsId, id);
      const release = acquireInboxWrite(qc, wsId, [`archived:${issueId ? `issue:${issueId}` : `item:${id}`}`]);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.list(wsId) });
        const keys = [inboxKeys.list(wsId)];
        const undo = patchInboxFields(qc, keys, "archived", true,
          (item) => item.id === id || (!!issueId && item.issue_id === issueId));
        // Opposite bucket is invalidated, never optimistically inserted into.
        return { undo, release };
      } catch (error) {
        release();
        throw error;
      }
    },
    onError: (_err, _id, ctx) => rollbackInboxFields(qc, ctx?.undo),
    onSettled: async (_data, _error, _variables, ctx) => {
      if (!ctx) return;
      try {
        // Both lists: the item just moved from the main inbox into the archive,
        // and a sibling of the same issue could resurface in the archived view
        // after the refetch (web invalidates all inbox keys too). The prefix
        // reaches the paged archive and its facets, so the counts follow the
        // rows rather than lagging a reload behind.
        await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      } finally {
        ctx.release();
      }
    },
  });
}

/**
 * Pure optimistic patch for archiving: flip `archived:true` on the row AND on
 * every sibling that shares the same issue_id — the single archive endpoint
 * archives the whole issue group server-side, and patching only the tapped row
 * would let the dedup'd siblings briefly resurface between the request and the
 * WS invalidate. Exported for the pure-function tests (mutations/inbox-patches).
 */
export function archiveInboxPatch(
  prev: InboxItem[] | undefined,
  id: string,
): InboxItem[] | undefined {
  if (!prev) return undefined;
  const target = prev.find((i) => i.id === id);
  const issueId = target?.issue_id ?? null;
  return prev.map((item) =>
    item.id === id || (issueId && item.issue_id === issueId)
      ? { ...item, archived: true }
      : item,
  );
}

/**
 * Restore an archived notification to the main inbox.
 *
 * Mirrors web's useUnarchiveInbox (packages/core/inbox/mutations.ts): the
 * optimistic patch targets the ARCHIVED cache only — flipping `archived:false`
 * drops the row out of the archived view at once (the dedup helper filters on
 * it), the user stays put, and rollback restores only this write's changed
 * archived flags. The main list is left to onSettled: its contents after a
 * restore are the server's call (which sibling rows come back, their read
 * state, their order), so it is invalidated instead of reconstructed
 * client-side. The server preserves the row's read state verbatim.
 */
export function useUnarchiveInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.unarchiveFailed" },
    mutationFn: (id: string) => api.unarchiveInbox(id),
    onMutate: async (id) => {
      // Resolve once across all pages BEFORE patching any page: siblings can
      // live on a page that does not contain the tapped notification.
      const issueId = resolveInboxIssue(qc, wsId, id);
      const release = acquireInboxWrite(qc, wsId, [`archived:${issueId ? `issue:${issueId}` : `item:${id}`}`]);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.archived(wsId) });
        const keys = qc.getQueriesData({ queryKey: inboxKeys.archived(wsId) }).map(([key]) => key);
        const undo = patchInboxFields(qc, keys, "archived", false,
          (item) => item.id === id || (!!issueId && item.issue_id === issueId));
        // Opposite bucket is invalidated, never optimistically inserted into.
        return { undo, release };
      } catch (error) {
        release();
        throw error;
      }
    },
    onError: (_err, _id, ctx) => rollbackInboxFields(qc, ctx?.undo),
    onSettled: async (_data, _error, _variables, ctx) => {
      if (!ctx) return;
      try {
        // Both lists: the item just moved from the archive back into the main
        // inbox, and the unread tab badge rises again when it was archived
        // unread (that badge derives from the main list cache).
        await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
        // …and so does the cross-workspace switcher dot, which is a server-side
        // count. Mirrors web's useUnarchiveInbox
        // (packages/core/inbox/mutations.ts:145).
        invalidateInboxSummary(qc);
      } finally {
        ctx.release();
      }
    },
  });
}

/**
 * Pure optimistic patch for unarchiving: flip `archived:false` on the row AND
 * on every sibling sharing the same issue_id — the single unarchive endpoint
 * restores the whole issue group server-side, and patching only the tapped row
 * would let the dedup'd siblings linger in the archived view until the
 * refetch. Exported for the pure-function tests (mutations/inbox-patches).
 */
export function unarchiveInboxPatch(
  prev: InboxItem[] | undefined,
  id: string,
): InboxItem[] | undefined {
  if (!prev) return undefined;
  const target = prev.find((i) => i.id === id);
  const issueId = target?.issue_id ?? null;
  return prev.map((item) =>
    item.id === id || (issueId && item.issue_id === issueId)
      ? { ...item, archived: false }
      : item,
  );
}

/**
 * Pure optimistic patch for mark-unread: flip `read:false` on the single row.
 * A row never lives in both caches (the server's main/archived queries are
 * mutually exclusive by issue), so no sibling or cross-list patching is needed.
 * Exported for the pure-function tests (mutations/inbox-patches).
 */
export function markInboxUnreadPatch(
  prev: InboxItem[] | undefined,
  id: string,
): InboxItem[] | undefined {
  if (!prev) return undefined;
  return prev.map((item) => (item.id === id ? { ...item, read: false } : item));
}

export function useMarkAllInboxRead() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.markReadFailed" },
    mutationFn: () => api.markAllInboxRead(),
    onMutate: async () => {
      const key = inboxKeys.list(wsId);
      const ids = new Set((qc.getQueryData<InboxItem[]>(key) ?? []).filter((item) => !item.archived).map((item) => item.id));
      const release = acquireInboxWrite(qc, wsId, [...ids].map((id) => `read:${id}`));
      try {
        await qc.cancelQueries({ queryKey: key });
        const undo = patchInboxFields(qc, [key], "read", true, (item) => ids.has(item.id) && !item.archived);
        return { undo, release };
      } catch (error) {
        release();
        throw error;
      }
    },
    onError: (_err, _vars, ctx) => rollbackInboxFields(qc, ctx?.undo),
    onSettled: async (_data, _error, _variables, ctx) => {
      if (!ctx) return;
      try {
        // A failed refresh must not turn a successful write into a rollback.
        await qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) }).catch(() => undefined);
      } finally {
        ctx.release();
      }
    },
  });
}

// Batch archive mutations — invalidate-only, matching web. The optimistic
// path isn't worth the complexity: archive-completed depends on the issue
// status of each linked issue (not carried on InboxItem), and predicting
// that on the client risks divergence with the server's SQL filter.
export function useArchiveAllInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "inbox.batchFailed" },
    mutationFn: () => api.archiveAllInbox(),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) });
    },
  });
}

export function useArchiveAllReadInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "inbox.batchFailed" },
    mutationFn: () => api.archiveAllReadInbox(),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) });
    },
  });
}

export function useArchiveCompletedInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "inbox.batchFailed" },
    mutationFn: () => api.archiveCompletedInbox(),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: inboxKeys.list(wsId) });
    },
  });
}

// --- Snooze serialization & unread-summary helpers (MUL-11141) ---

function countActiveUnreadGroups(items: InboxItem[] | undefined): number {
  if (!items || items.length === 0) return 0;
  return deduplicateInboxItems(items.filter((item) => isInboxRowListed(item)))
    .filter((item) => item.read !== true).length;
}

export function computeInboxUnreadDelta(
  prevList: InboxItem[] | undefined,
  nextList: InboxItem[] | undefined,
): number {
  if (!prevList || !nextList) return 0;
  return countActiveUnreadGroups(nextList) - countActiveUnreadGroups(prevList);
}

function applyUnreadSummaryCount(
  summary: InboxWorkspaceUnread[],
  wsId: string,
  nextCount: number,
): InboxWorkspaceUnread[] {
  const clamped = Math.max(0, nextCount);
  const existing = summary.find((entry) => entry.workspace_id === wsId);
  if (clamped === 0) {
    return existing ? summary.filter((entry) => entry.workspace_id !== wsId) : summary;
  }
  if (existing) {
    if (existing.count === clamped) return summary;
    return summary.map((entry) =>
      entry.workspace_id === wsId ? { ...entry, count: clamped } : entry,
    );
  }
  return [...summary, { workspace_id: wsId, count: clamped }];
}

function patchUnreadSummaryByDelta(
  qc: QueryClient,
  wsId: string | null,
  delta: number,
): InboxWorkspaceUnread[] | undefined {
  if (!wsId || delta === 0) return undefined;
  void qc.cancelQueries({ queryKey: inboxKeys.unreadSummary() });
  const prevSummary = qc.getQueryData<InboxWorkspaceUnread[]>(inboxKeys.unreadSummary());
  if (!prevSummary) return undefined;
  const current = prevSummary.find((entry) => entry.workspace_id === wsId)?.count ?? 0;
  qc.setQueryData<InboxWorkspaceUnread[]>(
    inboxKeys.unreadSummary(),
    applyUnreadSummaryCount(prevSummary, wsId, current + delta),
  );
  return prevSummary;
}

function restoreUnreadSummary(
  qc: QueryClient,
  prevSummary: InboxWorkspaceUnread[] | undefined,
) {
  if (prevSummary !== undefined) {
    qc.setQueryData(inboxKeys.unreadSummary(), prevSummary);
  }
}

/**
 * When an issue is snoozed until, as far as the cache knows; null when it
 * isn't snoozed or its time has passed.
 */
export function cachedIssueSnoozedUntil(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
): Date | null {
  if (!wsId || !issueId) return null;
  const snoozed = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId));
  const until =
    snoozed?.find((entry) => entry.issue_id === issueId)?.snoozed_until ??
    qc
      .getQueryData<InboxItem[]>(inboxKeys.list(wsId))
      ?.find((item) => item.issue_id === issueId && !item.archived && item.snoozed_until)
      ?.snoozed_until;
  if (!until) return null;
  const date = new Date(until);
  return Number.isFinite(date.getTime()) && date.getTime() > Date.now() ? date : null;
}

/**
 * When the issue of an inbox item is snoozed until, as far as the cache knows;
 * null when it isn't snoozed or its time has passed.
 */
export function cachedInboxSnoozedUntil(
  qc: QueryClient,
  wsId: string | null,
  id: string,
): Date | null {
  if (!wsId || !id) return null;
  const issueId =
    resolveInboxIssue(qc, wsId, id) ?? resolveSnoozedIssue(qc, wsId, id);
  if (!issueId) return null;
  return cachedIssueSnoozedUntil(qc, wsId, issueId);
}

interface IssueSnoozeSlot {
  key: string;
  gen: number;
  hadPending: boolean;
  waitFor: Promise<void>;
  finish: () => void;
}

// Per-(workspace, issue) FIFO queue for snooze/unsnooze mutations across every
// entry point (Inbox list, Snoozed tab, Issue detail) so a slow cancel never
// overtakes a subsequent snooze on the same issue (MUL-11141).
const issueSnoozeQueues = new Map<string, Promise<void>>();
const issueSnoozeGen = new Map<string, number>();
const pendingSnoozeSlots = new WeakMap<object, IssueSnoozeSlot>();

function resolveSnoozeQueueKey(
  qc: QueryClient,
  wsId: string | null,
  target: { issueId?: string | null; itemId?: string },
): string {
  const issueId =
    target.issueId ??
    (target.itemId
      ? resolveSnoozedIssue(qc, wsId, target.itemId) ??
        resolveInboxIssue(qc, wsId, target.itemId)
      : null);
  return `${wsId ?? ""}:${issueId ?? target.itemId ?? ""}`;
}

function reserveIssueSnoozeSlot(key: string): IssueSnoozeSlot {
  const hadPending = issueSnoozeQueues.has(key);
  const gen = (issueSnoozeGen.get(key) ?? 0) + 1;
  issueSnoozeGen.set(key, gen);
  const waitFor = issueSnoozeQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  issueSnoozeQueues.set(key, done);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    release();
    if (issueSnoozeQueues.get(key) === done) {
      issueSnoozeQueues.delete(key);
    }
    if (issueSnoozeGen.get(key) === gen) {
      issueSnoozeGen.delete(key);
    }
  };
  return { key, gen, hadPending, waitFor, finish };
}

function isLatestIssueSnoozeSlot(slot: IssueSnoozeSlot | undefined): boolean {
  if (!slot) return true;
  const current = issueSnoozeGen.get(slot.key);
  return current === undefined || current === slot.gen;
}

async function runInSnoozeSlot<T>(vars: object, op: () => Promise<T>): Promise<T> {
  const slot = pendingSnoozeSlots.get(vars);
  if (slot) pendingSnoozeSlots.delete(vars);
  if (slot) await slot.waitFor;
  try {
    return await op();
  } finally {
    slot?.finish();
  }
}

export interface SnoozeInboxInput {
  id: string;
  until: Date;
}

/**
 * Snooze an issue out of the inbox until `until` (MUL-9333).
 *
 * The whole issue group goes quiet server-side, so the patch touches every row
 * sharing the tapped row's `issue_id` — same reasoning as `useArchiveInbox`.
 * The rows are not removed: they are marked, and the list's filter
 * (`isInboxRowListed`) hides them. That distinction is what makes the rollback
 * a plain value restore instead of a re-insert at a guessed list position.
 */
export function useSnoozeInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.snooze.failed" },
    mutationFn: (vars: SnoozeInboxInput) =>
      runInSnoozeSlot(vars, () =>
        api.snoozeInbox(vars.id, vars.until.toISOString()),
      ),
    onMutate: async (vars) => {
      const { id, until } = vars;
      const issueId =
        resolveInboxIssue(qc, wsId, id) ?? resolveSnoozedIssue(qc, wsId, id);
      const slot = reserveIssueSnoozeSlot(
        resolveSnoozeQueueKey(qc, wsId, { issueId, itemId: id }),
      );
      pendingSnoozeSlots.set(vars, slot);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.all(wsId) });
      } catch (error) {
        pendingSnoozeSlots.delete(vars);
        slot.finish();
        throw error;
      }
      if (slot.hadPending) {
        return { slot, undo: undefined, undoList: null, prevSummary: undefined };
      }
      const prevList = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      const keys = [inboxKeys.list(wsId)];
      const undo = patchInboxSnooze(
        qc,
        keys,
        until.toISOString(),
        (item) => item.id === id || (!!issueId && item.issue_id === issueId),
      );
      const nextList = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      // The Snoozed tab gains or moves its entry in the same tick, as web
      // does. Without this the row disappears from the main list and does
      // not appear under "Snoozed" until the refetch lands — the user sees
      // it vanish, then reappear somewhere else a moment later.
      const undoList = issueId
        ? patchSnoozedListUpsert(qc, wsId, {
            issue_id: issueId,
            item_id: id,
            snoozed_until: until.toISOString(),
            snoozed_at: new Date().toISOString(),
          })
        : null;
      const prevSummary = patchUnreadSummaryByDelta(
        qc,
        wsId,
        computeInboxUnreadDelta(prevList, nextList),
      );
      return { undo, undoList, prevSummary, slot };
    },
    onError: (_err, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      rollbackInboxSnooze(qc, ctx?.undo);
      rollbackSnoozedList(qc, wsId, ctx?.undoList ?? null);
      restoreUnreadSummary(qc, ctx?.prevSummary);
    },
    onSettled: async (_data, _error, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      // The snoozed list gained an entry and the summary's unread count may
      // have moved; the prefix invalidation reaches both.
      await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      invalidateInboxSummary(qc);
    },
  });
}

export interface SnoozeInboxIssueInput {
  issueId: string;
  until: Date;
  issueIdentifier?: string | null;
  issueTitle?: string | null;
  issueStatus?: SnoozedInboxIssue["issue_status"];
}

/**
 * Snooze any visible issue until a time, even when it has no active inbox
 * notification (MUL-11141). Serializes against any in-flight cancel/unsnooze on
 * the same issue so the user's latest intent always wins.
 */
export function useSnoozeInboxIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.snooze.failed" },
    mutationFn: (vars: SnoozeInboxIssueInput) =>
      runInSnoozeSlot(vars, () =>
        api.snoozeInboxIssue(vars.issueId, vars.until.toISOString()),
      ),
    onMutate: async (vars) => {
      const { issueId, until } = vars;
      const slot = reserveIssueSnoozeSlot(
        resolveSnoozeQueueKey(qc, wsId, { issueId }),
      );
      pendingSnoozeSlots.set(vars, slot);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.all(wsId) });
      } catch (error) {
        pendingSnoozeSlots.delete(vars);
        slot.finish();
        throw error;
      }
      if (slot.hadPending) {
        return {
          prev: undefined,
          prevSnoozed: undefined,
          prevSummary: undefined,
          slot,
        };
      }
      const prev = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      const prevSnoozed = qc.getQueryData<SnoozedInboxIssue[]>(
        inboxKeys.snoozed(wsId),
      );
      const snoozedUntil = until.toISOString();
      const existing = prevSnoozed?.find((entry) => entry.issue_id === issueId);
      const activeItem = prev?.find(
        (item) => item.issue_id === issueId && !item.archived,
      );
      let nextList: InboxItem[] | undefined;
      if (prev !== undefined && activeItem) {
        nextList = prev.map((item) =>
          item.issue_id === issueId && !item.archived
            ? { ...item, snoozed_until: snoozedUntil }
            : item,
        );
        qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), nextList);
      }
      // Only update an already-confirmed snoozed entry optimistically on
      // reschedule; a brand-new standalone snooze waits for `onSuccess` so
      // Cancel / Bring back never act on a synthetic row with a fake item_id.
      if (existing) {
        qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), (old) => {
          if (!old) return old;
          const entry: SnoozedInboxIssue = {
            ...existing,
            snoozed_until: snoozedUntil,
          };
          return [...old.filter((o) => o.issue_id !== issueId), entry].sort(
            (a, b) =>
              new Date(a.snoozed_until).getTime() -
              new Date(b.snoozed_until).getTime(),
          );
        });
      }
      const prevSummary = patchUnreadSummaryByDelta(
        qc,
        wsId,
        computeInboxUnreadDelta(prev, nextList),
      );
      return { prev, prevSnoozed, prevSummary, slot };
    },
    onSuccess: (
      res,
      { issueId, until, issueIdentifier, issueTitle, issueStatus },
      ctx,
    ) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot) || !res.item_id) return;
      const snoozedUntil = res.snoozed_until || until.toISOString();
      const prev = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      const activeItem = prev?.find(
        (item) => item.issue_id === issueId && !item.archived,
      );
      if (prev !== undefined && activeItem) {
        const nextList = prev.map((item) =>
          item.issue_id === issueId && !item.archived
            ? { ...item, snoozed_until: snoozedUntil }
            : item,
        );
        qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), nextList);
      }
      qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), (old) => {
        if (!old) return old;
        const existing = old.find((entry) => entry.issue_id === issueId);
        const entry: SnoozedInboxIssue = existing
          ? {
              ...existing,
              item_id: res.item_id,
              snoozed_until: snoozedUntil,
            }
          : {
              issue_id: issueId,
              issue_identifier:
                issueIdentifier ?? activeItem?.issue_identifier ?? null,
              issue_title:
                issueTitle ??
                activeItem?.issue_title ??
                activeItem?.title ??
                null,
              issue_status: issueStatus ?? activeItem?.issue_status ?? null,
              item_id: res.item_id,
              snoozed_until: snoozedUntil,
              snoozed_at: new Date().toISOString(),
              updates: 0,
              standalone: res.created,
            };
        return [...old.filter((o) => o.issue_id !== issueId), entry].sort(
          (a, b) =>
            new Date(a.snoozed_until).getTime() -
            new Date(b.snoozed_until).getTime(),
        );
      });
    },
    onError: (_err, _input, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      if (ctx?.prev !== undefined) qc.setQueryData(inboxKeys.list(wsId), ctx.prev);
      if (ctx?.prevSnoozed !== undefined) {
        qc.setQueryData(inboxKeys.snoozed(wsId), ctx.prevSnoozed);
      }
      restoreUnreadSummary(qc, ctx?.prevSummary);
    },
    onSettled: async (_data, _error, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      invalidateInboxSummary(qc);
    },
  });
}

export interface UnsnoozeInboxInput {
  id: string;
  read?: boolean;
  /** Remove a standalone snooze reminder without moving it into the inbox. */
  discard?: boolean;
}

/**
 * Bring a snoozed issue back before its time, or discard a standalone snooze
 * reminder (`discard: true`) without inserting it into the main inbox.
 *
 * `read` restores the state the notification had before it was snoozed.
 * Passing the wrong one turns an already-read notification unread and puts a
 * dot back on it, so the caller passes what it captured BEFORE snoozing.
 */
export function useUnsnoozeInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.snooze.unsnoozeFailed" },
    mutationFn: (vars: UnsnoozeInboxInput) =>
      runInSnoozeSlot(vars, () =>
        api.unsnoozeInbox(
          vars.id,
          vars.discard !== undefined
            ? { read: vars.read, discard: vars.discard }
            : { read: vars.read },
        ),
      ),
    onMutate: async (vars) => {
      const { id, read, discard } = vars;
      // An issue can be snoozed without its notification being in the MAIN
      // list cache at all (the server stopped sending it), so the lookup falls
      // back to the Snoozed list's own `item_id` — that is the only place the
      // pairing survives once the row is out of the list.
      const issueId =
        resolveInboxIssue(qc, wsId, id) ?? resolveSnoozedIssue(qc, wsId, id);
      const slot = reserveIssueSnoozeSlot(
        resolveSnoozeQueueKey(qc, wsId, { issueId, itemId: id }),
      );
      pendingSnoozeSlots.set(vars, slot);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.all(wsId) });
      } catch (error) {
        pendingSnoozeSlots.delete(vars);
        slot.finish();
        throw error;
      }
      if (discard || slot.hadPending) {
        return {
          undo: undefined,
          undoList: null,
          prevList: undefined,
          prevSummary: undefined,
          issueId,
          slot,
        };
      }
      const prevList = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      const keys = [inboxKeys.list(wsId)];
      // Clearing the time is what brings the row back into the list.
      const undo = patchInboxSnooze(
        qc,
        keys,
        null,
        (item) => item.id === id || (!!issueId && item.issue_id === issueId),
      );
      if (read !== undefined && issueId) {
        qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), (old) =>
          old?.map((item) =>
            (item.id === id || item.issue_id === issueId) && !item.archived
              ? { ...item, read }
              : item,
          ),
        );
      }
      const nextList = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      // And the entry leaves the Snoozed tab in the same tick, as web does.
      const undoList = issueId
        ? patchSnoozedListRemove(qc, wsId, issueId)
        : null;
      const prevSummary = patchUnreadSummaryByDelta(
        qc,
        wsId,
        computeInboxUnreadDelta(prevList, nextList),
      );
      return { undo, undoList, prevList, prevSummary, issueId, slot };
    },
    onSuccess: (res, { read, discard }, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      const issueId = res?.issue_id || ctx?.issueId;
      if (!issueId) return;
      const hasCounts =
        res != null && (res.count !== undefined || res.discarded !== undefined);
      const changed =
        !hasCounts || (res.count ?? 0) > 0 || (res.discarded ?? 0) > 0;
      if (!changed) return;
      if (discard || ctx?.slot?.hadPending) {
        const prev = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
        qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), (old) =>
          old?.filter((entry) => entry.issue_id !== issueId),
        );
        if (prev !== undefined) {
          const nextList = prev
            .filter(
              (item) =>
                !(
                  discard &&
                  item.issue_id === issueId &&
                  !item.archived &&
                  item.type === "issue_snoozed"
                ),
            )
            .map((item) =>
              item.issue_id === issueId && !item.archived
                ? {
                    ...item,
                    snoozed_until: null,
                    ...(read !== undefined ? { read } : {}),
                  }
                : item,
            );
          qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), nextList);
          patchUnreadSummaryByDelta(
            qc,
            wsId,
            computeInboxUnreadDelta(prev, nextList),
          );
        }
      }
    },
    onError: (_err, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      if (ctx?.prevList !== undefined) {
        qc.setQueryData(inboxKeys.list(wsId), ctx.prevList);
      } else {
        rollbackInboxSnooze(qc, ctx?.undo);
      }
      rollbackSnoozedList(qc, wsId, ctx?.undoList ?? null);
      restoreUnreadSummary(qc, ctx?.prevSummary);
    },
    onSettled: async (_data, _error, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      invalidateInboxSummary(qc);
    },
  });
}

export interface UnsnoozeInboxIssueInput {
  issueId: string;
  read?: boolean;
  readItemId?: string;
  discard?: boolean;
}

/**
 * End or discard the snooze on an issue by issue ID (MUL-11141). Waits for
 * server confirmation before removing the reminder from the Snoozed cache and
 * serializes against any subsequent snooze on the same issue so a slow cancel
 * cannot delete a newly scheduled reminder.
 */
export function useUnsnoozeInboxIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { ...pendingFeedback, [WRITE_FAILURE_TITLE_KEY]: "inbox.snooze.unsnoozeFailed" },
    mutationFn: (vars: UnsnoozeInboxIssueInput) =>
      runInSnoozeSlot(vars, () =>
        api.unsnoozeInboxIssue(vars.issueId, {
          read: vars.read,
          readItemId: vars.readItemId,
          discard: vars.discard,
        }),
      ),
    onMutate: async (vars) => {
      const slot = reserveIssueSnoozeSlot(
        resolveSnoozeQueueKey(qc, wsId, { issueId: vars.issueId }),
      );
      pendingSnoozeSlots.set(vars, slot);
      try {
        await qc.cancelQueries({ queryKey: inboxKeys.all(wsId) });
      } catch (error) {
        pendingSnoozeSlots.delete(vars);
        slot.finish();
        throw error;
      }
      return { slot };
    },
    onSuccess: (res, { issueId, read, discard }, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      if ((res?.discarded ?? 0) <= 0 && (res?.count ?? 0) <= 0) return;
      const prev = qc.getQueryData<InboxItem[]>(inboxKeys.list(wsId));
      qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), (old) =>
        old?.filter((entry) => entry.issue_id !== issueId),
      );
      if (prev !== undefined) {
        const nextList = prev
          .filter(
            (item) =>
              !(
                discard &&
                item.issue_id === issueId &&
                !item.archived &&
                item.type === "issue_snoozed"
              ),
          )
          .map((item) =>
            item.issue_id === issueId && !item.archived
              ? {
                  ...item,
                  snoozed_until: null,
                  ...(read !== undefined ? { read } : {}),
                }
              : item,
          );
        qc.setQueryData<InboxItem[]>(inboxKeys.list(wsId), nextList);
        patchUnreadSummaryByDelta(
          qc,
          wsId,
          computeInboxUnreadDelta(prev, nextList),
        );
      }
    },
    onSettled: async (_data, _error, _vars, ctx) => {
      if (!isLatestIssueSnoozeSlot(ctx?.slot)) return;
      await qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      invalidateInboxSummary(qc);
    },
  });
}

/**
 * Optimistic upsert into the Snoozed list (MUL-9333).
 *
 * Sorted on write, because the list is ordered by when each issue comes back
 * and the new entry can land anywhere in it. `updates` stays 0: nothing has
 * arrived on the issue since the snooze started — that number is the server's
 * to raise.
 *
 * Returns null when there is no cached list to patch, so the caller can skip
 * the matching rollback rather than inventing an empty list.
 */
function patchSnoozedListUpsert(
  qc: Parameters<typeof resolveInboxIssue>[0],
  wsId: string | null,
  entry: Pick<SnoozedInboxIssue, "issue_id" | "item_id" | "snoozed_until" | "snoozed_at">,
): SnoozedInboxIssue[] | null {
  const previous = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId));
  if (!Array.isArray(previous)) return null;
  qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), () => {
    const existing = previous.find((row) => row.issue_id === entry.issue_id);
    const merged: SnoozedInboxIssue = existing
      ? { ...existing, ...entry }
      : { ...entry, updates: 0 };
    return [...previous.filter((row) => row.issue_id !== entry.issue_id), merged].sort(
      (a, b) => new Date(a.snoozed_until).getTime() - new Date(b.snoozed_until).getTime(),
    );
  });
  return previous;
}

function rollbackSnoozedList(
  qc: Parameters<typeof resolveInboxIssue>[0],
  wsId: string | null,
  previous: SnoozedInboxIssue[] | null,
) {
  if (previous === null) return;
  qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId), previous);
}

/** The issue an unsnooze targets, resolved from the Snoozed list by `item_id`. */
function resolveSnoozedIssue(
  qc: Parameters<typeof resolveInboxIssue>[0],
  wsId: string | null,
  id: string,
): string | null {
  const rows = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId));
  if (!Array.isArray(rows)) return null;
  return rows.find((row) => row.item_id === id)?.issue_id ?? null;
}

/** Take one issue out of the Snoozed list, returning what was there before. */
function patchSnoozedListRemove(
  qc: Parameters<typeof resolveInboxIssue>[0],
  wsId: string | null,
  issueId: string,
): SnoozedInboxIssue[] | null {
  const previous = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed(wsId));
  if (!Array.isArray(previous)) return null;
  qc.setQueryData<SnoozedInboxIssue[]>(
    inboxKeys.snoozed(wsId),
    previous.filter((row) => row.issue_id !== issueId),
  );
  return previous;
}

/**
 * Permanently delete an inbox notification (`DELETE /api/inbox/:id`).
 * Non-optimistic (matching web): keeps the row visible on failure.
 */
export function useDeleteInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "inbox.deleteFailed",
    },
    mutationFn: (id: string) => api.deleteInbox(id),
    onSuccess: () => {
      if (wsId) {
        void qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
      }
      invalidateInboxSummary(qc);
    },
  });
}

/**
 * Silently mark every unread inbox notification for one issue as read
 * (`POST /api/inbox/issues/:issueId/read`). Background bookkeeping while
 * viewing an issue outside Inbox: skips cache refresh when server reports
 * `count === 0`.
 */
export function useMarkIssueInboxRead(wsId: string | null) {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (issueId: string) => api.markIssueInboxRead(issueId),
    onSuccess: (result) => {
      if (result.count !== 0) {
        if (wsId) {
          void qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
        }
        invalidateInboxSummary(qc);
      }
    },
  });
}

/**
 * Retry a failed quick-create task using its captured source context
 * (`POST /api/tasks/:taskId/retry-source-context`).
 */
export function useRetrySourceContextQuickCreate() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (taskId: string) => api.retrySourceContextQuickCreate(taskId),
    onSettled: () => {
      if (wsId) {
        void qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
      }
      invalidateInboxSummary(qc);
    },
  });
}

/**
 * Unsubscribe from an issue (or its subtree) and archive the inbox row in one
 * flow, mirroring web's `useUnsubscribeArchiveInbox`.
 */
export function useUnsubscribeAndArchiveInbox() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: async ({
      id,
      issueId,
      scope = "issue",
    }: {
      id: string;
      issueId: string;
      scope?: "issue" | "subtree";
    }) => {
      if (scope === "subtree") {
        await api.unsubscribeIssueSubtree(issueId);
      } else {
        await api.unsubscribeIssue(issueId);
      }
      await api.archiveInbox(id);
    },
    onSettled: () => {
      if (wsId) {
        void qc.invalidateQueries({ queryKey: issueKeys.subscribersAll(wsId) });
        void refreshSubscribedIssues(qc, wsId);
        void qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
      }
      invalidateInboxSummary(qc);
    },
  });
}

/**
 * Undo helper for `useUnsubscribeAndArchiveInbox` (plain function so it can run
 * from a toast that outlives a view change): reverses the caller's unsubscribe
 * via `/unsubscribe/undo`, restores the archived inbox row, and refreshes
 * subscriber + inbox caches.
 */
export async function undoUnsubscribeArchiveInbox(
  qc: QueryClient,
  wsId: string | null,
  { id, issueId }: { id: string; issueId: string },
): Promise<void> {
  try {
    await api.undoUnsubscribeFromIssue(issueId);
    await api.unarchiveInbox(id);
  } finally {
    if (wsId) {
      await Promise.all([
        qc.invalidateQueries({ queryKey: issueKeys.subscribersAll(wsId) }),
        refreshSubscribedIssues(qc, wsId),
        qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }),
      ]);
    }
    invalidateInboxSummary(qc);
  }
}
