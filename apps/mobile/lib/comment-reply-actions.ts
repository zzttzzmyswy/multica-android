/**
 * Pure domain helpers for built-in Comment Reply Actions (MUL-11939).
 *
 * Kept free of React Native and TanStack Query hooks so text deduplication,
 * guest/deleted gating, live applied/unavailable/actionable state derivation,
 * and duplicate-mark error classification all run in the Node vitest lane.
 */
import type {
  CommentReplyAction,
  Issue,
  IssueAssigneeType,
  IssuePriority,
  TimelineEntry,
} from "@multica/core/types";
import {
  DUPLICATE_TARGET_IS_DUPLICATE,
  ISSUE_HAS_DUPLICATES,
} from "@/lib/issue-duplicates";
import { isDeletedComment } from "@/lib/comment-deletion";

/**
 * The Markdown prose a modern client renders/searches/copies for a comment.
 *
 * When the comment carries built-in reply actions, `reply_actions_text` holds
 * the agent's prose without the appended plain-text fallback summary so we do
 * not duplicate that summary above the interactive buttons.
 */
export function commentVisibleText(
  entry: Pick<
    TimelineEntry,
    "content" | "deleted_at" | "reply_actions" | "reply_actions_text"
  >,
): string {
  if (
    !isDeletedComment(entry) &&
    entry.reply_actions &&
    entry.reply_actions.length > 0 &&
    entry.reply_actions_text != null
  ) {
    return entry.reply_actions_text;
  }
  return entry.content ?? "";
}

/**
 * Gate rendering of `CommentReplyActions`: hidden for guests, tombstones,
 * or comments with no parsed built-in reply actions.
 */
export function shouldShowReplyActions(
  entry: Pick<TimelineEntry, "deleted_at" | "reply_actions">,
  isGuest: boolean,
): boolean {
  if (isGuest) return false;
  if (isDeletedComment(entry)) return false;
  return Boolean(entry.reply_actions && entry.reply_actions.length > 0);
}

export type DerivedReplyActionState =
  | { kind: "applied"; key: string }
  | { kind: "unavailable"; key: string }
  | { kind: "actionable"; key: string }
  | { kind: "hidden" };

export interface ReplyActionDeriveContext {
  issue: Pick<
    Issue,
    "status" | "priority" | "assignee_type" | "assignee_id" | "duplicate_of"
  >;
  entry: Pick<TimelineEntry, "id" | "resolved_at">;
  threadResolved: boolean;
  /** Keys of statuses allowed for this issue (from `useIssueStatusOptions`). */
  allowedStatusKeys: ReadonlySet<string>;
  canUpdateIssue: boolean;
  canResolveThread: boolean;
}

/**
 * Derive the live display state of one built-in reply action from the current
 * issue and thread state so buttons stay synchronized without stale client flags.
 */
export function deriveReplyActionState(
  action: CommentReplyAction,
  ctx: ReplyActionDeriveContext,
): DerivedReplyActionState {
  const { issue, entry, threadResolved, allowedStatusKeys } = ctx;

  switch (action.type) {
    case "set_status": {
      const key = `status-${action.status}`;
      if (issue.status === action.status) {
        return { kind: "applied", key };
      }
      if (!allowedStatusKeys.has(action.status)) {
        return { kind: "unavailable", key };
      }
      if (!ctx.canUpdateIssue) return { kind: "hidden" };
      return { kind: "actionable", key };
    }

    case "mark_duplicate": {
      const key = `dup-${action.duplicate_of_issue_id}`;
      if (
        issue.status === "cancelled" &&
        issue.duplicate_of?.id === action.duplicate_of_issue_id
      ) {
        return { kind: "applied", key };
      }
      if (!ctx.canUpdateIssue) return { kind: "hidden" };
      return { kind: "actionable", key };
    }

    case "assign": {
      const isUnassign = !action.assignee_type || !action.assignee_id;
      if (isUnassign) {
        if (!issue.assignee_id) {
          return { kind: "applied", key: "assign-none" };
        }
        if (!ctx.canUpdateIssue) return { kind: "hidden" };
        return { kind: "actionable", key: "assign-none" };
      }
      const actorType = action.assignee_type as IssueAssigneeType;
      const actorId = action.assignee_id!;
      const key = `assign-${actorType}-${actorId}`;
      if (issue.assignee_type === actorType && issue.assignee_id === actorId) {
        return { kind: "applied", key };
      }
      if (!ctx.canUpdateIssue) return { kind: "hidden" };
      return { kind: "actionable", key };
    }

    case "set_priority": {
      const key = `priority-${action.priority}`;
      if (issue.priority === action.priority) {
        return { kind: "applied", key };
      }
      if (!ctx.canUpdateIssue) return { kind: "hidden" };
      return { kind: "actionable", key };
    }

    case "resolve_thread": {
      if (threadResolved || Boolean(entry.resolved_at)) {
        return { kind: "applied", key: "resolve-thread" };
      }
      if (!ctx.canResolveThread) return { kind: "hidden" };
      return { kind: "actionable", key: "resolve-thread" };
    }

    default:
      return { kind: "hidden" };
  }
}

export function priorityI18nKey(priority: IssuePriority): string {
  switch (priority) {
    case "urgent":
      return "enum.priority.urgent";
    case "high":
      return "enum.priority.high";
    case "medium":
      return "enum.priority.medium";
    case "low":
      return "enum.priority.low";
    case "none":
      return "enum.priority.none";
  }
}

export type DuplicateReplyActionErrorKind =
  | "duplicate_target_is_duplicate"
  | "issue_has_duplicates"
  | "generic";

function readApiErrorCode(err: unknown): string | null {
  if (typeof err !== "object" || err === null) return null;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === "string" && direct.length > 0) return direct;
  const body = (err as { body?: unknown }).body;
  if (typeof body === "object" && body !== null) {
    const bodyCode = (body as { code?: unknown }).code;
    if (typeof bodyCode === "string" && bodyCode.length > 0) return bodyCode;
  }
  return null;
}

export function classifyMarkDuplicateError(
  err: unknown,
): DuplicateReplyActionErrorKind {
  const code = readApiErrorCode(err);
  if (code === DUPLICATE_TARGET_IS_DUPLICATE) {
    return "duplicate_target_is_duplicate";
  }
  if (code === ISSUE_HAS_DUPLICATES) {
    return "issue_has_duplicates";
  }
  return "generic";
}
