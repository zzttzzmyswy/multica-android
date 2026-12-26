/**
 * TanStack Query mutations and realtime sync helpers for Agent Question Cards
 * (MUL-7067, MUL-11760, MUL-12056).
 *
 * Mirrors `packages/core/issues/mutations.ts:1441-1565`:
 *   - Shared `QUESTION_REQUEST_KEY` (`["comment-question"]`) ensures answer and
 *     dismiss requests for the same `commentId` are mutually exclusive and
 *     observable across component unmounts via `useMutationState`.
 *   - `WRITE_FAILURE_HANDLED_KEY` opts out of the generic global mutation alert
 *     because the card surfaces specific 409 / 403 / 503 messages and controls
 *     draft preservation.
 */
import {
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  AgentQuestionAnnotation,
  AgentQuestionAnswerItem,
  Comment,
  TimelineEntry,
} from "@multica/core/types";
import { api } from "@/data/api";
import { issueKeys } from "@/data/queries/issue-keys";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  questionDraftKey,
  useQuestionDraftStore,
} from "@/data/stores/question-draft-store";
import {
  commentToTimelineEntry,
} from "@/data/realtime/issue-ws-updaters";
import {
  onInboxQuestionClosed,
  onInboxQuestionReopened,
  refreshInboxFromPrimary,
  type QuestionClosure,
} from "@/data/realtime/inbox-ws-updaters";
import { parseClosedQuestionConflict } from "@/lib/agent-question";
import { WRITE_FAILURE_HANDLED_KEY } from "@/lib/write-failure";

/** Prefix of the mutation keys that close a question card: answer and dismiss. */
export const QUESTION_REQUEST_KEY = ["comment-question"] as const;

export interface AnswerCommentQuestionVariables {
  commentId: string;
  answers: AgentQuestionAnswerItem[];
  note?: string;
  annotations?: AgentQuestionAnnotation[];
}

function pendingQuestionRequests(commentId: string) {
  return {
    mutationKey: QUESTION_REQUEST_KEY,
    status: "pending" as const,
    predicate: ({ state }: { state: { variables: unknown } }) => {
      const variables = state.variables as
        | string
        | { commentId?: string }
        | undefined;
      return (
        (typeof variables === "string" ? variables : variables?.commentId) ===
        commentId
      );
    },
  };
}

/**
 * Whether this client currently has an answer or dismiss request in flight for
 * `commentId`. While pending, WS `comment:updated` events must not prematurely
 * wipe the draft because the server can withdraw an answer whose agent failed
 * to start (503).
 */
export function hasPendingQuestionRequest(
  qc: QueryClient,
  commentId: string,
): boolean {
  return qc.isMutating(pendingQuestionRequests(commentId)) > 0;
}

/**
 * The answer or dismissal in flight for a question comment, or null. Reads
 * from the mutation cache so a FlashList cell that recycles and remounts still
 * reflects the in-flight request.
 */
export function usePendingQuestionRequest(
  commentId: string,
): "answer" | "dismiss" | null {
  const pending = useMutationState({
    filters: pendingQuestionRequests(commentId),
    select: (mutation) =>
      mutation.options.mutationKey?.[QUESTION_REQUEST_KEY.length] as
        | "answer"
        | "dismiss",
  });
  return pending[0] ?? null;
}

function sortTimelineAsc(entries: TimelineEntry[]): TimelineEntry[] {
  const next = [...entries];
  next.sort((a, b) => {
    if (a.created_at !== b.created_at) {
      return a.created_at < b.created_at ? -1 : 1;
    }
    return a.id < b.id ? -1 : 1;
  });
  return next;
}

function patchQuestionEntryInTimeline(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
  question: Comment,
  answer?: Comment,
): void {
  const key = issueKeys.timeline(wsId, issueId);
  const questionEntry = commentToTimelineEntry(question);
  const answerEntry = answer ? commentToTimelineEntry(answer) : null;
  qc.setQueryData<TimelineEntry[]>(key, (old) => {
    if (!old) return old;
    const updated = old.map((entry) =>
      entry.type === "comment" && entry.id === questionEntry.id
        ? questionEntry
        : entry,
    );
    if (!answerEntry) return updated;
    if (
      updated.some(
        (entry) => entry.type === "comment" && entry.id === answerEntry.id,
      )
    ) {
      return updated;
    }
    return sortTimelineAsc([...updated, answerEntry]);
  });
}

function settleQuestionInbox(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
  commentId: string,
  outcome: QuestionClosure,
): void {
  if (!wsId) return;
  onInboxQuestionClosed(qc, wsId, issueId, commentId, outcome);
  void refreshInboxFromPrimary(qc, wsId);
}

/**
 * Apply the server's `comment:updated` payload for question lifecycle sync
 * (clear stale draft, update inbox guard + primary refresh, or clear the guard
 * when a deleted answer reopens the question).
 */
export function handleCommentUpdatedQuestionSync(
  qc: QueryClient,
  wsId: string,
  comment: Comment,
): void {
  if (!wsId || !comment?.issue_id || !comment?.id) return;
  const questionClosed = Boolean(
    comment.question_answered_at || comment.question_dismissed,
  );
  if (questionClosed && !hasPendingQuestionRequest(qc, comment.id)) {
    useQuestionDraftStore
      .getState()
      .clearCard(questionDraftKey(comment.issue_id, comment.id, wsId));
    const outcome: QuestionClosure = comment.question_dismissed
      ? "dismissed"
      : "answered";
    if (onInboxQuestionClosed(qc, wsId, comment.issue_id, comment.id, outcome)) {
      void refreshInboxFromPrimary(qc, wsId);
    }
  } else if (comment.question && !questionClosed) {
    onInboxQuestionReopened(qc, wsId, comment.issue_id, comment.id);
  }
}

export function applyQuestionAnswerSuccess(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
  commentId: string,
  result: { question: Comment; answer: Comment },
): void {
  settleQuestionInbox(qc, wsId, issueId, commentId, "answered");
  useQuestionDraftStore
    .getState()
    .clearCard(questionDraftKey(issueId, commentId, wsId));
  if (!result.question.id || !result.answer.id) {
    qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
  } else {
    patchQuestionEntryInTimeline(
      qc,
      wsId,
      issueId,
      result.question,
      result.answer,
    );
  }
  qc.invalidateQueries({ queryKey: issueKeys.activeTasks(wsId, issueId) });
  qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
  qc.invalidateQueries({ queryKey: issueKeys.subscribers(wsId, issueId) });
}

export function applyQuestionDismissSuccess(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
  commentId: string,
  question: Comment,
): void {
  settleQuestionInbox(qc, wsId, issueId, commentId, "dismissedByMe");
  useQuestionDraftStore
    .getState()
    .clearCard(questionDraftKey(issueId, commentId, wsId));
  if (!question.id) {
    qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
    return;
  }
  patchQuestionEntryInTimeline(qc, wsId, issueId, question);
}

export function applyQuestionMutationError(
  qc: QueryClient,
  wsId: string | null,
  issueId: string,
  commentId: string,
  err: unknown,
): void {
  const conflict = parseClosedQuestionConflict(err);
  if (conflict) {
    if (conflict.question) {
      patchQuestionEntryInTimeline(qc, wsId, issueId, conflict.question);
    }
    useQuestionDraftStore
      .getState()
      .clearCard(questionDraftKey(issueId, commentId, wsId));
    settleQuestionInbox(qc, wsId, issueId, commentId, conflict.outcome);
  }
  qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, issueId) });
}

/**
 * Answer an agent question card (MUL-7067).
 *
 * On success:
 *   - Patches the question comment in place and appends the returned answer
 *     comment into the issue timeline cache (deduped against WS broadcasts).
 *   - Settles the inbox (`answered`) + refreshes from primary.
 *   - Refreshes issue task queries so the newly started agent run surfaces.
 *   - Clears the card's unsent draft.
 *
 * On error:
 *   - 409 with `body.question` (someone else answered/dismissed first):
 *     writes the server's latest question snapshot back into the cache, clears
 *     the draft, and settles the inbox.
 *   - 409 without `question`, 403, 503, or network failure: preserves the draft
 *     so the user can retry without losing their work.
 */
export function useAnswerCommentQuestion(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: [...QUESTION_REQUEST_KEY, "answer"],
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: ({
      commentId,
      answers,
      note,
      annotations,
    }: AnswerCommentQuestionVariables) =>
      api.answerCommentQuestion(commentId, answers, note, annotations),
    onSuccess: (result, { commentId }) => {
      applyQuestionAnswerSuccess(qc, wsId, issueId, commentId, result);
    },
    onError: (err, { commentId }) => {
      applyQuestionMutationError(qc, wsId, issueId, commentId, err);
    },
  });
}

/**
 * Dismiss an agent question card without answering it (MUL-11760).
 *
 * Closes the card in place with `question_dismissed: true`, posts no reply,
 * starts no agent, settles the inbox with `dismissedByMe`, and clears the
 * draft. On a 409 closed conflict, applies the server snapshot and clears the
 * draft; on 403 or transient errors, preserves the draft.
 */
export function useDismissCommentQuestion(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: [...QUESTION_REQUEST_KEY, "dismiss"],
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: (commentId: string) => api.dismissCommentQuestion(commentId),
    onSuccess: (question, commentId) => {
      applyQuestionDismissSuccess(qc, wsId, issueId, commentId, question);
    },
    onError: (err, commentId) => {
      applyQuestionMutationError(qc, wsId, issueId, commentId, err);
    },
  });
}
