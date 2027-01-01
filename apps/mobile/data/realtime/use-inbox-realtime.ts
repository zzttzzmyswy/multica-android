/**
 * Inbox realtime — Layer 3 of the realtime stack.
 *
 * Two subscription groups:
 *
 * 1. `inbox:*` events → invalidate both inbox lists (main + archived). inbox
 *    payloads are small and (apart from inbox:new) rare, so refetching is
 *    cheaper than maintaining per-event patchers. Multi-device parity:
 *    subscribing to inbox:read / inbox:archived means a read/archive on web
 *    reaches mobile within the next WS frame (web's use-realtime-sync
 *    deliberately DOESN'T subscribe to those, but mobile's stricter freshness
 *    wins for multi-device users).
 *
 * 2. `issue:*` events → patch the inbox cache directly via the dedicated
 *    updaters (inbox-ws-updaters.ts). Required because:
 *      - `issue:updated` with a new status must flip the inbox row's
 *        StatusIcon inline — otherwise the row keeps showing stale status.
 *      - `issue:deleted` must strip every inbox item pointing at that
 *        issue, otherwise tapping the orphan row 404s on issue/[id].
 *    Web does the same in `packages/core/inbox/ws-updaters.ts`.
 *
 * Reconnect: invalidate both lists (we may have missed events while down;
 * no replay buffer in v1).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/data/auth-store";
import { inboxKeys } from "@/data/queries/inbox";
import { issueKeys } from "@/data/queries/issue-keys";
import {
  pausedWakeupsKey,
  workspaceWaitingSummariesKey,
  workspaceWakeupSummariesKey,
} from "@/data/queries/issue-wakeups";
import { subscribedIssueKeys } from "@/data/queries/subscribed-issues";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  dropInboxItemById,
  dropInboxItemsByIssue,
  invalidateInboxSummary,
  patchInboxIssueStatus,
} from "./inbox-ws-updaters";
import { handleCommentUpdatedQuestionSync } from "@/data/mutations/question-comments";

export function useInboxRealtime() {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      // Both the main and archived lists: every inbox event can move an item
      // across that boundary (archive, unarchive, or a new notification
      // reviving an archived issue — the split is decided server-side), so
      // invalidating the `all` root keeps them mutually exclusive.
      //
      // The account-level unread summary rides along: it spans every
      // workspace, so a read/archive here must also clear the switcher dot.
      // Coalesce bursts of inbox events (batch archives, agent completion
      // waves, or reconnect coinciding with AppState focus) into a single
      // invalidation sweep so the backend and OkHttp pool are not flooded by
      // back-to-back overlapping inbox refetches.
      let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
      const invalidate = () => {
        if (invalidateTimer) clearTimeout(invalidateTimer);
        invalidateTimer = setTimeout(() => {
          invalidateTimer = null;
          qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
          invalidateInboxSummary(qc);
        }, 250);
      };

      let waitingTimer: ReturnType<typeof setTimeout> | null = null;
      const invalidateWaiting = () => {
        if (waitingTimer) clearTimeout(waitingTimer);
        waitingTimer = setTimeout(() => {
          waitingTimer = null;
          qc.invalidateQueries({
            queryKey: workspaceWaitingSummariesKey(wsId),
          });
          qc.invalidateQueries({
            queryKey: workspaceWakeupSummariesKey(wsId),
          });
          qc.invalidateQueries({
            queryKey: pausedWakeupsKey(wsId),
          });
        }, 250);
      };

      const maybeRefreshSubscribed = (payload: {
        user_type?: string;
        user_id?: string;
      }) => {
        const me = useAuthStore.getState().user?.id;
        if (payload.user_type === "member" && me && payload.user_id === me) {
          qc.invalidateQueries({ queryKey: subscribedIssueKeys.all(wsId) });
        }
      };

      return [
        // Inbox-domain events: refetch the small inbox lists.
        ws.on("inbox:new", invalidate),
        ws.on("inbox:read", invalidate),
        // A mark-unread on web/desktop must un-read the row here too —
        // otherwise the phone keeps showing it read and the unread dots
        // disagree across clients.
        ws.on("inbox:unread", invalidate),
        ws.on("inbox:archived", invalidate),
        // An unarchive on web/desktop restores the item to the main list and
        // must drop it from the archived list on mobile too.
        ws.on("inbox:unarchived", invalidate),
        ws.on("inbox:deleted", (payload) => {
          if (payload?.item_id) {
            dropInboxItemById(qc, wsId, payload.item_id);
          }
          invalidate();
        }),
        ws.on("inbox:snoozed", invalidate),
        ws.on("inbox:unsnoozed", invalidate),
        ws.on("inbox:batch-read", invalidate),
        ws.on("inbox:batch-archived", invalidate),

        // Wakeup & waiting-summary lifecycle events (Multica 1.0 Waiting tab).
        ws.on("wakeup:changed", (payload) => {
          invalidateWaiting();
          const issueId = payload?.issue_id;
          if (typeof issueId === "string" && issueId) {
            qc.invalidateQueries({ queryKey: issueKeys.wakeups(wsId, issueId) });
            qc.invalidateQueries({
              queryKey: issueKeys.systemWakeups(wsId, issueId),
            });
          } else {
            qc.invalidateQueries({
              queryKey: issueKeys.workspaceWakeupsAll(wsId),
            });
            qc.invalidateQueries({
              queryKey: issueKeys.workspaceSystemWakeups(wsId),
            });
          }
        }),
        ws.on("subscriber:added", maybeRefreshSubscribed),
        ws.on("subscriber:removed", maybeRefreshSubscribed),

        // Cross-cutting: issue & comment events that affect inbox state.
        ws.on("comment:updated", (payload) => {
          handleCommentUpdatedQuestionSync(qc, wsId, payload.comment);
        }),
        ws.on("issue:created", () => {
          invalidateWaiting();
        }),
        ws.on("issue:updated", (payload) => {
          patchInboxIssueStatus(
            qc,
            wsId,
            payload.issue.id,
            payload.issue.status,
          );
          // Status, parent, blocker, or title changes can flip child_done /
          // blockers_done waiting signals or displayed titles.
          const hasChangeFlags =
            payload.status_changed !== undefined ||
            payload.parent_changed !== undefined ||
            payload.blockers_changed !== undefined ||
            payload.title_changed !== undefined;
          if (
            !hasChangeFlags ||
            payload.status_changed ||
            payload.parent_changed ||
            payload.blockers_changed ||
            payload.title_changed
          ) {
            invalidateWaiting();
          }
        }),
        ws.on("issue:deleted", (payload) => {
          dropInboxItemsByIssue(qc, wsId, payload.issue_id);
          invalidateWaiting();
        }),

        // After a reconnect we don't know what we missed during the
        // downtime — refresh from server.
        ws.onReconnect(() => {
          invalidate();
          invalidateWaiting();
          qc.invalidateQueries({ queryKey: subscribedIssueKeys.all(wsId) });
        }),

        () => {
          if (invalidateTimer) {
            clearTimeout(invalidateTimer);
            invalidateTimer = null;
          }
          if (waitingTimer) {
            clearTimeout(waitingTimer);
            waitingTimer = null;
          }
        },
      ];
    },
    [qc],
  );
}
