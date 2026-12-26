import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import {
  collectOpenQuestions,
  computeOffscreenOpenQuestionState,
  type OffscreenListItemLike,
} from "./offscreen-open-question";
import type { TimelineRow } from "./timeline-thread";

function makeQuestion(id: string, overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    type: "comment",
    id,
    actor_type: "agent",
    actor_id: "agent-1",
    created_at: "2026-12-27T00:00:00Z",
    question: {
      questions: [
        {
          id: "q1",
          type: "single",
          title: "Pick one",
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

function makePlain(id: string): TimelineEntry {
  return {
    type: "comment",
    id,
    actor_type: "member",
    actor_id: "m-1",
    created_at: "2026-12-27T00:01:00Z",
    content: "hello",
  };
}

describe("offscreen open question tracking", () => {
  it("collects only open, non-deleted questions in timeline order", () => {
    const qOpen1 = makeQuestion("q-1");
    const qAnswered = makeQuestion("q-2", {
      question_answered_at: "2026-12-27T00:02:00Z",
    });
    const qDismissed = makeQuestion("q-3", { question_dismissed: true });
    const qDeleted = makeQuestion("q-4", {
      deleted_at: "2026-12-27T00:03:00Z",
    });
    const qOpen2 = makeQuestion("q-5");

    expect(
      collectOpenQuestions([
        makePlain("c-0"),
        qOpen1,
        qAnswered,
        qDismissed,
        qDeleted,
        qOpen2,
      ]).map((q) => q.id),
    ).toEqual(["q-1", "q-5"]);
  });

  it("stays hidden until viewability settles, hides when any open card is visible, and computes direction", () => {
    const q1 = makeQuestion("q-1");
    const q2 = makeQuestion("q-2");
    const c1 = makePlain("c-1");
    const c2 = makePlain("c-2");
    const allRows: TimelineRow[] = [
      { entry: q1, replies: [] },
      { entry: c1, replies: [] },
      { entry: c2, replies: [] },
      { entry: q2, replies: [] },
    ];
    const listItems: OffscreenListItemLike[] = [
      { kind: "comment-part", key: "q-1", entry: q1, rootFolded: false },
      { kind: "comment-part", key: "c-1", entry: c1, rootFolded: false },
      { kind: "comment-part", key: "c-2", entry: c2, rootFolded: false },
      { kind: "comment-part", key: "q-2", entry: q2, rootFolded: false },
    ];

    // Before first viewability pass: hidden so an on-screen card doesn't flash the pill.
    expect(
      computeOffscreenOpenQuestionState({
        openQuestions: [q1, q2],
        listItems,
        viewableKeys: new Set(),
        viewabilitySettled: false,
        minVisibleIndex: null,
        maxVisibleIndex: null,
        allRows,
        windowStart: 0,
        windowEnd: 4,
      }).visible,
    ).toBe(false);

    // One open question visible -> hidden.
    expect(
      computeOffscreenOpenQuestionState({
        openQuestions: [q1, q2],
        listItems,
        viewableKeys: new Set(["c-2", "q-2"]),
        viewabilitySettled: true,
        minVisibleIndex: 2,
        maxVisibleIndex: 3,
        allRows,
        windowStart: 0,
        windowEnd: 4,
      }).visible,
    ).toBe(false);

    // Scrolled between q1 and q2 -> neither visible -> target oldest (q1), direction above, count 2.
    const above = computeOffscreenOpenQuestionState({
      openQuestions: [q1, q2],
      listItems,
      viewableKeys: new Set(["c-1", "c-2"]),
      viewabilitySettled: true,
      minVisibleIndex: 1,
      maxVisibleIndex: 2,
      allRows,
      windowStart: 0,
      windowEnd: 4,
    });
    expect(above).toEqual({
      visible: true,
      target: q1,
      count: 2,
      direction: "above",
    });

    // Only q2 open while viewing c-1 -> direction below.
    const below = computeOffscreenOpenQuestionState({
      openQuestions: [q2],
      listItems,
      viewableKeys: new Set(["c-1"]),
      viewabilitySettled: true,
      minVisibleIndex: 1,
      maxVisibleIndex: 1,
      allRows,
      windowStart: 0,
      windowEnd: 4,
    });
    expect(below).toEqual({
      visible: true,
      target: q2,
      count: 1,
      direction: "below",
    });
  });

  it("handles folded roots and lazy-windowed offscreen targets", () => {
    const q1 = makeQuestion("q-1");
    const c1 = makePlain("c-1");
    const allRows: TimelineRow[] = [
      { entry: q1, replies: [] },
      { entry: c1, replies: [] },
    ];

    // Manually folded root hides the question card -> pill remains visible.
    const folded = computeOffscreenOpenQuestionState({
      openQuestions: [q1],
      listItems: [
        { kind: "comment-part", key: "q-1", entry: q1, rootFolded: true },
        { kind: "comment-part", key: "c-1", entry: c1, rootFolded: false },
      ],
      viewableKeys: new Set(["q-1", "c-1"]),
      viewabilitySettled: true,
      minVisibleIndex: 0,
      maxVisibleIndex: 1,
      allRows,
      windowStart: 0,
      windowEnd: 2,
    });
    expect(folded.visible).toBe(true);

    // Lazy window starts at index 1 (q1 is above the loaded window).
    const outsideWindowAbove = computeOffscreenOpenQuestionState({
      openQuestions: [q1],
      listItems: [
        { kind: "comment-part", key: "c-1", entry: c1, rootFolded: false },
      ],
      viewableKeys: new Set(["c-1"]),
      viewabilitySettled: true,
      minVisibleIndex: 0,
      maxVisibleIndex: 0,
      allRows,
      windowStart: 1,
      windowEnd: 2,
    });
    expect(outsideWindowAbove).toEqual({
      visible: true,
      target: q1,
      count: 1,
      direction: "above",
    });
  });
});
