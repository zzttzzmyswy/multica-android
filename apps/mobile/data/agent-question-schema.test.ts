import { describe, expect, it } from "vitest";
import { TimelineEntriesSchema } from "@multica/core/api/schemas";
import {
  AgentQuestionAnswerSchema,
  AgentQuestionSchema,
  AnswerCommentQuestionResponseSchema,
  CommentSchema,
} from "./schemas";
import { parseTimelineEntriesFast } from "@/lib/fast-timeline-parse";

const validQuestion = {
  text: "Please pick the rollout plan.",
  questions: [
    {
      id: "q1",
      type: "single",
      title: "Rollout channel",
      description: "Where should we publish first?",
      options: [
        { id: "canary", label: "Canary", recommended: true },
        { id: "stable", label: "Stable", description: "Direct to all users" },
      ],
      allow_other: true,
    },
    {
      id: "q2",
      type: "multiple",
      title: "Checks to run",
      options: [
        { id: "lint", label: "Lint" },
        { id: "e2e", label: "E2E" },
      ],
      allow_other: false,
    },
  ],
};

const baseTimelineComment = {
  type: "comment",
  id: "c-q1",
  actor_type: "agent",
  actor_id: "agent-1",
  created_at: "2026-12-27T00:00:00Z",
  content: "Fallback markdown",
  parent_id: null,
  updated_at: "2026-12-27T00:00:00Z",
};

describe("AgentQuestion Zod schemas (lenient drift defense)", () => {
  it("parses valid question and answer payloads cleanly", () => {
    expect(AgentQuestionSchema.parse(validQuestion)).toEqual(validQuestion);

    const validAnswer = {
      question_comment_id: "c-q1",
      answers: [{ question_id: "q1", option_ids: ["canary"], other: "extra" }],
      annotations: [{ quote: "line 1", note: "Keep this" }],
      note: "Ship after QA",
    };
    expect(AgentQuestionAnswerSchema.parse(validAnswer)).toEqual(validAnswer);
  });

  it("degrades malformed question payloads to undefined without blanking the comment or timeline", () => {
    const raw = [
      { ...baseTimelineComment, id: "c-bad-1", question: { questions: [] } },
      { ...baseTimelineComment, id: "c-bad-2", question: "not-an-object" },
      {
        ...baseTimelineComment,
        id: "c-bad-3",
        question: { questions: [{ id: "", title: "No options", options: [] }] },
      },
      {
        ...baseTimelineComment,
        id: "c-coerce",
        question: {
          questions: [
            {
              id: "q1",
              type: "future-kind",
              title: "Choose",
              options: [{ id: "o1", label: "One", recommended: "yes" }],
              allow_other: "invalid",
            },
          ],
        },
      },
    ];

    const parsed = TimelineEntriesSchema.parse(raw);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]?.question).toBeUndefined();
    expect(parsed[1]?.question).toBeUndefined();
    expect(parsed[2]?.question).toBeUndefined();
    expect(parsed[3]?.question).toEqual({
      questions: [
        {
          id: "q1",
          type: "single",
          title: "Choose",
          options: [{ id: "o1", label: "One", recommended: undefined }],
          allow_other: true,
        },
      ],
    });
  });

  it("drops only malformed annotations or note without discarding answers", () => {
    const answers = [{ question_id: "q1", option_ids: ["canary"] }];
    const parsed = TimelineEntriesSchema.parse([
      {
        ...baseTimelineComment,
        id: "c-a1",
        question_answer: {
          question_comment_id: "c-q1",
          answers,
          annotations: "bad",
          note: 42,
        },
      },
      {
        ...baseTimelineComment,
        id: "c-a2",
        question_answer: {
          question_comment_id: "c-q1",
          answers: [{ question_id: "q1", option_ids: "not-array" }],
          note: "Valid note",
        },
      },
    ]);

    expect(parsed[0]?.question_answer).toEqual({
      question_comment_id: "c-q1",
      answers,
      annotations: undefined,
      note: undefined,
    });
    expect(parsed[1]?.question_answer).toEqual({
      question_comment_id: "c-q1",
      answers: [{ question_id: "q1", option_ids: [] }],
      note: "Valid note",
    });
  });

  it("parses CommentSchema and AnswerCommentQuestionResponseSchema with lenient defaults", () => {
    const comment = CommentSchema.parse({
      id: "c-q1",
      question: validQuestion,
      question_answered_at: "2026-12-27T01:00:00Z",
      question_answer_comment_id: "c-a1",
      question_dismissed: false,
    });
    expect(comment.question).toEqual(validQuestion);
    expect(comment.question_answered_at).toBe("2026-12-27T01:00:00Z");

    const withFalseStarted = AnswerCommentQuestionResponseSchema.parse({
      question: { id: "c-q1", question_answered_at: "2026-12-27T01:00:00Z" },
      answer: {
        id: "c-a1",
        question_answer: { question_comment_id: "c-q1", answers: [] },
      },
      agent_started: false,
    });
    expect(withFalseStarted.agent_started).toBe(false);
    expect(withFalseStarted.question.id).toBe("c-q1");
    expect(withFalseStarted.answer.id).toBe("c-a1");

    const omittedStarted = AnswerCommentQuestionResponseSchema.parse({
      question: { id: "c-q1" },
      answer: { id: "c-a1" },
    });
    expect(omittedStarted.agent_started).toBe(true);
  });

  it("keeps parseTimelineEntriesFast in exact parity with TimelineEntriesSchema", () => {
    const clean = [
      {
        ...baseTimelineComment,
        question: validQuestion,
        question_answered_at: null,
        question_answer_comment_id: null,
        question_dismissed: false,
      },
      {
        ...baseTimelineComment,
        id: "c-a1",
        question_answer: {
          question_comment_id: "c-q1",
          answers: [{ question_id: "q1", option_ids: ["canary"] }],
          annotations: [{ quote: "quoted", note: "note" }],
          note: "extra",
        },
      },
    ];
    const fast = parseTimelineEntriesFast(clean);
    const zod = TimelineEntriesSchema.safeParse(clean);
    expect(zod.success).toBe(true);
    expect(fast).toBe(clean); // zero-clone fast path
    expect(fast).toEqual(zod.success ? zod.data : null);

    // Scalar drift handled in fast path with .catch(undefined) parity
    const scalarDrift = [
      {
        ...baseTimelineComment,
        question_answered_at: 123,
        question_answer_comment_id: true,
        question_dismissed: "yes",
      },
    ];
    const fastDrift = parseTimelineEntriesFast(scalarDrift);
    const zodDrift = TimelineEntriesSchema.safeParse(scalarDrift);
    expect(zodDrift.success).toBe(true);
    expect(fastDrift).toEqual(zodDrift.success ? zodDrift.data : null);

    // Nested coercion delegates to Zod fallback (returns null)
    const nestedDrift = [
      {
        ...baseTimelineComment,
        question: {
          questions: [
            {
              id: "q1",
              type: "unknown",
              title: "Pick",
              options: [{ id: "o1", label: "A" }],
              allow_other: true,
            },
          ],
        },
      },
    ];
    expect(parseTimelineEntriesFast(nestedDrift)).toBeNull();
  });
});
