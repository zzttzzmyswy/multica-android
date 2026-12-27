/**
 * Proactive Project Check-in control sheet (overview / schedule & quiet hours /
 * custom instructions / latest brief preview).
 *
 * Mirrors web's `project-checkin-control.tsx` and
 * `project-checkin-instructions.tsx`. Polling via `projectCheckinOptions` is
 * strictly gated on `visible && !closed && !!sessionId` so closing the sheet or
 * viewing an archived/completed/cancelled project incurs zero requests.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type {
  CheckinDailyTime,
  CheckinQuietHours,
  Project,
  UpdateProjectRequest,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TimezonePickerSheet } from "@/components/autopilot/timezone-picker-sheet";
import { Markdown } from "@/lib/markdown";
import { ApiError } from "@/data/api";
import { useWorkspaceStore } from "@/data/workspace-store";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { projectCheckinOptions } from "@/data/queries/projects";
import {
  useRunProjectCheckin,
  useUpdateProject,
  useUpdateProjectCheckinInstructions,
} from "@/data/mutations/projects";
import {
  CHECKIN_DAILY,
  CHECKIN_DEFAULT_DAILY_TIME,
  CHECKIN_DEFAULT_QUIET_END,
  CHECKIN_DEFAULT_QUIET_START,
  CHECKIN_INSTRUCTIONS_MAX,
  CHECKIN_INTERVALS,
  checkinErrorCodeToKey,
  checkinErrorTone,
  checkinIntervalLabelKey,
  checkinIntervalOf,
  clockInTimeZone,
  formatCheckinClock,
  formatQuietHoursWindow,
  isCheckinInstructionsUnsaved,
  isProjectCheckinClosed,
  isValidClockHHMM,
  normalizeCheckinInstructions,
  parseWorkspaceQuietHours,
  resolveEffectiveQuietHours,
  type CheckinErrorTone,
} from "@/lib/project-checkin";
import { browserTimezone, cityLabel } from "@/lib/timezone";
import { failureReasonLabel } from "@/lib/failure-reason-label";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

type SheetPage = "overview" | "settings" | "instructions" | "brief";
type TzTarget = "daily" | "quiet" | null;

const DAILY_TIME_PRESETS = ["09:00", "10:00", "14:00", "18:00"] as const;

interface Props {
  visible: boolean;
  project: Project;
  sessionId: string;
  onClose: () => void;
  /** Optional handler to jump the chat timeline to a check-in report message. */
  onJumpToMessage?: (messageId: string) => void;
}

export function ProjectCheckinSheet({
  visible,
  project,
  sessionId,
  onClose,
  onJumpToMessage,
}: Props) {
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  const [page, setPage] = useState<SheetPage>("overview");
  const [instructionsDraft, setInstructionsDraft] = useState<string | undefined>(
    undefined,
  );
  const [briefView, setBriefView] = useState<{
    title: string;
    content: string;
  } | null>(null);
  const [tzTarget, setTzTarget] = useState<TzTarget>(null);

  // Reset sub-page on reopen without losing an unsaved instructions draft
  // mid-session; drop draft on close so reopening starts fresh.
  useEffect(() => {
    if (!visible) {
      setPage("overview");
      setBriefView(null);
      setTzTarget(null);
      setInstructionsDraft(undefined);
    }
  }, [visible]);

  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const workspace = useMemo(
    () => workspaces.find((w) => w.id === wsId),
    [workspaces, wsId],
  );
  const workspaceQuiet = useMemo(
    () => parseWorkspaceQuietHours(workspace?.settings),
    [workspace?.settings],
  );

  const closed = isProjectCheckinClosed(project);
  const checkinQuery = useQuery(
    projectCheckinOptions(wsId, project.id, closed ? "" : sessionId, {
      enabled: visible && !closed && Boolean(sessionId),
    }),
  );

  const updateProject = useUpdateProject(project.id);
  const runCheckin = useRunProjectCheckin(project.id, sessionId);
  const updateInstructions = useUpdateProjectCheckinInstructions(
    project.id,
    sessionId,
  );

  const forbidden =
    checkinQuery.error instanceof ApiError &&
    (checkinQuery.error.status === 403 || checkinQuery.error.status === 404);
  const run = !checkinQuery.isError ? checkinQuery.data : undefined;
  const running = runCheckin.isPending || run?.status === "running";
  const enabled = Boolean(project.checkin_enabled);
  const interval = checkinIntervalOf(project);
  const locked = closed || forbidden;
  const disabled = updateProject.isPending || locked || !sessionId;
  const scheduled = enabled && !updateProject.isPending ? run : undefined;

  const { hours: effectiveQuiet, inherited: quietInherited } = useMemo(
    () =>
      resolveEffectiveQuietHours(project.checkin_quiet_hours, workspaceQuiet),
    [project.checkin_quiet_hours, workspaceQuiet],
  );
  const isQuietActive = Boolean(effectiveQuiet?.enabled && scheduled?.quiet);

  const localZone = browserTimezone() ?? "UTC";
  const dailyZone =
    interval === CHECKIN_DAILY
      ? (project.checkin_daily_time?.timezone ?? localZone)
      : undefined;
  const scheduleZone =
    dailyZone ??
    (effectiveQuiet?.enabled ? effectiveQuiet.timezone : undefined);

  const savePatch = (patch: UpdateProjectRequest) => {
    if (disabled) return;
    void updateProject.mutateAsync(patch).catch(() => {
      Alert.alert(t("project.checkin.updateFailed"));
    });
  };

  // ── Latest run status summary ─────────────────────────────────────────
  const latestStatus = useMemo(() => {
    const startError =
      running || runCheckin.context?.previousRunAt !== run?.at
        ? null
        : runCheckin.error;
    const needsRefresh = checkinQuery.isError || run?.status === "unknown";
    const time = formatCheckinClock(run?.at, intlLocale);

    const make = (
      text: string,
      tone: CheckinErrorTone = "muted",
      retry = tone !== "muted",
    ) => ({ text, tone, retry, needsRefresh, hasError: Boolean(startError) });

    if (needsRefresh) {
      return make(t("project.checkin.statusFailed"), "muted", true);
    }
    if (startError) {
      return make(
        t(checkinErrorCodeToKey(startError)),
        checkinErrorTone(startError),
        true,
      );
    }
    if (!run) return make("");
    if (run.status === "running") {
      return make(t("project.checkin.started", { time }));
    }
    if (project.checkin_last_outcome === "skipped_offline") {
      return make(t("project.checkin.errorOffline"), "warning");
    }
    if (project.checkin_last_outcome === "skipped_no_change") {
      const checked = formatCheckinClock(
        project.checkin_last_checked_at,
        intlLocale,
      );
      const same = t("project.checkin.outcomeNoChange");
      return make(
        checked
          ? `${t("project.checkin.last", { time: checked })} · ${same}`
          : same,
      );
    }
    const stamp = run.manual
      ? t("project.checkin.manual", { time })
      : t("project.checkin.last", { time });
    switch (run.status) {
      case "idle":
        return make(t("project.checkin.description"));
      case "silent":
        return make(`${stamp} · ${t("project.checkin.outcomeSilent")}`);
      case "reported":
        return make(stamp);
      case "offline":
        return make(t("project.checkin.errorOffline"), "warning");
      case "cancelled":
        return make(t("project.checkin.cancelled"), "muted", true);
      case "timeout":
        return make(t("project.checkin.timeout"), "destructive");
      case "failed":
        return make(
          run.failure_reason
            ? t("project.checkin.failedReason", {
                reason: failureReasonLabel(run.failure_reason, t),
              })
            : t("project.checkin.errorFailed"),
          "destructive",
        );
      default:
        return make(t("project.checkin.statusFailed"), "muted", true);
    }
  }, [
    checkinQuery.isError,
    intlLocale,
    project.checkin_last_checked_at,
    project.checkin_last_outcome,
    run,
    runCheckin.context?.previousRunAt,
    runCheckin.error,
    running,
    t,
  ]);

  const cadenceLabel =
    interval === CHECKIN_DAILY
      ? t(checkinIntervalLabelKey(CHECKIN_DAILY))
      : t("project.checkin.every", {
          interval: t(checkinIntervalLabelKey(interval)),
        });
  const nextTime = formatCheckinClock(scheduled?.next_at, intlLocale);
  const nextRunLabel = nextTime
    ? t("project.checkin.nextRun", { time: nextTime })
    : "";

  let scheduleSummary = [cadenceLabel, nextRunLabel].filter(Boolean).join(" · ");
  if (project.archived_at) {
    scheduleSummary = t("project.checkin.archived");
  } else if (closed) {
    scheduleSummary = t("project.checkin.closed");
  } else if (forbidden) {
    scheduleSummary = `${cadenceLabel} · ${t("project.checkin.errorNoPermission")}`;
  } else if (!enabled) {
    scheduleSummary =
      project.checkin_paused_reason === "idle_paused"
        ? t("project.checkin.idlePaused")
        : `${cadenceLabel} · ${t("project.checkin.off")}`;
  } else if (isQuietActive) {
    scheduleSummary = [t("project.checkin.quietActive"), nextRunLabel]
      .filter(Boolean)
      .join(" · ");
  } else if (scheduled?.overdue) {
    scheduleSummary = `${cadenceLabel} · ${t("project.checkin.overdue")}`;
  }

  // ── Daily time & quiet-hours local form drafts ────────────────────────
  const savedDailyTime =
    project.checkin_daily_time?.time ??
    (clockInTimeZone(project.checkin_next_at, dailyZone ?? localZone) ||
      CHECKIN_DEFAULT_DAILY_TIME);
  const [dailyTimeInput, setDailyTimeInput] = useState(savedDailyTime);
  useEffect(() => {
    setDailyTimeInput(savedDailyTime);
  }, [savedDailyTime]);

  const baseQuietWindow: CheckinQuietHours = useMemo(
    () =>
      effectiveQuiet ?? {
        enabled: false,
        start: workspaceQuiet?.start ?? CHECKIN_DEFAULT_QUIET_START,
        end: workspaceQuiet?.end ?? CHECKIN_DEFAULT_QUIET_END,
        timezone: workspaceQuiet?.timezone ?? localZone,
      },
    [effectiveQuiet, workspaceQuiet, localZone],
  );
  const [quietStartInput, setQuietStartInput] = useState(baseQuietWindow.start);
  const [quietEndInput, setQuietEndInput] = useState(baseQuietWindow.end);
  useEffect(() => {
    setQuietStartInput(baseQuietWindow.start);
    setQuietEndInput(baseQuietWindow.end);
  }, [baseQuietWindow.start, baseQuietWindow.end]);

  const quietTimesEqual = quietStartInput.trim() === quietEndInput.trim();
  const quietTimesValid =
    isValidClockHHMM(quietStartInput.trim()) &&
    isValidClockHHMM(quietEndInput.trim()) &&
    !quietTimesEqual;

  const commitDailyTime = (nextTimeStr: string, nextZone?: string) => {
    const trimmed = nextTimeStr.trim();
    const tz = nextZone ?? dailyZone ?? localZone;
    if (!isValidClockHHMM(trimmed) || disabled) return;
    if (
      trimmed === project.checkin_daily_time?.time &&
      tz === project.checkin_daily_time?.timezone
    ) {
      return;
    }
    const payload: CheckinDailyTime = { time: trimmed, timezone: tz };
    savePatch({
      checkin_interval_seconds: CHECKIN_DAILY,
      checkin_daily_time: payload,
    });
  };

  const commitQuietWindow = (
    nextStart: string,
    nextEnd: string,
    nextTz?: string,
  ) => {
    const start = nextStart.trim();
    const end = nextEnd.trim();
    if (!isValidClockHHMM(start) || !isValidClockHHMM(end) || start === end) {
      return;
    }
    savePatch({
      checkin_quiet_hours: {
        enabled: true,
        start,
        end,
        timezone: nextTz ?? baseQuietWindow.timezone,
      },
    });
  };

  const savedInstructions = useMemo(
    () =>
      checkinQuery.isError
        ? undefined
        : checkinQuery.data
          ? {
              instructions: checkinQuery.data.instructions,
              default_instructions: checkinQuery.data.default_instructions,
            }
          : undefined,
    [checkinQuery.data, checkinQuery.isError],
  );
  const defaultInstructionsText = savedInstructions?.default_instructions ?? "";
  const instructionsText =
    instructionsDraft ??
    (savedInstructions?.instructions || defaultInstructionsText);
  const instructionsUnsaved = savedInstructions
    ? isCheckinInstructionsUnsaved(instructionsDraft, savedInstructions)
    : false;

  const toneClass = (tone: CheckinErrorTone) =>
    tone === "destructive"
      ? "text-destructive"
      : tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : "text-muted-foreground";

  const sheetTitle =
    page === "settings"
      ? t("project.checkin.settings")
      : page === "instructions"
        ? t("project.checkin.instructionsTitle")
        : page === "brief"
          ? (briefView?.title ?? t("project.checkin.briefFallbackTitle"))
          : t("project.checkin.title");

  const nextAtIso =
    enabled && !run?.overdue ? (run?.next_at ?? undefined) : undefined;
  const compareZones = Boolean(
    nextAtIso && scheduleZone && scheduleZone !== localZone,
  );

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => {
          if (page === "instructions") setPage("settings");
          else if (page !== "overview") setPage("overview");
          else onClose();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 justify-end"
        >
          <Pressable
            className="absolute inset-0 bg-black/40"
            accessible={false}
            onPress={onClose}
          />
          <View
            accessibilityViewIsModal
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
            className="max-h-[85%] w-full overflow-hidden rounded-t-2xl border-t border-border bg-popover"
          >
            {/* Header */}
            <View className="flex-row items-center gap-2 border-b border-border py-2 pl-3 pr-2">
              {page !== "overview" ? (
                <Pressable
                  onPress={() => {
                    if (page === "instructions") setPage("settings");
                    else setPage("overview");
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t("common.back")}
                  className="size-10 items-center justify-center rounded-xl active:bg-secondary"
                >
                  <Ionicons
                    name="chevron-back"
                    size={20}
                    color={palette.foreground}
                  />
                </Pressable>
              ) : null}
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                className={cn(
                  "min-w-0 flex-1 text-title-sm font-semibold text-foreground",
                  page === "overview" && "pl-1",
                )}
              >
                {sheetTitle}
              </Text>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t("common.close")}
                className="size-10 items-center justify-center rounded-xl active:bg-secondary"
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={palette.mutedForeground}
                />
              </Pressable>
            </View>

            {/* Body */}
            <ScrollView
              contentContainerClassName="px-4 py-3 gap-4"
              keyboardShouldPersistTaps="handled"
            >
              {page === "overview" ? (
                <>
                  {/* Main toggle + schedule summary */}
                  <View className="flex-row items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
                    <View className="min-w-0 flex-1 gap-1">
                      <View className="flex-row items-center gap-1.5">
                        {isQuietActive ? (
                          <Ionicons
                            name="moon-outline"
                            size={14}
                            color={palette.mutedForeground}
                          />
                        ) : (
                          <Ionicons
                            name="time-outline"
                            size={14}
                            color={palette.mutedForeground}
                          />
                        )}
                        <Text className="text-body font-medium text-foreground">
                          {t("project.checkin.automatic")}
                        </Text>
                      </View>
                      <Text
                        className={cn(
                          "text-caption tabular-nums",
                          scheduled?.overdue && enabled && !locked
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {scheduleSummary}
                      </Text>
                    </View>
                    <Switch
                      value={enabled}
                      disabled={disabled}
                      accessibilityLabel={t("project.checkin.automatic")}
                      onValueChange={(checked) =>
                        savePatch({
                          checkin_enabled: checked,
                          checkin_interval_seconds: interval,
                        })
                      }
                    />
                  </View>

                  {!locked ? (
                    <>
                      {/* Latest run status + Run Now / Brief / Locate actions */}
                      <View className="gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
                        <View className="flex-row items-start justify-between gap-2">
                          <Text
                            className={cn(
                              "min-w-0 flex-1 text-caption leading-5 tabular-nums",
                              toneClass(latestStatus.tone),
                            )}
                          >
                            {checkinQuery.isLoading && !run
                              ? t("project.checkin.loading")
                              : latestStatus.text ||
                                t("project.checkin.description")}
                          </Text>
                          {running ? (
                            <ActivityIndicator
                              size="small"
                              color={palette.primary}
                            />
                          ) : null}
                        </View>

                        <View className="flex-row flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              disabled ||
                              running ||
                              (!run && !latestStatus.needsRefresh) ||
                              (latestStatus.needsRefresh &&
                                checkinQuery.isFetching)
                            }
                            onPress={() => {
                              if (latestStatus.needsRefresh) {
                                void checkinQuery.refetch();
                              } else {
                                runCheckin.mutate();
                              }
                            }}
                          >
                            <Text className="text-caption font-medium text-foreground">
                              {running
                                ? t("project.checkin.running")
                                : latestStatus.retry
                                  ? t("project.checkin.retry")
                                  : t("project.checkin.runNow")}
                            </Text>
                          </Button>

                          {run?.brief && !latestStatus.hasError && !running ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onPress={() => {
                                setBriefView({
                                  title: t("project.checkin.briefTitle", {
                                    time: formatCheckinClock(
                                      run.at,
                                      intlLocale,
                                    ),
                                  }),
                                  content: run.brief ?? "",
                                });
                                setPage("brief");
                              }}
                            >
                              <Text className="text-caption font-medium text-foreground">
                                {t("project.checkin.viewBrief")}
                              </Text>
                            </Button>
                          ) : null}

                          {run?.message_id &&
                          onJumpToMessage &&
                          !latestStatus.hasError &&
                          !running ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onPress={() => {
                                const targetId = run.message_id!;
                                onClose();
                                onJumpToMessage(targetId);
                              }}
                            >
                              <Text className="text-caption font-medium text-brand">
                                {t("project.checkin.jumpToMessage")}
                              </Text>
                            </Button>
                          ) : null}
                        </View>
                      </View>

                      {/* Navigate to Settings page */}
                      <Pressable
                        onPress={() => setPage("settings")}
                        accessibilityRole="button"
                        className="min-h-12 flex-row items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3 active:bg-secondary"
                      >
                        <View className="flex-row items-center gap-2.5">
                          <Ionicons
                            name="options-outline"
                            size={18}
                            color={palette.foreground}
                          />
                          <Text className="text-body font-medium text-foreground">
                            {t("project.checkin.settings")}
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-caption text-muted-foreground">
                            {cadenceLabel}
                          </Text>
                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color={palette.mutedForeground}
                          />
                        </View>
                      </Pressable>
                    </>
                  ) : null}
                </>
              ) : page === "settings" ? (
                <>
                  {/* Frequency 4-way selector */}
                  <View className="gap-2">
                    <Text className="text-caption font-medium text-muted-foreground">
                      {t("project.checkin.frequency")}
                    </Text>
                    <View className="flex-row rounded-xl border border-border bg-secondary/40 p-1 gap-1">
                      {CHECKIN_INTERVALS.map((seconds) => {
                        const selected = interval === seconds;
                        return (
                          <Pressable
                            key={seconds}
                            disabled={disabled}
                            accessibilityRole="button"
                            accessibilityState={{ selected, disabled }}
                            onPress={() => {
                              const pickTime =
                                seconds === CHECKIN_DAILY &&
                                !project.checkin_daily_time;
                              savePatch({
                                checkin_interval_seconds: seconds,
                                ...(pickTime
                                  ? {
                                      checkin_daily_time: {
                                        time: CHECKIN_DEFAULT_DAILY_TIME,
                                        timezone: localZone,
                                      },
                                    }
                                  : {}),
                              });
                            }}
                            className={cn(
                              "min-h-9 flex-1 items-center justify-center rounded-lg px-1.5 py-1.5",
                              selected
                                ? "bg-background shadow-xs"
                                : "bg-transparent",
                            )}
                          >
                            <Text
                              numberOfLines={1}
                              className={cn(
                                "text-caption",
                                selected
                                  ? "font-semibold text-foreground"
                                  : "text-muted-foreground",
                              )}
                            >
                              {t(checkinIntervalLabelKey(seconds))}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {/* Daily time & timezone when Daily (86400) is active */}
                  {interval === CHECKIN_DAILY ? (
                    <View className="gap-2.5 rounded-xl border border-border bg-card p-3.5">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-body font-medium text-foreground">
                          {t("project.checkin.dailyTimeLabel")}
                        </Text>
                        <TextInput
                          value={dailyTimeInput}
                          onChangeText={setDailyTimeInput}
                          onEndEditing={() => commitDailyTime(dailyTimeInput)}
                          editable={!disabled}
                          maxLength={5}
                          placeholder={CHECKIN_DEFAULT_DAILY_TIME}
                          placeholderTextColor={palette.mutedForeground}
                          keyboardType="numbers-and-punctuation"
                          accessibilityLabel={t(
                            "project.checkin.dailyTimeLabel",
                          )}
                          className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-center font-mono text-body text-foreground"
                        />
                      </View>
                      <View className="flex-row flex-wrap gap-1.5">
                        {DAILY_TIME_PRESETS.map((preset) => {
                          const active = savedDailyTime === preset;
                          return (
                            <Pressable
                              key={preset}
                              disabled={disabled}
                              onPress={() => {
                                setDailyTimeInput(preset);
                                commitDailyTime(preset);
                              }}
                              className={cn(
                                "rounded-full border px-2.5 py-1",
                                active
                                  ? "border-brand bg-brand/10"
                                  : "border-border bg-secondary/40",
                              )}
                            >
                              <Text
                                className={cn(
                                  "font-mono text-caption",
                                  active
                                    ? "font-medium text-brand"
                                    : "text-muted-foreground",
                                )}
                              >
                                {preset}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <Pressable
                        disabled={disabled}
                        onPress={() => setTzTarget("daily")}
                        accessibilityRole="button"
                        className="flex-row items-center justify-between rounded-lg border border-border bg-background px-3 py-2 active:bg-secondary"
                      >
                        <Text className="text-caption text-muted-foreground">
                          {t("project.checkin.timezone")}
                        </Text>
                        <View className="flex-row items-center gap-1">
                          <Text className="text-caption font-medium text-foreground">
                            {cityLabel(dailyZone ?? localZone)}
                          </Text>
                          <Ionicons
                            name="chevron-forward"
                            size={14}
                            color={palette.mutedForeground}
                          />
                        </View>
                      </Pressable>
                    </View>
                  ) : null}

                  {/* Quiet hours override */}
                  <View className="gap-2.5 rounded-xl border border-border bg-card p-3.5">
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                        <Ionicons
                          name="moon-outline"
                          size={15}
                          color={
                            effectiveQuiet?.enabled
                              ? palette.brand
                              : palette.mutedForeground
                          }
                        />
                        <Text className="text-body font-medium text-foreground">
                          {t("project.checkin.quietHours")}
                        </Text>
                      </View>
                      {quietInherited && workspaceQuiet?.enabled ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          onPress={() =>
                            savePatch({
                              checkin_quiet_hours: { ...workspaceQuiet },
                            })
                          }
                        >
                          <Text className="text-caption text-brand">
                            {t("project.checkin.quietCustomize")}
                          </Text>
                        </Button>
                      ) : (
                        <Switch
                          value={Boolean(effectiveQuiet?.enabled)}
                          disabled={disabled}
                          accessibilityLabel={t("project.checkin.quietHours")}
                          onValueChange={(nextEnabled) =>
                            savePatch({
                              checkin_quiet_hours: {
                                ...baseQuietWindow,
                                enabled: nextEnabled,
                              },
                            })
                          }
                        />
                      )}
                    </View>

                    {quietInherited && workspaceQuiet?.enabled ? (
                      <Text className="text-caption text-muted-foreground tabular-nums">
                        {t("project.checkin.quietInherited", {
                          window: formatQuietHoursWindow(workspaceQuiet),
                        })}
                      </Text>
                    ) : null}

                    {project.checkin_quiet_hours != null &&
                    workspaceQuiet?.enabled ? (
                      <Pressable
                        disabled={disabled}
                        onPress={() =>
                          savePatch({ checkin_quiet_hours: null })
                        }
                        accessibilityRole="button"
                        className="self-start py-0.5"
                      >
                        <Text className="text-caption text-brand">
                          {t("project.checkin.quietUseDefault")}
                        </Text>
                      </Pressable>
                    ) : null}

                    {!quietInherited && effectiveQuiet?.enabled ? (
                      <View className="gap-2 pt-1">
                        <View className="flex-row items-center gap-2">
                          <View className="flex-1 gap-1">
                            <Text className="text-micro text-muted-foreground">
                              {t("project.checkin.quietStart")}
                            </Text>
                            <TextInput
                              value={quietStartInput}
                              onChangeText={setQuietStartInput}
                              onEndEditing={() =>
                                commitQuietWindow(
                                  quietStartInput,
                                  quietEndInput,
                                )
                              }
                              editable={!disabled}
                              maxLength={5}
                              placeholder={CHECKIN_DEFAULT_QUIET_START}
                              placeholderTextColor={palette.mutedForeground}
                              keyboardType="numbers-and-punctuation"
                              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-center font-mono text-body text-foreground"
                            />
                          </View>
                          <Text className="pt-4 text-muted-foreground">–</Text>
                          <View className="flex-1 gap-1">
                            <Text className="text-micro text-muted-foreground">
                              {t("project.checkin.quietEnd")}
                            </Text>
                            <TextInput
                              value={quietEndInput}
                              onChangeText={setQuietEndInput}
                              onEndEditing={() =>
                                commitQuietWindow(
                                  quietStartInput,
                                  quietEndInput,
                                )
                              }
                              editable={!disabled}
                              maxLength={5}
                              placeholder={CHECKIN_DEFAULT_QUIET_END}
                              placeholderTextColor={palette.mutedForeground}
                              keyboardType="numbers-and-punctuation"
                              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-center font-mono text-body text-foreground"
                            />
                          </View>
                        </View>
                        {quietTimesEqual ? (
                          <Text className="text-caption text-destructive">
                            {t("project.checkin.quietEqual")}
                          </Text>
                        ) : !quietTimesValid ? (
                          <Text className="text-caption text-muted-foreground">
                            {t("project.checkin.timeFormatHint")}
                          </Text>
                        ) : null}
                        <Pressable
                          disabled={disabled}
                          onPress={() => setTzTarget("quiet")}
                          accessibilityRole="button"
                          className="flex-row items-center justify-between rounded-lg border border-border bg-background px-3 py-2 active:bg-secondary"
                        >
                          <Text className="text-caption text-muted-foreground">
                            {t("project.checkin.timezone")}
                          </Text>
                          <View className="flex-row items-center gap-1">
                            <Text className="text-caption font-medium text-foreground">
                              {cityLabel(baseQuietWindow.timezone)}
                            </Text>
                            <Ionicons
                              name="chevron-forward"
                              size={14}
                              color={palette.mutedForeground}
                            />
                          </View>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>

                  {/* Custom instructions entry row */}
                  {!savedInstructions ||
                  savedInstructions.default_instructions ? (
                    <Pressable
                      disabled={!savedInstructions}
                      onPress={() => setPage("instructions")}
                      accessibilityRole="button"
                      className={cn(
                        "min-h-12 flex-row items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3 active:bg-secondary",
                        !savedInstructions && "opacity-50",
                      )}
                    >
                      <Text className="text-body font-medium text-foreground">
                        {t("project.checkin.instructionsTitle")}
                      </Text>
                      <View className="flex-row items-center gap-1.5">
                        {savedInstructions ? (
                          <Text className="text-caption text-muted-foreground">
                            {instructionsUnsaved
                              ? t("project.checkin.instructionsUnsaved")
                              : savedInstructions.instructions
                                ? t("project.checkin.instructionsCustom")
                                : t("project.checkin.instructionsDefault")}
                          </Text>
                        ) : null}
                        <Ionicons
                          name="chevron-forward"
                          size={16}
                          color={palette.mutedForeground}
                        />
                      </View>
                    </Pressable>
                  ) : null}

                  {/* Timezone comparison preview */}
                  {compareZones && nextAtIso && scheduleZone ? (
                    <View className="gap-0.5 px-1">
                      <Text className="text-caption tabular-nums text-muted-foreground">
                        {t("project.checkin.nextCheckin", {
                          time: formatCheckinClock(
                            nextAtIso,
                            intlLocale,
                            scheduleZone,
                          ),
                        })}{" "}
                        · {cityLabel(scheduleZone)}
                      </Text>
                      <Text className="text-caption tabular-nums text-muted-foreground">
                        {t("project.checkin.localTime", {
                          time: formatCheckinClock(
                            nextAtIso,
                            intlLocale,
                            localZone,
                          ),
                        })}{" "}
                        · {cityLabel(localZone)}
                      </Text>
                    </View>
                  ) : null}
                </>
              ) : page === "instructions" ? (
                <>
                  <TextInput
                    multiline
                    textAlignVertical="top"
                    maxLength={CHECKIN_INSTRUCTIONS_MAX}
                    editable={!updateInstructions.isPending}
                    placeholder={defaultInstructionsText}
                    placeholderTextColor={palette.mutedForeground}
                    value={instructionsText}
                    onChangeText={(next) => setInstructionsDraft(next)}
                    accessibilityLabel={t("project.checkin.instructionsTitle")}
                    className="min-h-48 max-h-72 rounded-xl border border-border bg-card p-3 text-body leading-5 text-foreground"
                  />
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="min-w-0 flex-1 text-caption text-muted-foreground">
                      {t("project.checkin.instructionsNote")}
                    </Text>
                    <Text className="font-mono text-micro tabular-nums text-muted-foreground">
                      {instructionsText.length} / {CHECKIN_INSTRUCTIONS_MAX}
                    </Text>
                  </View>
                  <View className="flex-row items-center justify-between gap-2 pt-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={
                        updateInstructions.isPending ||
                        instructionsText.trim() ===
                          defaultInstructionsText.trim()
                      }
                      onPress={() =>
                        setInstructionsDraft(defaultInstructionsText)
                      }
                    >
                      <Text className="text-caption text-muted-foreground">
                        {t("project.checkin.instructionsRestore")}
                      </Text>
                    </Button>
                    <Button
                      size="sm"
                      disabled={
                        updateInstructions.isPending || !instructionsUnsaved
                      }
                      onPress={() => {
                        const normalized = normalizeCheckinInstructions(
                          instructionsText,
                          defaultInstructionsText,
                        );
                        void updateInstructions
                          .mutateAsync(normalized || null)
                          .then(
                            () => {
                              setInstructionsDraft(undefined);
                              setPage("settings");
                            },
                            () =>
                              Alert.alert(t("project.checkin.updateFailed")),
                          );
                      }}
                    >
                      <Text className="text-caption font-medium text-primary-foreground">
                        {t("common.save")}
                      </Text>
                    </Button>
                  </View>
                </>
              ) : (
                <View className="pb-2">
                  <Markdown content={briefView?.content ?? ""} compact />
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <TimezonePickerSheet
        visible={tzTarget !== null}
        value={
          tzTarget === "daily"
            ? (dailyZone ?? localZone)
            : baseQuietWindow.timezone
        }
        onPick={(tz) => {
          if (tzTarget === "daily") {
            commitDailyTime(dailyTimeInput, tz);
          } else if (tzTarget === "quiet") {
            commitQuietWindow(quietStartInput, quietEndInput, tz);
          }
        }}
        onClose={() => setTzTarget(null)}
      />
    </>
  );
}
