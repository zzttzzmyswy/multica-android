// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CommentReplyAction, TimelineEntry } from "@multica/core/types";
import { TimelineEntriesSchema } from "@multica/core/api/schemas";
import { CommentReplyActionsSchema } from "@/data/schemas";
import { parseTimelineEntriesFast } from "@/lib/fast-timeline-parse";
import {
  DUPLICATE_TARGET_IS_DUPLICATE,
  ISSUE_HAS_DUPLICATES,
} from "@/lib/issue-duplicates";
import {
  classifyMarkDuplicateError,
  commentVisibleText,
  deriveReplyActionState,
  priorityI18nKey,
  shouldShowReplyActions,
  type ReplyActionDeriveContext,
} from "./comment-reply-actions";

const ROOT_DIR = resolve(__dirname, "..");

function makeCtx(
  overrides: Partial<ReplyActionDeriveContext> = {},
): ReplyActionDeriveContext {
  return {
    issue: {
      status: "in_review",
      priority: "medium",
      assignee_type: "member",
      assignee_id: "member-1",
      duplicate_of: null,
    },
    entry: {
      id: "comment-1",
      resolved_at: null,
    },
    threadResolved: false,
    allowedStatusKeys: new Set([
      "backlog",
      "todo",
      "in_progress",
      "in_review",
      "done",
      "cancelled",
    ]),
    canUpdateIssue: true,
    canResolveThread: true,
    ...overrides,
  };
}

describe("CommentReplyActionsSchema & fast-timeline parity", () => {
  it("parses valid reply actions and drops unknown/malformed items individually without dropping the comment", () => {
    const raw = [
      { type: "set_status", status: "done" },
      { type: "future_action_v2", foo: "bar" },
      { type: "mark_duplicate", duplicate_of_issue_id: "issue-orig", duplicate_of_identifier: "MYS-12" },
      { type: "assign", assignee_type: "agent", assignee_id: "agent-1", assignee_name: "Builder" },
      { type: "assign", assignee_type: null, assignee_id: null },
      { type: "set_priority", priority: "urgent" },
      { type: "set_priority", priority: "invalid_prio" },
      { type: "resolve_thread" },
      null,
    ];
    const parsed = CommentReplyActionsSchema.parse(raw);
    expect(parsed).toEqual([
      { type: "set_status", status: "done" },
      {
        type: "mark_duplicate",
        duplicate_of_issue_id: "issue-orig",
        duplicate_of_identifier: "MYS-12",
      },
      {
        type: "assign",
        assignee_type: "agent",
        assignee_id: "agent-1",
      },
      { type: "assign", assignee_type: undefined, assignee_id: undefined },
      { type: "set_priority", priority: "urgent" },
      { type: "resolve_thread" },
    ]);
  });

  it("keeps TimelineEntriesSchema and parseTimelineEntriesFast in exact parity on clean payloads and delegates drifted items to Zod", () => {
    const cleanPayload = [
      {
        type: "comment",
        id: "c-1",
        actor_type: "agent",
        actor_id: "agent-1",
        content: "Done.\n\nSuggested action: Mark as Done",
        reply_actions_text: "Done.",
        reply_actions: [
          { type: "set_status", status: "done" },
          { type: "resolve_thread" },
        ],
        handoff_foldable: true,
        pinned_at: "2026-12-28T01:00:00Z",
        supplements: [
          {
            task_id: "task-1",
            status: "delivered",
            delivered_at: "2026-12-28T01:00:05Z",
          },
        ],
        created_at: "2026-12-28T00:00:00Z",
      },
    ];

    const zodClean = TimelineEntriesSchema.parse(cleanPayload);
    const fastClean = parseTimelineEntriesFast(cleanPayload);
    expect(fastClean).toEqual(zodClean);
    expect(fastClean?.[0]?.reply_actions).toEqual([
      { type: "set_status", status: "done" },
      { type: "resolve_thread" },
    ]);
    expect(fastClean?.[0]?.reply_actions_text).toBe("Done.");
    expect(fastClean?.[0]?.handoff_foldable).toBe(true);
    expect(fastClean?.[0]?.pinned_at).toBe("2026-12-28T01:00:00Z");
    expect(fastClean?.[0]?.supplements).toEqual([
      {
        task_id: "task-1",
        status: "delivered",
        delivered_at: "2026-12-28T01:00:05Z",
      },
    ]);

    // When a future unknown action or invalid supplement arrives, fast parser
    // returns null so API falls back to Zod per-item tolerant parsing.
    const driftedPayload = [
      {
        ...cleanPayload[0],
        reply_actions: [
          { type: "set_status", status: "done" },
          { type: "unknown_future_kind", x: 1 },
          { type: "resolve_thread" },
        ],
        supplements: [
          {
            task_id: "task-1",
            status: "delivered",
            delivered_at: "2026-12-28T01:00:05Z",
          },
          { task_id: "task-bad", status: "not_a_real_status" },
        ],
      },
    ];
    expect(parseTimelineEntriesFast(driftedPayload)).toBeNull();
    expect(TimelineEntriesSchema.parse(driftedPayload)).toEqual(zodClean);
  });
});

describe("commentVisibleText & shouldShowReplyActions", () => {
  it("uses reply_actions_text when non-deleted comment has reply_actions, avoiding fallback summary duplication", () => {
    const entry: Pick<
      TimelineEntry,
      "content" | "deleted_at" | "reply_actions" | "reply_actions_text"
    > = {
      content: "Shipped PR #1.\n\nQuick actions: Mark Done",
      reply_actions_text: "Shipped PR #1.",
      reply_actions: [{ type: "set_status", status: "done" }],
      deleted_at: null,
    };
    expect(commentVisibleText(entry)).toBe("Shipped PR #1.");
    expect(commentVisibleText({ ...entry, deleted_at: "2026-12-28T00:00:00Z" })).toBe(
      "Shipped PR #1.\n\nQuick actions: Mark Done",
    );
    expect(commentVisibleText({ ...entry, reply_actions: [] })).toBe(
      "Shipped PR #1.\n\nQuick actions: Mark Done",
    );
    expect(commentVisibleText({ ...entry, reply_actions_text: null })).toBe(
      "Shipped PR #1.\n\nQuick actions: Mark Done",
    );
  });

  it("hides reply actions for guests, deleted tombstones, or empty arrays", () => {
    const entry = {
      deleted_at: null,
      reply_actions: [{ type: "resolve_thread" as const }],
    };
    expect(shouldShowReplyActions(entry, false)).toBe(true);
    expect(shouldShowReplyActions(entry, true)).toBe(false);
    expect(
      shouldShowReplyActions({ ...entry, deleted_at: "2026-12-28T00:00:00Z" }, false),
    ).toBe(false);
    expect(shouldShowReplyActions({ deleted_at: null, reply_actions: [] }, false)).toBe(
      false,
    );
  });
});

describe("deriveReplyActionState", () => {
  it("handles set_status actionable, applied, unavailable, and permission-hidden states", () => {
    const action: CommentReplyAction = { type: "set_status", status: "done" };
    expect(deriveReplyActionState(action, makeCtx())).toEqual({
      kind: "actionable",
      key: "status-done",
    });
    expect(
      deriveReplyActionState(
        action,
        makeCtx({
          issue: {
            status: "done",
            priority: "medium",
            assignee_type: null,
            assignee_id: null,
            duplicate_of: null,
          },
        }),
      ),
    ).toEqual({ kind: "applied", key: "status-done" });
    expect(
      deriveReplyActionState(
        { type: "set_status", status: "removed_custom_status" },
        makeCtx(),
      ),
    ).toEqual({ kind: "unavailable", key: "status-removed_custom_status" });
    expect(
      deriveReplyActionState(action, makeCtx({ canUpdateIssue: false })),
    ).toEqual({ kind: "hidden" });
  });

  it("handles mark_duplicate actionable and applied (requires cancelled + matching duplicate_of.id)", () => {
    const action: CommentReplyAction = {
      type: "mark_duplicate",
      duplicate_of_issue_id: "orig-1",
      duplicate_of_identifier: "MYS-10",
    };
    expect(deriveReplyActionState(action, makeCtx())).toEqual({
      kind: "actionable",
      key: "dup-orig-1",
    });
    expect(
      deriveReplyActionState(
        action,
        makeCtx({
          issue: {
            status: "cancelled",
            priority: "medium",
            assignee_type: null,
            assignee_id: null,
            duplicate_of: {
              id: "orig-1",
              identifier: "MYS-10",
              title: "Original",
              status: "in_progress",
            },
          },
        }),
      ),
    ).toEqual({ kind: "applied", key: "dup-orig-1" });
    expect(
      deriveReplyActionState(action, makeCtx({ canUpdateIssue: false })),
    ).toEqual({ kind: "hidden" });
  });

  it("handles assign and unassign states accurately", () => {
    const assignAgent: CommentReplyAction = {
      type: "assign",
      assignee_type: "agent",
      assignee_id: "agent-9",
    };
    const unassign: CommentReplyAction = {
      type: "assign",
      assignee_type: undefined,
      assignee_id: undefined,
    };

    expect(deriveReplyActionState(assignAgent, makeCtx())).toEqual({
      kind: "actionable",
      key: "assign-agent-agent-9",
    });
    expect(
      deriveReplyActionState(
        assignAgent,
        makeCtx({
          issue: {
            status: "in_review",
            priority: "medium",
            assignee_type: "agent",
            assignee_id: "agent-9",
            duplicate_of: null,
          },
        }),
      ),
    ).toEqual({ kind: "applied", key: "assign-agent-agent-9" });

    expect(deriveReplyActionState(unassign, makeCtx())).toEqual({
      kind: "actionable",
      key: "assign-none",
    });
    expect(
      deriveReplyActionState(
        unassign,
        makeCtx({
          issue: {
            status: "in_review",
            priority: "medium",
            assignee_type: null,
            assignee_id: null,
            duplicate_of: null,
          },
        }),
      ),
    ).toEqual({ kind: "applied", key: "assign-none" });
  });

  it("handles set_priority and resolve_thread states", () => {
    expect(
      deriveReplyActionState({ type: "set_priority", priority: "high" }, makeCtx()),
    ).toEqual({ kind: "actionable", key: "priority-high" });
    expect(
      deriveReplyActionState({ type: "set_priority", priority: "medium" }, makeCtx()),
    ).toEqual({ kind: "applied", key: "priority-medium" });

    expect(
      deriveReplyActionState({ type: "resolve_thread" }, makeCtx()),
    ).toEqual({ kind: "actionable", key: "resolve-thread" });
    expect(
      deriveReplyActionState(
        { type: "resolve_thread" },
        makeCtx({ threadResolved: true }),
      ),
    ).toEqual({ kind: "applied", key: "resolve-thread" });
    expect(
      deriveReplyActionState(
        { type: "resolve_thread" },
        makeCtx({ canResolveThread: false }),
      ),
    ).toEqual({ kind: "hidden" });
  });

  it("maps priorities to i18n keys and classifies duplicate error codes", () => {
    expect(priorityI18nKey("urgent")).toBe("enum.priority.urgent");
    expect(priorityI18nKey("none")).toBe("enum.priority.none");

    expect(classifyMarkDuplicateError({ code: DUPLICATE_TARGET_IS_DUPLICATE })).toBe(
      "duplicate_target_is_duplicate",
    );
    expect(
      classifyMarkDuplicateError({ body: { code: ISSUE_HAS_DUPLICATES } }),
    ).toBe("issue_has_duplicates");
    expect(classifyMarkDuplicateError(new Error("boom"))).toBe("generic");
  });
});

describe("CommentReplyActions wiring", () => {
  it("fast-exits before hooks when entry has no reply actions, and is wired into CommentCard, copy menu, and find", () => {
    const compSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/comment-reply-actions.tsx"),
      "utf8",
    );
    expect(compSrc).toContain(
      "const actions = !isDeletedComment(entry) ? entry.reply_actions : null;",
    );
    expect(compSrc).toContain("if (!actions || actions.length === 0) return null;");
    expect(compSrc).toContain("useHandoffGate");
    expect(compSrc).toContain("AssignConfirmDialog");

    const cardSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/comment-card.tsx"),
      "utf8",
    );
    expect(cardSrc).toContain("<CommentReplyActions");
    expect(cardSrc).toContain("commentVisibleText");

    const menuSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/comment-context-menu.tsx"),
      "utf8",
    );
    expect(menuSrc).toContain("commentVisibleText");

    const findSrc = readFileSync(resolve(ROOT_DIR, "lib/issue-find.ts"), "utf8");
    expect(findSrc).toContain("commentVisibleText");
  });
});
