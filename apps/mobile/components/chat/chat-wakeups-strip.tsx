/**
 * Compact Chat Wakeups status strip mounted above the composer (v0.17.4).
 *
 * Performance discipline:
 *   - Runs a coarse 30s countdown clock ONLY while at least one active wakeup
 *     exists; zero timer overhead in idle chats.
 *   - Shows the soonest-ending active wakeup (with inline condition progress bar
 *     when `progress.total > 0` and amber highlight when running out), or a
 *     failed report wakeup with direct Retry, or a brief Undo notice after a
 *     quick cancel.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ChatWakeup } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import {
  useCancelChatWakeup,
  useRestoreChatWakeup,
  useRetryChatWakeup,
} from "@/data/mutations/chat-wakeups";
import {
  activeWakeupsByDeadline,
  formatWakeupDeadlineClock,
  formatWakeupRelativeTime,
  hasActiveWakeups,
  isWakeupRunningOut,
  openWakeups,
  wakeupReportState,
} from "@/lib/chat-wakeup-timing";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const CLOCK_INTERVAL_MS = 30_000;
const UNDO_WINDOW_MS = 6_000;

interface Props {
  sessionId: string | null;
  wakeups: readonly ChatWakeup[];
  onOpenSheet: () => void;
}

export function ChatWakeupsStrip({ sessionId, wakeups, onOpenSheet }: Props) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const palette = useThemePalette();

  const active = useMemo(() => activeWakeupsByDeadline(wakeups), [wakeups]);
  const open = useMemo(() => openWakeups(wakeups), [wakeups]);
  const hasActive = useMemo(() => hasActiveWakeups(wakeups), [wakeups]);

  // Coarse 30s clock — started ONLY when active wakeups exist.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasActive) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hasActive]);

  const cancelMutation = useCancelChatWakeup();
  const restoreMutation = useRestoreChatWakeup();
  const retryMutation = useRetryChatWakeup();

  const [cancelledTarget, setCancelledTarget] = useState<{
    id: string;
    title: string;
    issueCount: number;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Reset undo banner when switching sessions.
  useEffect(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setCancelledTarget(null);
  }, [sessionId]);

  if (!sessionId) return null;

  const failedReport = open.find((w) => wakeupReportState(w) === "failed") ?? null;
  const head = active[0] ?? null;

  const handleQuickCancel = (wakeup: ChatWakeup) => {
    if (cancelMutation.isPending) return;
    cancelMutation.mutate(
      { sessionId, wakeupId: wakeup.id },
      {
        onSuccess: () => {
          setCancelledTarget({
            id: wakeup.id,
            title: wakeup.title,
            issueCount: wakeup.progress?.total ?? 0,
          });
          if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
          undoTimerRef.current = setTimeout(() => {
            setCancelledTarget(null);
          }, UNDO_WINDOW_MS);
        },
      },
    );
  };

  const handleUndoCancel = () => {
    if (!cancelledTarget || restoreMutation.isPending) return;
    const targetId = cancelledTarget.id;
    restoreMutation.mutate(
      { sessionId, wakeupId: targetId },
      {
        onSuccess: () => {
          if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
          setCancelledTarget(null);
        },
      },
    );
  };

  const handleRetryReport = (wakeup: ChatWakeup) => {
    if (retryMutation.isPending) return;
    retryMutation.mutate({ sessionId, wakeupId: wakeup.id });
  };

  // Priority 1: Failed report needs attention and quick Retry.
  if (failedReport && !head) {
    return (
      <View className="mx-3 mb-1.5 flex-row items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2">
        <Pressable
          onPress={onOpenSheet}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.panelTitle")}
          className="min-w-0 flex-1 flex-row items-center gap-2 active:opacity-70"
        >
          <Ionicons
            name="alert-circle-outline"
            size={15}
            color={palette.destructive}
          />
          <View className="min-w-0 flex-1">
            <Text
              numberOfLines={1}
              className="text-caption font-medium text-foreground"
            >
              {failedReport.title || t("chat.wakeup.panelTitle")}
            </Text>
            <Text numberOfLines={1} className="text-micro text-destructive">
              {t("chat.wakeup.report.failed")}
            </Text>
          </View>
        </Pressable>
        <Pressable
          onPress={() => handleRetryReport(failedReport)}
          disabled={retryMutation.isPending}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.retry")}
          className="min-h-8 flex-row items-center gap-1 rounded-lg bg-destructive/15 px-2.5 py-1 active:opacity-70"
        >
          {retryMutation.isPending ? (
            <ActivityIndicator size="small" color={palette.destructive} />
          ) : (
            <>
              <Ionicons name="refresh" size={13} color={palette.destructive} />
              <Text className="text-caption font-medium text-destructive">
                {t("chat.wakeup.retry")}
              </Text>
            </>
          )}
        </Pressable>
      </View>
    );
  }

  // Priority 2: Active wakeup countdown strip.
  if (head) {
    const urgent = isWakeupRunningOut(head, now);
    const progress =
      head.progress && head.progress.total > 0 ? head.progress : null;
    const pct = progress
      ? Math.min(100, Math.round((progress.ready / progress.total) * 100))
      : 0;
    const deadlineClock = formatWakeupDeadlineClock(head.expires_at, now, locale);
    const relativeLabel =
      head.kind === "at"
        ? t("chat.wakeup.reminderAt", {
            relative: formatWakeupRelativeTime(locale, head.fire_at, now),
          })
        : t("chat.wakeup.ends", {
            relative: formatWakeupRelativeTime(locale, head.expires_at, now),
          });
    const extraCount = active.length - 1;

    return (
      <View className="mx-3 mb-1.5 gap-1">
        <View
          className={cn(
            "flex-row items-center gap-2 rounded-xl border px-3 py-1.5",
            urgent
              ? "border-amber-500/40 bg-amber-500/10"
              : "border-brand/30 bg-brand/10",
          )}
        >
          <Pressable
            onPress={onOpenSheet}
            accessibilityRole="button"
            accessibilityLabel={t("chat.wakeup.panelTitle")}
            className="min-w-0 flex-1 flex-row items-center gap-2 py-0.5 active:opacity-70"
          >
            <Ionicons
              name="alarm-outline"
              size={15}
              color={urgent ? "#d97706" : palette.brand}
            />
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row items-center gap-1.5">
                <Text
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-caption font-medium text-foreground"
                >
                  {progress
                    ? head.title
                    : t("chat.wakeup.stripWaiting", { title: head.title })}
                </Text>
                {extraCount > 0 ? (
                  <View className="rounded bg-muted px-1.5 py-0.5">
                    <Text className="text-micro font-medium text-foreground tabular-nums">
                      +{extraCount}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View className="flex-row items-center gap-2">
                {progress ? (
                  <>
                    <View className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
                      <View
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${pct}%` }}
                      />
                    </View>
                    <Text className="text-micro font-medium text-foreground tabular-nums">
                      {t("chat.wakeup.ready", {
                        ready: progress.ready,
                        total: progress.total,
                      })}
                    </Text>
                  </>
                ) : null}
                <Text
                  numberOfLines={1}
                  className={cn(
                    "shrink text-micro tabular-nums",
                    urgent ? "font-medium text-amber-600" : "text-muted-foreground",
                  )}
                >
                  {progress && deadlineClock
                    ? t("chat.wakeup.due", { time: deadlineClock })
                    : relativeLabel}
                </Text>
              </View>
            </View>
            <Ionicons
              name="chevron-up"
              size={14}
              color={palette.mutedForeground}
            />
          </Pressable>
          <Pressable
            onPress={() => handleQuickCancel(head)}
            disabled={cancelMutation.isPending}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t("chat.wakeup.cancel")}
            className="size-8 shrink-0 items-center justify-center rounded-lg active:bg-secondary"
          >
            <Ionicons name="close" size={16} color={palette.mutedForeground} />
          </Pressable>
        </View>
        {cancelledTarget ? (
          <UndoCancelBanner
            title={cancelledTarget.title}
            issueCount={cancelledTarget.issueCount}
            pending={restoreMutation.isPending}
            onUndo={handleUndoCancel}
          />
        ) : null}
      </View>
    );
  }

  // Priority 3: Brief Undo bar right after cancelling the last active wakeup.
  if (cancelledTarget) {
    return (
      <View className="mx-3 mb-1.5">
        <UndoCancelBanner
          title={cancelledTarget.title}
          issueCount={cancelledTarget.issueCount}
          pending={restoreMutation.isPending}
          onUndo={handleUndoCancel}
        />
      </View>
    );
  }

  return null;
}

function UndoCancelBanner({
  title,
  issueCount,
  pending,
  onUndo,
}: {
  title: string;
  issueCount: number;
  pending: boolean;
  onUndo: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <View className="flex-row items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5">
      <Ionicons
        name="checkmark-circle-outline"
        size={15}
        color={palette.mutedForeground}
      />
      <Text numberOfLines={1} className="min-w-0 flex-1 text-caption text-muted-foreground">
        {issueCount > 0
          ? t("chat.wakeup.cancelledNoticeIssues", { count: issueCount })
          : t("chat.wakeup.cancelledNotice", { title })}
      </Text>
      <Pressable
        onPress={onUndo}
        disabled={pending}
        accessibilityRole="button"
        accessibilityLabel={t("chat.wakeup.undoCancel")}
        className="min-h-8 items-center justify-center rounded-lg px-2.5 py-1 active:bg-secondary"
      >
        {pending ? (
          <ActivityIndicator size="small" color={palette.brand} />
        ) : (
          <Text className="text-caption font-semibold text-brand">
            {t("chat.wakeup.undoCancel")}
          </Text>
        )}
      </Pressable>
    </View>
  );
}
