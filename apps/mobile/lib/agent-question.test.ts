import { describe, expect, it } from "vitest";
import type { AgentQuestionItem, TimelineEntry } from "@multica/core/types";
import {
  answerOptionLabels,
  buildQuestionAnswers,
  canSubmitQuestionCard,
  commentQuestion,
  hasQuestionAnswer,
  isClosedQuestion,
  isOpenQuestion,
  MAX_QUESTION_OTHER_CHARS,
  parseClosedQuestionConflict,
  QUESTION_OTHER_OPTION,
  resolveAnswerErrorMessage,
  resolveDismissErrorMessage,
  toggleQuestionOption,
  trimQuoteBlankLines,
  updateQuestionOtherText,
} from "./agent-question";

const qSingle: AgentQuestionItem = {
  id: "q1",
  type: "single",
  title: "Color",
  options: [
    { id: "red", label: "Red" },
    { id: "blue", label: "Blue" },
  ],
  allow_other: true,
};

const qMulti: AgentQuestionItem = {
  id: "q2",
  type: "multiple",
  title: "Platforms",
  options: [
    { id: "android", label: "Android" },
    { id: "ios", label: "iOS" },
  ],
  allow_other: true,
};

const baseEntry: TimelineEntry = {
  type: "comment",
  id: "c-1",
  actor_type: "agent",
  actor_id: "a-1",
  created_at: "2026-12-27T00:00:00Z",
  content: "fallback",
  question: { text: "Choose:", questions: [qSingle, qMulti] },
};

describe("agent-question pure domain rules", () => {
  it("classifies open, closed, answered, and tombstoned comments", () => {
    expect(commentQuestion(baseEntry)).not.toBeNull();
    expect(isOpenQuestion(baseEntry)).toBe(true);
    expect(isClosedQuestion(baseEntry)).toBe(false);

    const answered: TimelineEntry = {
      ...baseEntry,
      question_answered_at: "2026-12-27T00:05:00Z",
    };
    expect(isOpenQuestion(answered)).toBe(false);
    expect(isClosedQuestion(answered)).toBe(true);

    const dismissed: TimelineEntry = {
      ...baseEntry,
      question_dismissed: true,
    };
    expect(isOpenQuestion(dismissed)).toBe(false);
    expect(isClosedQuestion(dismissed)).toBe(true);

    const deleted: TimelineEntry = {
      ...baseEntry,
      deleted_at: "2026-12-27T00:06:00Z",
    };
    expect(commentQuestion(deleted)).toBeNull();
    expect(isOpenQuestion(deleted)).toBe(false);

    const answerEntry: TimelineEntry = {
      type: "comment",
      id: "c-ans",
      actor_type: "member",
      actor_id: "m-1",
      created_at: "2026-12-27T00:05:00Z",
      question_answer: { question_comment_id: "c-1", answers: [] },
    };
    expect(hasQuestionAnswer(answerEntry)).toBe(true);
    expect(
      hasQuestionAnswer({ ...answerEntry, deleted_at: "2026-12-27T00:06:00Z" }),
    ).toBe(false);
  });

  it("handles single-choice toggle/deselect, multiple-choice, and auto-selecting Other on input", () => {
    const s1 = toggleQuestionOption(qSingle, undefined, "red");
    expect(s1.selected).toEqual(["red"]);
    // Tapping same option again clears selection (partial submit support)
    expect(toggleQuestionOption(qSingle, s1, "red").selected).toEqual([]);

    // Typing into Other auto-selects __other__ and replaces single choice
    const sOther = updateQuestionOtherText(qSingle, s1, "Green");
    expect(sOther.selected).toEqual([QUESTION_OTHER_OPTION]);
    expect(sOther.other).toBe("Green");

    // Multi-choice keeps existing selections when typing into Other
    const m1 = toggleQuestionOption(qMulti, undefined, "android");
    const m2 = toggleQuestionOption(qMulti, m1, "ios");
    expect(m2.selected).toEqual(["android", "ios"]);
    const mOther = updateQuestionOtherText(qMulti, m2, "Web");
    expect(mOther.selected).toEqual(["android", "ios", QUESTION_OTHER_OPTION]);
    expect(mOther.other).toBe("Web");

    // Clamps to 2000 characters
    const long = updateQuestionOtherText(
      qSingle,
      undefined,
      "x".repeat(MAX_QUESTION_OTHER_CHARS + 50),
    );
    expect(long.other).toHaveLength(MAX_QUESTION_OTHER_CHARS);
  });

  it("builds partial-submission payloads (MUL-12056) and formats answer labels", () => {
    // Blank other text does not count as answered
    const drafts = {
      q1: { selected: [QUESTION_OTHER_OPTION], other: "   " },
      q2: { selected: ["ios", QUESTION_OTHER_OPTION], other: "  Desktop  " },
    };
    const built = buildQuestionAnswers([qSingle, qMulti], drafts);
    expect(built).toEqual([
      { question_id: "q2", option_ids: ["ios"], other: "Desktop" },
    ]);

    expect(canSubmitQuestionCard([], "")).toBe(false);
    expect(canSubmitQuestionCard([], "   ")).toBe(false);
    expect(canSubmitQuestionCard(built, "")).toBe(true);
    expect(canSubmitQuestionCard([], "Just a note")).toBe(true);
    expect(canSubmitQuestionCard([], "", 1)).toBe(true);

    expect(answerOptionLabels(qMulti, built[0])).toEqual(["iOS", "Desktop"]);
    expect(trimQuoteBlankLines("\n\n  hello\n\nworld \n\n")).toBe(
      "  hello\n\nworld ",
    );
  });

  it("classifies 409 (answered / dismissed / agent unavailable), 403, and 503 errors", () => {
    const t = (id: string, params?: Record<string, string | number>) =>
      params ? `${id}:${JSON.stringify(params)}` : id;

    const answered409 = {
      status: 409,
      body: {
        question: {
          id: "c-1",
          question_answered_at: "2026-12-27T01:00:00Z",
          question_answer_comment_id: "c-a1",
        },
      },
    };
    expect(parseClosedQuestionConflict(answered409)?.outcome).toBe("answered");
    expect(parseClosedQuestionConflict(answered409)?.question?.id).toBe("c-1");
    expect(resolveAnswerErrorMessage(answered409, "Bot", t)).toBe(
      "comment.question.alreadyAnswered",
    );

    const dismissed409 = {
      status: 409,
      body: {
        question: {
          id: "c-1",
          question_answered_at: "2026-12-27T01:00:00Z",
          question_dismissed: true,
        },
      },
    };
    expect(parseClosedQuestionConflict(dismissed409)?.outcome).toBe(
      "dismissed",
    );
    expect(resolveAnswerErrorMessage(dismissed409, "Bot", t)).toBe(
      "comment.question.alreadyDismissed",
    );
    expect(resolveDismissErrorMessage(dismissed409, "Bot", t)).toBe(
      "comment.question.alreadyDismissed",
    );

    const unavailable409 = {
      status: 409,
      body: { error: "agent cannot continue" },
    };
    expect(parseClosedQuestionConflict(unavailable409)).toBeNull();
    expect(resolveAnswerErrorMessage(unavailable409, "Bot", t)).toContain(
      "comment.question.agentUnavailable",
    );

    expect(resolveAnswerErrorMessage({ status: 403 }, "Bot", t)).toContain(
      "comment.question.notAllowed",
    );
    expect(resolveDismissErrorMessage({ status: 403 }, "Bot", t)).toContain(
      "comment.question.dismissNotAllowed",
    );
    expect(resolveAnswerErrorMessage({ status: 503 }, "Bot", t)).toContain(
      "comment.question.startFailedWithdrawn",
    );
    expect(resolveAnswerErrorMessage(new Error("network"), "Bot", t)).toBe(
      "comment.question.submitFailed",
    );
  });
});
