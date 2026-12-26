import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type {
  Comment,
  InboxItem,
  InboxWorkspaceUnread,
  TimelineEntry,
} from "@multica/core/types";
import { inboxKeys } from "@/data/queries/inbox";
import { isInboxReadFresh } from "@/data/queries/inbox-freshness";
import { issueKeys } from "@/data/queries/issue-keys";
import {
  onInboxQuestionClosed,
  onInboxQuestionReopened,
  refreshInboxFromPrimary,
} from "@/data/realtime/inbox-ws-updaters";
import { commentToTimelineEntry } from "@/data/realtime/issue-ws-updaters";
import {
  questionDraftKey,
  useQuestionDraftStore,
} from "@/data/stores/question-draft-store";
import {
  applyQuestionAnswerSuccess,
  applyQuestionDismissSuccess,
  applyQuestionMutationError,
  handleCommentUpdatedQuestionSync,
} from "./question-comments";

vi.mock("@/data/api", () => ({ api: {} }));
vi.mock("@/data/workspace-store", () => ({
  useWorkspaceStore: (
    selector: (s: { currentWorkspaceId: string | null }) => unknown,
  ) => selector({ currentWorkspaceId: "ws-1" }),
}));

function makeInboxQuestionItem(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "inb-1",
    workspace_id: "ws-1",
    recipient_type: "member",
    recipient_id: "m-1",
    actor_type: "agent",
    actor_id: "a-1",
    type: "agent_question",
    severity: "action_required",
    issue_id: "iss-1",
    title: "Needs decision",
    body: "Choose rollout",
    issue_status: "in_progress",
    issue_priority: "high",
    read: false,
    archived: false,
    created_at: "2026-12-27T00:00:00Z",
    details: { comment_id: "q-1" },
    ...overrides,
  };
}

function makeComment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: "q-1",
    issue_id: "iss-1",
    author_type: "agent",
    author_id: "a-1",
    content: "Question fallback",
    type: "comment",
    parent_id: null,
    reactions: [],
    attachments: [],
    created_at: "2026-12-27T00:00:00Z",
    updated_at: "2026-12-27T00:01:00Z",
    resolved_at: null,
    resolved_by_type: null,
    resolved_by_id: null,
    question: {
      questions: [
        {
          id: "step-1",
          type: "single",
          title: "Pick",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" },
          ],
          allow_other: true,
        },
      ],
    },
    ...overrides,
  };
}

let qc: QueryClient;

beforeEach(() => {
  qc = new QueryClient();
  useQuestionDraftStore.getState().reset();
});

describe("inbox question sync, stale-refetch guard, and realtime reopen", () => {
  it("archives agent_question inbox item on answer, updates unread summary, and guards stale refetches", async () => {
    const listKey = inboxKeys.list("ws-1");
    const summaryKey = inboxKeys.unreadSummary();
    const item = makeInboxQuestionItem();
    qc.setQueryData<InboxItem[]>(listKey, [item]);
    qc.setQueryData<InboxWorkspaceUnread[]>(summaryKey, [
      { workspace_id: "ws-1", count: 2 },
    ]);

    const changed = onInboxQuestionClosed(qc, "ws-1", "iss-1", "q-1", "answered");
    expect(changed).toBe(true);
    expect(isInboxReadFresh(qc, "ws-1")).toBe(true);
    expect(qc.getQueryData<InboxItem[]>(listKey)?.[0]?.archived).toBe(true);
    expect(qc.getQueryData<InboxWorkspaceUnread[]>(summaryKey)).toEqual([
      { workspace_id: "ws-1", count: 1 },
    ]);

    // Stale read-replica fetch returning the old unarchived agent_question is rewritten by the guard.
    await qc.fetchQuery({
      queryKey: listKey,
      queryFn: async () => [makeInboxQuestionItem()],
    });
    expect(qc.getQueryData<InboxItem[]>(listKey)?.[0]?.archived).toBe(true);
  });

  it("converts dismissed question to question_follow_up with dismissedByMe read protection", () => {
    const listKey = inboxKeys.list("ws-1");
    const summaryKey = inboxKeys.unreadSummary();
    qc.setQueryData<InboxItem[]>(listKey, [makeInboxQuestionItem()]);
    qc.setQueryData<InboxWorkspaceUnread[]>(summaryKey, [
      { workspace_id: "ws-1", count: 1 },
    ]);

    expect(
      onInboxQuestionClosed(qc, "ws-1", "iss-1", "q-1", "dismissedByMe"),
    ).toBe(true);
    const afterMine = qc.getQueryData<InboxItem[]>(listKey)?.[0];
    expect(afterMine?.type).toBe("question_follow_up");
    expect(afterMine?.read).toBe(true);
    expect(afterMine?.archived).toBe(false);
    expect(qc.getQueryData<InboxWorkspaceUnread[]>(summaryKey)).toEqual([]);

    // A later WS broadcast (`dismissed`) must not overwrite our local `dismissedByMe` read state.
    expect(
      onInboxQuestionClosed(qc, "ws-1", "iss-1", "q-1", "dismissed"),
    ).toBe(false);
  });

  it("releases the closed-question guard on reopen so a restored reminder after answer deletion is kept", async () => {
    const listKey = inboxKeys.list("ws-1");
    qc.setQueryData<InboxItem[]>(listKey, [makeInboxQuestionItem()]);
    onInboxQuestionClosed(qc, "ws-1", "iss-1", "q-1", "answered");
    expect(qc.getQueryData<InboxItem[]>(listKey)?.[0]?.archived).toBe(true);

    onInboxQuestionReopened(qc, "ws-1", "iss-1", "q-1");
    expect(isInboxReadFresh(qc, "ws-1")).toBe(true);

    // Primary read returns the unarchived reminder again — guard must allow it through.
    await qc.fetchQuery({
      queryKey: listKey,
      queryFn: async () => [makeInboxQuestionItem()],
    });
    expect(qc.getQueryData<InboxItem[]>(listKey)?.[0]?.archived).toBe(false);
  });

  it("clears draft and syncs inbox on comment:updated close, and reopens guard on comment:updated reopen", async () => {
    const listKey = inboxKeys.list("ws-1");
    qc.setQueryData<InboxItem[]>(listKey, [makeInboxQuestionItem()]);
    const draftKey = questionDraftKey("iss-1", "q-1", "ws-1");
    useQuestionDraftStore.getState().setCard(draftKey, {
      step: 0,
      drafts: { "step-1": { selected: ["a"], other: "" } },
    });

    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    handleCommentUpdatedQuestionSync(
      qc,
      "ws-1",
      makeComment({
        question_answered_at: "2026-12-27T00:05:00Z",
        question_answer_comment_id: "a-1",
      }),
    );

    await vi.waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalled();
    });

    expect(useQuestionDraftStore.getState().cards[draftKey]).toBeUndefined();
    expect(qc.getQueryData<InboxItem[]>(listKey)?.[0]?.archived).toBe(true);

    // Reopen via comment:updated (e.g. answer comment deleted)
    handleCommentUpdatedQuestionSync(
      qc,
      "ws-1",
      makeComment({
        question_answered_at: null,
        question_answer_comment_id: null,
        question_dismissed: false,
      }),
    );
    expect(isInboxReadFresh(qc, "ws-1")).toBe(true);
  });

  it("preserves all structured question fields through commentToTimelineEntry including explicit reopen nulls", () => {
    const answered = makeComment({
      revision: 4,
      question_answered_at: "2026-12-27T00:05:00Z",
      question_answer_comment_id: "a-1",
      question_dismissed: false,
    });
    const entry: TimelineEntry = commentToTimelineEntry(answered);
    expect(entry.revision).toBe(4);
    expect(entry.question?.questions).toHaveLength(1);
    expect(entry.question_answered_at).toBe("2026-12-27T00:05:00Z");
    expect(entry.question_answer_comment_id).toBe("a-1");
    expect(entry.question_dismissed).toBe(false);

    const reopened = makeComment({
      question_answered_at: null,
      question_answer_comment_id: null,
      question_dismissed: false,
    });
    const reopenedEntry = commentToTimelineEntry(reopened);
    expect(reopenedEntry.question_answered_at).toBeNull();
    expect(reopenedEntry.question_answer_comment_id).toBeNull();
  });

  it("refreshInboxFromPrimary marks fresh window and invalidates inbox list, archived, and unread summary", async () => {
    const cancelSpy = vi.spyOn(qc, "cancelQueries");
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    await refreshInboxFromPrimary(qc, "ws-1");

    expect(isInboxReadFresh(qc, "ws-1")).toBe(true);
    expect(cancelSpy).toHaveBeenCalledWith({ queryKey: inboxKeys.list("ws-1") });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: inboxKeys.list("ws-1"),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: inboxKeys.archived("ws-1"),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: inboxKeys.unreadSummary(),
    });
    // Timeline key untouched by inbox refresh
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: issueKeys.timeline("ws-1", "iss-1"),
    });
  });

  it("applyQuestionAnswerSuccess patches question, appends deduped answer, clears draft, and archives inbox item", () => {
    const timelineKey = issueKeys.timeline("ws-1", "iss-1");
    const inboxKey = inboxKeys.list("ws-1");
    const draftKey = questionDraftKey("iss-1", "q-1", "ws-1");

    qc.setQueryData<TimelineEntry[]>(timelineKey, [
      commentToTimelineEntry(makeComment()),
    ]);
    qc.setQueryData<InboxItem[]>(inboxKey, [makeInboxQuestionItem()]);
    useQuestionDraftStore.getState().setCard(draftKey, {
      step: 0,
      drafts: { "step-1": { selected: ["a"], other: "" } },
    });

    const answeredQ = makeComment({
      question_answered_at: "2026-12-27T00:05:00Z",
      question_answer_comment_id: "a-1",
    });
    const answerComment = makeComment({
      id: "a-1",
      author_type: "member",
      author_id: "m-1",
      parent_id: "q-1",
      created_at: "2026-12-27T00:05:00Z",
      question: undefined,
      question_answer: {
        question_comment_id: "q-1",
        answers: [{ question_id: "step-1", option_ids: ["a"] }],
      },
    });

    applyQuestionAnswerSuccess(qc, "ws-1", "iss-1", "q-1", {
      question: answeredQ,
      answer: answerComment,
    });

    const entries = qc.getQueryData<TimelineEntry[]>(timelineKey) ?? [];
    expect(entries).toHaveLength(2);
    expect(entries[0]?.question_answered_at).toBe("2026-12-27T00:05:00Z");
    expect(entries[1]?.id).toBe("a-1");
    expect(entries[1]?.question_answer?.question_comment_id).toBe("q-1");
    expect(useQuestionDraftStore.getState().cards[draftKey]).toBeUndefined();
    expect(qc.getQueryData<InboxItem[]>(inboxKey)?.[0]?.archived).toBe(true);
  });

  it("applyQuestionDismissSuccess marks question_dismissed in place and converts inbox with dismissedByMe", () => {
    const timelineKey = issueKeys.timeline("ws-1", "iss-1");
    const inboxKey = inboxKeys.list("ws-1");
    const draftKey = questionDraftKey("iss-1", "q-1", "ws-1");

    qc.setQueryData<TimelineEntry[]>(timelineKey, [
      commentToTimelineEntry(makeComment()),
    ]);
    qc.setQueryData<InboxItem[]>(inboxKey, [makeInboxQuestionItem()]);
    useQuestionDraftStore.getState().setCard(draftKey, {
      step: 0,
      drafts: { "step-1": { selected: ["a"], other: "" } },
    });

    applyQuestionDismissSuccess(
      qc,
      "ws-1",
      "iss-1",
      "q-1",
      makeComment({
        question_answered_at: "2026-12-27T00:05:00Z",
        question_dismissed: true,
      }),
    );

    const entries = qc.getQueryData<TimelineEntry[]>(timelineKey) ?? [];
    expect(entries).toHaveLength(1);
    expect(entries[0]?.question_dismissed).toBe(true);
    expect(useQuestionDraftStore.getState().cards[draftKey]).toBeUndefined();
    expect(qc.getQueryData<InboxItem[]>(inboxKey)?.[0]).toMatchObject({
      type: "question_follow_up",
      read: true,
      archived: false,
    });
  });

  it("applyQuestionMutationError writes back 409 conflict & clears draft, while 403/503/409-unavailable preserve draft", () => {
    const timelineKey = issueKeys.timeline("ws-1", "iss-1");
    const inboxKey = inboxKeys.list("ws-1");
    const draftKey = questionDraftKey("iss-1", "q-1", "ws-1");

    qc.setQueryData<TimelineEntry[]>(timelineKey, [
      commentToTimelineEntry(makeComment()),
    ]);
    qc.setQueryData<InboxItem[]>(inboxKey, [makeInboxQuestionItem()]);
    const savedDraft = {
      step: 0,
      drafts: { "step-1": { selected: ["a"], other: "" } },
      note: "Keep me on retry",
    };
    useQuestionDraftStore.getState().setCard(draftKey, savedDraft);

    // 403 / 503 / 409 without question -> MUST preserve draft!
    for (const err of [
      { status: 403 },
      { status: 503 },
      { status: 409, body: { error: "agent cannot continue" } },
    ]) {
      applyQuestionMutationError(qc, "ws-1", "iss-1", "q-1", err);
      expect(useQuestionDraftStore.getState().cards[draftKey]).toEqual(
        savedDraft,
      );
    }

    // 409 with closed question -> write back question, clear draft, settle inbox!
    applyQuestionMutationError(qc, "ws-1", "iss-1", "q-1", {
      status: 409,
      body: {
        question: makeComment({
          question_answered_at: "2026-12-27T00:08:00Z",
          question_dismissed: true,
        }),
      },
    });
    expect(useQuestionDraftStore.getState().cards[draftKey]).toBeUndefined();
    expect(
      qc.getQueryData<TimelineEntry[]>(timelineKey)?.[0]?.question_dismissed,
    ).toBe(true);
    expect(qc.getQueryData<InboxItem[]>(inboxKey)?.[0]?.type).toBe(
      "question_follow_up",
    );
  });
});
