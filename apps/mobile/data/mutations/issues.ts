/**
 * Comment creation mutation. Mirrors the optimistic + invalidate pattern of
 * apps/mobile/data/mutations/inbox.ts:17 — operates on the flat
 * `TimelineEntry[]` timeline cache (ASC, oldest first; server-side
 * pagination was dropped in #2322).
 *
 * Optimistic strategy:
 *   - Cancel timeline refetches.
 *   - Snapshot the current cache.
 *   - Append a synthetic comment-typed TimelineEntry to the end of the list
 *     (newest position, since the array is ASC).
 *   - On error: roll back to the snapshot.
 *   - On settled: invalidate so the server's real comment row replaces the
 *     synthetic one (real id, real created_at).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AgentTask,
  CommentSubIssueManualIssue,
  CommentSubIssueQuickCreate,
  CreateIssueRequest,
  Issue,
  IssuePriority,
  IssueReaction,
  IssueSubscriber,
  Label,
  MoveIssueRequest,
  Reaction,
  StartIssueEnvironmentRequest,
  TimelineEntry,
  UpdateIssueRequest,
  IssueEnvironmentCommand,
} from "@multica/core/types";
import { api } from "@/data/api";
import { agentTaskKeys } from "@/data/queries/agent-tasks";
import { chatKeys } from "@/data/queries/chat";
import { serverConfigOptions } from "@/data/queries/config";
import { issueKeys } from "@/data/queries/issues";
import { invalidateInboxSummary } from "@/data/realtime/inbox-ws-updaters";
import {
  refreshSubscribedIssues,
  subscribedIssueKeys,
} from "@/data/queries/subscribed-issues";
import {
  applyCommentDeletion,
  commentDeleteKeepsReplies,
  removeCommentSubtree,
} from "@/lib/comment-deletion";
import {
  onInboxQuestionReopened,
  refreshInboxFromPrimary,
} from "@/data/realtime/inbox-ws-updaters";
import {
  mapIssueRows,
  type IssueListCache,
} from "@/data/queries/issue-list-cache";
import { inboxKeys } from "@/data/queries/inbox";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useFailedCommentsStore } from "@/data/stores/failed-comments-store";
import { patchSubscribersList } from "@/lib/subscription";
import {
  clearCancelRequested,
  markCancelRequested,
  type CancelMarkerTask,
} from "@/lib/run-cancel-policy";
import { patchIssueBatch } from "@/lib/batch-issues";
import {
  WRITE_FAILURE_CONFLICT_CODE_KEY,
  WRITE_FAILURE_CONFLICT_KEY,
  WRITE_FAILURE_HANDLED_KEY,
  WRITE_FAILURE_TITLE_KEY,
} from "@/lib/write-failure";
import {
  SOURCE_CONTEXT_CHANGED_CODE,
  SOURCE_CONTEXT_CHANGED_KEY,
} from "@/lib/source-context";
import { errorCode } from "@multica/core/api";
import { REVISION_CONFLICT_CODE } from "@multica/core/issues/revision-conflict";
import { REVISION_CONFLICT_KEY } from "@/lib/revision-conflict";
import { translate } from "@/lib/i18n";
import {
  DUPLICATE_TARGET_IS_DUPLICATE,
  ISSUE_HAS_DUPLICATES,
  markDuplicatePatch,
  unmarkDuplicateIssue,
  unmarkDuplicatePatch,
} from "@multica/core/issues/duplicates";
import {
  addBlockerWrite,
  addBlockingWrite,
  removeBlockerWrite,
  removeBlockingWrite,
} from "@multica/core/issues/blockers";
import { Alert } from "react-native";

export {
  hasPendingQuestionRequest,
  useAnswerCommentQuestion,
  useDismissCommentQuestion,
  usePendingQuestionRequest,
} from "./question-comments";

export type ToggleCommentReactionVars = {
  commentId: string;
  emoji: string;
  /** Pass the existing Reaction from the entry to indicate this is a remove.
   *  Undefined means "add". Mirrors web's ToggleCommentReactionVars shape so
   *  call sites stay portable across clients. */
  existing?: Reaction;
};

export type ToggleIssueReactionVars = {
  emoji: string;
  /** See above. */
  existing?: IssueReaction;
};

export type CreateCommentVars = {
  content: string;
  /** When set, the new comment is a threaded reply to this comment id. */
  parentId?: string;
  /** Attachment ids previously returned by `useFileAttach.pickAndUpload*`,
   *  filtered by the caller to only those whose `url` is still referenced
   *  in `content`. The server re-parents each attachment from issue-scoped
   *  to comment-scoped so a `DELETE /comment/:id` cascades the attachments
   *  too. Mirrors web's `CommentInput.handleSubmit` `activeIds` derivation
   *  (`packages/views/issues/components/comment-input.tsx:76-78`). */
  attachmentIds?: string[];
  /** Agents the user skipped via the trigger-preview chips — the server
   *  does not enqueue a run for these targets on submit. */
  suppressAgentIds?: string[];
  /** Running turns the user chose to receive this comment instead of starting
   *  a follow-up run (iteration 298). The server adds the text to each turn at
   *  its next step; a turn that ended in the meantime falls back to a normal
   *  trigger rather than being swapped for another run. */
  steerTaskIds?: string[];
};

export function useCreateComment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id ?? null);

  return useMutation({
    mutationFn: ({
      content,
      parentId,
      attachmentIds,
      suppressAgentIds,
      steerTaskIds,
    }: CreateCommentVars) =>
      api.createComment(issueId, content, {
        parentId,
        attachmentIds,
        suppressAgentIds,
        steerTaskIds,
      }),
    onMutate: async ({ content, parentId }) => {
      const key = issueKeys.timeline(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<TimelineEntry[]>(key);
      if (!userId) return { prev, key, optimisticId: null };

      const optimisticId = `optimistic-${Date.now()}`;
      const optimistic: TimelineEntry = {
        type: "comment",
        id: optimisticId,
        actor_type: "member",
        actor_id: userId,
        content,
        parent_id: parentId ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        comment_type: "comment",
        reactions: [],
        attachments: [],
      };

      // ASC list: new comment goes to the end (newest position on screen).
      qc.setQueryData<TimelineEntry[]>(key, (old) =>
        old ? [...old, optimistic] : [optimistic],
      );

      return { prev, key, optimisticId };
    },
    onError: (err, vars, ctx) => {
      // Deliberately do NOT roll back here — the optimistic entry stays in
      // the cache so the user sees an inline "Failed · Retry · Discard"
      // affordance instead of having their typed comment vanish into a
      // toast. The matching failed-comments store entry carries the
      // payload needed to re-fire the same submission. Note: this is the
      // only mutation in the issues file that intentionally avoids
      // rollback — every other path treats error as "undo the optimism".
      if (ctx?.optimisticId) {
        useFailedCommentsStore.getState().markFailed(ctx.optimisticId, {
          content: vars.content,
          parentId: vars.parentId,
          attachmentIds: vars.attachmentIds,
          suppressAgentIds: vars.suppressAgentIds,
          steerTaskIds: vars.steerTaskIds,
          error: err instanceof Error ? err.message : "Send failed",
        });
      }
    },
    // Invalidate only on success — the failed-comment path needs the cache
    // to keep its optimistic entry so the inline retry UI has something to
    // render against. The success refetch replaces the synthetic id with
    // the server-issued one (same ASC bottom position).
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: issueKeys.timeline(wsId, issueId),
      });
    },
  });
}

/**
 * Drop a failed-but-still-rendered optimistic comment from both the cache
 * and the failed-comments store. Mirrors the Discard half of the inline
 * "Failed · Retry · Discard" affordance on a failed CommentBody.
 */
export function discardFailedComment(
  qc: ReturnType<typeof useQueryClient>,
  wsId: string,
  issueId: string,
  optimisticId: string,
) {
  qc.setQueryData<TimelineEntry[]>(
    issueKeys.timeline(wsId, issueId),
    (old) => (old ? old.filter((e) => e.id !== optimisticId) : old),
  );
  useFailedCommentsStore.getState().clear(optimisticId);
}

/**
 * Toggle a reaction on a comment. Cache target is the timeline infinite
 * query — comment reactions ride on `TimelineEntry.reactions[]` inside each
 * page.entries, so no separate query is involved.
 *
 * Optimistic strategy mirrors useCreateComment: cancel → snapshot → mutate
 * cache → on error rollback → on settle invalidate (so the synthetic
 * reaction id is replaced by the server's real id).
 *
 * Argument shape mirrors web's `ToggleCommentReactionVars` so the eventual
 * migration to the web pattern (useMutationState-derived optimistic state,
 * once WS lands) does not require changing trigger code.
 */
export function useToggleCommentReaction(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id ?? null);

  return useMutation({
    mutationKey: ["toggleCommentReaction", issueId] as const,
    mutationFn: async ({
      commentId,
      emoji,
      existing,
    }: ToggleCommentReactionVars) => {
      if (existing) {
        await api.removeReaction(commentId, emoji);
        return null;
      }
      return api.addReaction(commentId, emoji);
    },
    onMutate: async ({ commentId, emoji, existing }) => {
      const key = issueKeys.timeline(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<TimelineEntry[]>(key);
      if (!userId) return { prev, key };

      qc.setQueryData<TimelineEntry[]>(key, (old) => {
        if (!old) return old;
        return old.map((entry) => {
          if (entry.id !== commentId) return entry;
          const reactions = entry.reactions ?? [];
          if (existing) {
            return {
              ...entry,
              reactions: reactions.filter((r) => r.id !== existing.id),
            };
          }
          const optimistic: Reaction = {
            id: `optimistic-${emoji}-${Date.now()}`,
            comment_id: commentId,
            actor_type: "member",
            actor_id: userId,
            emoji,
            created_at: new Date().toISOString(),
          };
          return { ...entry, reactions: [...reactions, optimistic] };
        });
      });
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    },
  });
}

/**
 * Edit an existing comment. Replaces `content` (and optionally
 * `attachment_ids`) on the server and patches the matching TimelineEntry
 * in the timeline cache. Mirrors web `useEditComment` semantics.
 *
 * Server returns the full updated Comment; we map it into the timeline's
 * TimelineEntry shape (`type: "comment"`, the rest of Comment fields flat).
 *
 * ## The concurrency gate (MYS-2132)
 *
 * `expectedRevision` / `contentBase` are forwarded to the server, which refuses
 * the write with 409 `revision_conflict` when the comment moved on. Before this
 * the hook sent neither, so an edit made against a stale body was accepted and
 * REPLACED whatever another writer had saved in between — with no prompt and no
 * way for either party to notice. Sending the gate is the whole fix; the
 * classification of the refusal lives in the surfaces that render it, through
 * `lib/revision-conflict.ts`.
 *
 * The optimistic patch below is still applied: it is what keeps the editor
 * responsive, and a refused write rolls it back in `onError` like any other
 * failure. What the gate changes is that the rollback now happens INSTEAD OF an
 * overwrite, rather than alongside one.
 */
export function useEditComment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({
      commentId,
      content,
      attachmentIds,
      contentBase,
      expectedRevision,
    }: {
      commentId: string;
      content: string;
      attachmentIds?: string[];
      /** The content the editor opened with. The server refuses the edit when
       *  the stored content has moved on from it. */
      contentBase?: string;
      /** The `Comment.revision` the editor opened with. */
      expectedRevision?: number;
    }) =>
      api.updateComment(
        commentId,
        content,
        attachmentIds,
        undefined,
        contentBase,
        expectedRevision,
      ),
    onMutate: async ({ commentId, content }) => {
      const key = issueKeys.timeline(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<TimelineEntry[]>(key);
      qc.setQueryData<TimelineEntry[]>(key, (old) =>
        old?.map((entry) =>
          entry.type === "comment" && entry.id === commentId
            ? {
                ...entry,
                content,
                updated_at: new Date().toISOString(),
              }
            : entry,
        ),
      );
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    },
  });
}

/**
 * Delete a comment. On a deployment that declares
 * `comment_delete_keep_replies_supported` only that comment goes (#8296): one
 * with replies stays as a tombstone so they keep their direct parent. Older
 * servers delete the replies too.
 *
 * Deliberately NOT optimistic. Which outcome applies depends on whether the
 * comment has replies, which only the server can answer authoritatively — the
 * local cache can be missing a reply another client just posted. Guessing
 * "the replies went too" is what made mobile hide replies the deployment
 * kept; guessing the other way would leave ghosts. So the patch lands once
 * the server confirms, mirroring its outcome with the same helpers web uses
 * (`packages/core/issues/mutations.ts`); the settle refetch reconciles the
 * rest.
 */
export function useDeleteComment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    // Web wraps the same delete in a try and toasts `comment.delete_failed`
    // (use-issue-timeline.ts:364-374). Mobile's confirm sheet says the comment
    // will be removed and the row leaves the timeline either way, so silence
    // was indistinguishable from success.
    meta: { [WRITE_FAILURE_TITLE_KEY]: "comment.deleteFailed" },
    // The capability is read from the same config cache the confirmation copy
    // reads, so the route matches what the user was just told.
    mutationFn: async (commentId: string) => {
      const keepReplies = commentDeleteKeepsReplies(
        qc.getQueryData(serverConfigOptions().queryKey),
      );
      await api.deleteComment(commentId, { keepReplies });
      return keepReplies;
    },
    onSuccess: (keptReplies, commentId) => {
      const key = issueKeys.timeline(wsId, issueId);
      const prevTimeline = qc.getQueryData<TimelineEntry[]>(key);
      const deletedEntry = prevTimeline?.find(
        (entry) => entry.type === "comment" && entry.id === commentId,
      );
      const reopenedQuestionId =
        deletedEntry?.question_answer?.question_comment_id;
      if (wsId && reopenedQuestionId) {
        onInboxQuestionReopened(qc, wsId, issueId, reopenedQuestionId);
        void refreshInboxFromPrimary(qc, wsId);
      }
      qc.setQueryData<TimelineEntry[]>(key, (old) =>
        keptReplies
          ? applyCommentDeletion(old, commentId, new Date().toISOString())
          : removeCommentSubtree(old, commentId),
      );
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    },
  });
}

/**
 * Resolve / unresolve a comment thread (root comments only — server rejects
 * the call on a reply). Toggle is driven by the `resolved` boolean param:
 * true → POST /resolve, false → DELETE /resolve. Mirrors web
 * `useResolveComment(commentId, resolved)` semantics.
 *
 * Optimistic patch sets `resolved_at` to now (or null on unresolve) so the
 * UI flips immediately; server response replaces with authoritative values.
 */
export function useResolveComment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    // Web toasts `comment.resolve.resolve_failed` / `unresolve_failed` from the
    // same awaited call (use-issue-timeline.ts:376-390). The resolve toggle here
    // flips the thread's badge optimistically, so a failure just flipped it
    // back with no explanation.
    meta: { [WRITE_FAILURE_TITLE_KEY]: "comment.resolveFailed" },
    mutationFn: ({
      commentId,
      resolved,
    }: {
      commentId: string;
      resolved: boolean;
    }) =>
      resolved
        ? api.resolveComment(commentId)
        : api.unresolveComment(commentId),
    onMutate: async ({ commentId, resolved }) => {
      const key = issueKeys.timeline(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<TimelineEntry[]>(key);
      const now = resolved ? new Date().toISOString() : null;
      qc.setQueryData<TimelineEntry[]>(key, (old) =>
        old?.map((entry) =>
          entry.type === "comment" && entry.id === commentId
            ? { ...entry, resolved_at: now }
            : entry,
        ),
      );
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    },
  });
}

/**
 * Pin or unpin a comment on the issue timeline (`POST`/`DELETE /api/comments/:id/pin`).
 * Optimistically patches `pinned_at` on the timeline cache so the pinned summary bar
 * and comment badge respond immediately, rolling back on error.
 */
export function usePinComment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "comment.pin.pinFailed" },
    mutationFn: ({
      commentId,
      pinned,
    }: {
      commentId: string;
      pinned: boolean;
    }) => (pinned ? api.pinComment(commentId) : api.unpinComment(commentId)),
    onMutate: async ({ commentId, pinned }) => {
      const key = issueKeys.timeline(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<TimelineEntry[]>(key);
      const now = new Date().toISOString();
      qc.setQueryData<TimelineEntry[]>(key, (old) =>
        old?.map((entry) => {
          if (entry.type !== "comment" || entry.id !== commentId) return entry;
          if (!!entry.pinned_at === pinned) return entry;
          return pinned
            ? { ...entry, pinned_at: now }
            : {
                ...entry,
                pinned_at: null,
                pinned_by_type: null,
                pinned_by_id: null,
              };
        }),
      );
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    },
  });
}

/**
 * Toggle a reaction on the issue itself. Cache target is the issue detail
 * query — Issue.reactions is an optional array on the Issue object.
 *
 * Mobile reads issue reactions directly off the detail cache (no separate
 * query like web's issueReactionsOptions). Single source of truth, less
 * code, fewer requests.
 */
export function useToggleIssueReaction(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id ?? null);

  return useMutation({
    mutationKey: ["toggleIssueReaction", issueId] as const,
    mutationFn: async ({ emoji, existing }: ToggleIssueReactionVars) => {
      if (existing) {
        await api.removeIssueReaction(issueId, emoji);
        return null;
      }
      return api.addIssueReaction(issueId, emoji);
    },
    onMutate: async ({ emoji, existing }) => {
      const key = issueKeys.detail(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Issue>(key);
      if (!userId || !prev) return { prev, key };

      const reactions = prev.reactions ?? [];
      let nextReactions: IssueReaction[];
      if (existing) {
        nextReactions = reactions.filter((r) => r.id !== existing.id);
      } else {
        const optimistic: IssueReaction = {
          id: `optimistic-${emoji}-${Date.now()}`,
          issue_id: issueId,
          actor_type: "member",
          actor_id: userId,
          emoji,
          created_at: new Date().toISOString(),
        };
        nextReactions = [...reactions, optimistic];
      }
      qc.setQueryData<Issue>(key, { ...prev, reactions: nextReactions });
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
    },
  });
}

/**
 * Update an issue's editable fields (status / priority / assignee / due_date /
 * project_id / etc). Predictable fields merge optimistically into the detail
 * cache; description stays authoritative because the server resolves it
 * against description_base and hidden channel-media markers. Settle invalidates
 * the my-issues list so a status change re-buckets the SectionList in
 * (tabs)/my-issues.tsx automatically.
 *
 * Mobile cache is flat `Issue[]` (not bucketed `byStatus`), so we DON'T mirror
 * web's `patchIssueInBuckets` rebalancing — settling via `invalidate` is
 * cheaper and produces the same end state.
 */
export type UpdateIssueVars = UpdateIssueRequest & {
  /**
   * Present only for drag/drop. `position` stays in the optimistic patch so
   * the card lands in its slot immediately, while the request that reaches the
   * server carries the relative anchors instead — the same split web makes in
   * `UpdateIssueMutationInput` (packages/core/issues/mutations.ts:54-61).
   */
  move_intent?: Pick<MoveIssueRequest, "before_id" | "after_id">;
};

export function useUpdateIssue(
  issueId: string,
  titleKey: string = "issueRelation.updateFailed",
  conflictKey: string = REVISION_CONFLICT_KEY,
) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["updateIssue", issueId] as const,
    // The 409 substitution is opt-in and deliberately applies to the WHOLE
    // hook, not only the edit form. A value-picker write carries no
    // `expected_revision`, so it cannot produce a `revision_conflict` at all —
    // the server only refuses when the request says what it was editing from —
    // but this endpoint emits TWO other 409s (the status-archive race and the
    // two duplicate-mark refusals) whose own messages are the actionable ones.
    // `WRITE_FAILURE_CONFLICT_CODE_KEY` therefore pins the substitution to the
    // code, so those keep their server sentence. See `write-failure.ts`.
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: titleKey,
      [WRITE_FAILURE_CONFLICT_KEY]: conflictKey,
      [WRITE_FAILURE_CONFLICT_CODE_KEY]: REVISION_CONFLICT_CODE,
    },
    mutationFn: ({ move_intent: moveIntent, ...patch }: UpdateIssueVars) => {
      if (!moveIntent) return api.updateIssue(issueId, patch);
      // A drag sends its NEIGHBOURS, not a position: the server owns the
      // canonical ordering (`MoveIssueRequest` doc, types/api.ts:56-70), and a
      // client-computed number can collide with a concurrent move in another
      // session. `position` still rides along in the optimistic patch below —
      // it is what places the card on screen until the server answers.
      const { position: _provisionalPosition, ...target } = patch;
      return api.moveIssue(issueId, {
        status: target.status,
        assignee_type: target.assignee_type,
        assignee_id: target.assignee_id,
        parent_issue_id: target.parent_issue_id,
        project_id: target.project_id,
        // A dropped card can hand the issue off exactly like a tapped status,
        // so the drop carries the confirmation's stop choice through to
        // `POST /api/issues/{id}/move` — the server honours the field there
        // too (issue_move.go allowlist, MUL-7420). Dropping WITHOUT it would
        // leave the previous agent running on an issue it no longer owns.
        stop_previous_assignee_runs: target.stop_previous_assignee_runs,
        ...moveIntent,
      });
    },
    onMutate: async (vars) => {
      // `move_intent` is a routing instruction, not an Issue column — it must
      // never reach the cache, or every optimistic row would carry a phantom
      // field the server's response then "removes".
      const { move_intent: _moveIntent, ...patch } = vars;
      const key = issueKeys.detail(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Issue>(key);
      // The same issue also renders as a ROW inside its parent's children
      // list, which inline sub-issue editing (iter-130) edits in place.
      // Patching that cache here is what makes the row flip on tap instead
      // of after the settle refetch.
      const childrenKey = [...issueKeys.all(wsId), "children"];
      // …and as a row inside the list surfaces — the issue table's inline
      // cell editing (iter-132) writes through this same mutation, and a
      // cell has to flip on tap. Prefix-matched so every variant
      // (byProject, filtered) is covered; only rows already present are
      // touched, so no phantom rows appear.
      const listKey = issueKeys.list(wsId);
      const myAllKey = issueKeys.myAll(wsId);
      await Promise.all([
        qc.cancelQueries({ queryKey: childrenKey }),
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: myAllKey }),
      ]);
      const childrenPrev = qc.getQueriesData<Issue[]>({
        queryKey: childrenKey,
      });
      const listPrev = qc.getQueriesData<IssueListCache>({ queryKey: listKey });
      const myPrev = qc.getQueriesData<IssueListCache>({ queryKey: myAllKey });
      const {
        description: _description,
        description_base: _descriptionBase,
        // attachment_ids are "register new" registrations, not a full
        // replacement — never patch them into the optimistic Issue (web
        // mutations.ts note). The server's response carries the final list.
        attachment_ids: _attachmentIds,
        // suppress_run / handoff_note are write-time CONTROL fields, not Issue
        // columns (types/api.ts). Patching them in would leave every
        // optimistic row carrying phantom fields the server's response then
        // "removes" — and `handoff_note` would sit in the cache until the
        // settle refetch. Web strips both in the same place
        // (packages/core/issues/mutations.ts:111-119).
        suppress_run: _suppressRun,
        handoff_note: _handoffNote,
        // duplicate_of_issue_id is the third control field (MUL-7349), and the
        // one where getting it wrong is most visible: `Issue` has no such
        // column — its read side is the server-resolved `duplicate_of` object —
        // so patching the raw id would put a field on screen that no renderer
        // reads and no response ever confirms. Marking therefore leaves the
        // banner off until the settle refetch, which is the honest state: the
        // pointer is not the relation. Web strips it identically
        // (packages/core/issues/mutations.ts:209,321).
        duplicate_of_issue_id: _duplicateOfIssueId,
        // stop_previous_assignee_runs / enter_workflow_step are the fourth and
        // fifth control fields (MUL-7420, MYS-2743): they steer what the write
        // DOES to the handoff, and neither is an `Issue` column. Left in, every
        // optimistic row would carry fields no renderer reads and no response
        // confirms, and `stop_previous_assignee_runs: true` would sit in the
        // cache describing a run that has already been stopped.
        stop_previous_assignee_runs: _stopPreviousAssigneeRuns,
        enter_workflow_step: _enterWorkflowStep,
        // expected_revision / title_base are the concurrency GATE fields
        // (MYS-2132). They describe the reading the editor produced this patch
        // from, not a new state for the issue, so they must never land in the
        // cache: a `revision` left in the optimistic row would be a value the
        // server is about to change, and the next edit would gate on it and be
        // refused for no reason.
        expected_revision: _expectedRevision,
        title_base: _titleBase,
        // blocked_by / remove_blocked_by are ALSO control fields, and the
        // sharpest of the set: `Issue.blocked_by` is the server-resolved array
        // of blocker OBJECTS, while `UpdateIssueRequest.blocked_by` is a list
        // of issue IDS. Spreading the request into a cached row would put
        // strings where the renderer expects `{identifier, title, status}` —
        // the Relations section would then crash on the first blocked issue and
        // take the detail page with it. The relation is not derivable from what
        // the client has (the other end's identifier and title live only on the
        // server), so the section waits for the settle refetch, exactly as the
        // duplicate mark does.
        blocked_by: _blockedBy,
        remove_blocked_by: _removeBlockedBy,
        ...optimisticPatch
      } = patch;
      if (prev) {
        qc.setQueryData<Issue>(key, { ...prev, ...optimisticPatch });
      }
      // Applied even with a cold detail cache: a list surface can be on
      // screen without the issue ever having been opened.
      const patchRow = (issue: Issue) =>
        issue.id === issueId ? { ...issue, ...optimisticPatch } : issue;
      qc.setQueriesData<Issue[]>({ queryKey: childrenKey }, (list) =>
        list?.map(patchRow),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: listKey }, (old) =>
        mapIssueRows(old, (rows) => rows.map(patchRow)),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: myAllKey }, (old) =>
        mapIssueRows(old, (rows) => rows.map(patchRow)),
      );
      return { prev, key, childrenPrev, listPrev, myPrev, listKey, myAllKey };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
      for (const [k, data] of ctx?.childrenPrev ?? []) {
        qc.setQueryData(k, data);
      }
      for (const [k, data] of ctx?.listPrev ?? []) {
        qc.setQueryData(k, data);
      }
      for (const [k, data] of ctx?.myPrev ?? []) {
        qc.setQueryData(k, data);
      }
    },
    onSuccess: (server) => {
      qc.setQueryData<Issue>(issueKeys.detail(wsId, issueId), server);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
      // Every mounted children query in this workspace — a sub-issue edited
      // from its parent's row list has to reconcile the parent's copy too,
      // and the parent's done/total progress ring moves with it. Same
      // invalidation `useUpdateIssueRelations` already performs.
      qc.invalidateQueries({
        queryKey: [...issueKeys.all(wsId), "children"],
      });
      qc.invalidateQueries({ queryKey: issueKeys.childProgress(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      // Duplicate relations (MUL-7349). A mark is not a column on `Issue`, so
      // the detail refetch above cannot express it: the relation lives behind
      // its own endpoint and has to be refreshed separately. Both sides move
      // on one write — the marked issue gains an original, that original gains
      // a duplicate — but the OLD original (if any) only loses one. The vars
      // carry just the new target, so the refresh is the workspace-wide
      // prefix rather than the two ids web invalidates
      // (packages/core/issues/mutations.ts:384-389). That costs one refetch
      // per mounted relation query; an unmark (no `duplicate_of_issue_id` in
      // the vars at all) is what makes the prefix necessary rather than
      // tidy — it has no target to name, and it is the only write that can
      // leave a stale banner on an issue nothing else would refresh.
      qc.invalidateQueries({ queryKey: issueKeys.duplicatesAll(wsId) });
    },
  });
}

/** Variables for the issue-tree relations mutation. */
export type UpdateIssueRelationsVars = {
  /** The issue being edited. For "add child" this is the SELECTED issue
   *  (the one becoming a sub-issue); for "set parent" / "remove parent" it
   *  is the issue whose parent is changing. */
  id: string;
  patch: UpdateIssueRequest;
};

/**
 * Issue-parent relations writes: add child (`parent_issue_id` set on the
 * selected issue), set parent / remove parent (current issue's
 * `parent_issue_id`). Unlike `useUpdateIssue(issueId)` — which is bound to a
 * single known issue at hook time — the affected issue is only known at
 * select time, so the mutation takes `{ id, patch }` vars.
 *
 * Optimistic patch targets the edited issue's detail cache (so the Parent
 * block / children section flips instantly on screen); settle invalidates
 * every children query in the workspace via the shared
 * `["issues", wsId, "children"]` prefix (a sub-issue can move between
 * parents, and a parent can gain/lose a child), plus the my-issues +
 * workspace lists so any parent-affecting fields reconcile. Broad
 * invalidate is cheap — TanStack Query only refetches active queries, and
 * the web mutation surface (`packages/core/issues/mutations.ts`
 * `useUpdateIssue.onSettled`) invalidates the same derivative keys.
 */
export function useUpdateIssueRelations() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["updateIssueRelations"] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "issueRelation.updateFailed" },
    mutationFn: ({ id, patch }: UpdateIssueRelationsVars) =>
      api.updateIssue(id, patch),
    onMutate: async ({ id, patch }) => {
      const key = issueKeys.detail(wsId, id);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Issue>(key);
      if (prev) {
        const {
          description: _description,
          description_base: _descriptionBase,
          // attachment_ids are "register new" registrations, never patched
          // into the optimistic Issue (see useUpdateIssue above).
          attachment_ids: _attachmentIds,
          // Third write-only control field; see the note in useUpdateIssue.
          // This hook is the generic relations writer, so a caller that marks
          // a duplicate through it needs the same protection.
          duplicate_of_issue_id: _duplicateOfIssueId,
          // Blocker writes carry issue IDS; the cached row holds blocker
          // OBJECTS. See the long note in `useUpdateIssue`.
          blocked_by: _blockedBy,
          remove_blocked_by: _removeBlockedBy,
          ...optimisticPatch
        } = patch;
        qc.setQueryData<Issue>(key, { ...prev, ...optimisticPatch });
      }
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSuccess: (server) => {
      qc.setQueryData<Issue>(issueKeys.detail(wsId, server.id), server);
    },
    onSettled: () => {
      // Every mounted children query (all parents in this workspace) — a
      // child can move between parents, and the old + new parent both need a
      // refetch. Prefix matches `issueKeys.children(wsId, anyId)`. The
      // workspace progress map (each parent's done/total) changes too.
      qc.invalidateQueries({
        queryKey: [...issueKeys.all(wsId), "children"],
      });
      qc.invalidateQueries({
        queryKey: issueKeys.childProgress(wsId),
      });
      qc.invalidateQueries({ queryKey: issueKeys.treeAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      // Duplicate relations move with a status write: leaving `cancelled` is
      // what clears a mark server-side, and this hook is one of the paths that
      // can leave it. Same workspace-wide prefix as `useUpdateIssue` — see the
      // note there for why the prefix rather than named ids.
      qc.invalidateQueries({ queryKey: issueKeys.duplicatesAll(wsId) });
    },
  });
}

/**
 * Batch update on a multi-selection of issues (web parity —
 * batch-action-toolbar's status / priority / assignee actions). Optimistically
 * patches every matching row in the my-issues + workspace list caches, restores
 * the snapshot on error, and lets settled invalidations reconcile with the
 * server's committed rows.
 */
export function useBatchUpdateIssues() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({
      ids,
      updates,
    }: {
      ids: string[];
      updates: UpdateIssueRequest;
    }) => api.batchUpdateIssues(ids, updates),
    onMutate: async ({ ids, updates }) => {
      const listKey = issueKeys.list(wsId);
      const myAllKey = issueKeys.myAll(wsId);
      await Promise.all([
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: myAllKey }),
      ]);
      const prevList = qc.getQueryData<IssueListCache>(listKey);
      const prevMy = qc.getQueriesData<IssueListCache>({ queryKey: myAllKey });
      qc.setQueryData<IssueListCache>(listKey, (old) =>
        mapIssueRows(old, (rows) => patchIssueBatch(rows, ids, updates)),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: myAllKey }, (old) =>
        mapIssueRows(old, (rows) => patchIssueBatch(rows, ids, updates)),
      );
      return { prevList, prevMy, listKey, myAllKey };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prevList !== undefined) {
        qc.setQueryData(ctx.listKey, ctx.prevList);
      }
      for (const [key, value] of ctx.prevMy) {
        qc.setQueryData(key, value);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      // A batch status write can clear duplicate marks: leaving `cancelled` is
      // what removes one server-side, and the toolbar offers every status.
      // `applyBatchIssuePatch` (lib/batch-issues.ts) whitelists the columns it
      // patches, so the relation object is never optimistically guessed here —
      // only the refetch can say what the marks are now.
      qc.invalidateQueries({ queryKey: issueKeys.duplicatesAll(wsId) });
    },
  });
}

/**
 * Batch delete on a multi-selection of issues. Optimistically drops the rows
 * from the my-issues + workspace list caches and purges their detail/timeline
 * caches, mirroring useDeleteIssue; settled invalidations reconcile counts.
 */
export function useBatchDeleteIssues() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (ids: string[]) => api.batchDeleteIssues(ids),
    onMutate: async (ids) => {
      const listKey = issueKeys.list(wsId);
      const myAllKey = issueKeys.myAll(wsId);
      await Promise.all([
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: myAllKey }),
      ]);
      const prevList = qc.getQueryData<IssueListCache>(listKey);
      const prevMy = qc.getQueriesData<IssueListCache>({ queryKey: myAllKey });
      const drop = new Set(ids);
      qc.setQueryData<IssueListCache>(listKey, (old) =>
        mapIssueRows(old, (rows) => rows.filter((i) => !drop.has(i.id))),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: myAllKey }, (old) =>
        mapIssueRows(old, (rows) => rows.filter((i) => !drop.has(i.id))),
      );
      return { prevList, prevMy, listKey, myAllKey };
    },
    onError: (_err, _ids, ctx) => {
      if (!ctx) return;
      if (ctx.prevList !== undefined) {
        qc.setQueryData(ctx.listKey, ctx.prevList);
      }
      for (const [key, value] of ctx.prevMy) {
        qc.setQueryData(key, value);
      }
    },
    onSettled: (_data, _err, ids) => {
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      for (const id of ids) {
        qc.removeQueries({ queryKey: issueKeys.detail(wsId, id) });
        qc.removeQueries({ queryKey: issueKeys.timeline(wsId, id) });
      }
    },
  });
}

/**
 * Attach a label to the issue. Caller already has the full Label object
 * from the picker, so we don't need to fetch it. Optimistic append to
 * `issue.labels[]`; on success, replace with server-returned full array
 * (handles ordering / dup safety).
 */
export function useAttachLabel(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["attachLabel", issueId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "labels.attachFailed" },
    mutationFn: ({ label }: { label: Label }) =>
      api.attachLabel(issueId, label.id),
    onMutate: async ({ label }) => {
      const key = issueKeys.detail(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Issue>(key);
      if (prev) {
        const existing = prev.labels ?? [];
        // Skip dup append — the optimistic case must be idempotent because
        // the picker can fire twice on rapid taps before the request lands.
        if (!existing.some((l) => l.id === label.id)) {
          qc.setQueryData<Issue>(key, {
            ...prev,
            labels: [...existing, label],
          });
        }
      }
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSuccess: (server) => {
      const key = issueKeys.detail(wsId, issueId);
      const current = qc.getQueryData<Issue>(key);
      if (current) {
        qc.setQueryData<Issue>(key, { ...current, labels: server.labels });
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
    },
  });
}

/** Detach a label. Mirror of useAttachLabel — same invalidation surface. */
export function useDetachLabel(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["detachLabel", issueId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "labels.attachFailed" },
    mutationFn: ({ labelId }: { labelId: string }) =>
      api.detachLabel(issueId, labelId),
    onMutate: async ({ labelId }) => {
      const key = issueKeys.detail(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Issue>(key);
      if (prev) {
        const existing = prev.labels ?? [];
        qc.setQueryData<Issue>(key, {
          ...prev,
          labels: existing.filter((l) => l.id !== labelId),
        });
      }
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSuccess: (server) => {
      const key = issueKeys.detail(wsId, issueId);
      const current = qc.getQueryData<Issue>(key);
      if (current) {
        qc.setQueryData<Issue>(key, { ...current, labels: server.labels });
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
    },
  });
}

/**
 * Issue creation mutation. No optimistic insert — the my-issues list is
 * status-bucketed + scope-filtered (assigned/created/agents), so optimism
 * needs to decide which bucket + scope the row lands in, with rollback.
 * Invalidation is simpler and the hosted server returns in <300ms.
 *
 * Invalidates:
 *  - issueKeys.myAll(wsId)        my-issues list (all three scopes)
 *  - inboxKeys.all(wsId)          inbox (assignment notification if any) —
 *                                 prefix-matches the inbox list key
 *  - the parent's children + the workspace child-progress map, when the new
 *    issue has a parent: otherwise a parent opened before the create keeps
 *    showing an empty sub-issue section and a stale x/y ring. Web's
 *    create mutation does exactly these two (packages/core/issues/mutations.ts).
 */
export function useCreateIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (body: CreateIssueRequest) => api.createIssue(body),
    onSuccess: (newIssue, body) => {
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
      const parentId = newIssue?.parent_issue_id ?? body.parent_issue_id;
      if (parentId) {
        qc.invalidateQueries({ queryKey: issueKeys.children(wsId, parentId) });
        qc.invalidateQueries({ queryKey: issueKeys.childProgress(wsId) });
      }
    },
  });
}

/**
 * Agent-mode issue creation (POST /api/issues/quick-create). Unlike
 * `useCreateIssue` the returned `task_id` is the enqueued quick-create
 * task, not an issue — the agent authors the issue in the background and
 * success/failure surface as inbox notifications. Same invalidation
 * surface: the eventual rows land in my-issues / inbox.
 */
export function useQuickCreateIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (body: QuickCreateIssueBody) => api.quickCreateIssue(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
    },
  });
}

/**
 * Body for POST /api/issues/quick-create — exactly one of agent_id/squad_id
 * plus the natural-language prompt; the rest optional. Mirrors the
 * quickCreateIssue param shape so mutation call sites stay as portable as
 * the web client.
 */
type QuickCreateIssueBody = {
  agent_id?: string;
  squad_id?: string;
  prompt: string;
  priority?: IssuePriority;
  due_date?: string;
  project_id?: string | null;
};

/**
 * Cancel an in-flight agent task. Optimistically removes the task from the
 * active-tasks cache so the RunRow disappears immediately; the WS
 * `task:cancelled` event then invalidates both task queries (see
 * `use-issue-realtime.ts`) so the task reappears in the past list with the
 * authoritative server state. On error we restore the snapshot.
 */
/**
 * Delete an issue. Mirrors `useDeleteProject` (mutations/projects.ts:103-128)
 * but the cache surface is wider:
 *   - issueKeys.list(wsId)             — workspace-wide flat list
 *   - issueKeys.myList(wsId, ...)      — three scopes × N filter combos
 *
 * Both are flat `Issue[]` caches. We use `setQueriesData` with the
 * `myAll(wsId)` prefix to filter the issue out of every `myList` key in one
 * pass, snapshot the previous data for rollback, and remove the detail /
 * timeline / tasks caches on settle so a stale return-trip can't surface
 * 404-y data.
 *
 * The WS `issue:deleted` event is already handled in `use-issue-realtime.ts`
 * (callers like the detail screen pass `() => router.back()`), so the other
 * tab/client case is covered.
 */
export function useDeleteIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "issue.deleteFailed" },
    mutationFn: (id: string) => api.deleteIssue(id),
    onMutate: async (id) => {
      const listKey = issueKeys.list(wsId);
      const myAllKey = issueKeys.myAll(wsId);
      await Promise.all([
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: myAllKey }),
      ]);

      // Snapshot every matching cache (flat list + each my-issues scope×filter)
      // so we can roll back per-key on error.
      const prevList = qc.getQueryData<IssueListCache>(listKey);
      const prevMy = qc.getQueriesData<IssueListCache>({ queryKey: myAllKey });

      qc.setQueryData<IssueListCache>(listKey, (old) =>
        mapIssueRows(old, (rows) => rows.filter((i) => i.id !== id)),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: myAllKey }, (old) =>
        mapIssueRows(old, (rows) => rows.filter((i) => i.id !== id)),
      );

      return { prevList, prevMy, listKey, myAllKey };
    },
    onError: (_err, _id, ctx) => {
      if (!ctx) return;
      if (ctx.prevList !== undefined) {
        qc.setQueryData(ctx.listKey, ctx.prevList);
      }
      for (const [key, value] of ctx.prevMy) {
        qc.setQueryData(key, value);
      }
    },
    onSettled: (_data, _err, id) => {
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.removeQueries({ queryKey: issueKeys.detail(wsId, id) });
      qc.removeQueries({ queryKey: issueKeys.timeline(wsId, id) });
      qc.removeQueries({ queryKey: issueKeys.activeTasks(wsId, id) });
      qc.removeQueries({ queryKey: issueKeys.tasks(wsId, id) });
    },
  });
}

export function useCancelTask(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (taskId: string) => api.cancelTaskById(taskId),
    // The row is NOT removed (MYS-2538): the run still exists server-side, and
    // removing it made the row vanish under the pointer — then reappear if the
    // request failed. It stays, marked as stopping, until the server's own
    // task list says it is `cancelled`. Policy + reasoning live in
    // lib/run-cancel-policy.ts.
    onMutate: async (taskId) => {
      const activeKey = issueKeys.activeTasks(wsId, issueId);
      const tasksKey = issueKeys.tasks(wsId, issueId);
      await qc.cancelQueries({ queryKey: activeKey });
      qc.setQueryData<CancelMarkerTask[]>(activeKey, (old) =>
        markCancelRequested(old, taskId),
      );
      return { activeKey, tasksKey };
    },
    onError: (_err, taskId, ctx) => {
      // A failed stop must stop claiming it is stopping. The row itself was
      // never removed, so there is nothing else to restore.
      if (!ctx) return;
      qc.setQueryData<CancelMarkerTask[]>(ctx.activeKey, (old) =>
        clearCancelRequested(old, taskId),
      );
    },
    // Read the keys from the context, not the closure: pending mutation options
    // can outlive a workspace switch, and the callback would then invalidate
    // the new workspace's cache.
    onSettled: (_data, _err, _taskId, ctx) => {
      if (!ctx) return;
      qc.invalidateQueries({ queryKey: ctx.activeKey });
      qc.invalidateQueries({ queryKey: ctx.tasksKey });
    },
  });
}

/**
 * Subscribe / unsubscribe an actor to an issue. Server-driven toggle:
 * POST /subscribe or POST /unsubscribe — both answer the *resulting* state
 * (`{subscribed}`), which is irrelevant to the cache patch: we simply add or
 * remove a synthetic subscriber row locally.
 *
 * Target is explicit `{ userId, userType }`, matching web's
 * `useToggleIssueSubscriber` (packages/core/issues/mutations.ts:957). The
 * subscribe control passes the signed-in member; the subscriber picker
 * passes any member OR agent in the workspace — the server accepts any
 * workspace entity as a target and 403s anything else
 * (server/internal/handler/subscriber.go:82).
 *
 * Optimistic patch: append/remove `{ user_id, user_type, reason: "manual" }`
 * in the subscribers cache; roll back on error. Settle invalidates so the
 * server's authoritative row (real `reason`, e.g. `delegated`) replaces the
 * optimistic one.
 *
 * Concurrency: the patch snapshots the WHOLE list, so two overlapping
 * toggles would each roll back to the other's in-flight patch (MUL-5714).
 * `SubscriptionControl` serializes every caller through a single
 * `actionInFlight` ref — the subscribe button AND the picker sheet's rows
 * share it, which is why the sheet takes `onToggle` as a prop rather than
 * calling this mutation itself.
 */
export function useToggleIssueSubscribe(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: ({
      userId,
      userType,
      subscribed,
    }: {
      userId: string;
      userType: "member" | "agent";
      subscribed: boolean;
    }) =>
      subscribed
        ? api.unsubscribeIssue(issueId, userId, userType)
        : api.subscribeIssue(issueId, userId, userType),
    onMutate: async ({ userId, userType, subscribed }) => {
      const key = issueKeys.subscribers(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<IssueSubscriber[]>(key);
      qc.setQueryData<IssueSubscriber[]>(key, (old) =>
        patchSubscribersList(old, issueId, userId, subscribed, userType),
      );
      const viewerId = useAuthStore.getState().user?.id;
      const isViewer =
        userType === "member" && !!viewerId && userId === viewerId;
      const subKey = subscribedIssueKeys.all(wsId);
      const prevSubscribedIds = isViewer
        ? qc.getQueryData<string[]>(subKey)
        : undefined;
      if (isViewer && prevSubscribedIds !== undefined) {
        qc.setQueryData<string[]>(subKey, (old) => {
          if (!old) return old;
          if (subscribed) return old.filter((id) => id !== issueId);
          return old.includes(issueId) ? old : [...old, issueId];
        });
      }
      return { prev, key, isViewer, prevSubscribedIds, subKey };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
      if (ctx?.isViewer && ctx.prevSubscribedIds !== undefined) {
        qc.setQueryData(ctx.subKey, ctx.prevSubscribedIds);
      }
    },
    onSettled: (_data, _err, vars) => {
      qc.invalidateQueries({
        queryKey: issueKeys.subscribers(wsId, issueId),
      });
      const viewerId = useAuthStore.getState().user?.id;
      if (
        vars.userType === "member" &&
        viewerId &&
        vars.userId === viewerId
      ) {
        void refreshSubscribedIssues(qc, wsId);
      }
    },
  });
}

/**
 * Opt out of this issue AND all future/present descendants — web's
 * "Unsubscribe subtree" (issue-detail.tsx:2928). Distinct from a plain
 * unsubscribe: a subtree tombstone also keeps FUTURE children from
 * re-subscribing the user. Same optimistic patch as the plain opt-out.
 */
export function useUnsubscribeIssueSubtree(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: () => api.unsubscribeIssueSubtree(issueId),
    onMutate: async () => {
      const userId = useAuthStore.getState().user?.id;
      const key = issueKeys.subscribers(wsId, issueId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<IssueSubscriber[]>(key);
      qc.setQueryData<IssueSubscriber[]>(key, (old) =>
        patchSubscribersList(old, issueId, userId, true),
      );
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined && ctx.key) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSettled: () => {
      // The subtree write touches an unknown number of OTHER issues'
      // subscriber lists, so invalidate the whole workspace subscribers
      // prefix, not just this issue's key (web issues/mutations.ts
      // useUnsubscribeFromIssueSubtree → issueKeys.subscribersAll()).
      qc.invalidateQueries({
        queryKey: issueKeys.subscribersAll(wsId),
      });
      void refreshSubscribedIssues(qc, wsId);
    },
  });
}

/**
 * Reverses the caller's own issue unsubscribe (`POST /api/issues/:id/unsubscribe/undo`),
 * restoring the subscription with its original reason (or inherited project
 * subscription) instead of creating a brand-new manual subscription.
 */
export function useUndoUnsubscribeIssue(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "subscription.undoFailed",
    },
    mutationFn: () => api.undoUnsubscribeFromIssue(issueId),
    onSettled: () => {
      qc.invalidateQueries({
        queryKey: issueKeys.subscribersAll(wsId),
      });
      void refreshSubscribedIssues(qc, wsId);
      if (wsId) {
        qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) });
      }
      invalidateInboxSummary(qc);
    },
  });
}

/**
 * Re-run an issue's agent execution. Callers pass the SPECIFIC past run's
 * taskId so the server targets that run's agent — without it the fallback is
 * the issue's current assignee, which fires the wrong agent on displaced
 * runs (web execution-log-section.tsx:471). Success invalidates the runs
 * caches so the new queued task appears immediately.
 */
export function useRerunIssue(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (taskId: string) => api.rerunIssue(issueId, taskId),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.activeTasks(wsId, issueId) });
      qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
    },
  });
}

/**
 * Retry delivering a failed supplement comment into a running task.
 */
export function useRetryTaskSupplement(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: ({
      taskId,
      commentId,
    }: {
      taskId: string;
      commentId: string;
    }) => api.retryTaskSupplement(issueId, taskId, commentId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
      void qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
      void qc.invalidateQueries({
        queryKey: issueKeys.activeTasks(wsId, issueId),
      });
    },
  });
}

/**
 * Reassign a queued issue run to another agent (`POST /api/tasks/:id/reassign`).
 * Refreshes issue detail & lists when `assignee_updated` is true, and refreshes
 * tasks on error (e.g. 409 `task_no_longer_queued`) so the row settles immediately.
 */
export function useReassignQueuedIssueRun(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: ({ taskId, agentId }: { taskId: string; agentId: string }) =>
      api.reassignTask(taskId, agentId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
      void qc.invalidateQueries({
        queryKey: issueKeys.activeTasks(wsId, issueId),
      });
      if (wsId && res.assignee_updated) {
        void qc.invalidateQueries({
          queryKey: issueKeys.detail(wsId, issueId),
        });
        void qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
        void qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      }
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
      void qc.invalidateQueries({
        queryKey: issueKeys.activeTasks(wsId, issueId),
      });
    },
  });
}

/**
 * Permanently purge a terminal run's persisted transcript log
 * (`DELETE /api/tasks/:id/messages`). Clears cached messages immediately and
 * invalidates task lists so `transcript_purged_at` / `transcript_purged_by` refresh.
 */
export function usePurgeTaskTranscript(issueId?: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: (taskId: string) => api.purgeTaskTranscript(taskId),
    onSuccess: (_res, taskId) => {
      qc.setQueryData(chatKeys.taskMessages(taskId), []);
      if (issueId) {
        void qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
        void qc.invalidateQueries({
          queryKey: issueKeys.activeTasks(wsId, issueId),
        });
      } else {
        void qc.invalidateQueries({ queryKey: issueKeys.all(wsId) });
      }
      void qc.invalidateQueries({ queryKey: agentTaskKeys.list(wsId) });
    },
  });
}

/**
 * Mark an issue as a duplicate of another (MUL-7349).
 *
 * A dedicated hook rather than a bare `useUpdateIssue(...)` call from the
 * picker route, for two reasons the generic hook cannot carry:
 *
 *  - **The pair is built here.** `markDuplicatePatch` sends `cancelled` and
 *    `duplicate_of_issue_id` together, because the server rejects that pointer
 *    against any other status. A caller assembling the two fields is a caller
 *    that can get it wrong.
 *  - **The two refusals are told apart, and each is said once.** Both are 409s,
 *    so the shared alert can only offer one generic sentence for the pair,
 *    while they describe different problems with different remedies (pick the
 *    target's own original; remove this issue's duplicates first). This hook
 *    therefore reports its own failures — `WRITE_FAILURE_HANDLED_KEY` takes it
 *    off the shared channel, which would otherwise fire as well
 *    (`mutation.ts:276` then `:288`) and show two alerts for one failure. The
 *    cost of opting out is that this handler must cover EVERY failure path, not
 *    only the distinguished one; see the `default` branch.
 *
 * Deliberately NO optimistic patch. The write sets a control field that `Issue`
 * does not carry, and what the reader sees afterwards is the server-resolved
 * `duplicate_of` object — so there is nothing truthful to put in the cache
 * before the response lands. A guessed "cancelled + banner" would also have to
 * invent the original's title and status before the banner could render at all.
 * The settle invalidation refetches both ends, which is what makes the change
 * appear.
 *
 * Reports success with an alert because the sheet that started it has already
 * popped: without one, a mark that worked and a mark that silently failed look
 * identical. Mobile has no toast infra — a native Alert is the app's pattern
 * for this (see components/agent/agent-detail-actions.tsx:11).
 */
export function useMarkDuplicate(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: (original: Issue) =>
      api.updateIssue(issueId, markDuplicatePatch(original.id)),
    onError: (error, original) => {
      const title = translate("duplicates.markFailed");
      switch (errorCode(error)) {
        case DUPLICATE_TARGET_IS_DUPLICATE:
          Alert.alert(
            title,
            translate("duplicates.errorTargetIsDuplicate", {
              identifier: original.identifier,
            }),
          );
          return;
        case ISSUE_HAS_DUPLICATES:
          Alert.alert(title, translate("duplicates.errorHasDuplicates"));
          return;
        default:
          // The server's own message when it has one — it is written for a
          // person and is strictly more useful than a static line — else the
          // generic sentence. `writeFailureDetail`'s rule, applied by hand
          // because this hook does not use that channel.
          Alert.alert(title, error instanceof Error ? error.message : undefined);
      }
    },
    onSuccess: (_server, original) => {
      Alert.alert(
        translate("duplicates.markSuccess", {
          identifier: original.identifier,
        }),
      );
    },
    onSettled: () => {
      // The relation is not on `Issue`, so a detail refetch alone cannot
      // express the change. The workspace-wide prefix covers all three ends a
      // mark can move (this issue, the new original, the previous one) without
      // naming them; see the note in `useUpdateIssue.onSettled`.
      qc.invalidateQueries({ queryKey: issueKeys.duplicatesAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
    },
  });
}

/**
 * Remove a duplicate mark (MUL-7349).
 *
 * A plain status write out of `cancelled` — the server clears the pointer
 * itself on any status change, which is why `unmarkDuplicatePatch` sends no
 * second field. The reopen is shown optimistically because, unlike the mark,
 * everything it needs is already on the row: `status` is a real column, and
 * clearing `duplicate_of` alongside it is the state the server is about to
 * produce — `isDuplicateIssue` requires `cancelled`, so the banner goes as the
 * row flips. Leaving the pointer behind would be a state the server never
 * returns.
 *
 * Reports through the shared channel (it has no per-code sentence to add): a
 * failed unmark restores the row and says so, which is exactly what that
 * channel does.
 */
export function useUnmarkDuplicate(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "duplicates.markFailed" },
    mutationFn: () => api.updateIssue(issueId, unmarkDuplicatePatch()),
    onMutate: async () => {
      const key = issueKeys.detail(wsId, issueId);
      const listKey = issueKeys.list(wsId);
      const myAllKey = issueKeys.myAll(wsId);
      await Promise.all([
        qc.cancelQueries({ queryKey: key }),
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: myAllKey }),
      ]);
      const prev = qc.getQueryData<Issue>(key);
      const listPrev = qc.getQueryData<IssueListCache>(listKey);
      const myPrev = qc.getQueriesData<IssueListCache>({ queryKey: myAllKey });
      // `unmarkDuplicateIssue` owns the row shape, so the status and the pointer
      // can never be cleared out of step; it returns an untouched row unchanged,
      // which is what keeps `mapIssueRows` from re-rendering the whole list.
      const clear = (row: Issue) =>
        row.id === issueId ? unmarkDuplicateIssue(row) : row;
      if (prev) qc.setQueryData<Issue>(key, clear(prev));
      qc.setQueryData<IssueListCache>(listKey, (old) =>
        mapIssueRows(old, (rows) => rows.map(clear)),
      );
      qc.setQueriesData<IssueListCache>({ queryKey: myAllKey }, (old) =>
        mapIssueRows(old, (rows) => rows.map(clear)),
      );
      return { prev, key, listPrev, myPrev, listKey };
    },
    onError: (_error, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prev !== undefined) qc.setQueryData(ctx.key, ctx.prev);
      if (ctx.listPrev !== undefined) qc.setQueryData(ctx.listKey, ctx.listPrev);
      for (const [k, data] of ctx.myPrev ?? []) qc.setQueryData(k, data);
    },
    // No success alert, unlike the mark. The optimistic patch above already
    // removed the banner, and the row reads `todo` — so the change is visibly
    // done the moment it is asked for, and an alert on top would be a modal
    // the reader has to dismiss to say what they can already see. The MARK has
    // no such feedback to offer (nothing truthful to patch), which is why it
    // is the one that reports.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: issueKeys.duplicatesAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
      qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
    },
  });
}

/**
 * Blocked-by relation writes (v0.13).
 *
 * Both directions are the SAME server write — `PUT /api/issues/:id` with
 * `blocked_by` / `remove_blocked_by` — because the edge is stored on the issue
 * that WAITS (`server/internal/handler/issue_blocker.go`). The two hooks below
 * differ only in WHICH issue they put to:
 *
 *  - `useUpdateIssueBlockers` edits this issue's prerequisites → writes on it.
 *  - `useUpdateIssueBlocking` edits who waits for this issue → writes on the
 *    DEPENDENT, with `blocked_by: [thisIssue]`. Writing it here instead would
 *    create the opposite relation, or be refused as a self-block.
 *
 * No optimistic patch. Unlike a status flip, the new edge is not derivable from
 * what the reader already has: the row it adds carries the OTHER issue's
 * identifier, title and status, which this client only learns from the server's
 * answer. A guessed row would show a blank title for a beat. The detail's
 * refetch is awaited so the picker closes on a saved edge; the workspace-wide
 * list sweep is fired and forgotten, because awaiting it held the picker open
 * for seconds on a busy workspace (web's MUL-10169 fix, mirrored here).
 */
function useBlockerWrite(
  issueId: string,
  build: (vars: { targetId: string; remove?: boolean }) => {
    issueId: string;
    blocked_by?: string[];
    remove_blocked_by?: string[];
  },
) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    meta: { [WRITE_FAILURE_TITLE_KEY]: "blockers.writeFailed" },
    mutationFn: (vars: { targetId: string; remove?: boolean }) => {
      const write = build(vars);
      return api.updateIssue(write.issueId, {
        ...(write.blocked_by ? { blocked_by: write.blocked_by } : {}),
        ...(write.remove_blocked_by ? { remove_blocked_by: write.remove_blocked_by } : {}),
      });
    },
    onSettled: () => {
      // The edited issue's detail is what the Relations section reads, and both
      // directions can move it (the dependent's write changes `blocking` here).
      // `blocked_count` also lands on list rows, hence the list sweep.
      void qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
      void qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
      void qc.invalidateQueries({ queryKey: issueKeys.myAll(wsId) });
    },
  });
}

/** Add or remove one of this issue's prerequisites. */
export function useUpdateIssueBlockers(issueId: string) {
  return useBlockerWrite(issueId, ({ targetId, remove }) =>
    remove
      ? removeBlockerWrite(issueId, targetId)
      : addBlockerWrite(issueId, targetId),
  );
}

/** Add or remove an issue that waits for this one. Writes on the DEPENDENT. */
export function useUpdateIssueBlocking(issueId: string) {
  return useBlockerWrite(issueId, ({ targetId, remove }) =>
    remove
      ? removeBlockingWrite(issueId, targetId)
      : addBlockingWrite(issueId, targetId),
  );
}

/** What a source-context create needs from the caller. */
export type CreateCommentSubIssueVars =
  | {
      mode: "manual";
      commentId: string;
      captureToken: string;
      /** The issue the comment lives on. The created child is parented to it
       *  server-side, so this is what has to be invalidated for the new
       *  sub-issue to appear — the caller holds it, the mutation cannot derive
       *  it from the comment id. */
      sourceIssueId: string;
      issue: CommentSubIssueManualIssue;
    }
  | {
      mode: "agent";
      commentId: string;
      captureToken: string;
      sourceIssueId: string;
      quickCreate: CommentSubIssueQuickCreate;
    };

/**
 * Open a task from a comment (MYS-2137) — the write behind the comment action
 * sheet's "create sub-issue from this comment".
 *
 * ## Why the conflict line is pinned to a CODE
 *
 * This route answers 409 for two unrelated reasons: the preview the member
 * confirmed has gone stale (`source_context_changed`), and a request that
 * carried no `capture_token` at all. Only the first is something refreshing
 * fixes, so the substitution is opted into the narrow rule
 * (`WRITE_FAILURE_CONFLICT_CODE_KEY`), exactly as `useUpdateIssue` does for the
 * 409s on `PUT /api/issues/:id`. Without the pin, a request with no token would
 * be told to "refresh and try again" forever.
 *
 * ## Why there is no optimistic patch
 *
 * Nothing truthful can be put in the cache before the response lands. In
 * `manual` mode the server owns the new issue's id, identifier and number —
 * inventing them would put a row on the parent's sub-issue list that no route
 * can open. In `agent` mode no issue exists yet at all: the caller gets a
 * `task_id` and the issue arrives later as an inbox notification, which is the
 * same contract `quickCreateIssue` has.
 *
 * ## What settles
 *
 * The parent's children list (the new sub-issue), the parent's detail (its
 * child counter) and the source issue's timeline (the activity row the server
 * writes for the capture). The preview query is NOT invalidated on success: its
 * token is spent, and the surface that opened it is leaving.
 *
 * Failure reporting rides the shared channel: the mutation carries a title, and
 * the conflict key only fires for the stale-token code. `agent` mode has no
 * optimistic feedback either, so its success is reported by the calling surface
 * (which is also where the "queued" wording lives — mobile has no toast infra).
 */
export function useCreateCommentSubIssue() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "sourceContext.createFailed",
      [WRITE_FAILURE_CONFLICT_KEY]: SOURCE_CONTEXT_CHANGED_KEY,
      [WRITE_FAILURE_CONFLICT_CODE_KEY]: SOURCE_CONTEXT_CHANGED_CODE,
    },
    mutationFn: (vars: CreateCommentSubIssueVars) =>
      vars.mode === "manual"
        ? api.createCommentSubIssue(vars.commentId, {
            mode: "manual",
            capture_token: vars.captureToken,
            issue: vars.issue,
          })
        : api.createCommentSubIssue(vars.commentId, {
            mode: "agent",
            capture_token: vars.captureToken,
            quick_create: vars.quickCreate,
          }),
    onSettled: (_data, _error, vars) => {
      qc.invalidateQueries({ queryKey: issueKeys.children(wsId, vars.sourceIssueId) });
      qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, vars.sourceIssueId) });
      qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, vars.sourceIssueId) });
      qc.invalidateQueries({ queryKey: issueKeys.childProgress(wsId) });
      qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
    },
  });
}

// ── Issue environments (MYS-2980) ───────────────────────────────────────────

/** What a control asks for. Mirrors web's `IssueEnvironmentControl`
 *  (packages/core/issues/environments.ts:30) — a discriminated union rather
 *  than an optional bag so "start" cannot be sent without the run it starts
 *  from. */
export type IssueEnvironmentControl =
  | { action: "stop" | "restart"; environmentId: string }
  | { action: "start"; body: StartIssueEnvironmentRequest };

/**
 * Stop, restart or start an environment.
 *
 * No optimistic patch: these are COMMANDS to a machine that answers later, so
 * the row's real state does not change when the request returns — it changes
 * when the machine acts. The `onSettled` invalidation is what shows the
 * command as pending (the server records it before returning), and matches
 * web's `useControlIssueEnvironment` exactly.
 *
 * The caller surfaces a failure with the action's own wording; that mapping
 * lives in the section component because it needs the localized string.
 */
export function useControlIssueEnvironment(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (control: IssueEnvironmentControl): Promise<IssueEnvironmentCommand> => {
      switch (control.action) {
        case "stop":
          return api.stopIssueEnvironment(issueId, control.environmentId);
        case "restart":
          return api.restartIssueEnvironment(issueId, control.environmentId);
        case "start":
          return api.startIssueEnvironment(issueId, control.body);
      }
    },
    onSettled: () => {
      // This issue's cache. The workspace-wide prefix would refetch every open
      // issue's environments for a write that touched one, and the WS event the
      // server publishes on the answer already reaches any other viewer.
      qc.invalidateQueries({ queryKey: issueKeys.environments(wsId, issueId) });
    },
  });
}
