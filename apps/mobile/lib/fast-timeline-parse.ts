/**
 * Fast structural validator for `GET /api/issues/:id/timeline` responses.
 *
 * On ultra-long issues (MYS-2293: 1,597 timeline entries), running Zod 4's
 * recursive `.loose()` object schema across every entry synchronously on Hermes
 * burns ~250–350 ms of JS thread time and allocates ~15k transient parse
 * objects + shallow clones of every row.
 *
 * This module enforces the EXACT same structural contract as
 * `TimelineEntriesSchema` (packages/core/api/schemas.ts):
 *   - root must be an array
 *   - every element must be a plain object with string `type`, `id`,
 *     `actor_type`, `actor_id`, `created_at`
 *   - optional fields (`action`, `content`, `updated_at`, `comment_type`,
 *     `parent_id`, `source_task_id`, `details`, `coalesced_count`,
 *     `reactions`, `attachments`) match their Zod types
 *   - `revision` and `deleted_at` apply `.catch(undefined)` semantics when
 *     present with an invalid type (so a drifted field never fails the list)
 *   - unknown properties are preserved (`.loose()` parity)
 *
 * If ANY element fails validation (or needs complex coercion), we return `null`
 * so the caller delegates to `parseWithFallback(raw, TimelineEntriesSchema, …)`
 * — preserving identical drift-defense logging and fallback semantics.
 */
import type { TimelineEntry } from "@multica/core/types";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isOptionalString(v: unknown): boolean {
  return v === undefined || typeof v === "string";
}

function isOptionalNullableString(v: unknown): boolean {
  return v === undefined || v === null || typeof v === "string";
}

function isValidReaction(r: unknown): boolean {
  if (!isPlainObject(r)) return false;
  return (
    typeof r.id === "string" &&
    typeof r.comment_id === "string" &&
    typeof r.actor_type === "string" &&
    typeof r.actor_id === "string" &&
    typeof r.emoji === "string" &&
    typeof r.created_at === "string"
  );
}

function isValidAttachment(a: unknown): boolean {
  return isPlainObject(a) && typeof a.id === "string";
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

const QUESTION_KEYS = new Set(["text", "questions"]);
const QUESTION_ITEM_KEYS = new Set(["id", "type", "title", "description", "options", "allow_other"]);
const QUESTION_OPTION_KEYS = new Set(["id", "label", "description", "recommended"]);
const QUESTION_ANSWER_KEYS = new Set(["question_comment_id", "answers", "annotations", "note"]);
const QUESTION_ANSWER_ITEM_KEYS = new Set(["question_id", "option_ids", "other"]);
const QUESTION_ANNOTATION_KEYS = new Set(["quote", "note"]);
const PRIORITY_VALUES = new Set(["urgent", "high", "medium", "low", "none"]);
const SUPPLEMENT_STATUS_VALUES = new Set([
  "pending",
  "delivering",
  "delivered",
  "failed",
]);
const REPLY_ACTION_SET_STATUS_KEYS = new Set(["type", "status"]);
const REPLY_ACTION_MARK_DUPLICATE_KEYS = new Set([
  "type",
  "duplicate_of_issue_id",
  "duplicate_of_identifier",
]);
const REPLY_ACTION_ASSIGN_KEYS = new Set([
  "type",
  "assignee_type",
  "assignee_id",
]);
const REPLY_ACTION_SET_PRIORITY_KEYS = new Set(["type", "priority"]);
const REPLY_ACTION_RESOLVE_KEYS = new Set(["type"]);
const SUPPLEMENT_RECEIPT_KEYS = new Set([
  "task_id",
  "agent_id",
  "status",
  "failure_reason",
  "delivered_at",
]);

function isExactReplyActions(ra: unknown): boolean {
  if (ra === undefined || ra === null) return true;
  if (!Array.isArray(ra)) return false;
  for (let i = 0; i < ra.length; i++) {
    const item = ra[i];
    if (!isPlainObject(item) || typeof item.type !== "string") return false;
    switch (item.type) {
      case "set_status":
        if (!hasOnlyKeys(item, REPLY_ACTION_SET_STATUS_KEYS)) return false;
        if (typeof item.status !== "string" || item.status.length === 0) return false;
        break;
      case "mark_duplicate":
        if (!hasOnlyKeys(item, REPLY_ACTION_MARK_DUPLICATE_KEYS)) return false;
        if (
          typeof item.duplicate_of_issue_id !== "string" ||
          item.duplicate_of_issue_id.length === 0
        ) {
          return false;
        }
        if (
          item.duplicate_of_identifier !== undefined &&
          typeof item.duplicate_of_identifier !== "string"
        ) {
          return false;
        }
        break;
      case "assign":
        if (!hasOnlyKeys(item, REPLY_ACTION_ASSIGN_KEYS)) return false;
        if (item.assignee_type !== undefined && typeof item.assignee_type !== "string") {
          return false;
        }
        if (item.assignee_id !== undefined && typeof item.assignee_id !== "string") {
          return false;
        }
        break;
      case "set_priority":
        if (!hasOnlyKeys(item, REPLY_ACTION_SET_PRIORITY_KEYS)) return false;
        if (typeof item.priority !== "string" || !PRIORITY_VALUES.has(item.priority)) {
          return false;
        }
        break;
      case "resolve_thread":
        if (!hasOnlyKeys(item, REPLY_ACTION_RESOLVE_KEYS)) return false;
        break;
      default:
        // Unknown future action type: delegate to Zod so per-item filtering
        // drops only the unknown action instead of keeping it verbatim.
        return false;
    }
  }
  return true;
}

function isExactSupplements(sup: unknown): boolean {
  if (sup === undefined) return true;
  if (!Array.isArray(sup)) return false;
  for (let i = 0; i < sup.length; i++) {
    const rec = sup[i];
    if (!isPlainObject(rec) || !hasOnlyKeys(rec, SUPPLEMENT_RECEIPT_KEYS)) return false;
    if (typeof rec.task_id !== "string") return false;
    if (typeof rec.status !== "string" || !SUPPLEMENT_STATUS_VALUES.has(rec.status)) {
      return false;
    }
    if (rec.agent_id !== undefined && typeof rec.agent_id !== "string") return false;
    if (rec.failure_reason !== undefined && typeof rec.failure_reason !== "string") {
      return false;
    }
    if (rec.delivered_at !== undefined && typeof rec.delivered_at !== "string") {
      return false;
    }
  }
  return true;
}

/**
 * Returns true when `q` is already in exact Zod-parsed shape (zero coercion,
 * zero key stripping needed). Otherwise returns false so the caller delegates
 * to `TimelineEntriesSchema` for lenient `.catch(...)` normalization.
 */
function isExactAgentQuestion(q: unknown): boolean {
  if (q === undefined || q === null) return true;
  if (!isPlainObject(q) || !hasOnlyKeys(q, QUESTION_KEYS)) return false;
  if (q.text !== undefined && typeof q.text !== "string") return false;
  if (!Array.isArray(q.questions) || q.questions.length === 0) return false;
  for (let i = 0; i < q.questions.length; i++) {
    const item = q.questions[i];
    if (!isPlainObject(item) || !hasOnlyKeys(item, QUESTION_ITEM_KEYS)) return false;
    if (typeof item.id !== "string" || item.id.length === 0) return false;
    if (item.type !== "single" && item.type !== "multiple") return false;
    if (typeof item.title !== "string" || item.title.length === 0) return false;
    if (item.description !== undefined && typeof item.description !== "string") return false;
    if (typeof item.allow_other !== "boolean") return false;
    if (!Array.isArray(item.options) || item.options.length === 0) return false;
    for (let j = 0; j < item.options.length; j++) {
      const opt = item.options[j];
      if (!isPlainObject(opt) || !hasOnlyKeys(opt, QUESTION_OPTION_KEYS)) return false;
      if (typeof opt.id !== "string" || opt.id.length === 0) return false;
      if (typeof opt.label !== "string" || opt.label.length === 0) return false;
      if (opt.description !== undefined && typeof opt.description !== "string") return false;
      if (opt.recommended !== undefined && typeof opt.recommended !== "boolean") return false;
    }
  }
  return true;
}

function isExactAgentQuestionAnswer(a: unknown): boolean {
  if (a === undefined || a === null) return true;
  if (!isPlainObject(a) || !hasOnlyKeys(a, QUESTION_ANSWER_KEYS)) return false;
  if (typeof a.question_comment_id !== "string") return false;
  if (a.note !== undefined && typeof a.note !== "string") return false;
  if (!Array.isArray(a.answers)) return false;
  for (let i = 0; i < a.answers.length; i++) {
    const ans = a.answers[i];
    if (!isPlainObject(ans) || !hasOnlyKeys(ans, QUESTION_ANSWER_ITEM_KEYS)) return false;
    if (typeof ans.question_id !== "string") return false;
    if (!Array.isArray(ans.option_ids)) return false;
    for (let j = 0; j < ans.option_ids.length; j++) {
      if (typeof ans.option_ids[j] !== "string") return false;
    }
    if (ans.other !== undefined && typeof ans.other !== "string") return false;
  }
  if (a.annotations !== undefined) {
    if (!Array.isArray(a.annotations)) return false;
    for (let i = 0; i < a.annotations.length; i++) {
      const ann = a.annotations[i];
      if (!isPlainObject(ann) || !hasOnlyKeys(ann, QUESTION_ANNOTATION_KEYS)) return false;
      if (typeof ann.quote !== "string" || typeof ann.note !== "string") return false;
    }
  }
  return true;
}

/**
 * Validates `raw` against the `TimelineEntriesSchema` contract without
 * allocating Zod result envelopes. Returns the validated `TimelineEntry[]` on
 * fast-path success, or `null` if the payload requires the full Zod fallback.
 */
export function parseTimelineEntriesFast(raw: unknown): TimelineEntry[] | null {
  if (!Array.isArray(raw)) return null;

  let cloned: TimelineEntry[] | null = null;

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) return null;

    if (
      typeof item.type !== "string" ||
      typeof item.id !== "string" ||
      typeof item.actor_type !== "string" ||
      typeof item.actor_id !== "string" ||
      typeof item.created_at !== "string"
    ) {
      return null;
    }

    if (
      !isOptionalString(item.action) ||
      !isOptionalString(item.content) ||
      !isOptionalNullableString(item.parent_id) ||
      !isOptionalString(item.updated_at) ||
      !isOptionalString(item.comment_type) ||
      !isOptionalNullableString(item.source_task_id)
    ) {
      return null;
    }

    if (item.details !== undefined && !isPlainObject(item.details)) {
      return null;
    }

    if (
      item.coalesced_count !== undefined &&
      (typeof item.coalesced_count !== "number" || !Number.isFinite(item.coalesced_count))
    ) {
      return null;
    }

    if (item.reactions !== undefined) {
      if (!Array.isArray(item.reactions)) return null;
      for (let j = 0; j < item.reactions.length; j++) {
        if (!isValidReaction(item.reactions[j])) return null;
      }
    }

    if (item.attachments !== undefined) {
      if (!Array.isArray(item.attachments)) return null;
      for (let j = 0; j < item.attachments.length; j++) {
        if (!isValidAttachment(item.attachments[j])) return null;
      }
    }

    // Complex nested agent question & reply action / supplement fields:
    // zero-cost check when absent; clean server payloads stay on the
    // zero-clone fast path; any coercion or unknown item delegates to
    // `TimelineEntriesSchema` so per-item filtering / `.catch()` parity holds.
    const q = item.question;
    if (q !== undefined && !isExactAgentQuestion(q)) return null;
    const qa = item.question_answer;
    if (qa !== undefined && !isExactAgentQuestionAnswer(qa)) return null;
    const ra = item.reply_actions;
    if (ra !== undefined && !isExactReplyActions(ra)) return null;
    const sup = item.supplements;
    if (sup !== undefined && !isExactSupplements(sup)) return null;

    // `.catch(undefined)` parity for `revision`, `deleted_at`, and scalar
    // agent question / reply action / handoff metadata: valid payloads need
    // zero allocation; only a drifted value clones.
    const rev = item.revision;
    const del = item.deleted_at;
    const qAt = item.question_answered_at;
    const qCid = item.question_answer_comment_id;
    const qDis = item.question_dismissed;
    const raText = item.reply_actions_text;
    const hf = item.handoff_foldable;
    const pinAt = item.pinned_at;
    const actSrc = item.actor_source;
    const actSrcLabel = item.actor_source_label;
    const supTid = item.supplement_task_id;
    const supSt = item.supplement_status;
    const supErr = item.supplement_failure_reason;
    const supDel = item.supplement_delivered_at;
    const badRevision =
      rev !== undefined && (typeof rev !== "number" || !Number.isFinite(rev));
    const badDeletedAt =
      del !== undefined && del !== null && typeof del !== "string";
    const badQuestionAnsweredAt =
      qAt !== undefined && qAt !== null && typeof qAt !== "string";
    const badQuestionAnswerCommentId =
      qCid !== undefined && qCid !== null && typeof qCid !== "string";
    const badQuestionDismissed =
      qDis !== undefined && typeof qDis !== "boolean";
    const badReplyActionsText =
      raText !== undefined && raText !== null && typeof raText !== "string";
    const badHandoffFoldable =
      hf !== undefined && typeof hf !== "boolean";
    const badPinnedAt =
      pinAt !== undefined && pinAt !== null && typeof pinAt !== "string";
    const badActorSource =
      actSrc !== undefined && actSrc !== null && typeof actSrc !== "string";
    const badActorSourceLabel =
      actSrcLabel !== undefined &&
      actSrcLabel !== null &&
      typeof actSrcLabel !== "string";
    const badSupTid = supTid !== undefined && typeof supTid !== "string";
    const badSupSt =
      supSt !== undefined &&
      (typeof supSt !== "string" || !SUPPLEMENT_STATUS_VALUES.has(supSt));
    const badSupErr = supErr !== undefined && typeof supErr !== "string";
    const badSupDel = supDel !== undefined && typeof supDel !== "string";

    if (
      badRevision ||
      badDeletedAt ||
      badQuestionAnsweredAt ||
      badQuestionAnswerCommentId ||
      badQuestionDismissed ||
      badReplyActionsText ||
      badHandoffFoldable ||
      badPinnedAt ||
      badActorSource ||
      badActorSourceLabel ||
      badSupTid ||
      badSupSt ||
      badSupErr ||
      badSupDel
    ) {
      if (!cloned) cloned = (raw as TimelineEntry[]).slice();
      const copy: Record<string, unknown> = { ...item };
      if (badRevision) copy.revision = undefined;
      if (badDeletedAt) copy.deleted_at = undefined;
      if (badQuestionAnsweredAt) copy.question_answered_at = undefined;
      if (badQuestionAnswerCommentId) copy.question_answer_comment_id = undefined;
      if (badQuestionDismissed) copy.question_dismissed = undefined;
      if (badReplyActionsText) copy.reply_actions_text = undefined;
      if (badHandoffFoldable) copy.handoff_foldable = undefined;
      if (badPinnedAt) copy.pinned_at = undefined;
      if (badActorSource) copy.actor_source = undefined;
      if (badActorSourceLabel) copy.actor_source_label = undefined;
      if (badSupTid) copy.supplement_task_id = undefined;
      if (badSupSt) copy.supplement_status = undefined;
      if (badSupErr) copy.supplement_failure_reason = undefined;
      if (badSupDel) copy.supplement_delivered_at = undefined;
      cloned[i] = copy as unknown as TimelineEntry;
    }
  }

  return cloned ?? (raw as TimelineEntry[]);
}
