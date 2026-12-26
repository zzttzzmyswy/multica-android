import { beforeEach, describe, expect, it } from "vitest";
import { resetAllRegisteredDrafts } from "@multica/core/drafts";
import type { AgentQuestionItem } from "@multica/core/types";
import {
  MAX_QUESTION_DRAFTS,
  QUESTION_OTHER_OPTION,
  questionDraftKey,
  sanitizeQuestionDraft,
  useQuestionDraftStore,
} from "./question-draft-store";

const sampleQuestions: AgentQuestionItem[] = [
  {
    id: "q1",
    type: "single",
    title: "Choice A",
    options: [
      { id: "a", label: "Alpha" },
      { id: "b", label: "Beta" },
    ],
    allow_other: true,
  },
  {
    id: "q2",
    type: "multiple",
    title: "Choice B",
    options: [
      { id: "x", label: "X" },
      { id: "y", label: "Y" },
    ],
    allow_other: false,
  },
];

beforeEach(() => {
  useQuestionDraftStore.getState().reset();
});

describe("question-draft-store", () => {
  it("isolates keys by workspace, issue, and comment id", () => {
    expect(questionDraftKey("iss-1", "c-1", "ws-a")).toBe("ws-a:iss-1:c-1");
    expect(questionDraftKey("iss-1", "c-1", "ws-b")).toBe("ws-b:iss-1:c-1");
  });

  it("drops empty drafts and clears entries cleanly", () => {
    const key = questionDraftKey("iss-1", "c-1", "ws-1");
    useQuestionDraftStore.getState().setCard(key, {
      step: 0,
      drafts: { q1: { selected: ["a"], other: "" } },
    });
    expect(useQuestionDraftStore.getState().cards[key]).toBeDefined();

    // Reverting to an empty draft removes the key from memory.
    useQuestionDraftStore.getState().setCard(key, { step: 0, drafts: {} });
    expect(key in useQuestionDraftStore.getState().cards).toBe(false);

    // Note-only draft is meaningful and kept.
    useQuestionDraftStore.getState().setCard(key, {
      step: 0,
      drafts: {},
      note: "Need dark mode too",
    });
    expect(useQuestionDraftStore.getState().cards[key]?.note).toBe(
      "Need dark mode too",
    );

    useQuestionDraftStore.getState().clearCard(key);
    expect(key in useQuestionDraftStore.getState().cards).toBe(false);
  });

  it("enforces LRU eviction capped at 100 drafts", () => {
    const store = useQuestionDraftStore.getState();
    for (let i = 0; i < MAX_QUESTION_DRAFTS; i++) {
      store.setCard(`ws:iss:c-${i}`, {
        step: 0,
        drafts: { q1: { selected: ["a"], other: "" } },
      });
    }
    // Touch c-0 so c-1 becomes the least recently edited.
    store.setCard("ws:iss:c-0", {
      step: 1,
      drafts: { q1: { selected: ["b"], other: "" } },
    });
    store.setCard("ws:iss:c-new", {
      step: 0,
      drafts: { q1: { selected: ["a"], other: "" } },
    });

    const cards = useQuestionDraftStore.getState().cards;
    expect(Object.keys(cards)).toHaveLength(MAX_QUESTION_DRAFTS);
    expect(cards["ws:iss:c-0"]).toBeDefined();
    expect(cards["ws:iss:c-1"]).toBeUndefined();
    expect(cards["ws:iss:c-new"]).toBeDefined();
  });

  it("sanitizes invalid steps, options, duplicate ids, and disallowed other text", () => {
    const sanitized = sanitizeQuestionDraft(
      {
        step: 99,
        drafts: {
          q1: {
            selected: ["ghost", "a", "b", "a"],
            other: "kept because allow_other=true",
          },
          q2: {
            selected: ["x", QUESTION_OTHER_OPTION, "y", "x"],
            other: "must be stripped because allow_other=false",
          },
          removed_q: { selected: ["z"], other: "drop" },
        },
        note: "a".repeat(2500),
      },
      sampleQuestions,
    );

    expect(sanitized.step).toBe(1);
    expect(sanitized.drafts.q1).toEqual({
      selected: ["a"],
      other: "kept because allow_other=true",
    });
    expect(sanitized.drafts.q2).toEqual({
      selected: ["x", "y"],
      other: "",
    });
    expect(sanitized.drafts.removed_q).toBeUndefined();
    expect(sanitized.note).toHaveLength(2000);
  });

  it("registers in the global draft cleanup registry and resets on logout", () => {
    const key = questionDraftKey("iss-1", "c-1", "ws-1");
    useQuestionDraftStore.getState().setCard(key, {
      step: 1,
      drafts: { q1: { selected: ["a"], other: "" } },
    });
    expect(Object.keys(useQuestionDraftStore.getState().cards)).toHaveLength(1);

    resetAllRegisteredDrafts();

    expect(useQuestionDraftStore.getState().cards).toEqual({});
  });
});
