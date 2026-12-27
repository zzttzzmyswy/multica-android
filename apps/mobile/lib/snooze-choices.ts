/**
 * Pure two-stage snooze choice builder for mobile (MUL-11141).
 *
 * Mirrors `packages/views/inbox/components/use-snooze-choices.ts` without
 * React or `new Intl.DateTimeFormat` (Hermes-safe via `formatSnoozeTime`),
 * so both `InboxSnoozeSheet` and Node unit tests share one exact source of
 * truth for preset filtering, natural-language candidates, and error gating.
 */
import {
  inboxSnoozeOptions,
  parseInboxSnoozeCandidates,
  type InboxSnoozePreset,
} from "@multica/core/inbox/snooze";
import {
  isNaturalTimePrefix,
  type NaturalTimeError,
} from "@multica/core/time/natural";
import { formatSnoozeTime } from "./snooze-time";

export const SNOOZE_PRESET_LABEL_KEYS: Record<InboxSnoozePreset, string> = {
  hours_1: "inbox.snooze.hours1",
  hours_3: "inbox.snooze.hours3",
  today: "inbox.snooze.today",
  evening: "inbox.snooze.evening",
  tomorrow: "inbox.snooze.tomorrow",
  next_week: "inbox.snooze.nextWeek",
  next_month: "inbox.snooze.nextMonth",
};

export const SNOOZE_PRESET_KEYWORDS: Record<InboxSnoozePreset, string[]> = {
  hours_1: [
    "in 1 hour",
    "1 hour",
    "an hour",
    "1h",
    "1小时",
    "1小时后",
    "一小时",
    "一小时后",
  ],
  hours_3: [
    "in 3 hours",
    "3 hours",
    "3h",
    "3小时",
    "3小时后",
    "三小时",
    "三小时后",
  ],
  today: [
    "today",
    "this morning",
    "morning",
    "in the morning",
    "今天",
    "今早",
    "今天上午",
    "上午",
  ],
  evening: [
    "evening",
    "this evening",
    "tonight",
    "今晚",
    "傍晚",
    "今天傍晚",
  ],
  tomorrow: [
    "tomorrow",
    "tom",
    "tmr",
    "tmrw",
    "tomorrow morning",
    "1 day",
    "明天",
    "明早",
    "明天上午",
    "1天",
  ],
  next_week: ["next week", "1 week", "1w", "下周", "下星期", "1周"],
  next_month: [
    "next month",
    "a month",
    "month",
    "1 month",
    "下个月",
    "一个月后",
    "下月",
  ],
};

export interface SnoozeCandidateChoice {
  id: string;
  until: Date;
  label: string;
  preview: string;
  note?: string;
}

export interface SnoozePresetChoice {
  preset: InboxSnoozePreset;
  until: Date;
  label: string;
  hint: string;
  keywords: string[];
}

export interface SnoozeChoicesResult {
  candidates: SnoozeCandidateChoice[];
  typed: SnoozeCandidateChoice | undefined;
  options: SnoozePresetChoice[];
  filteredOptions: SnoozePresetChoice[];
  error: NaturalTimeError | undefined;
  hasQuery: boolean;
}

function scoreSnoozeOption(
  label: string,
  extras: readonly string[],
  queryLower: string,
): number {
  const fields = [label, ...extras].map((f) => f.toLowerCase());
  let best = 0;
  for (const field of fields) {
    if (field === queryLower) return 100;
    if (field.startsWith(queryLower)) best = Math.max(best, 80);
    else if (field.includes(queryLower)) best = Math.max(best, 50);
  }
  if (best > 0) return best;
  const tokens = queryLower.split(/\s+/).filter(Boolean);
  if (
    tokens.length > 1 &&
    tokens.every((token) => fields.some((field) => field.includes(token)))
  ) {
    return 30;
  }
  return 0;
}

export function buildSnoozeChoices({
  query,
  now,
  locale,
  t,
}: {
  query: string;
  now: Date;
  locale: string;
  t: (id: string, params?: Record<string, string | number>) => string;
}): SnoozeChoicesResult {
  const trimmed = query.trim();
  const tomorrowWord = t("inbox.snooze.tomorrow");
  const formatTime = (date: Date) =>
    formatSnoozeTime(date, now, locale, tomorrowWord);

  const parsed = parseInboxSnoozeCandidates(trimmed, now, locale);
  const candidates: SnoozeCandidateChoice[] = parsed.candidates.map(
    (candidate, index) => {
      const preview = formatTime(candidate.date);
      const note =
        candidate.disambiguation === "tomorrow_monday"
          ? t("inbox.snooze.disambiguateTomorrowMonday")
          : candidate.disambiguation === "following_monday"
            ? t("inbox.snooze.disambiguateFollowingMonday")
            : undefined;
      return {
        id: index === 0 ? "typed" : `typed-${index}`,
        until: candidate.date,
        label: t("inbox.snooze.pickerSubmit", { time: preview }),
        preview,
        note,
      };
    },
  );

  const candidatePreviews = new Set(candidates.map((c) => c.preview));
  const options: SnoozePresetChoice[] = inboxSnoozeOptions(now)
    .map(({ preset, until }) => ({
      preset,
      until,
      label: t(SNOOZE_PRESET_LABEL_KEYS[preset]),
      hint: formatTime(until),
      keywords: SNOOZE_PRESET_KEYWORDS[preset],
    }))
    .filter(({ hint }) => !candidatePreviews.has(hint));

  const queryLower = trimmed.toLowerCase();
  const filteredOptions = queryLower
    ? options
        .map((option, index) => ({
          option,
          index,
          score: scoreSnoozeOption(
            option.label,
            [option.preset.replace(/_/g, " "), ...option.keywords],
            queryLower,
          ),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((entry) => entry.option)
    : options;

  // Never show an error while the user's prefix still matches a preset or
  // looks like an in-progress natural time expression.
  const error: NaturalTimeError | undefined =
    trimmed &&
    candidates.length === 0 &&
    filteredOptions.length === 0 &&
    !(parsed.error === "unrecognized" && isNaturalTimePrefix(trimmed))
      ? (parsed.error ?? "unrecognized")
      : undefined;

  return {
    candidates,
    typed: candidates[0],
    options,
    filteredOptions,
    error,
    hasQuery: trimmed.length > 0,
  };
}
