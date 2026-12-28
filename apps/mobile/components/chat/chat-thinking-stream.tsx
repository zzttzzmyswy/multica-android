/**
 * Unified card-less Chat Thinking Stream / WorkLog (aligned with Web
 * `packages/views/chat/components/chat-thinking-stream.tsx` — MUL-11779 / 6e3241a5c4).
 *
 * Replaces the previously split `StatusPill` + `ChatTimeline` with one single
 * timeline surface:
 *   - Pre-stream stages (`queued`, `starting_up`, `retrying`, `offline`,
 *     `reconnecting`, `waiting_local_directory`), live thinking/tool steps, and
 *     settled turns (`Worked for Xs`) transition in one instance without
 *     duplicate elapsed timers.
 *   - Web search & consecutive file reads aggregate into tappable
 *     `ThinkingSourceChip` pills (first 3 inline, remainder behind `+N more`;
 *     zero third-party network icon requests).
 *   - Active phase (`isActivePhase`) opens by default with a bounded tail
 *     (`LIVE_VISIBLE_TAIL_STEPS = 6`) so long runs never trap nested scrolls,
 *     and auto-collapses smoothly once final answer prose begins streaming —
 *     unless the reader manually toggled it (remembered per `sessionId` +
 *     `foldKey`).
 *   - Tapping any inspectable step or file chip opens a clean bottom sheet
 *     with redacted command / args / output / full thinking text + copy.
 *   - Interrupted/failed turns omit the completion check row and render
 *     chronologically above the failure card.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  View,
  type TextStyle,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import type { AgentAvailability } from "@multica/core/agents";
import type {
  Attachment,
  ChatPendingTask,
  TaskMessagePayload,
} from "@multica/core/types";
import type { TimelineItem } from "@multica/core/task-transcript";
import { Text } from "@/components/ui/text";
import { Markdown } from "@/lib/markdown";
import { formatElapsedSecs } from "@/lib/format-elapsed";
import { useTranslation } from "@/lib/i18n/react";
import {
  motionDuration,
  useAppearanceA11y,
} from "@/lib/appearance-a11y-runtime";
import { shouldRepeatMotion } from "@/lib/appearance-a11y";
import {
  LIVE_VISIBLE_TAIL_STEPS,
  buildThinkingEntries,
  effectiveTaskStatus,
  formatInspectableStepDetail,
  pickStageKeys,
  type ChatStageKey,
  type ChatToolKey,
  type StepInspectionDetail,
  type ThinkingSourceChip,
  type ThinkingStepEntry,
  type ThinkingStepLabels,
} from "@/lib/chat-thinking-steps";
import {
  getSavedWorkLogOpen,
  resolveWorkLogInitialOpen,
  saveWorkLogOpen,
} from "@/lib/chat-worklog-memory";
import { cn } from "@/lib/utils";

const PIXEL_DELAYS = [0, 120, 240, 120, 240, 360, 240, 360, 480] as const;
const TABULAR_NUMS: TextStyle = { fontVariant: ["tabular-nums"] };

const STAGE_KEY_TO_I18N: Record<ChatStageKey, string> = {
  offline: "status.offline",
  reconnecting: "status.reconnecting",
  retrying: "status.retrying",
  queued: "status.queued",
  waiting_local_directory: "chat.worklog.stageWaitingLocalDirectory",
  starting_up: "status.startingUp",
  thinking: "status.thinking",
  typing: "status.typing",
};

const TOOL_KEY_TO_I18N: Record<ChatToolKey, string> = {
  running_command: "tool.command",
  reading_files: "tool.reading",
  searching_code: "tool.searchingCode",
  making_edits: "tool.makingEdits",
  searching_web: "tool.searchingWeb",
  fallback: "status.working",
};

export interface ChatThinkingStreamProps {
  /** Session identifier for remembering user-toggled folds across switches. */
  sessionId?: string | null;
  /** Stable fold key (`taskId` or `messageId`). */
  foldKey: string;
  /** Prepared process timeline items (empty during pre-stream). */
  items: readonly TimelineItem[];
  /** Raw task messages for stage resolution while live. */
  rawTaskMessages?: readonly TaskMessagePayload[];
  /** Active pending task snapshot for pre-stream & live timer anchor. */
  pendingTask?: ChatPendingTask | null;
  /** Agent presence for offline / reconnecting hints. */
  availability?: AgentAvailability;
  /** True while the turn has not yet persisted as a ChatMessage. */
  isStreaming: boolean;
  /** True while actively thinking/calling tools before final answer prose streams. */
  isActivePhase: boolean;
  attachments?: Attachment[];
  /** Server-persisted wall-clock duration on settled turns. */
  elapsedMs?: number | null;
  /** Server-authoritative task start timestamp for the live timer. */
  startedAt?: string | null;
  /** Auto-expand by default (e.g. interrupted/stopped turns). */
  defaultExpanded?: boolean;
  /** Suppress the "Finished thinking" row on failed/cancelled turns. */
  interrupted?: boolean;
}

export const ChatThinkingStream = memo(function ChatThinkingStream({
  sessionId,
  foldKey,
  items,
  rawTaskMessages,
  pendingTask,
  availability,
  isStreaming,
  isActivePhase,
  attachments,
  elapsedMs,
  startedAt,
  defaultExpanded = false,
  interrupted = false,
}: ChatThinkingStreamProps) {
  const { t } = useTranslation();
  const { theme, reduceMotion } = useAppearanceA11y();

  const stepLabels = useMemo<ThinkingStepLabels>(
    () => ({
      morePaths: (path, extra) =>
        t("chat.worklog.morePaths", { path, extra }),
      searchWeb: (query) => t("chat.worklog.stepSearchWeb", { query }),
      searchWebActive: (query) =>
        t("chat.worklog.stepSearchWebActive", { query }),
      searchWebFallback: t("tool.searchingWeb"),
      readFiles: (count) => t("chat.worklog.stepReadFiles", { count }),
      readFile: (target) => t("chat.worklog.stepReadFile", { target }),
      searchCode: (query) => t("chat.worklog.stepSearchCode", { query }),
      runCommand: (command) => t("chat.worklog.stepRunCommand", { command }),
      editTarget: (target) => t("chat.worklog.stepEditTarget", { target }),
    }),
    [t],
  );

  const { entries, stepCount } = useMemo(
    () => buildThinkingEntries(items, stepLabels),
    [items, stepLabels],
  );
  const hasSteps = entries.length > 0;

  const [open, setOpen] = useState<boolean>(() =>
    resolveWorkLogInitialOpen({
      sessionId,
      foldKey,
      defaultExpanded,
      isActivePhase,
      hasSteps,
    }),
  );

  const userToggledRef = useRef(
    getSavedWorkLogOpen(sessionId, foldKey) !== undefined,
  );
  const prevActiveWithStepsRef = useRef(isActivePhase && hasSteps);
  const prevFoldKeyRef = useRef(foldKey);

  // Reset fold memory lookup if recycled cell receives a different foldKey.
  if (prevFoldKeyRef.current !== foldKey) {
    prevFoldKeyRef.current = foldKey;
    const saved = getSavedWorkLogOpen(sessionId, foldKey);
    userToggledRef.current = saved !== undefined;
    prevActiveWithStepsRef.current = isActivePhase && hasSteps;
    const nextInit = resolveWorkLogInitialOpen({
      sessionId,
      foldKey,
      defaultExpanded,
      isActivePhase,
      hasSteps,
    });
    if (nextInit !== open) setOpen(nextInit);
  }

  useEffect(() => {
    const nowActiveWithSteps = isActivePhase && hasSteps;
    const wasActiveWithSteps = prevActiveWithStepsRef.current;
    prevActiveWithStepsRef.current = nowActiveWithSteps;
    if (userToggledRef.current) return;
    if (defaultExpanded) {
      setOpen(true);
      return;
    }
    if (nowActiveWithSteps && !wasActiveWithSteps) {
      setOpen(true);
    } else if (!isActivePhase && wasActiveWithSteps) {
      setOpen(false);
    }
  }, [defaultExpanded, hasSteps, isActivePhase]);

  const handleToggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      userToggledRef.current = true;
      saveWorkLogOpen(sessionId, foldKey, next);
      return next;
    });
  }, [sessionId, foldKey]);

  // Monotonic elapsed clock anchored once per foldKey.
  const anchorRef = useRef<{ key: string; ms: number }>({
    key: "",
    ms: Date.now(),
  });
  if (anchorRef.current.key !== foldKey) {
    const startCandidate = startedAt ?? pendingTask?.created_at;
    const parsed = startCandidate ? Date.parse(startCandidate) : Number.NaN;
    const itemTs = items[0]?.created_at
      ? Date.parse(items[0].created_at)
      : Number.NaN;
    anchorRef.current = {
      key: foldKey,
      ms: Number.isFinite(parsed)
        ? parsed
        : Number.isFinite(itemTs)
          ? itemTs
          : Date.now(),
    };
  }
  const [now, setNow] = useState(() => Date.now());
  const frozenElapsedSecsRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isActivePhase) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isActivePhase]);

  const liveElapsedSecs = Math.max(
    0,
    Math.floor((now - anchorRef.current.ms) / 1000),
  );
  if (isActivePhase) {
    frozenElapsedSecsRef.current = liveElapsedSecs;
  }

  const stageSource = rawTaskMessages ?? items;
  const effectiveStatus = effectiveTaskStatus(
    pendingTask?.status ?? (isStreaming ? "running" : undefined),
    stageSource,
  );
  const stageDecision = pickStageKeys(effectiveStatus, stageSource, availability);
  const stageLabel = useMemo(() => {
    if (stageDecision.toolKey) {
      return t(TOOL_KEY_TO_I18N[stageDecision.toolKey]);
    }
    const reason =
      effectiveStatus === "waiting_local_directory"
        ? pendingTask?.wait_reason?.trim()
        : undefined;
    if (stageDecision.needsWaitReason && reason) {
      return t("chat.worklog.stageWaitingLocalDirectoryReason", { reason });
    }
    return t(STAGE_KEY_TO_I18N[stageDecision.stageKey]);
  }, [stageDecision, effectiveStatus, pendingTask?.wait_reason, t]);

  const settledElapsedSecs = useMemo(() => {
    if (elapsedMs != null && elapsedMs > 0) {
      return Math.max(1, Math.round(elapsedMs / 1000));
    }
    if (isStreaming && !isActivePhase && frozenElapsedSecsRef.current != null) {
      return Math.max(1, frozenElapsedSecsRef.current);
    }
    return null;
  }, [elapsedMs, isActivePhase, isStreaming]);

  const stepCountLabel =
    stepCount === 1
      ? t("chat.oneStep")
      : t("chat.nSteps", { count: stepCount });
  const settledHeaderLabel =
    settledElapsedSecs != null
      ? t("chat.worklog.workedFor", {
          elapsed: formatElapsedSecs(settledElapsedSecs),
        })
      : stepCountLabel;

  const activeEntryKeys = useMemo(() => {
    const active = new Set<string>();
    if (!isActivePhase || stageDecision.static) return active;
    for (const entry of entries) {
      if ((entry.kind === "search" || entry.kind === "step") && entry.running) {
        active.add(entry.key);
      }
    }
    if (active.size > 0) return active;
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (entry.kind === "search" || entry.kind === "step") {
        active.add(entry.key);
        break;
      }
    }
    return active;
  }, [entries, isActivePhase, stageDecision.static]);

  const [showEarlierLive, setShowEarlierLive] = useState(false);
  const hiddenEarlierCount =
    isActivePhase && !showEarlierLive && entries.length > LIVE_VISIBLE_TAIL_STEPS
      ? entries.length - LIVE_VISIBLE_TAIL_STEPS
      : 0;
  const visibleEntries =
    hiddenEarlierCount > 0 ? entries.slice(hiddenEarlierCount) : entries;

  const showDoneRow = !isActivePhase && !interrupted && hasSteps;

  const markMode: "live" | "settled" | "static" = isActivePhase
    ? stageDecision.static
      ? "static"
      : "live"
    : "settled";

  const [inspectDetail, setInspectDetail] =
    useState<StepInspectionDetail | null>(null);

  const handleInspect = useCallback(
    (entry: ThinkingStepEntry, callSeq?: number | null) => {
      const detail = formatInspectableStepDetail(entry, callSeq);
      if (detail) {
        setInspectDetail(detail);
      }
    },
    [],
  );

  // Pre-stream state: render unified header alone without an empty accordion body.
  if (!hasSteps) {
    if (!isStreaming && !pendingTask?.task_id) return null;
    return (
      <View
        className="flex-row items-center gap-2 py-0.5"
        accessibilityLiveRegion="polite"
      >
        <PixelMark mode={markMode} reduceMotion={reduceMotion} />
        <Text
          className="shrink text-caption font-medium text-muted-foreground"
          numberOfLines={1}
        >
          {stageLabel}
        </Text>
        <Text
          className="shrink-0 text-caption text-muted-foreground/70"
          style={TABULAR_NUMS}
        >
          {formatElapsedSecs(liveElapsedSecs)}
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-1">
      <Pressable
        onPress={handleToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={
          isActivePhase
            ? `${stageLabel}, ${stepCountLabel}`
            : `${settledHeaderLabel}, ${stepCountLabel}`
        }
        className="flex-row items-center gap-2 py-0.5 active:opacity-70"
      >
        <PixelMark mode={markMode} reduceMotion={reduceMotion} />
        {isActivePhase ? (
          <>
            <Text
              className="shrink text-caption font-medium text-foreground"
              numberOfLines={1}
            >
              {stageLabel}
            </Text>
            <Text
              className="shrink-0 text-caption text-muted-foreground/70"
              style={TABULAR_NUMS}
            >
              {formatElapsedSecs(liveElapsedSecs)}
            </Text>
          </>
        ) : (
          <Text
            className="shrink text-caption font-medium text-foreground"
            numberOfLines={1}
          >
            {settledHeaderLabel}
          </Text>
        )}
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={13}
          color={theme.mutedForeground}
        />
      </Pressable>

      {open ? (
        <View className="pl-1 pt-0.5">
          {hiddenEarlierCount > 0 ? (
            <View className="flex-row items-center gap-2.5 pb-1.5">
              <View className="w-4 items-center">
                <View className="size-1.5 rounded-full bg-muted-foreground/40" />
              </View>
              <Pressable
                onPress={() => setShowEarlierLive(true)}
                hitSlop={6}
                accessibilityRole="button"
                className="active:opacity-70"
              >
                <Text className="text-caption text-muted-foreground">
                  {t("chat.worklog.earlierSteps", {
                    count: hiddenEarlierCount,
                  })}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {visibleEntries.map((entry, idx) => {
            const isLastRow = !showDoneRow && idx === visibleEntries.length - 1;
            return (
              <ThinkingStepRow
                key={entry.key}
                entry={entry}
                isActive={activeEntryKeys.has(entry.key)}
                isLast={isLastRow}
                attachments={attachments}
                onInspect={handleInspect}
              />
            );
          })}

          {showDoneRow ? (
            <View className="flex-row items-center gap-2.5 pt-0.5">
              <View className="w-4 items-center">
                <Ionicons
                  name="checkmark-circle"
                  size={14}
                  color={theme.brand}
                />
              </View>
              <Text className="text-caption font-medium text-foreground">
                {t("chat.worklog.finishedThinking")}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <StepInspectModal
        detail={inspectDetail}
        onClose={() => setInspectDetail(null)}
      />
    </View>
  );
});

/* -------------------------------------------------------------------------- */
/* Visual Primitives                                                          */
/* -------------------------------------------------------------------------- */

function PixelMark({
  mode,
  reduceMotion,
}: {
  mode: "live" | "settled" | "static";
  reduceMotion: boolean;
}) {
  const { theme } = useAppearanceA11y();
  const animate = mode === "live" && shouldRepeatMotion(reduceMotion);
  return (
    <View
      className="flex-row flex-wrap"
      style={{ width: 12, height: 12, gap: 1.5 }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {PIXEL_DELAYS.map((delay, idx) => (
        <PixelDot
          key={idx}
          delay={delay}
          animate={animate}
          reduceMotion={reduceMotion}
          color={
            mode === "static" ? theme.mutedForeground : theme.foreground
          }
          baseOpacity={mode === "settled" ? 0.55 : mode === "static" ? 0.4 : 0.35}
        />
      ))}
    </View>
  );
}

function PixelDot({
  delay,
  animate,
  reduceMotion,
  color,
  baseOpacity,
}: {
  delay: number;
  animate: boolean;
  reduceMotion: boolean;
  color: string;
  baseOpacity: number;
}) {
  const opacity = useSharedValue(baseOpacity);

  useEffect(() => {
    if (!animate) {
      cancelAnimation(opacity);
      opacity.value = baseOpacity;
      return;
    }
    const dur = motionDuration(380, reduceMotion);
    opacity.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: dur }),
          withTiming(0.25, { duration: dur }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(opacity);
  }, [animate, baseOpacity, delay, opacity, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[
        style,
        {
          width: 3,
          height: 3,
          borderRadius: 0.75,
          backgroundColor: color,
        },
      ]}
    />
  );
}

function SourceChipView({
  chip,
  onPressFile,
}: {
  chip: ThinkingSourceChip;
  onPressFile?: () => void;
}) {
  const { theme } = useAppearanceA11y();
  const handlePress = () => {
    if (chip.href) {
      Linking.openURL(chip.href).catch(() => {});
    } else {
      onPressFile?.();
    }
  };
  const interactive = Boolean(chip.href || onPressFile);

  const inner = (
    <View className="flex-row items-center gap-1.5 rounded-md border border-border bg-secondary/50 px-2 py-1 max-w-[220px]">
      <View className="size-4 shrink-0 items-center justify-center rounded-sm bg-muted">
        {chip.kind === "file" ? (
          <Ionicons
            name="document-text-outline"
            size={10}
            color={theme.mutedForeground}
          />
        ) : chip.badge ? (
          <Text className="text-micro font-semibold text-muted-foreground">
            {chip.badge}
          </Text>
        ) : (
          <Ionicons
            name="globe-outline"
            size={10}
            color={theme.mutedForeground}
          />
        )}
      </View>
      <Text
        className="shrink text-caption text-muted-foreground"
        numberOfLines={1}
      >
        {chip.label}
      </Text>
    </View>
  );

  if (!interactive) return inner;
  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole={chip.href ? "link" : "button"}
      accessibilityLabel={chip.tooltip ?? chip.label}
      className="active:opacity-70"
    >
      {inner}
    </Pressable>
  );
}

/* -------------------------------------------------------------------------- */
/* Step Row                                                                   */
/* -------------------------------------------------------------------------- */

function ThinkingStepRow({
  entry,
  isActive,
  isLast,
  attachments,
  onInspect,
}: {
  entry: ThinkingStepEntry;
  isActive: boolean;
  isLast: boolean;
  attachments?: Attachment[];
  onInspect: (entry: ThinkingStepEntry, callSeq?: number | null) => void;
}) {
  const { t } = useTranslation();
  const { theme } = useAppearanceA11y();
  const [sourcesExpanded, setSourcesExpanded] = useState(false);

  const rail = (node: React.ReactNode) => (
    <View className="flex-row items-stretch gap-2.5">
      <View className="w-4 items-center">
        <View className="h-5 items-center justify-center">{node}</View>
        {!isLast ? (
          <View className="w-px flex-1 bg-border/80 my-0.5" />
        ) : null}
      </View>
      <View className={cn("flex-1 min-w-0", !isLast && "pb-2")}>
        {/* child injected below */}
      </View>
    </View>
  );
  void rail;

  if (entry.kind === "error") {
    return (
      <View className="flex-row items-stretch gap-2.5">
        <View className="w-4 items-center">
          <View className="h-5 items-center justify-center">
            <Ionicons
              name="alert-circle"
              size={13}
              color={theme.destructive}
            />
          </View>
          {!isLast ? <View className="w-px flex-1 bg-border/80 my-0.5" /> : null}
        </View>
        <View className={cn("flex-1 min-w-0", !isLast && "pb-2")}>
          <Text className="text-caption text-destructive">{entry.content}</Text>
        </View>
      </View>
    );
  }

  if (entry.kind === "narration") {
    return (
      <View className="flex-row items-stretch gap-2.5">
        <View className="w-4 items-center">
          <View className="h-5 items-center justify-center">
            <View className="size-1.5 rounded-full bg-muted-foreground/45" />
          </View>
          {!isLast ? <View className="w-px flex-1 bg-border/80 my-0.5" /> : null}
        </View>
        <View className={cn("flex-1 min-w-0", !isLast && "pb-2")}>
          <Markdown content={entry.content} attachments={attachments} compact />
        </View>
      </View>
    );
  }

  const label =
    entry.kind === "search" && isActive && entry.activeLabel
      ? entry.activeLabel
      : entry.label;
  const visibleChips =
    entry.kind === "search"
      ? [
          ...entry.sources,
          ...(sourcesExpanded ? entry.moreSources : []),
        ]
      : [];

  const nodeIcon =
    entry.kind === "search" ? (
      <Ionicons
        name={entry.icon === "globe" ? "globe-outline" : "document-text-outline"}
        size={13}
        color={isActive ? theme.brand : theme.mutedForeground}
      />
    ) : (
      <View
        className={cn(
          "size-1.5 rounded-full",
          isActive ? "bg-brand" : "bg-muted-foreground/50",
        )}
      />
    );

  const commandParts = entry.kind === "step" ? entry.commandParts : undefined;

  const labelNode = commandParts ? (
    <View className="flex-row items-baseline gap-1 min-w-0">
      {commandParts.prefix ? (
        <Text
          className={cn(
            "shrink-0 text-caption",
            isActive ? "text-foreground font-medium" : "text-muted-foreground",
          )}
        >
          {commandParts.prefix}
        </Text>
      ) : null}
      <Text
        className={cn(
          "min-w-0 shrink font-mono text-micro",
          isActive ? "text-foreground" : "text-muted-foreground",
        )}
        numberOfLines={1}
      >
        {commandParts.command}
      </Text>
      {commandParts.suffix ? (
        <Text className="shrink-0 text-caption text-muted-foreground">
          {commandParts.suffix}
        </Text>
      ) : null}
    </View>
  ) : (
    <Text
      className={cn(
        "text-caption leading-5",
        isActive ? "text-foreground font-medium" : "text-muted-foreground",
      )}
      numberOfLines={entry.kind === "step" && !entry.call ? 2 : 1}
    >
      {label}
    </Text>
  );

  return (
    <View className="flex-row items-stretch gap-2.5">
      <View className="w-4 items-center">
        <View className="h-5 items-center justify-center">{nodeIcon}</View>
        {!isLast ? <View className="w-px flex-1 bg-border/80 my-0.5" /> : null}
      </View>
      <View className={cn("flex-1 min-w-0 gap-1.5", !isLast && "pb-2")}>
        {entry.inspectable ? (
          <Pressable
            onPress={() => onInspect(entry, null)}
            accessibilityRole="button"
            accessibilityLabel={label}
            className="active:opacity-70"
          >
            {labelNode}
          </Pressable>
        ) : (
          labelNode
        )}

        {visibleChips.length > 0 ? (
          <View className="flex-row flex-wrap items-center gap-1.5">
            {visibleChips.map((chip) => (
              <SourceChipView
                key={chip.key}
                chip={chip}
                onPressFile={
                  chip.kind === "file" && entry.inspectable
                    ? () => onInspect(entry, chip.callSeq ?? null)
                    : undefined
                }
              />
            ))}
            {entry.kind === "search" &&
            !sourcesExpanded &&
            entry.moreSources.length > 0 ? (
              <Pressable
                onPress={() => setSourcesExpanded(true)}
                accessibilityRole="button"
                className="rounded-md border border-border bg-secondary/40 px-2 py-1 active:opacity-70"
              >
                <Text className="text-caption text-muted-foreground">
                  {t("chat.worklog.moreSources", {
                    count: entry.moreSources.length,
                  })}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Inspectable Step Detail Sheet                                              */
/* -------------------------------------------------------------------------- */

function StepInspectModal({
  detail,
  onClose,
}: {
  detail: StepInspectionDetail | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { theme } = useAppearanceA11y();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleCopy = useCallback(async (content: string, idx: number) => {
    await Clipboard.setStringAsync(content);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    setCopiedIdx(idx);
    setTimeout(() => {
      setCopiedIdx((curr) => (curr === idx ? null : curr));
    }, 1500);
  }, []);

  if (!detail) return null;

  const sectionLabel = (
    kind: StepInspectionDetail["sections"][number]["label"],
  ) => {
    switch (kind) {
      case "thinking":
        return t("chat.worklog.inspectThinking");
      case "command":
        return t("chat.worklog.inspectCommand");
      case "input":
        return t("chat.worklog.inspectInput");
      case "output":
        return t("chat.worklog.inspectOutput");
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/50">
        <Pressable className="flex-1" onPress={onClose} />
        <View className="max-h-[80%] rounded-t-2xl border-t border-border bg-background pb-6">
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3 gap-3">
            <Text
              className="flex-1 text-body font-semibold text-foreground"
              numberOfLines={1}
            >
              {detail.title}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              className="size-8 items-center justify-center rounded-full active:bg-secondary"
            >
              <Ionicons name="close" size={18} color={theme.foreground} />
            </Pressable>
          </View>

          <ScrollView contentContainerClassName="px-4 py-3 gap-3">
            {detail.sections.map((section, idx) => (
              <View key={idx} className="gap-1.5">
                <View className="flex-row items-center justify-between">
                  <Text className="text-micro uppercase tracking-wider font-medium text-muted-foreground">
                    {sectionLabel(section.label)}
                  </Text>
                  <Pressable
                    onPress={() => void handleCopy(section.content, idx)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t("common.copy")}
                    className="flex-row items-center gap-1 rounded px-2 py-0.5 active:bg-secondary"
                  >
                    <Ionicons
                      name={copiedIdx === idx ? "checkmark" : "copy-outline"}
                      size={13}
                      color={theme.mutedForeground}
                    />
                    <Text className="text-micro text-muted-foreground">
                      {copiedIdx === idx ? t("common.copied") : t("common.copy")}
                    </Text>
                  </Pressable>
                </View>
                <View className="rounded-lg border border-border bg-secondary/40 p-3">
                  <Text
                    selectable
                    className={cn(
                      "text-caption text-foreground",
                      section.monospace && "font-mono",
                    )}
                  >
                    {section.content}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
