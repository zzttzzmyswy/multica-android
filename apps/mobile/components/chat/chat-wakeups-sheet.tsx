/**
 * Chat Wakeups management sheet (v0.17.4).
 *
 * Displays active and recently ended conversation wakeups:
 *   - Active wakeups sorted by deadline, with kind/countdown/last-check note
 *   - Condition issue progress rows (`progress.items`) tappable to open Issue detail
 *   - In-place timing editor (`rescheduleChatWakeup` PATCH) with presets + custom
 *     Android/iOS date-time picker and `WAKEUP_MAX_CHECKS` limit adjustment
 *   - Wake now (`fireChatWakeup`)
 *   - Cancel (`cancelChatWakeup`) with Undo banner (`restoreChatWakeup`)
 *   - Ended wakeups with failure reasons and Retry report (`retryChatWakeup`)
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import type { ChatWakeup } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  useCancelChatWakeup,
  useFireChatWakeup,
  useRescheduleChatWakeup,
  useRestoreChatWakeup,
  useRetryChatWakeup,
} from "@/data/mutations/chat-wakeups";
import {
  HOUR_MS,
  INTERVAL_PRESETS_S,
  KEEP,
  WAKEUP_MAX_CHECKS,
  WAKEUP_MAX_REMINDER_MS,
  WAKEUP_MAX_WAIT_MS,
  activeWakeupsByDeadline,
  checkTiming,
  clampPickedWakeupTime,
  deadlinePresets,
  formatWakeupDeadlineClock,
  formatWakeupInterval,
  formatWakeupPresetLabel,
  formatWakeupRelativeTime,
  hasActiveWakeups,
  isWakeupRunningOut,
  reminderPresets,
  resolveWakeupFailureReasonKey,
  timingChange,
  wakeupReportState,
  type TimingChoice,
} from "@/lib/chat-wakeup-timing";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const CLOCK_INTERVAL_MS = 30_000;
const UNDO_WINDOW_MS = 8_000;

interface Props {
  visible: boolean;
  sessionId: string | null;
  wakeups: readonly ChatWakeup[];
  onClose: () => void;
}

export function ChatWakeupsSheet({
  visible,
  sessionId,
  wakeups,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);

  const active = useMemo(() => activeWakeupsByDeadline(wakeups), [wakeups]);
  const ended = useMemo(
    () => wakeups.filter((w) => w.status !== "active"),
    [wakeups],
  );
  const hasActive = useMemo(() => hasActiveWakeups(wakeups), [wakeups]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!visible || !hasActive) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [visible, hasActive]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [undoTarget, setUndoTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      setEditingId(null);
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const cancelMutation = useCancelChatWakeup();
  const restoreMutation = useRestoreChatWakeup();
  const fireMutation = useFireChatWakeup();
  const retryMutation = useRetryChatWakeup();

  const handleCancel = (w: ChatWakeup) => {
    if (!sessionId || cancelMutation.isPending) return;
    if (editingId === w.id) setEditingId(null);
    cancelMutation.mutate(
      { sessionId, wakeupId: w.id },
      {
        onSuccess: () => {
          setUndoTarget({ id: w.id, title: w.title });
          if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
          undoTimerRef.current = setTimeout(
            () => setUndoTarget(null),
            UNDO_WINDOW_MS,
          );
        },
      },
    );
  };

  const handleUndo = () => {
    if (!sessionId || !undoTarget || restoreMutation.isPending) return;
    restoreMutation.mutate(
      { sessionId, wakeupId: undoTarget.id },
      {
        onSuccess: () => {
          if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
          setUndoTarget(null);
        },
      },
    );
  };

  const handleFire = (w: ChatWakeup) => {
    if (!sessionId || fireMutation.isPending) return;
    fireMutation.mutate(
      { sessionId, wakeupId: w.id },
      {
        onSuccess: () => onClose(),
      },
    );
  };

  const handleRetry = (w: ChatWakeup) => {
    if (!sessionId || retryMutation.isPending) return;
    retryMutation.mutate({ sessionId, wakeupId: w.id });
  };

  const handleOpenIssue = (issueId: string) => {
    if (!wsSlug) return;
    onClose();
    router.push({
      pathname: "/[workspace]/issues/[id]",
      params: { workspace: wsSlug, id: issueId },
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <View className="flex-1 items-center justify-center px-4">
        <Pressable
          className="absolute inset-0 bg-black/45"
          accessible={false}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          className="max-h-[85%] w-full max-w-md overflow-hidden rounded-2xl border border-border bg-popover"
        >
          {/* Header */}
          <View className="flex-row items-center gap-2 border-b border-border py-2 pl-4 pr-2">
            <Ionicons name="alarm-outline" size={18} color={palette.brand} />
            <Text
              accessibilityRole="header"
              className="min-w-0 flex-1 text-title-sm font-semibold text-foreground"
            >
              {t("chat.wakeup.panelTitle")}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              className="size-10 items-center justify-center rounded-xl active:bg-secondary"
            >
              <Ionicons name="close" size={20} color={palette.mutedForeground} />
            </Pressable>
          </View>

          {undoTarget ? (
            <View className="flex-row items-center gap-2 border-b border-border bg-muted/40 px-4 py-2">
              <Text
                numberOfLines={1}
                className="min-w-0 flex-1 text-caption text-muted-foreground"
              >
                {t("chat.wakeup.cancelledNotice", { title: undoTarget.title })}
              </Text>
              <Pressable
                onPress={handleUndo}
                disabled={restoreMutation.isPending}
                accessibilityRole="button"
                accessibilityLabel={t("chat.wakeup.undoCancel")}
                className="rounded-lg px-2.5 py-1 active:bg-secondary"
              >
                {restoreMutation.isPending ? (
                  <ActivityIndicator size="small" color={palette.brand} />
                ) : (
                  <Text className="text-caption font-semibold text-brand">
                    {t("chat.wakeup.undoCancel")}
                  </Text>
                )}
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            className="shrink"
            contentContainerClassName="gap-2 px-3 py-3"
            keyboardShouldPersistTaps="handled"
          >
            {wakeups.length === 0 ? (
              <Text className="py-6 text-center text-body text-muted-foreground">
                {t("chat.wakeup.panelEmpty")}
              </Text>
            ) : null}

            {active.map((w) => (
              <ActiveWakeupCard
                key={w.id}
                wakeup={w}
                sessionId={sessionId ?? ""}
                now={now}
                locale={locale}
                editing={editingId === w.id}
                onToggleEdit={() =>
                  setEditingId((prev) => (prev === w.id ? null : w.id))
                }
                onCloseEdit={() => setEditingId(null)}
                onCancel={() => handleCancel(w)}
                onFire={() => handleFire(w)}
                onOpenIssue={handleOpenIssue}
                firePending={fireMutation.isPending}
                cancelPending={cancelMutation.isPending}
              />
            ))}

            {ended.length > 0 ? (
              <View className="mt-1 gap-2 border-t border-border pt-3">
                <Text className="px-1 text-caption font-medium text-muted-foreground">
                  {t("chat.wakeup.panelEnded")}
                </Text>
                {ended.map((w) => (
                  <EndedWakeupRow
                    key={w.id}
                    wakeup={w}
                    onRetry={() => handleRetry(w)}
                    retryPending={retryMutation.isPending}
                  />
                ))}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function ActiveWakeupCard({
  wakeup,
  sessionId,
  now,
  locale,
  editing,
  onToggleEdit,
  onCloseEdit,
  onCancel,
  onFire,
  onOpenIssue,
  firePending,
  cancelPending,
}: {
  wakeup: ChatWakeup;
  sessionId: string;
  now: number;
  locale: string;
  editing: boolean;
  onToggleEdit: () => void;
  onCloseEdit: () => void;
  onCancel: () => void;
  onFire: () => void;
  onOpenIssue: (issueId: string) => void;
  firePending: boolean;
  cancelPending: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const urgent = isWakeupRunningOut(wakeup, now);
  const progress =
    wakeup.progress && wakeup.progress.items.length > 0
      ? wakeup.progress
      : null;
  const pct = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.ready / progress.total) * 100))
    : 0;

  const kindLabel = t(`chat.wakeup.kind.${wakeup.kind}`);
  const timingLabel =
    wakeup.kind === "at"
      ? t("chat.wakeup.reminderAt", {
          relative: formatWakeupRelativeTime(locale, wakeup.fire_at, now),
        })
      : t("chat.wakeup.ends", {
          relative: formatWakeupRelativeTime(locale, wakeup.expires_at, now),
        });
  const nextCheckLabel =
    wakeup.kind === "check" && wakeup.next_eval_at
      ? t("chat.wakeup.nextCheck", {
          relative: formatWakeupRelativeTime(locale, wakeup.next_eval_at, now),
        })
      : null;

  return (
    <View
      className={cn(
        "gap-2 rounded-xl border p-3",
        urgent
          ? "border-amber-500/40 bg-amber-500/5"
          : "border-border bg-card",
      )}
    >
      <View className="flex-row items-start gap-2">
        <Ionicons
          name="alarm-outline"
          size={16}
          color={urgent ? "#d97706" : palette.brand}
          style={{ marginTop: 2 }}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-body font-semibold text-foreground">
            {wakeup.title || t("chat.wakeup.panelTitle")}
          </Text>
          <Text
            className={cn(
              "text-caption tabular-nums",
              urgent ? "font-medium text-amber-600" : "text-muted-foreground",
            )}
          >
            {[kindLabel, timingLabel, nextCheckLabel].filter(Boolean).join(" · ")}
          </Text>
          {wakeup.last_check_note ? (
            <Text
              numberOfLines={2}
              className="text-caption text-muted-foreground"
            >
              {t("chat.wakeup.lastCheck", { note: wakeup.last_check_note })}
            </Text>
          ) : null}
        </View>
      </View>

      {progress ? (
        <View className="gap-2 rounded-lg bg-muted/35 p-2.5">
          <View className="flex-row items-center gap-2">
            <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <View
                className="h-full rounded-full bg-brand"
                style={{ width: `${pct}%` }}
              />
            </View>
            <Text className="text-caption font-medium text-foreground tabular-nums">
              {t("chat.wakeup.ready", {
                ready: progress.ready,
                total: progress.total,
              })}
            </Text>
          </View>
          <View className="gap-1.5">
            {progress.items.map((item) => (
              <Pressable
                key={item.issue_id}
                onPress={() => onOpenIssue(item.issue_id)}
                accessibilityRole="button"
                accessibilityLabel={`${item.identifier} ${item.title}`}
                className="flex-row items-center gap-2 rounded-lg px-1.5 py-1 active:bg-secondary"
              >
                <Ionicons
                  name={
                    item.blocked
                      ? "alert-circle"
                      : item.satisfied
                        ? "checkmark-circle"
                        : "ellipse-outline"
                  }
                  size={14}
                  color={
                    item.blocked
                      ? "#d97706"
                      : item.satisfied
                        ? "#10b981"
                        : palette.mutedForeground
                  }
                />
                <Text className="shrink-0 font-mono text-caption text-muted-foreground">
                  {item.identifier}
                </Text>
                <Text
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-caption text-foreground"
                >
                  {item.title || item.identifier}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={12}
                  color={palette.mutedForeground}
                />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Actions row */}
      <View className="flex-row flex-wrap items-center justify-end gap-1.5 pt-0.5">
        <Pressable
          onPress={onToggleEdit}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.changeTiming")}
          className={cn(
            "min-h-8 flex-row items-center gap-1 rounded-lg border px-2.5 py-1 active:opacity-70",
            editing
              ? "border-brand bg-brand/10"
              : "border-border bg-background",
          )}
        >
          <Ionicons
            name="time-outline"
            size={13}
            color={editing ? palette.brand : palette.foreground}
          />
          <Text
            className={cn(
              "text-caption font-medium",
              editing ? "text-brand" : "text-foreground",
            )}
          >
            {t("chat.wakeup.changeTiming")}
          </Text>
        </Pressable>

        <Pressable
          onPress={onFire}
          disabled={firePending}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.wake")}
          className="min-h-8 flex-row items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70"
        >
          {firePending ? (
            <ActivityIndicator size="small" color={palette.foreground} />
          ) : (
            <>
              <Ionicons name="flash-outline" size={13} color={palette.brand} />
              <Text className="text-caption font-medium text-foreground">
                {t("chat.wakeup.wake")}
              </Text>
            </>
          )}
        </Pressable>

        <Pressable
          onPress={onCancel}
          disabled={cancelPending}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.cancel")}
          className="min-h-8 flex-row items-center gap-1 rounded-lg px-2.5 py-1 active:bg-destructive/10"
        >
          <Text className="text-caption font-medium text-destructive">
            {t("common.cancel")}
          </Text>
        </Pressable>
      </View>

      {editing ? (
        <WakeupTimingEditorInline
          wakeup={wakeup}
          sessionId={sessionId}
          locale={locale}
          onClose={onCloseEdit}
        />
      ) : null}
    </View>
  );
}

function WakeupTimingEditorInline({
  wakeup,
  sessionId,
  locale,
  onClose,
}: {
  wakeup: ChatWakeup;
  sessionId: string;
  locale: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reschedule = useRescheduleChatWakeup();
  const [now] = useState(() => Date.now());

  const isReminder = wakeup.kind === "at";
  const currentMs = Date.parse(
    (isReminder ? wakeup.fire_at : wakeup.expires_at) ?? "",
  );
  const maxMs = isReminder ? WAKEUP_MAX_REMINDER_MS : WAKEUP_MAX_WAIT_MS;

  const [intervalChoice, setIntervalChoice] = useState<number | null>(null);
  const [preset, setPreset] = useState<TimingChoice>(KEEP);
  const [customDate, setCustomDate] = useState<Date | null>(null);
  const [showIosPicker, setShowIosPicker] = useState(false);

  const customAt = customDate
    ? clampPickedWakeupTime(customDate.getTime(), now, maxMs)
    : null;
  const activeChoice: TimingChoice | null = customDate
    ? customAt === null
      ? null
      : { kind: "at", at: customAt }
    : preset;

  const check =
    wakeup.kind === "check" && activeChoice
      ? checkTiming(wakeup, intervalChoice, activeChoice, now)
      : null;

  const change = activeChoice
    ? timingChange(
        wakeup,
        {
          interval: intervalChoice,
          deadline: isReminder ? KEEP : activeChoice,
          reminder: isReminder ? activeChoice : KEEP,
        },
        now,
      )
    : null;

  const intervals = useMemo(() => {
    const list: number[] = [...INTERVAL_PRESETS_S];
    if (wakeup.interval_seconds && !list.includes(wakeup.interval_seconds)) {
      list.unshift(wakeup.interval_seconds);
    }
    return list;
  }, [wakeup.interval_seconds]);

  const effectiveInterval = intervalChoice ?? wakeup.interval_seconds;
  const presets = useMemo(
    () => (isReminder ? reminderPresets(now) : deadlinePresets(now)),
    [isReminder, now],
  );

  const pickCustomDateTime = () => {
    const seedMs =
      Number.isNaN(currentMs) || currentMs <= now ? now + HOUR_MS : currentMs;
    const seed = customDate ?? new Date(seedMs);

    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: seed,
        mode: "date",
        minimumDate: new Date(now),
        maximumDate: new Date(now + maxMs),
        onChange: (event, pickedDate) => {
          if (event.type !== "set" || !pickedDate) return;
          DateTimePickerAndroid.open({
            value: pickedDate,
            mode: "time",
            is24Hour: true,
            onChange: (timeEvent, pickedTime) => {
              if (timeEvent.type !== "set" || !pickedTime) return;
              const combined = new Date(
                pickedDate.getFullYear(),
                pickedDate.getMonth(),
                pickedDate.getDate(),
                pickedTime.getHours(),
                pickedTime.getMinutes(),
              );
              setCustomDate(combined);
            },
          });
        },
      });
      return;
    }

    setCustomDate(seed);
    setShowIosPicker(true);
  };

  const handleSave = () => {
    if (!change || reschedule.isPending) return;
    reschedule.mutate(
      { sessionId, wakeupId: wakeup.id, timing: change },
      {
        onSuccess: () => onClose(),
      },
    );
  };

  return (
    <View className="mt-1 gap-2.5 rounded-xl border border-border bg-muted/30 p-2.5">
      {wakeup.kind === "check" ? (
        <View className="gap-1.5">
          <Text className="text-micro font-medium text-muted-foreground">
            {t("chat.wakeup.timingInterval")}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {intervals.map((seconds) => {
              const selected = effectiveInterval === seconds;
              return (
                <Pressable
                  key={seconds}
                  onPress={() =>
                    setIntervalChoice(
                      seconds === wakeup.interval_seconds ? null : seconds,
                    )
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={cn(
                    "min-h-8 items-center justify-center rounded-lg border px-2.5 py-1",
                    selected
                      ? "border-brand bg-brand/15"
                      : "border-border bg-background",
                  )}
                >
                  <Text
                    className={cn(
                      "text-caption font-medium",
                      selected ? "text-brand" : "text-foreground",
                    )}
                  >
                    {formatWakeupInterval(seconds, locale)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View className="gap-1.5">
        <Text className="text-micro font-medium text-muted-foreground">
          {isReminder
            ? t("chat.wakeup.timingReminder")
            : t("chat.wakeup.timingDeadline")}
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          {!isReminder ? (
            <Pressable
              onPress={() => {
                setCustomDate(null);
                setShowIosPicker(false);
                setPreset(KEEP);
              }}
              accessibilityRole="button"
              accessibilityState={{
                selected: !customDate && preset.kind === "keep",
              }}
              className={cn(
                "min-h-8 items-center justify-center rounded-lg border px-2.5 py-1",
                !customDate && preset.kind === "keep"
                  ? "border-brand bg-brand/15"
                  : "border-border bg-background",
              )}
            >
              <Text
                className={cn(
                  "text-caption font-medium",
                  !customDate && preset.kind === "keep"
                    ? "text-brand"
                    : "text-foreground",
                )}
              >
                {t("chat.wakeup.timingKeep")}
              </Text>
            </Pressable>
          ) : null}

          {presets.map((p) => {
            const selected =
              !customDate && preset.kind === "at" && preset.at === p.at;
            return (
              <Pressable
                key={p.at}
                onPress={() => {
                  setCustomDate(null);
                  setShowIosPicker(false);
                  setPreset({ kind: "at", at: p.at });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={cn(
                  "min-h-8 items-center justify-center rounded-lg border px-2.5 py-1",
                  selected
                    ? "border-brand bg-brand/15"
                    : "border-border bg-background",
                )}
              >
                <Text
                  className={cn(
                    "text-caption font-medium",
                    selected ? "text-brand" : "text-foreground",
                  )}
                >
                  {formatWakeupPresetLabel(p, now, locale)}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            onPress={pickCustomDateTime}
            accessibilityRole="button"
            accessibilityState={{ selected: Boolean(customDate) }}
            className={cn(
              "min-h-8 flex-row items-center gap-1 rounded-lg border px-2.5 py-1",
              customDate
                ? "border-brand bg-brand/15"
                : "border-border bg-background",
            )}
          >
            <Ionicons
              name="calendar-outline"
              size={13}
              color={customDate ? palette.brand : palette.foreground}
            />
            <Text
              className={cn(
                "text-caption font-medium",
                customDate ? "text-brand" : "text-foreground",
              )}
            >
              {customDate
                ? formatWakeupDeadlineClock(
                    customDate.toISOString(),
                    now,
                    locale,
                  )
                : t("chat.wakeup.timingCustom")}
            </Text>
          </Pressable>
        </View>

        {Platform.OS === "ios" && showIosPicker && customDate ? (
          <DateTimePicker
            value={customDate}
            mode="datetime"
            display="inline"
            minimumDate={new Date(now)}
            maximumDate={new Date(now + maxMs)}
            onChange={(_ev, picked) => {
              if (picked) setCustomDate(picked);
            }}
          />
        ) : null}

        {check?.limited ? (
          <Text className="text-micro text-amber-600">
            {t("chat.wakeup.timingCheckLimit", { max: WAKEUP_MAX_CHECKS })} ·{" "}
            {formatWakeupDeadlineClock(
              new Date(check.deadline).toISOString(),
              now,
              locale,
            )}
          </Text>
        ) : null}
      </View>

      <View className="flex-row items-center justify-end gap-2">
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          className="min-h-8 items-center justify-center rounded-lg px-2.5 py-1 active:bg-secondary"
        >
          <Text className="text-caption font-medium text-muted-foreground">
            {t("common.cancel")}
          </Text>
        </Pressable>
        <Pressable
          onPress={handleSave}
          disabled={!change || reschedule.isPending}
          accessibilityRole="button"
          className={cn(
            "min-h-8 items-center justify-center rounded-lg bg-primary px-3 py-1 active:opacity-80",
            (!change || reschedule.isPending) && "opacity-45",
          )}
        >
          {reschedule.isPending ? (
            <ActivityIndicator size="small" color={palette.primaryForeground} />
          ) : (
            <Text className="text-caption font-semibold text-primary-foreground">
              {t("common.save")}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function EndedWakeupRow({
  wakeup,
  onRetry,
  retryPending,
}: {
  wakeup: ChatWakeup;
  onRetry: () => void;
  retryPending: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const report = wakeupReportState(wakeup);
  const failureReasonKey = resolveWakeupFailureReasonKey(wakeup);
  const failureDetail = failureReasonKey
    ? t(`chat.wakeup.failure.${failureReasonKey}`)
    : wakeup.status === "failed"
      ? (wakeup.last_error ?? "")
      : "";
  const statusLabel =
    wakeup.end_reason === "silent_dismissed"
      ? t("chat.wakeup.status.silent_dismissed")
      : report
        ? t(`chat.wakeup.report.${report}`)
        : t(`chat.wakeup.status.${wakeup.status}`);

  return (
    <View className="flex-row items-start gap-2 rounded-xl border border-border bg-card/60 px-3 py-2.5">
      <Ionicons
        name={
          wakeup.end_reason === "silent_dismissed"
            ? "notifications-off-outline"
            : "alarm-outline"
        }
        size={15}
        color={
          report === "failed" ? palette.destructive : palette.mutedForeground
        }
        style={{ marginTop: 2 }}
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          numberOfLines={1}
          className="text-body font-medium text-muted-foreground"
        >
          {wakeup.title || t("chat.wakeup.panelTitle")}
        </Text>
        <Text
          className={cn(
            "text-caption",
            report === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {statusLabel}
        </Text>
        {wakeup.last_check_note &&
        wakeup.end_reason === "silent_dismissed" ? (
          <Text
            numberOfLines={2}
            className="text-caption text-muted-foreground"
          >
            {wakeup.last_check_note}
          </Text>
        ) : null}
        {failureDetail ? (
          <Text numberOfLines={2} className="text-caption text-destructive">
            {failureDetail}
          </Text>
        ) : null}
      </View>
      {report === "failed" ? (
        <Pressable
          onPress={onRetry}
          disabled={retryPending}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.retry")}
          className="min-h-8 shrink-0 flex-row items-center gap-1 rounded-lg border border-destructive/35 bg-destructive/10 px-2.5 py-1 active:opacity-70"
        >
          {retryPending ? (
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
      ) : null}
    </View>
  );
}
