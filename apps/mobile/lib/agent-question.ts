/**
 * Pure domain logic for Agent Question Cards (MUL-7067, MUL-11760, MUL-12056).
 *
 * Kept free of `react-native` and TanStack Query hooks so every rule — payload
 * building, partial-submission validation, 2000-char caps, 409/403/503 error
 * classification, and quote normalization — runs directly in the Node vitest
 * lane with zero native mocks.
 */
import type {
  AgentQuestion,
  AgentQuestionAnswerItem,
  AgentQuestionItem,
  Comment,
  TimelineEntry,
} from "@multica/core/types";
import { CommentSchema } from "@/data/schemas";
import { isDeletedComment } from "@/lib/comment-deletion";

/** Stands for the written "Other" answer among a question's selected option ids. */
export const QUESTION_OTHER_OPTION = "__other__";

/** Above this many questions a step tab shows only its compact number. */
export const MAX_TITLED_QUESTION_TABS = 4;

/** Server limits mirrored from `server/internal/agentquestion/agentquestion.go`. */
export const MAX_QUESTION_OTHER_CHARS = 2000;
export const MAX_QUESTION_NOTE_CHARS = 2000;

export interface QuestionItemDraft {
  selected: string[];
  other: string;
}

export interface QuestionCardDraft {
  step: number;
  drafts: Record<string, QuestionItemDraft>;
  /** Optional card-level supplemental note persisted across steps and remounts. */
  note?: string;
}

export type QuestionConflictOutcome = "answered" | "dismissed";

export interface ClosedQuestionConflict {
  outcome: QuestionConflictOutcome;
  question: Comment | null;
}

export type QuestionTranslateFn = (
  id: string,
  params?: Record<string, string | number>,
) => string;

/** The structured question a comment carries, or null for a plain or deleted comment. */
export function commentQuestion(entry: TimelineEntry): AgentQuestion | null {
  if (isDeletedComment(entry)) return null;
  return entry.question?.questions?.length ? entry.question : null;
}

/** True for a question still waiting for its first answer or a dismissal. */
export function isOpenQuestion(entry: TimelineEntry): boolean {
  return (
    entry.type === "comment" &&
    !!commentQuestion(entry) &&
    !entry.question_answered_at &&
    !entry.question_dismissed
  );
}

/** True for a question that has already been answered or dismissed. */
export function isClosedQuestion(entry: TimelineEntry): boolean {
  return (
    entry.type === "comment" &&
    !!commentQuestion(entry) &&
    Boolean(entry.question_answered_at || entry.question_dismissed)
  );
}

/** True for a non-deleted comment carrying a structured question answer. */
export function hasQuestionAnswer(entry: TimelineEntry): boolean {
  return (
    entry.type === "comment" &&
    !isDeletedComment(entry) &&
    Boolean(entry.question_answer)
  );
}

/** Fits a stored draft to the questions as they are now. */
export function sanitizeQuestionDraft(
  stored: QuestionCardDraft | undefined,
  questions: readonly AgentQuestionItem[],
): QuestionCardDraft {
  if (!stored || questions.length === 0) return { step: 0, drafts: {} };
  const rawStep = Number.isFinite(stored.step) ? Math.floor(stored.step) : 0;
  const step = Math.min(Math.max(0, rawStep), questions.length - 1);
  const drafts: Record<string, QuestionItemDraft> = {};
  for (const q of questions) {
    const raw = stored.drafts[q.id];
    if (!raw) continue;
    const valid = new Set(q.options.map((o) => o.id));
    if (q.allow_other) valid.add(QUESTION_OTHER_OPTION);
    const known = [...new Set(raw.selected)].filter((id) => valid.has(id));
    const selected = q.type === "single" ? known.slice(0, 1) : known;
    const other = q.allow_other ? raw.other.slice(0, MAX_QUESTION_OTHER_CHARS) : "";
    if (selected.length > 0 || other.trim().length > 0) {
      drafts[q.id] = { selected, other };
    }
  }
  const note =
    typeof stored.note === "string" && stored.note.length > 0
      ? stored.note.slice(0, MAX_QUESTION_NOTE_CHARS)
      : undefined;
  return { step, drafts, ...(note !== undefined ? { note } : {}) };
}

/** Toggle one option (or `QUESTION_OTHER_OPTION`) on a question draft. */
export function toggleQuestionOption(
  question: AgentQuestionItem,
  current: QuestionItemDraft | undefined,
  optionId: string,
): QuestionItemDraft {
  const base = current ?? { selected: [], other: "" };
  const selected =
    question.type === "multiple"
      ? base.selected.includes(optionId)
        ? base.selected.filter((x) => x !== optionId)
        : [...base.selected, optionId]
      : // Choosing the same option again clears it so the question can stay unanswered.
        base.selected.includes(optionId)
        ? []
        : [optionId];
  return { ...base, selected };
}

/**
 * Update the written "Other" text for a question. Typing non-empty text
 * automatically selects `QUESTION_OTHER_OPTION` so the user doesn't have to
 * tap the radio/checkbox a second time, and clamps to the 2000-char limit.
 */
export function updateQuestionOtherText(
  question: AgentQuestionItem,
  current: QuestionItemDraft | undefined,
  rawText: string,
): QuestionItemDraft {
  const base = current ?? { selected: [], other: "" };
  const text = rawText.slice(0, MAX_QUESTION_OTHER_CHARS);
  if (!question.allow_other) {
    return { ...base, other: "" };
  }
  let selected = base.selected;
  if (text.length > 0 && !selected.includes(QUESTION_OTHER_OPTION)) {
    selected =
      question.type === "single"
        ? [QUESTION_OTHER_OPTION]
        : [...selected, QUESTION_OTHER_OPTION];
  }
  return { selected, other: text };
}

/** Clamp card-level supplemental note to the 2000-char limit. */
export function clampQuestionNote(rawText: string): string {
  return rawText.slice(0, MAX_QUESTION_NOTE_CHARS);
}

/** What a draft answers for one question, or null while it answers nothing. */
export function toQuestionAnswerItem(
  question: AgentQuestionItem,
  draft: QuestionItemDraft | undefined,
): AgentQuestionAnswerItem | null {
  if (!draft) return null;
  const optionIds = draft.selected.filter((id) => id !== QUESTION_OTHER_OPTION);
  const other = draft.selected.includes(QUESTION_OTHER_OPTION)
    ? draft.other.trim()
    : "";
  if (optionIds.length === 0 && !other) return null;
  return {
    question_id: question.id,
    option_ids: optionIds,
    ...(other ? { other } : {}),
  };
}

/** Build the ordered answer array for submission (unanswered questions omitted). */
export function buildQuestionAnswers(
  questions: readonly AgentQuestionItem[],
  drafts: Record<string, QuestionItemDraft>,
): AgentQuestionAnswerItem[] {
  const answers: AgentQuestionAnswerItem[] = [];
  for (const q of questions) {
    const item = toQuestionAnswerItem(q, drafts[q.id]);
    if (item) answers.push(item);
  }
  return answers;
}

/**
 * MUL-12056: submitting does not require answering every question. Any single
 * answered question, a non-blank note, or attached annotations unlocks submit.
 */
export function canSubmitQuestionCard(
  answers: readonly AgentQuestionAnswerItem[],
  note: string,
  annotationsCount = 0,
): boolean {
  return answers.length > 0 || note.trim().length > 0 || annotationsCount > 0;
}

/** Labels of what an answer chose, in option order, followed by any written "Other" answer. */
export function answerOptionLabels(
  question: AgentQuestionItem,
  answer: AgentQuestionAnswerItem | undefined,
): string[] {
  if (!answer) return [];
  const labels = question.options
    .filter((o) => answer.option_ids.includes(o.id))
    .map((o) => o.label);
  if (answer.other) labels.push(answer.other);
  return labels;
}

/** Trim leading/trailing blank lines from a quoted annotation passage. */
export function trimQuoteBlankLines(quote: string): string {
  const lines = quote.replace(/\r\n?/g, "\n").split("\n");
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === "") start++;
  while (end > start && lines[end - 1]!.trim() === "") end--;
  return lines.slice(start, end).join("\n");
}

function errorStatusOf(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function errorBodyOf(err: unknown): unknown {
  if (typeof err !== "object" || err === null) return undefined;
  return (err as { body?: unknown }).body;
}

/**
 * Parse a 409 conflict whose response body carries `question` (meaning another
 * user already answered or dismissed the card first). Returns null for a 409
 * without `question` (e.g. asking agent unavailable) or any non-409 error.
 */
export function parseClosedQuestionConflict(
  err: unknown,
): ClosedQuestionConflict | null {
  if (errorStatusOf(err) !== 409) return null;
  const body = errorBodyOf(err);
  if (typeof body !== "object" || body === null || !("question" in body)) {
    return null;
  }
  const rawQuestion = (body as { question?: unknown }).question;
  if (typeof rawQuestion !== "object" || rawQuestion === null) return null;
  const record = rawQuestion as Record<string, unknown>;
  const isDismissed = record.question_dismissed === true;
  const hasAnsweredAt =
    typeof record.question_answered_at === "string" &&
    record.question_answered_at.length > 0;
  if (!isDismissed && !hasAnsweredAt) return null;
  const parsed = CommentSchema.safeParse(rawQuestion);
  const question = parsed.success && parsed.data.id ? parsed.data : null;
  return {
    outcome: isDismissed ? "dismissed" : "answered",
    question,
  };
}

/** Localized error sentence for `POST /api/comments/{id}/question-answer`. */
export function resolveAnswerErrorMessage(
  err: unknown,
  agentName: string,
  t: QuestionTranslateFn,
): string {
  const status = errorStatusOf(err);
  if (status === 403) {
    return t("comment.question.notAllowed", { name: agentName });
  }
  if (status === 409) {
    const conflict = parseClosedQuestionConflict(err);
    if (conflict) {
      return conflict.outcome === "dismissed"
        ? t("comment.question.alreadyDismissed")
        : t("comment.question.alreadyAnswered");
    }
    return t("comment.question.agentUnavailable", { name: agentName });
  }
  if (status === 503) {
    return t("comment.question.startFailedWithdrawn", { name: agentName });
  }
  return t("comment.question.submitFailed");
}

/** Localized error sentence for `POST /api/comments/{id}/question-dismiss`. */
export function resolveDismissErrorMessage(
  err: unknown,
  agentName: string,
  t: QuestionTranslateFn,
): string {
  const status = errorStatusOf(err);
  if (status === 403) {
    return t("comment.question.dismissNotAllowed", { name: agentName });
  }
  if (status === 409) {
    const conflict = parseClosedQuestionConflict(err);
    if (conflict) {
      return conflict.outcome === "dismissed"
        ? t("comment.question.alreadyDismissed")
        : t("comment.question.alreadyAnswered");
    }
  }
  return t("comment.question.dismissFailed");
}
