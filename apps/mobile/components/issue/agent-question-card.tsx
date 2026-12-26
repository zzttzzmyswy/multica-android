/**
 * Mobile Agent Question Cards (MUL-7067, MUL-11760, MUL-12056).
 *
 * Mirrors `packages/views/issues/components/agent-question-card.tsx` in
 * v0.17.4-myswy.1 with mobile-native touch targets, FlashList-safe fine-grained
 * Zustand draft subscriptions, and confirmation alerts for irreversible dismiss.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AgentQuestion,
  AgentQuestionItem,
  Attachment,
  TimelineEntry,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { Markdown } from "@/lib/markdown";
import type { DownloadSource } from "@/lib/download-store";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { scaledByChoice } from "@/lib/type-appearance";
import { useFontScale } from "@/data/stores/type-appearance-store";
import { useTranslation } from "@/lib/i18n/react";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { issueKeys } from "@/data/queries/issue-keys";
import { issueTimelineOptions } from "@/data/queries/issues";
import {
  useAnswerCommentQuestion,
  useDismissCommentQuestion,
  usePendingQuestionRequest,
} from "@/data/mutations/question-comments";
import {
  questionDraftKey,
  sanitizeQuestionDraft,
  useQuestionDraftStore,
  type QuestionCardDraft,
} from "@/data/stores/question-draft-store";
import { useTimelineShared } from "./timeline-shared-context";
import { actorNameText } from "@/lib/actor-name-state";
import { isDeletedComment } from "@/lib/comment-deletion";
import {
  answerOptionLabels,
  buildQuestionAnswers,
  canSubmitQuestionCard,
  clampQuestionNote,
  MAX_QUESTION_NOTE_CHARS,
  MAX_QUESTION_OTHER_CHARS,
  MAX_TITLED_QUESTION_TABS,
  QUESTION_OTHER_OPTION,
  resolveAnswerErrorMessage,
  resolveDismissErrorMessage,
  toggleQuestionOption,
  trimQuoteBlankLines,
  updateQuestionOtherText,
} from "@/lib/agent-question";
import { cn } from "@/lib/utils";

function useResolvedActorName(
  actorType: string | null | undefined,
  actorId: string | null | undefined,
  fallback: string,
): string {
  const shared = useTimelineShared();
  const standalone = useActorLookup();
  const resolveActorName =
    shared?.actorLookup.resolveActorName ?? standalone.resolveActorName;
  const resolved = actorNameText(
    resolveActorName(
      actorType as "member" | "agent" | null | undefined,
      actorId,
    ),
  );
  return resolved || fallback;
}

function useTimelineEntryById(
  issueId: string,
  entryId: string | null | undefined,
): TimelineEntry | undefined {
  const shared = useTimelineShared();
  const storeWsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsId = shared?.wsId ?? storeWsId;
  const { data } = useQuery({
    ...issueTimelineOptions(wsId, issueId),
    enabled: Boolean(wsId && entryId),
    select: (entries) =>
      entryId ? entries.find((entry) => entry.id === entryId) : undefined,
  });
  return data;
}

/**
 * Body of an agent question comment: renders `question.text` above the card
 * using the cached Markdown engine, then branches on dismissed / answered /
 * open states.
 */
export const AgentQuestionBody = memo(function AgentQuestionBody({
  issueId,
  entry,
  question,
  attachments,
  downloadSource,
  selectable,
}: {
  issueId: string;
  entry: TimelineEntry;
  question: AgentQuestion;
  attachments: Attachment[] | undefined;
  downloadSource: DownloadSource | undefined;
  selectable?: boolean;
}) {
  const shared = useTimelineShared();
  const storeWsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsId = shared?.wsId ?? storeWsId;
  const draftKey = questionDraftKey(issueId, entry.id, wsId);
  const closed = Boolean(entry.question_dismissed || entry.question_answered_at);
  const request = usePendingQuestionRequest(entry.id);
  const qc = useQueryClient();

  // Fallback cleanup when a close arrived via a full refetch rather than a WS
  // event. Never clear while our own request is in flight (server can withdraw
  // on 503) or while the timeline query is still revalidating.
  useEffect(() => {
    if (!closed || request || !wsId) return;
    const state = qc.getQueryState(issueKeys.timeline(wsId, issueId));
    if (state?.isInvalidated || state?.fetchStatus !== "idle") return;
    useQuestionDraftStore.getState().clearCard(draftKey);
  }, [closed, request, qc, wsId, issueId, draftKey]);

  return (
    <View className="gap-2.5">
      {question.text ? (
        <Markdown
          content={question.text}
          attachments={attachments}
          selectable={selectable}
          downloadSource={downloadSource}
        />
      ) : null}
      {entry.question_dismissed ? (
        <DismissedQuestionCard question={question} />
      ) : entry.question_answered_at ? (
        <AnsweredQuestionCard
          issueId={issueId}
          entry={entry}
          question={question}
        />
      ) : (
        <OpenAgentQuestionCard
          draftKey={draftKey}
          request={request}
          issueId={issueId}
          entry={entry}
          question={question}
        />
      )}
    </View>
  );
});

const OpenAgentQuestionCard = memo(function OpenAgentQuestionCard({
  draftKey,
  request,
  issueId,
  entry,
  question,
}: {
  draftKey: string;
  request: "answer" | "dismiss" | null;
  issueId: string;
  entry: TimelineEntry;
  question: AgentQuestion;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared?.palette ?? fallbackPalette;
  const fontScale = useFontScale();
  const inputFontStyle = useMemo(
    () => ({
      fontSize: scaledByChoice(14, fontScale),
      includeFontPadding: false,
    }),
    [fontScale],
  );
  const agentName = useResolvedActorName(
    entry.actor_type,
    entry.actor_id,
    t("comment.question.defaultAgent"),
  );
  const answerMutation = useAnswerCommentQuestion(issueId);
  const dismissMutation = useDismissCommentQuestion(issueId);
  const busy = request !== null;
  const otherInputRef = useRef<TextInput>(null);

  const questions = question.questions;
  // Fine-grained per-card subscription so typing or selecting in one card
  // never re-renders sibling cards or parent timeline cells.
  const stored = useQuestionDraftStore((s) => s.cards[draftKey]);
  const { step, drafts, note = "" } = useMemo(
    () => sanitizeQuestionDraft(stored, questions),
    [stored, questions],
  );
  const current = questions[Math.min(step, questions.length - 1)]!;
  const draft = drafts[current.id];
  const multi = questions.length > 1;
  const titledTabs = questions.length <= MAX_TITLED_QUESTION_TABS;
  const isLast = step >= questions.length - 1;

  const answers = useMemo(
    () => buildQuestionAnswers(questions, drafts),
    [questions, drafts],
  );
  const answeredIds = useMemo(
    () => new Set(answers.map((a) => a.question_id)),
    [answers],
  );
  const currentAnswered = answeredIds.has(current.id);
  const unanswered = questions.length - answers.length;
  const trimmedNote = note.trim();
  const canSubmit = canSubmitQuestionCard(answers, note);

  const updateCard = useCallback(
    (updater: (prev: QuestionCardDraft) => QuestionCardDraft) => {
      const { cards, setCard } = useQuestionDraftStore.getState();
      setCard(
        draftKey,
        updater(sanitizeQuestionDraft(cards[draftKey], questions)),
      );
    },
    [draftKey, questions],
  );

  const setStep = useCallback(
    (nextStep: number) => {
      const clamped = Math.min(Math.max(0, nextStep), questions.length - 1);
      if (clamped === step) return;
      void Haptics.selectionAsync().catch(() => {});
      updateCard((prev) => ({ ...prev, step: clamped }));
    },
    [questions.length, step, updateCard],
  );

  const handleToggleOption = useCallback(
    (optionId: string) => {
      if (busy) return;
      void Haptics.selectionAsync().catch(() => {});
      let selectingOther = false;
      updateCard((prev) => {
        const nextDraft = toggleQuestionOption(
          current,
          prev.drafts[current.id],
          optionId,
        );
        selectingOther =
          optionId === QUESTION_OTHER_OPTION &&
          nextDraft.selected.includes(QUESTION_OTHER_OPTION);
        return {
          ...prev,
          drafts: { ...prev.drafts, [current.id]: nextDraft },
        };
      });
      if (selectingOther) {
        requestAnimationFrame(() => otherInputRef.current?.focus());
      }
    },
    [busy, current, updateCard],
  );

  const handleOtherTextChange = useCallback(
    (value: string) => {
      if (busy) return;
      updateCard((prev) => ({
        ...prev,
        drafts: {
          ...prev.drafts,
          [current.id]: updateQuestionOtherText(
            current,
            prev.drafts[current.id],
            value,
          ),
        },
      }));
    },
    [busy, current, updateCard],
  );

  const handleNoteChange = useCallback(
    (value: string) => {
      if (busy) return;
      const clamped = clampQuestionNote(value);
      updateCard((prev) => ({ ...prev, note: clamped }));
    },
    [busy, updateCard],
  );

  const handleSubmit = useCallback(() => {
    if (!canSubmit || busy) return;
    answerMutation
      .mutateAsync({
        commentId: entry.id,
        answers,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      })
      .then(
        (result) => {
          if (result.agent_started === false) {
            Alert.alert(
              t("comment.question.savedTitle"),
              t("comment.question.savedNotStarted", { name: agentName }),
            );
          }
        },
        (err: unknown) => {
          Alert.alert(
            t("comment.question.errorTitle"),
            resolveAnswerErrorMessage(err, agentName, t),
          );
        },
      );
  }, [
    canSubmit,
    busy,
    answerMutation,
    entry.id,
    answers,
    trimmedNote,
    agentName,
    t,
  ]);

  const executeDismiss = useCallback(() => {
    if (busy) return;
    dismissMutation.mutateAsync(entry.id).catch((err: unknown) => {
      Alert.alert(
        t("comment.question.dismissErrorTitle"),
        resolveDismissErrorMessage(err, agentName, t),
      );
    });
  }, [busy, dismissMutation, entry.id, agentName, t]);

  const handleDismissPress = useCallback(() => {
    if (busy) return;
    Alert.alert(
      multi
        ? t("comment.question.dismissAllConfirmTitle")
        : t("comment.question.dismissConfirmTitle"),
      t("comment.question.dismissHint", { name: agentName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: multi
            ? t("comment.question.dismissAll")
            : t("comment.question.dismiss"),
          style: "destructive",
          onPress: executeDismiss,
        },
      ],
    );
  }, [busy, multi, agentName, executeDismiss, t]);

  const dismissButton = (
    <Pressable
      onPress={handleDismissPress}
      disabled={busy}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={
        multi
          ? t("comment.question.dismissAll")
          : t("comment.question.dismiss")
      }
      className={cn(
        "flex-row items-center gap-1 rounded-md px-2 py-1 active:bg-muted",
        busy && "opacity-50",
      )}
    >
      {request === "dismiss" ? (
        <ActivityIndicator size="small" color={palette.mutedForeground} />
      ) : null}
      <Text className="text-caption font-medium text-muted-foreground">
        {multi
          ? t("comment.question.dismissAll")
          : t("comment.question.dismiss")}
      </Text>
    </Pressable>
  );

  const otherSelected =
    draft?.selected.includes(QUESTION_OTHER_OPTION) ?? false;

  return (
    <View className="mt-1 overflow-hidden rounded-xl border border-border bg-background">
      {multi ? (
        <View className="flex-row items-center gap-1.5 border-b border-border/60 px-2.5 py-2">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 4, alignItems: "center" }}
            className="flex-1"
          >
            {questions.map((q, index) => {
              const done = answeredIds.has(q.id);
              const active = index === step;
              return (
                <Pressable
                  key={q.id}
                  onPress={() => setStep(index)}
                  disabled={busy}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${index + 1}. ${q.title}`}
                  className={cn(
                    "flex-row items-center justify-center rounded-md active:opacity-70",
                    titledTabs ? "h-7 max-w-[140px] gap-1 px-2" : "h-7 w-7",
                    active ? "bg-muted" : "bg-transparent",
                  )}
                >
                  {done ? (
                    <Ionicons
                      name="checkmark"
                      size={13}
                      color={palette.success}
                    />
                  ) : (
                    <Text
                      className={cn(
                        "text-caption font-medium",
                        active ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {index + 1}
                    </Text>
                  )}
                  {titledTabs ? (
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      className={cn(
                        "shrink text-caption font-medium",
                        active ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {q.title}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <View className="shrink-0 flex-row items-center gap-1">
            <Text className="text-micro font-medium text-muted-foreground">
              {step + 1} / {questions.length}
            </Text>
            {dismissButton}
          </View>
        </View>
      ) : null}

      <View className="px-3 pt-3 pb-2.5">
        <View className="flex-row items-start gap-2">
          <Text className="flex-1 text-body font-semibold text-foreground">
            {current.title}
          </Text>
          {!multi ? dismissButton : null}
        </View>
        {current.description || current.type === "multiple" ? (
          <Text className="mt-1 text-caption text-muted-foreground">
            {current.description ?? ""}
            {current.type === "multiple"
              ? `${current.description ? " " : ""}${t("comment.question.multipleHint")}`
              : ""}
          </Text>
        ) : null}

        <View
          className="mt-2.5 gap-1.5"
          accessibilityRole={current.type === "single" ? "radiogroup" : "none"}
          accessibilityLabel={current.title}
        >
          {current.options.map((opt) => (
            <QuestionOptionRow
              key={opt.id}
              kind={current.type}
              label={opt.label}
              description={opt.description}
              recommended={opt.recommended}
              selected={draft?.selected.includes(opt.id) ?? false}
              disabled={busy}
              onSelect={() => handleToggleOption(opt.id)}
              palette={palette}
            />
          ))}
          {current.allow_other ? (
            <QuestionOptionRow
              kind={current.type}
              label={t("comment.question.other")}
              selected={otherSelected}
              disabled={busy}
              onSelect={() => handleToggleOption(QUESTION_OTHER_OPTION)}
              palette={palette}
            >
              {otherSelected || (draft?.other.length ?? 0) > 0 ? (
                <TextInput
                  ref={otherInputRef}
                  value={draft?.other ?? ""}
                  editable={!busy}
                  maxLength={MAX_QUESTION_OTHER_CHARS}
                  onChangeText={handleOtherTextChange}
                  placeholder={t("comment.question.otherPlaceholder")}
                  placeholderTextColor={palette.mutedForeground}
                  accessibilityLabel={t("comment.question.otherPlaceholder")}
                  style={inputFontStyle}
                  className="mt-2 min-h-[38px] rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              ) : null}
            </QuestionOptionRow>
          ) : null}
        </View>
      </View>

      <View className="border-t border-border/60 bg-muted/25 px-3 py-2">
        <TextInput
          value={note}
          editable={!busy}
          multiline
          maxLength={MAX_QUESTION_NOTE_CHARS}
          onChangeText={handleNoteChange}
          placeholder={t("comment.question.notePlaceholder")}
          placeholderTextColor={palette.mutedForeground}
          accessibilityLabel={t("comment.question.noteLabel")}
          textAlignVertical="top"
          style={inputFontStyle}
          className="max-h-28 min-h-[36px] text-foreground"
        />
      </View>

      <View className="gap-2 border-t border-border/60 px-3 py-2.5">
        <View className="flex-row items-center gap-1.5">
          <ActorAvatar
            type={entry.actor_type as "member" | "agent"}
            id={entry.actor_id}
            size={18}
          />
          <Text
            numberOfLines={2}
            className="flex-1 text-caption text-muted-foreground"
          >
            {canSubmit && unanswered > 0
              ? t(
                  unanswered === 1
                    ? "comment.question.unansweredHint_one"
                    : "comment.question.unansweredHint_other",
                  { count: unanswered, name: agentName },
                )
              : t("comment.question.continues", { name: agentName })}
          </Text>
        </View>

        <View className="flex-row flex-wrap items-center justify-end gap-1.5">
          {multi && step > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onPress={() => setStep(step - 1)}
            >
              <Text>{t("comment.question.previous")}</Text>
            </Button>
          ) : null}
          {!isLast && canSubmit ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onPress={handleSubmit}
            >
              {request === "answer" ? (
                <ActivityIndicator size="small" color={palette.foreground} />
              ) : null}
              <Text>{t("comment.question.submit")}</Text>
            </Button>
          ) : null}
          {!isLast ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => setStep(step + 1)}
            >
              <Text>
                {currentAnswered
                  ? t("comment.question.next")
                  : t("comment.question.skip")}
              </Text>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="default"
              disabled={!canSubmit || busy}
              onPress={handleSubmit}
            >
              {request === "answer" ? (
                <ActivityIndicator
                  size="small"
                  color={palette.primaryForeground}
                />
              ) : null}
              <Text>{t("comment.question.submit")}</Text>
            </Button>
          )}
        </View>
      </View>
    </View>
  );
});

const QuestionOptionRow = memo(function QuestionOptionRow({
  kind,
  label,
  description,
  recommended,
  selected,
  disabled,
  onSelect,
  palette,
  children,
}: {
  kind: "single" | "multiple";
  label: string;
  description?: string;
  recommended?: boolean;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  palette: ReturnType<typeof useThemePalette>;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onSelect}
      disabled={disabled}
      accessibilityRole={kind === "single" ? "radio" : "checkbox"}
      accessibilityState={{ checked: selected, disabled }}
      className={cn(
        "min-h-[44px] flex-row items-start gap-2.5 rounded-lg border px-3 py-2.5 active:opacity-80",
        selected
          ? "border-brand/50 bg-brand/10"
          : "border-border/60 bg-surface-1/50",
        disabled && "opacity-60",
      )}
    >
      <View
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0 items-center justify-center border",
          kind === "single" ? "rounded-full" : "rounded-[4px]",
          selected
            ? "border-brand bg-brand"
            : "border-muted-foreground/50 bg-background",
        )}
      >
        {selected ? (
          kind === "single" ? (
            <View className="h-1.5 w-1.5 rounded-full bg-brand-foreground" />
          ) : (
            <Ionicons
              name="checkmark"
              size={11}
              color={palette.brandForeground}
            />
          )
        ) : null}
      </View>
      <View className="min-w-0 flex-1">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className="text-body font-medium text-foreground">{label}</Text>
          {recommended ? (
            <View className="rounded bg-muted px-1.5 py-0.5">
              <Text className="text-micro font-medium text-muted-foreground">
                {t("comment.question.recommended")}
              </Text>
            </View>
          ) : null}
        </View>
        {description ? (
          <Text className="mt-0.5 text-caption text-muted-foreground">
            {description}
          </Text>
        ) : null}
        {children}
      </View>
    </Pressable>
  );
});

const CollapsedQuestionCard = memo(function CollapsedQuestionCard({
  icon,
  summary,
  question,
  renderValue,
  extraRows,
}: {
  icon: React.ReactNode;
  summary: string;
  question: AgentQuestion;
  renderValue: (q: AgentQuestionItem) => React.ReactNode;
  extraRows?: { label: string; value: string }[];
}) {
  const [open, setOpen] = useState(false);
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared?.palette ?? fallbackPalette;

  const titlesSummary = useMemo(
    () => question.questions.map((q) => q.title).join(" · "),
    [question.questions],
  );

  const toggleOpen = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((prev) => !prev);
  }, []);

  return (
    <View className="mt-1 overflow-hidden rounded-xl border border-border/70 bg-muted/40">
      <Pressable
        onPress={toggleOpen}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="min-h-[42px] flex-row items-center gap-2 px-3 py-2.5 active:opacity-70"
      >
        {icon}
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          className="flex-1 text-caption text-muted-foreground"
        >
          {summary} · {titlesSummary}
        </Text>
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={14}
          color={palette.mutedForeground}
        />
      </Pressable>
      {open ? (
        <View className="gap-2 border-t border-border/60 px-3 py-2.5">
          {question.questions.map((q) => (
            <View key={q.id} className="gap-0.5">
              <Text className="text-caption font-medium text-muted-foreground">
                {q.title}
              </Text>
              <View>{renderValue(q)}</View>
            </View>
          ))}
          {extraRows?.map((row) => (
            <View key={row.label} className="gap-0.5">
              <Text className="text-caption font-medium text-muted-foreground">
                {row.label}
              </Text>
              <Text className="text-body text-foreground">{row.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
});

const DismissedQuestionCard = memo(function DismissedQuestionCard({
  question,
}: {
  question: AgentQuestion;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared?.palette ?? fallbackPalette;
  const separator = t("comment.question.listSeparator");

  return (
    <CollapsedQuestionCard
      icon={
        <Ionicons
          name="ban-outline"
          size={15}
          color={palette.mutedForeground}
        />
      }
      summary={t("comment.question.dismissed")}
      question={question}
      renderValue={(q) => (
        <Text className="text-body text-foreground">
          {q.options.map((o) => o.label).join(separator)}
        </Text>
      )}
    />
  );
});

const AnsweredQuestionCard = memo(function AnsweredQuestionCard({
  issueId,
  entry,
  question,
}: {
  issueId: string;
  entry: TimelineEntry;
  question: AgentQuestion;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared?.palette ?? fallbackPalette;
  const answerEntry = useTimelineEntryById(
    issueId,
    entry.question_answer_comment_id,
  );
  const answers =
    answerEntry && !isDeletedComment(answerEntry)
      ? answerEntry.question_answer?.answers
      : undefined;
  const note =
    answerEntry && !isDeletedComment(answerEntry)
      ? answerEntry.question_answer?.note
      : undefined;
  const answeredBy = useResolvedActorName(
    answerEntry?.actor_type,
    answerEntry?.actor_id,
    "",
  );
  const separator = t("comment.question.listSeparator");

  const summary = answeredBy
    ? t("comment.question.answeredBy", { name: answeredBy })
    : t("comment.question.answered");

  return (
    <CollapsedQuestionCard
      icon={
        <Ionicons
          name="checkmark-circle"
          size={15}
          color={palette.success}
        />
      }
      summary={summary}
      question={question}
      renderValue={(q) => {
        if (!answers) {
          return <Text className="text-body text-muted-foreground">—</Text>;
        }
        const joined = answerOptionLabels(
          q,
          answers.find((a) => a.question_id === q.id),
        ).join(separator);
        if (!joined) {
          return (
            <Text className="text-body text-muted-foreground">
              {t("comment.question.notAnswered")}
            </Text>
          );
        }
        return <Text className="text-body text-foreground">{joined}</Text>;
      }}
      extraRows={
        note
          ? [{ label: t("comment.question.noteLabel"), value: note }]
          : undefined
      }
    />
  );
});

/**
 * Structured Q&A summary for a member's answer comment. Falls back gracefully
 * to `entry.content` Markdown when the original question is not in cache.
 */
export const AgentQuestionAnswerBody = memo(function AgentQuestionAnswerBody({
  issueId,
  entry,
  attachments,
  downloadSource,
  selectable,
}: {
  issueId: string;
  entry: TimelineEntry;
  attachments: Attachment[] | undefined;
  downloadSource: DownloadSource | undefined;
  selectable?: boolean;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared?.palette ?? fallbackPalette;
  const questionEntry = useTimelineEntryById(
    issueId,
    entry.question_answer?.question_comment_id,
  );
  const question = questionEntry?.question;
  const asker = useResolvedActorName(
    questionEntry?.actor_type,
    questionEntry?.actor_id,
    t("comment.question.defaultAgent"),
  );

  if (!question?.questions?.length || !entry.question_answer) {
    return entry.content ? (
      <Markdown
        content={entry.content}
        attachments={attachments}
        selectable={selectable}
        downloadSource={downloadSource}
      />
    ) : null;
  }

  const separator = t("comment.question.listSeparator");
  const { answers, annotations, note } = entry.question_answer;

  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-1.5">
        <Ionicons
          name="return-up-back"
          size={13}
          color={palette.mutedForeground}
        />
        <Text className="text-caption text-muted-foreground">
          {t("comment.question.answeredQuestionOf", { name: asker })}
        </Text>
      </View>

      <View className="gap-1">
        {question.questions.map((q) => {
          const joined = answerOptionLabels(
            q,
            answers.find((a) => a.question_id === q.id),
          ).join(separator);
          return (
            <Text key={q.id} className="text-body text-foreground">
              {question.questions.length > 1 ? (
                <Text className="text-body text-muted-foreground">
                  {q.title} ·{" "}
                </Text>
              ) : null}
              {joined ? (
                joined
              ) : (
                <Text className="text-body text-muted-foreground">
                  {t("comment.question.notAnswered")}
                </Text>
              )}
            </Text>
          );
        })}
      </View>

      {annotations && annotations.length > 0 ? (
        <View className="gap-2.5 border-t border-border/60 pt-2">
          {annotations.map((ann, idx) => (
            <View key={idx} className="gap-1">
              <View className="border-l-2 border-border pl-2.5">
                <Text className="text-caption text-muted-foreground">
                  {trimQuoteBlankLines(ann.quote)}
                </Text>
              </View>
              <Markdown
                content={ann.note}
                attachments={attachments}
                selectable={selectable}
                downloadSource={downloadSource}
              />
            </View>
          ))}
        </View>
      ) : null}

      {note ? (
        <View className="gap-0.5 border-t border-border/60 pt-2">
          <Text className="text-caption text-muted-foreground">
            {t("comment.question.noteLabel")}
          </Text>
          <Text className="text-body text-foreground">{note}</Text>
        </View>
      ) : null}
    </View>
  );
});
