/**
 * Per-issue realtime subscriptions. Mounted by the issue detail screen
 * with the active issue id; cleans up on navigate-away.
 *
 * Handles:
 *   - issue:updated / issue:deleted / issue_labels:changed → detail cache
 *   - issue_attachments:changed → attachment cache
 *   - comment:created / comment:updated / comment:deleted → timeline
 *   - activity:created → timeline
 *   - reaction:added / reaction:removed → comment reactions on timeline
 *   - issue_reaction:added / issue_reaction:removed → issue-level reactions on detail
 *   - environment:changed → this issue's environments section (MYS-2980);
 *     invalidate only, since the payload names no row
 *   - task:queued / task:coalesced / task:dispatch / task:progress /
 *     task:completed / task:failed / task:cancelled → invalidate timeline +
 *     detail (task state can flip an issue's status server-side without
 *     firing issue:updated, so we refetch the authoritative detail too)
 *
 *     `task:coalesced` is the one with no status change: a reply posted while
 *     the agent already has a queued run folds into that run, which re-homes
 *     the run's block under the newest comment it answers. Nothing else fires,
 *     so without this subscription an open issue keeps the run under the
 *     earlier comment and the new reply has no visible queue row at all
 *     (upstream #9702).
 *   - reconnect → invalidate detail + timeline (we might've missed events
 *     while disconnected; server has no replay buffer for this client)
 *
 * Mobile pattern (per the realtime plan, see
 * /Users/qingnaiyuan/.claude/plans/plan-api-indexed-waffle.md):
 *   - Patch over invalidate where the payload contains the full object
 *   - Event always wins on optimistic-update conflicts; brief flicker
 *     is acceptable, correctness wins.
 *   - All handlers self-gate on `issue_id === issueId` so we only react
 *     to events for the currently-viewed issue.
 */
import { useQueryClient } from "@tanstack/react-query";
import type {
  TaskCancelledPayload,
  TaskCompletedPayload,
  TaskDispatchPayload,
  TaskFailedPayload,
  TaskMessagePayload,
  TaskQueuedPayload,
} from "@multica/core/types";
import { issueKeys } from "@/data/queries/issue-keys";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  addCommentReaction,
  addIssueReaction,
  appendTimelineEntry,
  clearIssueDetail,
  commentToTimelineEntry,
  invalidateAffectedIssueTrees,
  invalidateIssueAfterReconnect,
  invalidateIssueDuplicates,
  patchIssueDetail,
  patchIssueLabels,
  patchMyIssuesList,
  patchTimelineEntry,
  removeCommentCascade,
  removeCommentReaction,
  removeFromMyIssuesList,
  removeIssueReaction,
} from "./issue-ws-updaters";
import { handleCommentUpdatedQuestionSync } from "@/data/mutations/question-comments";

type TaskEventPayload =
  | TaskQueuedPayload
  | TaskDispatchPayload
  | TaskCompletedPayload
  | TaskFailedPayload
  | TaskCancelledPayload
  | TaskMessagePayload;

export function useIssueRealtime(
  issueId: string | undefined,
  onDeleted?: () => void,
) {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      if (!issueId) return;

      // Coalesce bursts of task lifecycle invalidations (e.g. task:queued +
      // task:dispatch landing back-to-back) so a long 1,500-entry timeline is
      // not refetched multiple times in rapid succession.
      let issueInvalidateTimer: ReturnType<typeof setTimeout> | null = null;
      const invalidateThisIssue = () => {
        if (issueInvalidateTimer) clearTimeout(issueInvalidateTimer);
        issueInvalidateTimer = setTimeout(() => {
          issueInvalidateTimer = null;
          qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
          qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
        }, 350);
      };

      // Task-query invalidation — separate from detail/timeline so the
      // AgentActivityRow + RunsSheet can refresh without forcing a full
      // timeline rebuild. WS task payloads only carry { task_id, agent_id,
      // issue_id, status } — not the full AgentTask object — so per
      // apps/mobile/CLAUDE.md "Patch over invalidate" rule #1 (payload is
      // just an id), invalidate is the correct primitive.
      const invalidateTaskQueries = () => {
        qc.invalidateQueries({ queryKey: issueKeys.activeTasks(wsId, issueId) });
        qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
      };

      // Shared cross-event handler for task lifecycle transitions that can
      // affect issue status or comment/queue placement (`task:queued`,
      // `task:coalesced`, `task:dispatch`, `task:completed`, `task:failed`,
      // `task:cancelled`).
      const onTaskEvent = (p: unknown) => {
        if ((p as TaskEventPayload).issue_id !== issueId) return;
        invalidateThisIssue();
        invalidateTaskQueries();
      };

      // `task:progress` fires continuously while an agent runs and never adds
      // comments/activities (those stream over `comment:created` /
      // `activity:created`). Refreshing only task queries avoids repeatedly
      // refetching a multi-megabyte timeline while the user is reading.
      const onTaskProgress = (p: unknown) => {
        if ((p as TaskEventPayload).issue_id !== issueId) return;
        invalidateTaskQueries();
      };

      return [
        // ----- Issue-level -----
        ws.on("issue:created", (payload) => {
          invalidateAffectedIssueTrees(qc, wsId, [
            payload.issue.id,
            payload.issue.parent_issue_id,
          ]);
        }),
        ws.on("issue:updated", (payload) => {
          // Refresh cached issue trees containing this issue or its old/new parent.
          invalidateAffectedIssueTrees(qc, wsId, [
            payload.issue.id,
            payload.issue.parent_issue_id,
            payload.prev_parent_issue_id,
          ]);
          // Duplicate marks (MUL-7349) are refreshed BEFORE the `issueId` gate
          // below, and deliberately so. A mark can involve three issues, and the
          // one being written is often NOT the one on screen: marking MYS-5 as a
          // duplicate of the open MYS-1 changes MYS-1's duplicate LIST while
          // MYS-1 itself is untouched. Gating first would leave the open issue's
          // section showing a stale count until it was reopened. The updater
          // names the ids it needs, so it cannot touch a cache it has no
          // business in.
          invalidateIssueDuplicates(
            qc,
            wsId,
            payload.issue.id,
            payload.duplicate_of_issue_id,
            payload.prev_duplicate_of_issue_id,
          );
          // Everything below acts on THIS issue's own row and timeline, so it
          // stays gated: another issue's edit must not patch a detail cache it
          // was never about.
          if (payload.issue.id !== issueId) return;
          patchIssueDetail(qc, wsId, payload.issue);
          patchMyIssuesList(qc, wsId, payload.issue);
        }),
        ws.on("issue:deleted", (payload) => {
          invalidateAffectedIssueTrees(qc, wsId, [payload.issue_id]);
          if (payload.issue_id !== issueId) return;
          clearIssueDetail(qc, wsId, issueId);
          removeFromMyIssuesList(qc, wsId, issueId);
          onDeleted?.();
        }),
        ws.on("issue_labels:changed", (payload) => {
          if (payload.issue_id !== issueId) return;
          patchIssueLabels(qc, wsId, issueId, payload.labels);
        }),
        ws.on("issue_attachments:changed", (payload) => {
          if (payload.issue_id !== issueId) return;
          qc.invalidateQueries({
            queryKey: issueKeys.attachments(wsId, issueId),
          });
        }),

        // ----- Comments / activity -----
        ws.on("comment:created", (payload) => {
          if (payload.comment.issue_id !== issueId) return;
          appendTimelineEntry(
            qc,
            wsId,
            issueId,
            commentToTimelineEntry(payload.comment),
          );
        }),
        ws.on("comment:updated", (payload) => {
          if (payload.comment.issue_id !== issueId) return;
          handleCommentUpdatedQuestionSync(qc, wsId, payload.comment);
          const entry = commentToTimelineEntry(payload.comment);
          patchTimelineEntry(
            qc,
            wsId,
            issueId,
            (e) => e.type === "comment" && e.id === payload.comment.id,
            () => entry,
          );
        }),
        // Resolve / unresolve broadcast from any client. Payload carries the
        // full Comment with the new resolved_at/resolved_by_* fields, so we
        // can in-place-replace the entry via commentToTimelineEntry — no
        // refetch. Without these handlers the resolved state only updated
        // via the local mutation or via reconnect invalidate (the second
        // costs a full timeline refetch and busts every CommentCard memo).
        ws.on("comment:resolved", (payload) => {
          if (payload.comment.issue_id !== issueId) return;
          const entry = commentToTimelineEntry(payload.comment);
          patchTimelineEntry(
            qc,
            wsId,
            issueId,
            (e) => e.type === "comment" && e.id === payload.comment.id,
            () => entry,
          );
        }),
        ws.on("comment:unresolved", (payload) => {
          if (payload.comment.issue_id !== issueId) return;
          const entry = commentToTimelineEntry(payload.comment);
          patchTimelineEntry(
            qc,
            wsId,
            issueId,
            (e) => e.type === "comment" && e.id === payload.comment.id,
            () => entry,
          );
        }),
        ws.on("comment:deleted", (payload) => {
          if (payload.issue_id !== issueId) return;
          // Cascade: descendant replies must come out alongside the parent,
          // otherwise buildTimelineRows promotes them to top-level rows and
          // the user sees ghost replies after another client deletes the
          // thread. Server already cascades; this mirrors it in the cache.
          removeCommentCascade(qc, wsId, issueId, payload.comment_id);
        }),
        ws.on("activity:created", (payload) => {
          if (payload.issue_id !== issueId) return;
          appendTimelineEntry(qc, wsId, issueId, payload.entry);
        }),

        // ----- Comment reactions -----
        ws.on("reaction:added", (payload) => {
          if (payload.issue_id !== issueId) return;
          addCommentReaction(
            qc,
            wsId,
            issueId,
            payload.reaction.comment_id,
            payload.reaction,
          );
        }),
        ws.on("reaction:removed", (payload) => {
          if (payload.issue_id !== issueId) return;
          removeCommentReaction(
            qc,
            wsId,
            issueId,
            payload.comment_id,
            payload.emoji,
            payload.actor_id,
          );
        }),

        // ----- Issue-level reactions -----
        ws.on("issue_reaction:added", (payload) => {
          if (payload.issue_id !== issueId) return;
          addIssueReaction(qc, wsId, issueId, payload.reaction);
        }),
        ws.on("issue_reaction:removed", (payload) => {
          if (payload.issue_id !== issueId) return;
          removeIssueReaction(
            qc,
            wsId,
            issueId,
            payload.emoji,
            payload.actor_id,
          );
        }),

        // ----- Environments -----
        // The payload carries only the issue id (see `EnvironmentChangedPayload`),
        // so there is nothing to patch — and a command can add or end a row this
        // client has no id for. Invalidate rather than update in place, per the
        // "patch over invalidate only when the payload has the object" rule.
        ws.on("environment:changed", (payload) => {
          if (payload.issue_id !== issueId) return;
          qc.invalidateQueries({ queryKey: issueKeys.environments(wsId, issueId) });
        }),

        // ----- Agent task progress -----
        ws.on("task:queued", onTaskEvent),
        ws.on("task:coalesced", onTaskEvent),
        ws.on("task:dispatch", onTaskEvent),
        ws.on("task:progress", onTaskProgress),
        ws.on("task:completed", onTaskEvent),
        ws.on("task:failed", onTaskEvent),
        ws.on("task:cancelled", onTaskEvent),

        // ----- Reconnect -----
        ws.onReconnect(() => {
          invalidateIssueAfterReconnect(qc, wsId, issueId);
          qc.invalidateQueries({ queryKey: issueKeys.treeAll(wsId) });
        }),

        // Clear any pending debounced invalidation timer on unmount.
        () => {
          if (issueInvalidateTimer) {
            clearTimeout(issueInvalidateTimer);
            issueInvalidateTimer = null;
          }
        },
      ];
    },
    [issueId, qc, onDeleted],
  );
}
