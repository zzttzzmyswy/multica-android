/**
 * Workspace usage screen (push screen reached from the More popover).
 * Mirrors web `packages/views/dashboard` — the Usage and Errors surfaces:
 *
 *  - KPI tiles: Cost / Tokens / Run time / Tasks — the same four tiles as
 *    web's KPI row; Cost sums estimateCost (authoritative ticks + the
 *    rate-table estimate) via computeDailyTotals.
 *  - Trend tab: per-day bars (pure RN Views, no chart dep) + a daily
 *    breakdown, behind a four-way Tokens / Cost / Time / Tasks toggle — same
 *    numbers as web's UsageTrendCard via aggregateDailyTokens /
 *    aggregateDailyCost / computeDailyTotals. The Cost metric's detail rows
 *    split input / output / cache-write dollars.
 *  - Leaderboard tab: per-agent tokens / cost / run time / tasks with a
 *    four-way rank control that re-orders the list, rescales the progress
 *    bars, and adds a per-row `$` column (web Leaderboard parity). Unknown
 *    agents fold into the same synthetic buckets web renders (deleted /
 *    restricted), never a raw UUID — bucketUnknownAgentRows (MUL-3776 parity:
 *    per-agent rows must reconcile with the KPI totals, so spend is folded,
 *    not dropped).
 *  - Errors tab (iteration 44): failure analysis mirroring web's dashboard
 *    Errors tab — 3 KPI tiles (failed tasks / rate / agents affected), a
 *    per-day failure bar chart, the 7-class failure mix with an error-code
 *    breakdown, and a Top Offenders list ranked by failures or rate with a
 *    TOP-8 collapse (errors-tab.tsx parity, including UNRESOLVED_AGENTS_ROW_ID
 *    folding so the list never shows a bare UUID).
 *
 * Layout divergence from web is deliberate and phone-sized: tabs replace the
 * web dashboard split, and a 7/30-day segmented control replaces the
 * full-width date-range picker — same queries, same aggregation, fewer pixels.
 */
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Link, Stack } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Project, Squad } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ProjectIcon } from "@/components/ui/project-icon";
import {
  dashboardAgentRunTimeOptions,
  dashboardFailuresByAgentOptions,
  dashboardFailuresBySquadOptions,
  dashboardFailuresDailyOptions,
  dashboardRunTimeDailyOptions,
  dashboardSquadRunTimeOptions,
  dashboardUsageByAgentOptions,
  dashboardUsageBySquadOptions,
  dashboardUsageDailyOptions,
} from "@/data/queries/usage";
import { api } from "@/data/api";
import { projectListOptions } from "@/data/queries/projects";
import { squadListOptions } from "@/data/queries/squads";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  aggregateByAgent,
  aggregateDailyCost,
  aggregateDailyTokens,
  aggregateWeeklyCost,
  aggregateWeeklyTokens,
  computeDailyTotals,
  DELETED_AGENTS_ROW_ID,
  formatTokens,
  isSyntheticAgentRow,
  RESTRICTED_AGENTS_ROW_ID,
  type DailyCostRow,
  type UsageDailyAggregate,
} from "@/lib/usage-format";
import { formatUsd } from "@/lib/runtime-usage";
import {
  aggregateDailyTasks,
  aggregateDailyTime,
  aggregateWeeklyTasks,
  aggregateWeeklyTime,
  bucketAgentDashboardRows,
  deletedAgentCount,
  formatDuration,
  mergeAgentDashboardRows,
  type AgentDashboardRow,
  type DailyTasksRow,
  type DailyTimeRow,
} from "@/lib/usage-time";
import { chartDensity, shouldLabel, tickBox } from "@/lib/chart-density";
import {
  chartFetchDays,
  dailyCutoffIso,
  dimsForDays,
  effectiveDim,
  trimToWindow,
  usageRanges,
  weekCountForDays,
  type Dim,
  type UsageRange,
} from "@/lib/usage-dim";
import {
  aggregateAgentFailures,
  aggregateDailyErrors,
  aggregateFailureClasses,
  aggregateFailureReasons,
  aggregateWeeklyErrors,
  computeFailureTotals,
  failureClassColors,
  formatRate,
  hasRateSample,
  MIN_RATE_SAMPLE,
  OFFENDER_METRIC,
  sortAgentFailures,
  UNRESOLVED_AGENTS_ROW_ID,
  type AgentFailureRow,
  type DailyErrorsRow,
  type FailureClassRow,
  type FailureReasonRow,
  type FailureTotals,
  type OffenderSort,
  type WeeklyErrorsRow,
} from "@/lib/usage-errors";
import { FAILURE_CLASSES, type FailureClass } from "@/lib/failure-class";
import { LEADERBOARD_LIMIT, leaderboardView } from "@/lib/usage-leaderboard";
import {
  ALL_SQUADS,
  DELETED_SQUADS_ROW_ID,
  STANDALONE_SQUAD,
  aggregateSquadDashboardRows,
  aggregateSquadFailures,
  computeSquadCostSummary,
  isSyntheticSquadRow,
  resolveSquadFilterParam,
  sortSquadFailures,
  type SquadDashboardRow,
  type SquadFailureRow,
} from "@/lib/usage-squad";
import {
  trendLegendSegments,
  trendStackSegments,
  type StackSegment,
} from "@/lib/usage-chart-stack";
import {
  formatTzLabel,
  formatUpdatedAt,
  latestUpdatedAt,
} from "@/lib/usage-freshness";
import { resolveViewingTimezone } from "@/lib/timezone";
import { useAuthStore } from "@/data/auth-store";
import { useFeatureEnabled } from "@/data/queries/config";
import { DASHBOARD_HISTORY_365D_FLAG } from "@multica/core/feature-flags";
import { useTranslation } from "@/lib/i18n/react";
import { useColorScheme } from "@/lib/use-color-scheme";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

type Range = UsageRange;
type ViewMode = "trend" | "leaderboard" | "errors";
type UsageMetric = "tokens" | "cost" | "time" | "tasks";

// Iteration 87: web TIME_RANGES parity (packages/views/dashboard/dashboard-shared).
// Iteration 307: 365d joined the set, gated on the same flag web reads. The
// constant that used to live here is now `usageRanges(allowYear)` in
// @/lib/usage-dim so the gated set is unit-tested rather than re-derived in
// the screen.

const CHART_HEIGHT = 112;

// How many offenders the list shows before collapsing the tail behind a
// toggle (web TOP_OFFENDER_LIMIT parity).
const TOP_OFFENDER_LIMIT = 8;

export default function UsagePage() {
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { t } = useTranslation();
  const { colorScheme } = useColorScheme();
  const muted = palette.mutedForeground;

  const [range, setRange] = useState<Range>(30);
  const [mode, setMode] = useState<ViewMode>("trend");
  const [metric, setMetric] = useState<UsageMetric>("tokens");

  // Which windows this deployment offers (iteration 307). Same flag web reads
  // (packages/views/dashboard/components/dashboard-page.tsx:190), same
  // default-false, so a server that never enabled year-long history shows
  // exactly the five ranges it showed before — and a dashboard read is never
  // made wider than the backend agreed to serve.
  const allowYear = useFeatureEnabled(DASHBOARD_HISTORY_365D_FLAG, false);
  const ranges = useMemo(() => usageRanges(allowYear), [allowYear]);

  // A range can leave the set under the reader: the flag is read from a cached
  // config that refreshes, so a deployment can turn 365d off while the screen
  // is open. Narrowing to 180d here (rather than in an effect that writes back
  // into state) keeps the page from querying a window the control no longer
  // offers — the same "derive, don't correct" rule the card grains follow.
  // `allowYear` can only ever remove 365, and 180 is always in the set, so this
  // is a safe floor rather than a general clamp.
  const effectiveRange: Range = ranges.includes(range) ? range : 180;
  // Card-scoped grains (iteration 169). Each card owns its own so the trend
  // chart and the errors trend can be read at different grains without one
  // reaching up and rewriting a page-scoped control (web MUL-5759). Both are
  // derived through `effectiveDim` rather than reset when the range narrows,
  // so 30d → 1d → 30d restores the reader's choice.
  const [trendDim, setTrendDim] = useState<Dim>("daily");
  const [errorsDim, setErrorsDim] = useState<Dim>("daily");
  // Iteration 87 page-scoped project filter: null = whole workspace, mirroring
  // web's ALL_PROJECTS->null derivation (dashboard-page.tsx). A project id
  // that no longer resolves counts as no filter — same reading web applies.
  const [projectValue, setProjectValue] = useState<string | null>(null);
  const [squadValue, setSquadValue] = useState<string>(ALL_SQUADS);
  const [leaderboardGroupBy, setLeaderboardGroupBy] = useState<"agent" | "squad">("agent");
  const [rangeModalOpen, setRangeModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [squadModalOpen, setSquadModalOpen] = useState(false);

  // The viewing timezone every rollup is sliced on (iteration 169). Same
  // source as the settings page's picker: the stored preference, else the
  // device zone. Server-side day buckets are cut on this value, so it is part
  // of every dashboard query key — changing the preference re-answers the
  // question rather than re-rendering the same numbers.
  const user = useAuthStore((s) => s.user);
  const viewTZ = useMemo(() => resolveViewingTimezone(user), [user]);

  const weekCount = weekCountForDays(effectiveRange);
  // Per-date rollups over-fetch to whole weeks so a weekly bar is not
  // truncated at the window's left edge; per-agent rollups carry no date to
  // trim, so their window stays exactly `range` server-side (web MUL-5551).
  const chartDays = chartFetchDays(effectiveRange);

  // Project list feeds the page-level project filter (iteration 87). Same
  // query as web's projectListOptions for the dashboard ProjectFilter.
  const projectsQuery = useQuery({
    ...projectListOptions(wsId),
    enabled: !!wsId,
  });
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  // A project id that no longer resolves (deleted, or stale from another
  // workspace) counts as no filter — the same reading web applies when it
  // derives the effective `projectId` for the queries.
  const effectiveProjectId = useMemo(() => {
    if (!projectValue) return null;
    return projects.some((p) => p.id === projectValue) ? projectValue : null;
  }, [projectValue, projects]);
  const selectedProject =
    projects.find((p) => p.id === effectiveProjectId) ?? null;

  const squadsQuery = useQuery({
    ...squadListOptions(wsId),
    enabled: !!wsId,
  });
  const squads = useMemo(() => squadsQuery.data ?? [], [squadsQuery.data]);
  const squadFilterParam = useMemo(
    () => resolveSquadFilterParam(squadValue, squads),
    [squadValue, squads],
  );
  const selectedSquad = useMemo(() => {
    if (!squadFilterParam || squadFilterParam === STANDALONE_SQUAD) return null;
    return squads.find((s) => s.id === squadFilterParam) ?? null;
  }, [squadFilterParam, squads]);

  const daily = useQuery(
    dashboardUsageDailyOptions(
      wsId,
      chartDays,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
  );
  const byAgent = useQuery(
    dashboardUsageByAgentOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
  );
  const bySquad = useQuery({
    ...dashboardUsageBySquadOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && squadFilterParam === null,
  });
  // Run-time / task-count rollups power the Time/Tasks metric toggle, the
  // Run time / Tasks KPI tiles and the leaderboard's run-time column
  // (iteration 45). Fetched up front like the token rollups — smaller than
  // the failure payloads, and the KPI row always shows them.
  const runTime = useQuery({
    ...dashboardAgentRunTimeOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    // These power the KPI row and the Time/Tasks trend; the Errors tab
    // shows neither, so skip the per-second refetch while it is open.
    enabled: !!wsId && mode !== "errors",
  });
  const squadRunTime = useQuery({
    ...dashboardSquadRunTimeOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && mode !== "errors" && squadFilterParam === null,
  });
  const runTimeDaily = useQuery({
    ...dashboardRunTimeDailyOptions(
      wsId,
      chartDays,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && mode !== "errors",
  });
  // include_archived so a retired agent keeps its name on the leaderboard
  // instead of collapsing into the deleted bucket (web parity).
  const agents = useQuery({
    queryKey: ["agents", wsId, "usage"] as const,
    queryFn: ({ signal }) => api.listAgents({ signal, includeArchived: true }),
    enabled: !!wsId,
  });

  // Failures rollups only fetched while the Errors tab is visible; switching
  // tabs back to it after a range change refetches via the days key.
  const failuresDaily = useQuery({
    ...dashboardFailuresDailyOptions(
      wsId,
      chartDays,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && mode === "errors",
  });
  const failuresByAgent = useQuery({
    ...dashboardFailuresByAgentOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && mode === "errors",
  });
  const failuresBySquad = useQuery({
    ...dashboardFailuresBySquadOptions(
      wsId,
      effectiveRange,
      effectiveProjectId,
      viewTZ,
      squadFilterParam,
    ),
    enabled: !!wsId && mode === "errors" && squadFilterParam === null,
  });

  const errorsLoading = failuresDaily.isLoading || failuresByAgent.isLoading;
  const errorsError = failuresDaily.error ?? failuresByAgent.error;
  const isLoading =
    daily.isLoading ||
    byAgent.isLoading ||
    runTime.isLoading ||
    runTimeDaily.isLoading ||
    agents.isLoading ||
    (mode === "errors" && errorsLoading);
  const error =
    daily.error ??
    byAgent.error ??
    runTime.error ??
    runTimeDaily.error ??
    agents.error ??
    (mode === "errors" ? errorsError : null);

  // Per-date rows are fetched over whole weeks; the daily surfaces trim back
  // to exactly `range` days on the viewer's timezone, so the extra rows the
  // weekly grain needs change nothing the daily grain shows. The weekly folds
  // below read the UNTRIMMED rows on purpose — trimming first would cut the
  // days off the leftmost week that the over-fetch exists to include.
  const cutoff = useMemo(() => dailyCutoffIso(effectiveRange, viewTZ), [effectiveRange, viewTZ]);
  const dailyInWindow = useMemo(
    () => trimToWindow(daily.data ?? [], cutoff),
    [daily.data, cutoff],
  );
  const runTimeDailyInWindow = useMemo(
    () => trimToWindow(runTimeDaily.data ?? [], cutoff),
    [runTimeDaily.data, cutoff],
  );
  const failuresDailyInWindow = useMemo(
    () => trimToWindow(failuresDaily.data ?? [], cutoff),
    [failuresDaily.data, cutoff],
  );

  const dailyRows = useMemo(
    () => aggregateDailyTokens(dailyInWindow),
    [dailyInWindow],
  );
  const dailyCost = useMemo(
    () => aggregateDailyCost(dailyInWindow),
    [dailyInWindow],
  );
  const totals = useMemo(
    () => computeDailyTotals(dailyInWindow),
    [dailyInWindow],
  );

  const dailyTime = useMemo(
    () => aggregateDailyTime(runTimeDailyInWindow),
    [runTimeDailyInWindow],
  );
  const dailyTasks = useMemo(
    () => aggregateDailyTasks(runTimeDailyInWindow),
    [runTimeDailyInWindow],
  );

  // Weekly counterparts, in the same row shapes as the daily ones so the
  // chart and its breakdown rows render either grain without branching.
  const weeklyTokens = useMemo(
    () => aggregateWeeklyTokens(daily.data ?? [], viewTZ, weekCount),
    [daily.data, viewTZ, weekCount],
  );
  const weeklyCost = useMemo(
    () => aggregateWeeklyCost(daily.data ?? [], viewTZ, weekCount),
    [daily.data, viewTZ, weekCount],
  );
  const weeklyTime = useMemo(
    () => aggregateWeeklyTime(runTimeDaily.data ?? [], viewTZ, weekCount),
    [runTimeDaily.data, viewTZ, weekCount],
  );
  const weeklyTasks = useMemo(
    () => aggregateWeeklyTasks(runTimeDaily.data ?? [], viewTZ, weekCount),
    [runTimeDaily.data, viewTZ, weekCount],
  );
  // Whole-window run-time / task totals for the KPI tiles, summed from the
  // per-agent run-time rollup (web parity: that rollup is the source of the
  // dashboard's Run time / Tasks tiles).
  const runTimeTotals = useMemo(() => {
    let totalSeconds = 0;
    let taskCount = 0;
    let failedCount = 0;
    for (const r of runTime.data ?? []) {
      totalSeconds += r.total_seconds;
      taskCount += r.task_count;
      failedCount += r.failed_count;
    }
    return { totalSeconds, taskCount, failedCount };
  }, [runTime.data]);

  // Leaderboard rows: token totals merged with the run-time rollup so
  // taskCount is the accurate distinct count and run time rides along.
  // Unknown agents fold into the deleted bucket (spend kept, time/tasks
  // dashed out — deleted agents never contributed to the run-time rollup).
  //
  // The caption's deleted count is read off `merged` — the unbucketed rows —
  // because once folded the individuals are gone and the bucket's single row
  // can no longer say how many agents it stands for.
  const mergedAgentRows = useMemo(
    () =>
      mergeAgentDashboardRows(aggregateByAgent(byAgent.data ?? []), runTime.data ?? []),
    [byAgent.data, runTime.data],
  );
  const knownAgentIds = useMemo(
    () => (agents.data ? new Set(agents.data.map((a) => a.id)) : null),
    [agents.data],
  );
  const agentRows = useMemo(
    () => bucketAgentDashboardRows(mergedAgentRows, knownAgentIds),
    [mergedAgentRows, knownAgentIds],
  );
  const deletedAgents = useMemo(
    () => deletedAgentCount(mergedAgentRows, knownAgentIds),
    [mergedAgentRows, knownAgentIds],
  );
  const knownSquadIds = useMemo(
    () => (squadsQuery.data ? new Set(squadsQuery.data.map((s) => s.id)) : null),
    [squadsQuery.data],
  );
  const squadRows = useMemo(
    () =>
      aggregateSquadDashboardRows(
        bySquad.data ?? [],
        squadRunTime.data ?? [],
        knownAgentIds,
        knownSquadIds,
      ),
    [bySquad.data, squadRunTime.data, knownAgentIds, knownSquadIds],
  );
  const squadCostSummary = useMemo(
    () => computeSquadCostSummary(squadFilterParam, squadRows, totals.cost),
    [squadFilterParam, squadRows, totals.cost],
  );
  const squadName = useMemo(() => {
    const byId = new Map(squads.map((s) => [s.id, s.name]));
    return (squadId: string): string => {
      if (squadId === DELETED_SQUADS_ROW_ID) return t("usage.deletedSquads");
      return byId.get(squadId) ?? t("usage.unknownSquad");
    };
  }, [squads, t]);
  const showSquadFilter = squads.length > 0 || squadRows.length > 0;
  const allowSquadGrouping = squadFilterParam === null && showSquadFilter;

  const agentName = useMemo(() => {
    const byId = new Map((agents.data ?? []).map((a) => [a.id, a.name]));
    return (agentId: string): string => {
      if (agentId === RESTRICTED_AGENTS_ROW_ID) return t("usage.otherAgents");
      if (agentId === DELETED_AGENTS_ROW_ID) return t("usage.deletedAgents");
      return byId.get(agentId) ?? t("usage.unknownAgent");
    };
  }, [agents.data, t]);

  const errorTotals = useMemo(
    () => computeFailureTotals(failuresDailyInWindow),
    [failuresDailyInWindow],
  );
  const dailyErrors = useMemo(
    () => aggregateDailyErrors(failuresDailyInWindow),
    [failuresDailyInWindow],
  );
  const weeklyErrors = useMemo(
    () => aggregateWeeklyErrors(failuresDaily.data ?? [], viewTZ, weekCount),
    [failuresDaily.data, viewTZ, weekCount],
  );
  const classRows = useMemo(
    () => aggregateFailureClasses(failuresDailyInWindow),
    [failuresDailyInWindow],
  );
  const reasonRows = useMemo(
    () => aggregateFailureReasons(failuresDailyInWindow),
    [failuresDailyInWindow],
  );
  const offenderRows = useMemo(
    () => aggregateAgentFailures(failuresByAgent.data ?? [], agents.data),
    [failuresByAgent.data, agents.data],
  );
  const squadOffenderRows = useMemo(
    () => aggregateSquadFailures(failuresBySquad.data ?? [], knownSquadIds),
    [failuresBySquad.data, knownSquadIds],
  );

  // The chart's bar scale follows whichever grain is on screen, so it is
  // derived inside TrendSection from the rows it actually draws rather than
  // here from the daily rows.

  // Header freshness: which zone these buckets were cut on, and when the
  // figures were last fetched. `viewTZ` is stored user input, so both formatters
  // degrade to null on a zone `Intl` rejects rather than taking the page down.
  const freshness = useMemo(() => {
    const updated = formatUpdatedAt(
      latestUpdatedAt([
        daily.dataUpdatedAt,
        byAgent.dataUpdatedAt,
        bySquad.dataUpdatedAt,
        runTime.dataUpdatedAt,
        squadRunTime.dataUpdatedAt,
        runTimeDaily.dataUpdatedAt,
        failuresDaily.dataUpdatedAt,
        failuresByAgent.dataUpdatedAt,
        failuresBySquad.dataUpdatedAt,
      ]),
      viewTZ,
    );
    const tz = formatTzLabel(viewTZ);
    if (!tz) return null;
    return updated
      ? t("usage.headerTimezoneUpdated", { tz, time: updated })
      : tz;
  }, [
    daily.dataUpdatedAt,
    byAgent.dataUpdatedAt,
    bySquad.dataUpdatedAt,
    runTime.dataUpdatedAt,
    squadRunTime.dataUpdatedAt,
    runTimeDaily.dataUpdatedAt,
    failuresDaily.dataUpdatedAt,
    failuresByAgent.dataUpdatedAt,
    failuresBySquad.dataUpdatedAt,
    viewTZ,
    t,
  ]);

  const hasActiveFilter = effectiveProjectId !== null || squadFilterParam !== null;
  const showEmpty =
    !isLoading &&
    !error &&
    mode !== "errors" &&
    dailyRows.length === 0 &&
    agentRows.length === 0;

  return (
    <>
      <Stack.Screen options={{ headerBackTitle: t("common.back") }} />
      <View className="flex-1 bg-background">
        {isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : error ? (
          <View className="px-4 gap-3 pt-4">
            <Text className="text-body text-destructive">
              {t("usage.loadError")}
              {error instanceof Error ? error.message : t("common.unknownError")}
            </Text>
            <Button
              variant="outline"
              onPress={() => {
                void daily.refetch();
                void byAgent.refetch();
                if (squadFilterParam === null) {
                  void bySquad.refetch();
                  void squadRunTime.refetch();
                }
                void runTime.refetch();
                void runTimeDaily.refetch();
                if (mode === "errors") {
                  void failuresDaily.refetch();
                  void failuresByAgent.refetch();
                  if (squadFilterParam === null) {
                    void failuresBySquad.refetch();
                  }
                }
              }}
            >
              <Text>{t("workspace.retry")}</Text>
            </Button>
          </View>
        ) : showEmpty && !hasActiveFilter ? (
          <View className="flex-1 items-center justify-center px-6 gap-1">
            <Ionicons name="bar-chart-outline" size={32} color={muted} />
            <Text className="text-body text-muted-foreground text-center mt-2">
              {t("usage.emptyTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground/70 text-center">
              {t("usage.emptyDescription")}
            </Text>
          </View>
        ) : (
          <ScrollView
            contentContainerClassName="pb-10"
            className="flex-1"
            refreshControl={
              <RefreshControl
                refreshing={
                  daily.isRefetching ||
                  byAgent.isRefetching ||
                  runTime.isRefetching ||
                  runTimeDaily.isRefetching
                }
                onRefresh={() => {
                  void daily.refetch();
                  void byAgent.refetch();
                  if (squadFilterParam === null) {
                    void bySquad.refetch();
                    void squadRunTime.refetch();
                  }
                  void runTime.refetch();
                  void runTimeDaily.refetch();
                  if (mode === "errors") {
                    void failuresDaily.refetch();
                    void failuresByAgent.refetch();
                    if (squadFilterParam === null) {
                      void failuresBySquad.refetch();
                    }
                  }
                }}
              />
            }
          >
            {/* Time range + page-level project & squad filters — mirrors web
                TimeRangeFilter / ProjectFilter / SquadFilter. */}
            <View className="flex-row flex-wrap items-center gap-2 px-4 pt-3 pb-1">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("usage.periodLabel")}
                accessibilityValue={{ text: t(`usage.range${effectiveRange}`) }}
                onPress={() => setRangeModalOpen(true)}
                className="flex-row items-center gap-1 rounded-full border border-border px-2.5 py-1"
              >
                <Ionicons name="calendar-outline" size={13} color={muted} />
                <Text className="text-caption font-medium text-foreground">
                  {t(`usage.range${effectiveRange}`)}
                </Text>
                <Ionicons name="chevron-down" size={12} color={muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("usage.projectFilterLabel")}
                onPress={() => setProjectModalOpen(true)}
                className="flex-row items-center gap-1 rounded-full border border-border px-2.5 py-1 max-w-[140px]"
              >
                <Ionicons
                  name={selectedProject ? "folder" : "folder-outline"}
                  size={13}
                  color={muted}
                />
                <Text
                  numberOfLines={1}
                  className={cn(
                    "text-caption font-medium flex-shrink",
                    selectedProject
                      ? "text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {selectedProject
                    ? selectedProject.title
                    : t("usage.projectAll")}
                </Text>
                <Ionicons name="chevron-down" size={12} color={muted} />
              </Pressable>
              {showSquadFilter ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("usage.squadFilterLabel")}
                  onPress={() => setSquadModalOpen(true)}
                  className="flex-row items-center gap-1 rounded-full border border-border px-2.5 py-1 max-w-[150px]"
                >
                  <Ionicons
                    name={squadFilterParam ? "people" : "people-outline"}
                    size={13}
                    color={muted}
                  />
                  <Text
                    numberOfLines={1}
                    className={cn(
                      "text-caption font-medium flex-shrink",
                      squadFilterParam
                        ? "text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {selectedSquad
                      ? selectedSquad.name
                      : squadFilterParam === STANDALONE_SQUAD
                        ? t("usage.squadStandalone")
                        : t("usage.squadAll")}
                  </Text>
                  <Ionicons name="chevron-down" size={12} color={muted} />
                </Pressable>
              ) : null}
            </View>

            {/* Which timezone the buckets were cut on, and when the figures
                were last fetched. Every number below is sliced on `viewTZ`, so
                without this the same chart under a different zone reads as a
                different answer with nothing on screen admitting it (web
                dashboard-page header). Dropped entirely when the stored zone
                is one Intl can't name. */}
            {freshness ? (
              <Text className="px-4 pb-1 text-micro text-muted-foreground/70">
                {freshness}
              </Text>
            ) : null}

            {/* KPI tiles — usage metrics; the Errors tab brings its own.
                Four tiles matching web's KPI row: Cost / Tokens / Run time /
                Tasks. Cost comes from estimateCost via computeDailyTotals
                (authoritative ticks + rate-table estimate).

                Iteration 171: every label carries the `· {{days}}D` window
                suffix web puts on them, and the Tokens tile carries web's
                Input/Output hint — the tile's total sums four token classes, so
                without the hint there is no way to tell an input-heavy window
                from a cache-heavy one. */}
            {mode !== "errors" ? (
              <View className="flex-row gap-3 px-4 py-3">
                <KpiCard
                  icon="cash-outline"
                  label={t("usage.totalCostLabel", { days: effectiveRange })}
                  value={formatUsd(totals.cost)}
                  hint={
                    selectedSquad
                      ? t("usage.costSquadHint", { name: selectedSquad.name })
                      : squadCostSummary
                        ? t("usage.costSquadShareHint", {
                            cost: squadCostSummary.cost,
                            pct: squadCostSummary.pct,
                          })
                        : undefined
                  }
                />
                <KpiCard
                  icon="flash"
                  label={t("usage.totalTokensLabel", { days: effectiveRange })}
                  value={formatTokens(totals.total)}
                  hint={t("usage.totalTokensHint", {
                    input: formatTokens(totals.input),
                    output: formatTokens(totals.output),
                  })}
                />
                <KpiCard
                  icon="time-outline"
                  label={t("usage.totalRunTimeLabel", { days: effectiveRange })}
                  value={formatDuration(
                    runTimeTotals.totalSeconds,
                    t("usage.lessThanMinute"),
                  )}
                  hint={t("usage.totalRunTimeHint", { tasks: runTimeTotals.taskCount })}
                />
                <KpiCard
                  icon="checkmark-circle-outline"
                  label={t("usage.totalTasksLabel", { days: effectiveRange })}
                  value={String(runTimeTotals.taskCount)}
                  hint={t("usage.totalTasksHint", { failed: runTimeTotals.failedCount })}
                />
              </View>
            ) : null}

            {/* View mode segmented control */}
            <View className="flex-row gap-2 px-4">
              <ModePill active={mode === "trend"} label="usage.trendTab" onPress={() => setMode("trend")} />
              <ModePill
                active={mode === "leaderboard"}
                label="usage.leaderboardTab"
                onPress={() => setMode("leaderboard")}
              />
              <ModePill
                active={mode === "errors"}
                label="usage.errorsTab"
                onPress={() => setMode("errors")}
              />
            </View>

            {mode === "trend" ? (
              <TrendSection
                metric={metric}
                onMetricChange={setMetric}
                allowedDims={dimsForDays(effectiveRange)}
                dim={effectiveDim(dimsForDays(effectiveRange), trendDim)}
                onDimChange={setTrendDim}
                dailyTokens={dailyRows}
                dailyCost={dailyCost}
                dailyTime={dailyTime}
                dailyTasks={dailyTasks}
                weeklyTokens={weeklyTokens}
                weeklyCost={weeklyCost}
                weeklyTime={weeklyTime}
                weeklyTasks={weeklyTasks}
                colorScheme={colorScheme}
              />
            ) : mode === "leaderboard" ? (
              <LeaderboardSection
                rows={agentRows}
                squadRows={squadRows}
                deletedAgents={deletedAgents}
                agentName={agentName}
                squadName={squadName}
                groupBy={leaderboardGroupBy}
                onGroupByChange={setLeaderboardGroupBy}
                allowSquadGrouping={allowSquadGrouping}
                colorScheme={colorScheme}
              />
            ) : (
              <ErrorsSection
                days={effectiveRange}
                totals={errorTotals}
                dailyErrors={dailyErrors}
                weeklyErrors={weeklyErrors}
                allowedDims={dimsForDays(effectiveRange)}
                dim={effectiveDim(dimsForDays(effectiveRange), errorsDim)}
                onDimChange={setErrorsDim}
                classRows={classRows}
                reasonRows={reasonRows}
                offenderRows={offenderRows}
                squadOffenderRows={squadOffenderRows}
                allowSquadGrouping={allowSquadGrouping}
                agentName={agentName}
                squadName={squadName}
                colorScheme={colorScheme}
              />
            )}
          </ScrollView>
        )}
        <RangePickerModal
          visible={rangeModalOpen}
          range={effectiveRange}
          ranges={ranges}
          onPick={(r) => {
            setRange(r);
            setRangeModalOpen(false);
          }}
          onClose={() => setRangeModalOpen(false)}
        />
        <ProjectPickerModal
          visible={projectModalOpen}
          projects={projects}
          value={effectiveProjectId}
          onPick={(id) => {
            setProjectValue(id);
            setProjectModalOpen(false);
          }}
          onClose={() => setProjectModalOpen(false)}
        />
        <SquadPickerModal
          visible={squadModalOpen}
          squads={squads}
          value={squadFilterParam ?? ALL_SQUADS}
          onPick={(next) => {
            setSquadValue(next);
            setSquadModalOpen(false);
          }}
          onClose={() => setSquadModalOpen(false)}
        />
      </View>
    </>
  );
}

/** Time-range single-select — web dashboard TimeRangeFilter DropdownMenu, as
 *  a phone-sized Modal (iteration 87). */
function RangePickerModal({
  visible,
  range,
  ranges,
  onPick,
  onClose,
}: {
  visible: boolean;
  range: Range;
  /** The gated set, passed in rather than read here so the flag is consumed
   *  once, in the page that already needs it for the queries. */
  ranges: readonly Range[];
  onPick: (next: Range) => void;
  onClose: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const primary = palette.primary;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable className="flex-1 bg-black/40" onPress={onClose}>
        <View className="flex-1 items-center justify-center px-6">
          <Pressable onPress={() => {}} className="w-full max-w-sm">
            <View className="bg-popover rounded-2xl overflow-hidden">
              <View className="px-4 py-3 border-b border-border">
                <Text className="text-title-sm font-semibold text-foreground">
                  {t("usage.periodLabel")}
                </Text>
              </View>
              <View className="py-1">
                {ranges.map((r) => {
                  const active = range === r;
                  return (
                    <Pressable
                      key={r}
                      accessibilityRole="button"
                      onPress={() => onPick(r)}
                      className="flex-row items-center justify-between px-4 py-3 active:bg-secondary"
                    >
                      <Text className="text-body text-foreground">
                        {t(`usage.range${r}`)}
                      </Text>
                      {active ? (
                        <Ionicons name="checkmark" size={18} color={primary} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

/** Page-level project filter — web dashboard ProjectFilter DropdownMenu, as a
 *  phone-sized Modal (iteration 87). "All projects" is the null filter, the
 *  same ALL_PROJECTS sentinel web derives to null. */
function ProjectPickerModal({
  visible,
  projects,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  projects: Project[];
  value: string | null;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const primary = palette.primary;
  const muted = palette.mutedForeground;
  const rows: ({ kind: "all" } | { kind: "project"; project: Project })[] = [
    { kind: "all" },
    ...[...projects]
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((p) => ({ kind: "project" as const, project: p })),
  ];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable className="flex-1 bg-black/40" onPress={onClose}>
        <View className="flex-1 items-center justify-center px-6">
          <Pressable onPress={() => {}} className="w-full max-w-sm">
            <View className="bg-popover rounded-2xl overflow-hidden">
              <View className="px-4 py-3 border-b border-border">
                <Text className="text-title-sm font-semibold text-foreground">
                  {t("usage.projectFilterLabel")}
                </Text>
              </View>
              <FlatList
                data={rows}
                className="max-h-96"
                keyboardShouldPersistTaps="handled"
                keyExtractor={(r) =>
                  r.kind === "all" ? "__all__" : `p:${r.project.id}`
                }
                renderItem={({ item }) => {
                  const selected =
                    item.kind === "all"
                      ? value === null
                      : value === item.project.id;
                  const label =
                    item.kind === "all" ? t("usage.projectAll") : item.project.title;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        onPick(item.kind === "all" ? null : item.project.id)
                      }
                      className="flex-row items-center justify-between px-4 py-3 active:bg-secondary"
                    >
                      <View className="flex-1 flex-row items-center gap-2 pr-2">
                        {item.kind === "all" ? (
                          <Ionicons
                            name="folder-open-outline"
                            size={16}
                            color={muted}
                          />
                        ) : (
                          <ProjectIcon icon={item.project.icon} size="sm" />
                        )}
                        <Text
                          numberOfLines={1}
                          className="flex-shrink text-body text-foreground"
                        >
                          {label}
                        </Text>
                      </View>
                      {selected ? (
                        <Ionicons name="checkmark" size={18} color={primary} />
                      ) : null}
                    </Pressable>
                  );
                }}
              />
            </View>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

function SquadPickerModal({
  visible,
  squads,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  squads: Squad[];
  value: string;
  onPick: (next: string) => void;
  onClose: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const primary = palette.primary;
  const muted = palette.mutedForeground;
  const rows: (
    | { kind: "all" }
    | { kind: "standalone" }
    | { kind: "squad"; squad: Squad }
  )[] = [
    { kind: "all" },
    { kind: "standalone" },
    ...[...squads]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((squad) => ({ kind: "squad" as const, squad })),
  ];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable className="flex-1 bg-black/40" onPress={onClose}>
        <View className="flex-1 items-center justify-center px-6">
          <Pressable onPress={() => {}} className="w-full max-w-sm">
            <View className="bg-popover rounded-2xl overflow-hidden">
              <View className="px-4 py-3 border-b border-border">
                <Text className="text-title-sm font-semibold text-foreground">
                  {t("usage.squadFilterLabel")}
                </Text>
              </View>
              <FlatList
                data={rows}
                className="max-h-96"
                keyboardShouldPersistTaps="handled"
                keyExtractor={(r) =>
                  r.kind === "all"
                    ? ALL_SQUADS
                    : r.kind === "standalone"
                      ? STANDALONE_SQUAD
                      : `s:${r.squad.id}`
                }
                renderItem={({ item }) => {
                  const target =
                    item.kind === "all"
                      ? ALL_SQUADS
                      : item.kind === "standalone"
                        ? STANDALONE_SQUAD
                        : item.squad.id;
                  const selected = value === target;
                  const label =
                    item.kind === "all"
                      ? t("usage.squadAll")
                      : item.kind === "standalone"
                        ? t("usage.squadStandalone")
                        : item.squad.name;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onPick(target)}
                      className="flex-row items-center justify-between px-4 py-3 active:bg-secondary"
                    >
                      <View className="flex-1 flex-row items-center gap-2 pr-2">
                        {item.kind === "squad" ? (
                          <ActorAvatar type="squad" id={item.squad.id} size={20} />
                        ) : (
                          <Ionicons
                            name={
                              item.kind === "all"
                                ? "people-outline"
                                : "person-outline"
                            }
                            size={16}
                            color={muted}
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          className="flex-shrink text-body text-foreground"
                        >
                          {label}
                        </Text>
                      </View>
                      {selected ? (
                        <Ionicons name="checkmark" size={18} color={primary} />
                      ) : null}
                    </Pressable>
                  );
                }}
              />
            </View>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

function ModePill({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      className={cn("rounded-full px-4 py-1.5", active ? "bg-foreground" : "bg-muted")}
    >
      <Text className={cn("text-caption font-medium", active ? "text-background" : "text-muted-foreground")}>
        {t(label)}
      </Text>
    </Pressable>
  );
}

function KpiCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
  hint?: string;
}) {
  const theme = useThemePalette();
  return (
    // min-h keeps the four tiles the same height whether their hint wraps to
    // one line or two, so the row below never shifts between tabs.
    <View className="flex-1 min-h-[92px] rounded-xl border border-border bg-card px-3 py-2.5">
      <View className="flex-row items-center gap-1.5">
        <Ionicons name={icon} size={13} color={theme.mutedForeground} />
        <Text
          className="text-micro text-muted-foreground"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {label}
        </Text>
      </View>
      <Text
        className="mt-1 text-title font-semibold text-foreground"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value}
      </Text>
      {hint ? (
        // The hint wraps rather than truncating: the Tokens tile's "Input · ·
        // Output" pair is the only place those two numbers appear, and a
        // quarter-width tile clips it to "Input 2.4B · …" — which is the half
        // of the pair a reader can already guess. Two lines is the cap.
        <Text className="mt-0.5 text-micro leading-tight text-muted-foreground/70" numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const METRIC_ORDER: UsageMetric[] = ["tokens", "cost", "time", "tasks"];

const METRIC_LABEL: Record<UsageMetric, string> = {
  tokens: "usage.metricTokens",
  cost: "usage.metricCost",
  time: "usage.metricTime",
  tasks: "usage.metricTasks",
};

/**
 * Spend over time: one x-axis, four metrics behind a toggle so the reader can
 * mentally overlay them (web UsageTrendCard parity). Cost prices tokens via
 * the same client-side rate table the runtime detail page uses. Pure RN
 * Views, no chart dependency.
 *
 * The Daily / Weekly grain is card-scoped (iteration 169): it changes only
 * what this card draws, never the page's range. The weekly rows arrive in the
 * same shapes as the daily ones, so the chart, the breakdown rows and the bar
 * scale all read from one selected set instead of branching on the grain.
 */
function TrendSection({
  metric,
  onMetricChange,
  allowedDims,
  dim,
  onDimChange,
  dailyTokens,
  dailyCost,
  dailyTime,
  dailyTasks,
  weeklyTokens,
  weeklyCost,
  weeklyTime,
  weeklyTasks,
  colorScheme,
}: {
  metric: UsageMetric;
  onMetricChange: (m: UsageMetric) => void;
  allowedDims: readonly Dim[];
  dim: Dim;
  onDimChange: (d: Dim) => void;
  dailyTokens: UsageDailyAggregate[];
  dailyCost: DailyCostRow[];
  dailyTime: DailyTimeRow[];
  dailyTasks: DailyTasksRow[];
  weeklyTokens: UsageDailyAggregate[];
  weeklyCost: DailyCostRow[];
  weeklyTime: DailyTimeRow[];
  weeklyTasks: DailyTasksRow[];
  colorScheme: "light" | "dark";
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const muted = theme.mutedForeground;
  const brand = theme.brand;

  const weekly = dim === "weekly";
  const tokenRows = weekly ? weeklyTokens : dailyTokens;
  const costRows = weekly ? weeklyCost : dailyCost;
  const timeRows = weekly ? weeklyTime : dailyTime;
  const taskRows = weekly ? weeklyTasks : dailyTasks;

  const maxTokens = tokenRows.reduce((m, d) => Math.max(m, d.total), 0);
  const maxCost = costRows.reduce((m, d) => Math.max(m, d.total), 0);
  const maxTime = timeRows.reduce((m, d) => Math.max(m, d.totalSeconds), 0);
  const maxTasks = taskRows.reduce(
    (m, d) => Math.max(m, d.completed + d.failed + d.cancelled),
    0,
  );

  const title = weekly
    ? metric === "tokens"
      ? t("usage.weekTrendTitle")
      : metric === "cost"
        ? t("usage.weekTrendCostTitle")
        : metric === "time"
          ? t("usage.weekTrendTimeTitle")
          : t("usage.weekTrendTasksTitle")
    : metric === "tokens"
      ? t("usage.dayTrendTitle")
      : metric === "cost"
        ? t("usage.dayTrendCostTitle")
        : metric === "time"
          ? t("usage.dayTrendTimeTitle")
          : t("usage.dayTrendTasksTitle");

  return (
    <View className="mt-3 px-4 gap-3">
      <View className="rounded-xl border border-border bg-card p-3">
        <View className="mb-2 flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-caption font-medium text-foreground">{title}</Text>
          <View className="flex-row items-center gap-1">
            {METRIC_ORDER.map((m) => (
              <MetricPill
                key={m}
                active={metric === m}
                label={t(METRIC_LABEL[m])}
                onPress={() => onMetricChange(m)}
              />
            ))}
          </View>
        </View>
        {/* Which colour is which series. The stack is only readable if the
            reader can tell input from cache read, and the cost chart's legend
            is deliberately one entry shorter than the token chart's — the
            chart itself drops that series (web ChartLegend). */}
        {trendLegendSegments(metric).length > 0 ? (
          <View className="mb-2 flex-row flex-wrap items-center gap-2.5">
            {trendLegendSegments(metric).map((seg) => (
              <ChartLegendDot key={seg.key} segment={seg} colorScheme={colorScheme} />
            ))}
          </View>
        ) : null}
        <DimPill
          allowedDims={allowedDims}
          value={dim}
          onChange={onDimChange}
          className="mb-3"
        />

        {metric === "tokens" ? (
          <StackedTrendBars
            rows={tokenRows}
            max={maxTokens}
            metric="tokens"
            noDataLabel={t("usage.noData")}
          />
        ) : metric === "cost" ? (
          <StackedTrendBars
            rows={costRows}
            max={maxCost}
            metric="cost"
            noDataLabel={t("usage.noData")}
          />
        ) : metric === "time" ? (
          <TrendBars
            rows={timeRows.map((d) => ({ date: d.date, label: d.label, value: d.totalSeconds }))}
            max={maxTime}
            color={brand}
            noDataLabel={t("usage.noData")}
          />
        ) : (
          <TasksStack rows={taskRows} max={maxTasks} theme={theme} noDataLabel={t("usage.noData")} />
        )}
      </View>

      {/* Detail rows for the active metric, at the grain on screen */}
      <View className="rounded-xl border border-border bg-card px-3">
        {metric === "tokens"
          ? tokenRows.map((d, idx) => (
              <View
                key={d.date}
                className={cn(
                  "flex-row items-center gap-2 py-2.5",
                  idx > 0 && "border-t border-border/60",
                )}
              >
                <Text className="w-14 text-caption font-medium text-foreground">{d.label}</Text>
                <TokenCell label={t("usage.inputLabel")} value={d.input} muted={muted} />
                <TokenCell label={t("usage.outputLabel")} value={d.output} muted={muted} />
                <TokenCell
                  label={t("usage.cacheLabel")}
                  value={d.cacheRead + d.cacheWrite}
                  muted={muted}
                />
                <Text className="w-16 text-right text-caption font-semibold text-foreground">
                  {formatTokens(d.total)}
                </Text>
              </View>
            ))
          : metric === "cost"
            ? costRows.map((d, idx) => (
                <View
                  key={d.date}
                  className={cn(
                    "flex-row items-center gap-2 py-2.5",
                    idx > 0 && "border-t border-border/60",
                  )}
                >
                  <Text className="w-14 text-caption font-medium text-foreground">{d.label}</Text>
                  <UsdCell label={t("usage.inputLabel")} value={d.input} muted={muted} />
                  <UsdCell label={t("usage.outputLabel")} value={d.output} muted={muted} />
                  <UsdCell label={t("usage.cacheWriteLabel")} value={d.cacheWrite} muted={muted} />
                  <Text className="w-16 text-right text-caption font-semibold text-foreground">
                    {formatUsd(d.total)}
                  </Text>
                </View>
              ))
            : metric === "time"
              ? timeRows.map((d, idx) => {
                const tasksRow = taskRows.find((x) => x.date === d.date);
                const taskCount = tasksRow
                  ? tasksRow.completed + tasksRow.failed + tasksRow.cancelled
                  : 0;
                const failed = tasksRow?.failed ?? 0;
                return (
                  <View
                    key={d.date}
                    className={cn(
                      "flex-row items-center gap-2 py-2.5",
                      idx > 0 && "border-t border-border/60",
                    )}
                  >
                    <Text className="w-14 text-caption font-medium text-foreground">{d.label}</Text>
                    <StatCell
                      value={formatDuration(d.totalSeconds, t("usage.lessThanMinute"))}
                      sublabel={t("usage.timeLabel")}
                      muted={muted}
                    />
                    <StatCell value={String(taskCount)} sublabel={t("usage.totalTasks")} muted={muted} />
                    <StatCell value={String(failed)} sublabel={t("usage.failedLabel")} muted={muted} />
                  </View>
                );
              })
            : taskRows.map((d, idx) => (
                <View
                  key={d.date}
                  className={cn(
                    "flex-row items-center gap-2 py-2.5",
                    idx > 0 && "border-t border-border/60",
                  )}
                >
                  <Text className="w-14 text-caption font-medium text-foreground">{d.label}</Text>
                  <StatCell value={String(d.completed)} sublabel={t("usage.completedLabel")} muted={muted} />
                  <StatCell value={String(d.failed)} sublabel={t("usage.failedLabel")} muted={muted} />
                  <StatCell value={String(d.cancelled)} sublabel={t("usage.cancelledLabel")} muted={muted} />
                </View>
              ))}
      </View>
    </View>
  );
}

/**
 * Daily / Weekly, scoped to the card it sits in. Renders only the dimensions
 * the page's current range allows, and renders nothing at all when only one
 * is allowed: a one-option toggle cannot be operated, and the card title
 * already says which grain is on screen (web DimSegmented).
 */
function DimPill({
  allowedDims,
  value,
  onChange,
  className,
}: {
  allowedDims: readonly Dim[];
  value: Dim;
  onChange: (d: Dim) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  if (allowedDims.length < 2) return null;
  return (
    <View className={cn("flex-row items-center gap-1", className)}>
      {allowedDims.map((d) => (
        <MetricPill
          key={d}
          active={value === d}
          label={t(d === "weekly" ? "usage.dimWeekly" : "usage.dimDaily")}
          onPress={() => onChange(d)}
        />
      ))}
    </View>
  );
}

function MetricPill({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={cn("rounded-full px-2.5 py-1", active ? "bg-foreground" : "bg-muted")}
    >
      <Text
        className={cn(
          "text-micro font-medium",
          active ? "text-background" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Colour token → i18n label for the stacked trend legend. */
const LEGEND_LABEL: Record<StackSegment["key"], string> = {
  input: "usage.legendInput",
  output: "usage.legendOutput",
  cacheRead: "usage.legendCacheRead",
  cacheWrite: "usage.legendCacheWrite",
};

/** One legend entry: colour pip + series name, in stack order. */
function ChartLegendDot({
  segment,
  colorScheme,
}: {
  segment: StackSegment;
  colorScheme: "light" | "dark";
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const color = theme[`chart${segment.chartToken}` as keyof typeof theme] as string;
  return (
    <View className="flex-row items-center gap-1">
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Text className="text-micro text-muted-foreground">{t(LEGEND_LABEL[segment.key])}</Text>
    </View>
  );
}

/**
 * Multi-segment stacked bar row for the token and cost trends (iteration 171).
 *
 * Web draws these as recharts stacks rather than single bars, because a day's
 * total says nothing about what it was made of: cache reads can dominate a raw
 * token count, and a cost total hides whether it came from input or output.
 * Segment order and colours come from `trendStackSegments`, so the two charts
 * stay in lockstep with web — including cost's deliberate omission of cache
 * read, whose dollar contribution is two orders of magnitude too small to see.
 *
 * The bar's total height is scaled against the window's largest total, so the
 * segments keep their proportion to each other and to the other days.
 */
/**
 * Measured column layout shared by every bar chart on this screen
 * (iteration 308).
 *
 * These charts are hand-rolled flex rows, which works for a week of bars and
 * silently collapses for a quarter. The row used to carry a fixed `gap-1.5`,
 * and gap in a flex row does not shrink — the columns do. At 90 daily buckets
 * the gaps alone asked for 534px inside a ~336dp card, so every column was
 * squeezed to zero and the plot rendered as an empty box while the breakdown
 * rows beneath it — same array — listed the days. Reported as "the 90-day
 * chart is blank"; it was the layout, not the data.
 *
 * So the row measures itself and derives its gap and axis stride from the width
 * it actually got (`chartDensity`). Bars keep a `maxWidth` so a sparse chart
 * still looks like bars rather than slabs, and the label row places ticks
 * absolutely so a tick wider than its column overflows rather than clipping.
 */
function BarPlot<T extends { date: string; label: string }>({
  rows,
  renderBar,
  noDataLabel,
}: {
  rows: readonly T[];
  /** Draws one column's bar; the caller scales its height to the window max. */
  renderBar: (row: T) => React.ReactNode;
  noDataLabel: string;
}) {
  const [width, setWidth] = useState(0);
  // The early return below is why the hook must be called first: `rows` goes
  // empty → non-empty as a query settles, and a hook skipped on the empty
  // render would reorder the hook list between renders.
  if (rows.length === 0) {
    return <Text className="text-caption text-muted-foreground">{noDataLabel}</Text>;
  }
  const { gap, labelStride } = chartDensity(width, rows.length);
  // Columns split what the gaps leave. Before the first layout pass the width
  // is 0 and every column takes an equal share of nothing — the bars are
  // invisible for exactly one frame, which is why nothing below depends on a
  // measured value to decide *whether* to draw.
  const columnWidth =
    width > 0 ? Math.max(0, (width - gap * (rows.length - 1)) / rows.length) : 0;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View className="flex-row items-end" style={{ height: CHART_HEIGHT }}>
        {rows.map((d, i) => (
          <View
            key={d.date}
            style={{
              width: columnWidth > 0 ? columnWidth : undefined,
              flexGrow: columnWidth > 0 ? 0 : 1,
              flexBasis: columnWidth > 0 ? "auto" : 0,
              marginRight: i < rows.length - 1 ? gap : 0,
              alignItems: "center",
            }}
          >
            {renderBar(d)}
          </View>
        ))}
      </View>
      <View style={{ height: 14 }}>
        {rows.map((d, i) =>
          shouldLabel(i, rows.length, labelStride) ? (
            // Absolutely placed across exactly one stride (see `tickBox`): a
            // label confined to its own column would be clipped to nothing at
            // 90 days, and a fixed spill would overlap its neighbour.
            <Text
              key={d.date}
              className="text-micro text-muted-foreground"
              numberOfLines={1}
              style={{
                position: "absolute",
                textAlign: "center",
                ...tickBox(i, rows.length, labelStride, columnWidth + gap),
              }}
            >
              {d.label}
            </Text>
          ) : null,
        )}
      </View>
    </View>
  );
}

function StackedTrendBars({
  rows,
  max,
  metric,
  noDataLabel,
}: {
  /** A daily or weekly bucket carrying its token classes; which of them the
   *  chart reads is decided by `trendStackSegments(metric)`, not here. */
  rows: ({ date: string; label: string } & Partial<Record<StackSegment["key"], number>>)[];
  max: number;
  metric: string;
  noDataLabel: string;
}) {
  const theme = useThemePalette();
  const segments = trendStackSegments(metric);
  return (
    <BarPlot
      rows={rows}
      noDataLabel={noDataLabel}
      renderBar={(d) => {
        const parts = segments.map((seg) => ({ seg, value: d[seg.key] ?? 0 }));
        const total = parts.reduce((sum, p) => sum + p.value, 0);
        const h = max > 0 ? Math.max((total / max) * CHART_HEIGHT, 2) : 2;
        // Within the bar, each segment takes its share of the total; a present
        // but tiny series keeps a 1px sliver so it does not vanish entirely.
        const heights = parts.map((p) =>
          total > 0 ? Math.max(Math.round((p.value / total) * h), p.value > 0 ? 1 : 0) : 0,
        );
        return (
          <View
            style={{
              height: h,
              width: "100%",
              maxWidth: 26,
              borderRadius: 4,
              overflow: "hidden",
              backgroundColor: theme.muted,
              opacity: total > 0 ? 0.9 : 0.15,
              justifyContent: "flex-end",
            }}
          >
            {/* Reversed: the last segment in stack order sits on top, so the
                first (input) renders at the bottom. */}
            {parts
              .map((p, idx) => ({ p, idx }))
              .reverse()
              .map(({ p, idx }) => (
                <View
                  key={p.seg.key}
                  style={{
                    height: heights[idx],
                    backgroundColor: theme[
                      `chart${p.seg.chartToken}` as keyof typeof theme
                    ] as string,
                  }}
                />
              ))}
          </View>
        );
      }}
    />
  );
}

/** Single-series bar row, shared by the tokens and run-time metrics. */
function TrendBars({
  rows,
  max,
  color,
  noDataLabel,
}: {
  rows: { date: string; label: string; value: number }[];
  max: number;
  color: string;
  noDataLabel: string;
}) {
  return (
    <BarPlot
      rows={rows}
      noDataLabel={noDataLabel}
      renderBar={(d) => {
        const h = max > 0 ? Math.max((d.value / max) * CHART_HEIGHT, 2) : 2;
        return (
          <View
            style={{
              height: h,
              borderTopLeftRadius: 4,
              borderTopRightRadius: 4,
              backgroundColor: color,
              opacity: d.value > 0 ? 0.85 : 0.15,
              width: "100%",
              maxWidth: 26,
            }}
          />
        );
      }}
    />
  );
}

/**
 * Task-outcome stacked bars: completed at the bottom (brand), cancelled in
 * the middle (muted — a manual stop is an outcome, not an error), failed on
 * top (destructive emphasis). Lets the reader see the day-over-day failure
 * trend without a separate chart (web DailyTasksChart parity).
 */
function TasksStack({
  rows,
  max,
  theme,
  noDataLabel,
}: {
  rows: DailyTasksRow[];
  max: number;
  theme: { brand: string; destructive: string; mutedForeground: string };
  noDataLabel: string;
}) {
  return (
    <BarPlot
      rows={rows}
      noDataLabel={noDataLabel}
      renderBar={(d) => {
        const total = d.completed + d.failed + d.cancelled;
        const h = max > 0 ? Math.max((total / max) * CHART_HEIGHT, 2) : 2;
        return (
          <View
            style={{
              height: h,
              width: "100%",
              maxWidth: 26,
              borderRadius: 4,
              overflow: "hidden",
              backgroundColor: theme.mutedForeground,
              opacity: total > 0 ? 0.9 : 0.15,
              flexDirection: "column-reverse",
            }}
          >
            {/* column-reverse: first child renders at the bottom. */}
            <View style={{ flex: d.completed, backgroundColor: theme.brand }} />
            <View style={{ flex: d.cancelled, backgroundColor: theme.mutedForeground }} />
            <View style={{ flex: d.failed, backgroundColor: theme.destructive }} />
          </View>
        );
      }}
    />
  );
}

/** Right-aligned value + sublabel cell for the per-day breakdown rows. */
function StatCell({
  value,
  sublabel,
  muted,
}: {
  value: string;
  sublabel: string;
  muted: string;
}) {
  return (
    <View className="flex-1">
      <Text className="text-right text-caption font-medium text-foreground" numberOfLines={1}>
        {value}
      </Text>
      <Text
        className="text-right text-micro text-muted-foreground"
        style={{ color: muted }}
        numberOfLines={1}
      >
        {sublabel}
      </Text>
    </View>
  );
}

function TokenCell({
  label,
  value,
  muted,
}: {
  label: string;
  value: number;
  muted: string;
}) {
  return (
    <View className="flex-1">
      <Text className="text-right text-caption font-medium text-foreground" numberOfLines={1}>
        {formatTokens(value)}
      </Text>
      <Text className="text-right text-micro text-muted-foreground" style={{ color: muted }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Right-aligned USD cell for the per-day cost breakdown rows. */
function UsdCell({
  label,
  value,
  muted,
}: {
  label: string;
  value: number;
  muted: string;
}) {
  return (
    <View className="flex-1">
      <Text className="text-right text-caption font-medium text-foreground" numberOfLines={1}>
        {`$${value.toFixed(2)}`}
      </Text>
      <Text className="text-right text-micro text-muted-foreground" style={{ color: muted }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

// Which metric ranks the leaderboard. Drives row order, progress bar width
// and the emphasised column in lockstep (web parity).
type LeaderboardMetric = "tokens" | "cost" | "time" | "tasks";

const LEADERBOARD_METRIC: Record<LeaderboardMetric, (r: AgentDashboardRow) => number> = {
  tokens: (r) => r.tokens,
  cost: (r) => r.cost,
  time: (r) => r.seconds,
  tasks: (r) => r.taskCount,
};

const LEADERBOARD_SORT_LABEL: Record<LeaderboardMetric, string> = {
  tokens: "usage.metricTokens",
  cost: "usage.metricCost",
  time: "usage.metricTime",
  tasks: "usage.metricTasks",
};

function LeaderboardSection({
  rows,
  squadRows,
  deletedAgents,
  agentName,
  squadName,
  groupBy,
  onGroupByChange,
  allowSquadGrouping,
  colorScheme,
}: {
  rows: AgentDashboardRow[];
  squadRows: SquadDashboardRow[];
  /** Distinct agents folded into the deleted bucket — drives the caption. */
  deletedAgents: number;
  agentName: (agentId: string) => string;
  squadName: (squadId: string) => string;
  groupBy: "agent" | "squad";
  onGroupByChange: (next: "agent" | "squad") => void;
  allowSquadGrouping: boolean;
  colorScheme: "light" | "dark";
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const brand = theme.brand;
  const muted = theme.mutedForeground;
  const less = t("usage.lessThanMinute");
  const [sortBy, setSortBy] = useState<LeaderboardMetric>("tokens");
  const [showAll, setShowAll] = useState(false);
  const [expandedSquads, setExpandedSquads] = useState<Record<string, boolean>>({});

  const effectiveGroupBy: "agent" | "squad" = allowSquadGrouping ? groupBy : "agent";

  // Re-rank when the sort metric changes (web parity).
  const sorted = useMemo(() => {
    const metric = LEADERBOARD_METRIC[sortBy];
    return rows.slice().sort((a, b) => metric(b) - metric(a));
  }, [rows, sortBy]);

  const sortedSquads = useMemo(() => {
    const metric = LEADERBOARD_METRIC[sortBy];
    return squadRows
      .slice()
      .sort(
        (a, b) =>
          metric(b as unknown as AgentDashboardRow) -
          metric(a as unknown as AgentDashboardRow),
      );
  }, [squadRows, sortBy]);

  // Measured across every row so a bar means the same thing in any ranking —
  // the leader always fills the track, and a bar keeps its width when the tail
  // is expanded rather than re-scaling under the reader (web parity).
  const maxValue = useMemo(() => {
    const metric = LEADERBOARD_METRIC[sortBy];
    if (effectiveGroupBy === "squad") {
      return sortedSquads.reduce(
        (m, r) => Math.max(m, metric(r as unknown as AgentDashboardRow)),
        0,
      );
    }
    return sorted.reduce((m, r) => Math.max(m, metric(r)), 0);
  }, [effectiveGroupBy, sorted, sortedSquads, sortBy]);

  // Window the ranked tail behind a toggle, and count what the caption names.
  const view = useMemo(
    () => leaderboardView(sorted, showAll, deletedAgents),
    [sorted, showAll, deletedAgents],
  );
  const visibleSquads = useMemo(() => {
    if (showAll || sortedSquads.length <= LEADERBOARD_LIMIT) return sortedSquads;
    return sortedSquads.slice(0, LEADERBOARD_LIMIT);
  }, [sortedSquads, showAll]);
  const namedSquadCount = useMemo(
    () => sortedSquads.filter((r) => !isSyntheticSquadRow(r.squadId)).length,
    [sortedSquads],
  );
  const squadCollapsible = sortedSquads.length > LEADERBOARD_LIMIT;

  const isEmpty =
    effectiveGroupBy === "squad" ? sortedSquads.length === 0 : rows.length === 0;

  return (
    <View className="mt-3 px-4">
      <View className="rounded-xl border border-border bg-card">
        <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 pt-3 pb-2">
          <Text className="text-caption font-medium text-foreground">
            {t("usage.leaderboardTitle")}
          </Text>
          <View className="flex-row items-center gap-2">
            {effectiveGroupBy === "squad" ? (
              <>
                <Text className="text-micro text-muted-foreground">
                  {t("usage.leaderboardSquadCaption", { count: namedSquadCount })}
                </Text>
                {squadCollapsible ? (
                  <Pressable onPress={() => setShowAll((v) => !v)} hitSlop={8}>
                    <Text className="text-micro text-muted-foreground underline">
                      {showAll
                        ? t("usage.leaderboardShowLess", { count: LEADERBOARD_LIMIT })
                        : t("usage.leaderboardShowAll")}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            ) : (
              <>
                <Text className="text-micro text-muted-foreground">
                  {view.deletedCount > 0
                    ? t("usage.leaderboardCaptionDeleted", {
                        count: view.namedCount,
                        deleted: view.deletedCount,
                      })
                    : t("usage.leaderboardCaption", { count: view.namedCount })}
                </Text>
                {view.collapsible ? (
                  <Pressable onPress={() => setShowAll((v) => !v)} hitSlop={8}>
                    <Text className="text-micro text-muted-foreground underline">
                      {showAll
                        ? t("usage.leaderboardShowLess", { count: LEADERBOARD_LIMIT })
                        : t("usage.leaderboardShowAll")}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
          <View className="flex-row flex-wrap items-center gap-1">
            {(Object.keys(LEADERBOARD_METRIC) as LeaderboardMetric[]).map((m) => (
              <SortPill
                key={m}
                active={sortBy === m}
                label={t(LEADERBOARD_SORT_LABEL[m])}
                onPress={() => setSortBy(m)}
              />
            ))}
          </View>
          {allowSquadGrouping ? (
            <View className="flex-row items-center gap-1">
              <SortPill
                active={effectiveGroupBy === "agent"}
                label={t("usage.leaderboardGroupAgent")}
                onPress={() => onGroupByChange("agent")}
              />
              <SortPill
                active={effectiveGroupBy === "squad"}
                label={t("usage.leaderboardGroupSquad")}
                onPress={() => onGroupByChange("squad")}
              />
            </View>
          ) : null}
        </View>
        {isEmpty ? (
          <View className="py-8 items-center">
            <Text className="text-caption text-muted-foreground">
              {t("usage.noData")}
            </Text>
          </View>
        ) : effectiveGroupBy === "squad" ? (
          visibleSquads.map((r, idx) => {
            const synthetic = isSyntheticSquadRow(r.squadId);
            const value = LEADERBOARD_METRIC[sortBy](
              r as unknown as AgentDashboardRow,
            );
            const pct = maxValue > 0 ? (value / maxValue) * 100 : 0;
            const expanded = !!expandedSquads[r.squadId];
            return (
              <View
                key={r.squadId}
                className={cn(idx > 0 && "border-t border-border/60")}
              >
                <Pressable
                  onPress={() =>
                    setExpandedSquads((prev) => ({
                      ...prev,
                      [r.squadId]: !prev[r.squadId],
                    }))
                  }
                  className="flex-row items-center gap-2 px-3 py-2.5 active:bg-secondary/50"
                >
                  <Ionicons
                    name={expanded ? "chevron-down" : "chevron-forward"}
                    size={14}
                    color={muted}
                  />
                  <View className="w-5">
                    {synthetic ? (
                      <Ionicons name="archive-outline" size={16} color={muted} />
                    ) : (
                      <ActorAvatar type="squad" id={r.squadId} size={20} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-caption font-medium text-foreground"
                      numberOfLines={1}
                    >
                      {squadName(r.squadId)}
                    </Text>
                    <View className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <View
                        style={{
                          width: `${Math.max(pct, value > 0 ? 4 : 0)}%`,
                          height: "100%",
                          borderRadius: 999,
                          backgroundColor: brand,
                          opacity: synthetic ? 0.45 : 0.8,
                        }}
                      />
                    </View>
                  </View>
                  <View className="w-12 items-end">
                    <Text
                      className="text-caption font-medium text-foreground"
                      numberOfLines={1}
                    >
                      {formatTokens(r.tokens)}
                    </Text>
                    <Text
                      className="text-micro text-muted-foreground"
                      numberOfLines={1}
                    >
                      {t("usage.metricTokens")}
                    </Text>
                  </View>
                  <View className="w-16 items-end">
                    <Text
                      className={cn(
                        "text-caption tabular-nums",
                        sortBy === "cost"
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground",
                      )}
                      numberOfLines={1}
                    >
                      {`$${r.cost.toFixed(2)}`}
                    </Text>
                    <Text
                      className="text-micro text-muted-foreground"
                      numberOfLines={1}
                    >
                      {t("usage.metricCost")}
                    </Text>
                  </View>
                  <View className="w-12 items-end">
                    <Text
                      className="text-caption text-muted-foreground"
                      numberOfLines={1}
                    >
                      {formatDuration(r.seconds, less)}
                    </Text>
                    <Text className="text-micro text-muted-foreground/70">
                      {t("usage.timeLabel")}
                    </Text>
                  </View>
                  <View className="w-10 items-end">
                    <Text
                      className="text-caption text-muted-foreground"
                      numberOfLines={1}
                    >
                      {r.taskCount}
                    </Text>
                    <Text className="text-micro text-muted-foreground/70">
                      {t("usage.tasksShort")}
                    </Text>
                  </View>
                </Pressable>
                {expanded && r.members.length > 0 ? (
                  <View className="bg-muted/30 border-t border-border/50">
                    {r.members.map((m, mIdx) => {
                      const mSynthetic = isSyntheticAgentRow(m.agentId);
                      const mDeleted = m.agentId === DELETED_AGENTS_ROW_ID;
                      return (
                        <View
                          key={`${r.squadId}-${m.agentId}`}
                          className={cn(
                            "flex-row items-center gap-2 pl-9 pr-3 py-2",
                            mIdx > 0 && "border-t border-border/40",
                          )}
                        >
                          <View className="w-5">
                            {mSynthetic ? (
                              <Ionicons
                                name="archive-outline"
                                size={14}
                                color={muted}
                              />
                            ) : (
                              <ActorAvatar type="agent" id={m.agentId} size={18} />
                            )}
                          </View>
                          <Text
                            className="flex-1 text-micro text-foreground"
                            numberOfLines={1}
                          >
                            {agentName(m.agentId)}
                          </Text>
                          <Text className="w-12 text-right text-micro tabular-nums text-muted-foreground">
                            {formatTokens(m.tokens)}
                          </Text>
                          <Text className="w-16 text-right text-micro tabular-nums text-muted-foreground">
                            {`$${m.cost.toFixed(2)}`}
                          </Text>
                          <Text className="w-12 text-right text-micro tabular-nums text-muted-foreground">
                            {mDeleted ? "—" : formatDuration(m.seconds, less)}
                          </Text>
                          <Text className="w-10 text-right text-micro tabular-nums text-muted-foreground">
                            {mDeleted ? "—" : m.taskCount}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          })
        ) : (
          view.rows.map((r, idx) => {
            const synthetic = isSyntheticAgentRow(r.agentId);
            const deleted = r.agentId === DELETED_AGENTS_ROW_ID;
            const value = LEADERBOARD_METRIC[sortBy](r);
            const pct = maxValue > 0 ? (value / maxValue) * 100 : 0;
            return (
              <View
                key={r.agentId}
                className={cn(
                  "flex-row items-center gap-2 px-3 py-2.5",
                  idx > 0 && "border-t border-border/60",
                )}
              >
                <View className="w-5">
                  {synthetic ? (
                    <Ionicons name="archive-outline" size={16} color={muted} />
                  ) : (
                    <ActorAvatar type="agent" id={r.agentId} size={20} />
                  )}
                </View>
                <View className="flex-1">
                  <Text
                    className="text-caption font-medium text-foreground"
                    numberOfLines={1}
                  >
                    {agentName(r.agentId)}
                  </Text>
                  <View className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <View
                      style={{
                        width: `${Math.max(pct, value > 0 ? 4 : 0)}%`,
                        height: "100%",
                        borderRadius: 999,
                        backgroundColor: brand,
                        opacity: synthetic ? 0.45 : 0.8,
                      }}
                    />
                  </View>
                </View>
                <View className="w-12 items-end">
                  <Text
                    className="text-caption font-medium text-foreground"
                    numberOfLines={1}
                  >
                    {formatTokens(r.tokens)}
                  </Text>
                  <Text
                    className="text-micro text-muted-foreground"
                    numberOfLines={1}
                  >
                    {t("usage.metricTokens")}
                  </Text>
                </View>
                <View className="w-16 items-end">
                  <Text
                    className={cn(
                      "text-caption tabular-nums",
                      sortBy === "cost"
                        ? "font-semibold text-foreground"
                        : "text-muted-foreground",
                    )}
                    numberOfLines={1}
                  >
                    {`$${r.cost.toFixed(2)}`}
                  </Text>
                  <Text
                    className="text-micro text-muted-foreground"
                    numberOfLines={1}
                  >
                    {t("usage.metricCost")}
                  </Text>
                </View>
                <View className="w-12 items-end">
                  {deleted ? (
                    <Text className="text-caption text-muted-foreground">—</Text>
                  ) : (
                    <>
                      <Text
                        className="text-caption text-muted-foreground"
                        numberOfLines={1}
                      >
                        {formatDuration(r.seconds, less)}
                      </Text>
                      <Text className="text-micro text-muted-foreground/70">
                        {t("usage.timeLabel")}
                      </Text>
                    </>
                  )}
                </View>
                <View className="w-10 items-end">
                  {deleted ? (
                    <Text className="text-caption text-muted-foreground">—</Text>
                  ) : (
                    <>
                      <Text
                        className="text-caption text-muted-foreground"
                        numberOfLines={1}
                      >
                        {r.taskCount}
                      </Text>
                      <Text className="text-micro text-muted-foreground/70">
                        {t("usage.tasksShort")}
                      </Text>
                    </>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Errors tab (iteration 44) — failure analysis mirroring web's dashboard
// Errors tab (packages/views/dashboard/components/errors-tab.tsx). Pure RN
// Views only; the 7-class colour ramp comes from failureClassColors().
// ---------------------------------------------------------------------------

const FAILURE_CLASS_KEY: Record<FailureClass, string> = {
  auth: "usage.errors.class.auth",
  rate_limit: "usage.errors.class.rateLimit",
  timeout: "usage.errors.class.timeout",
  provider: "usage.errors.class.provider",
  runtime: "usage.errors.class.runtime",
  agent: "usage.errors.class.agent",
  other: "usage.errors.class.other",
};

function ErrorsSection({
  days,
  totals,
  dailyErrors,
  weeklyErrors,
  allowedDims,
  dim,
  onDimChange,
  classRows,
  reasonRows,
  offenderRows,
  squadOffenderRows,
  allowSquadGrouping,
  agentName,
  squadName,
  colorScheme,
}: {
  days: number;
  totals: FailureTotals;
  dailyErrors: DailyErrorsRow[];
  weeklyErrors: WeeklyErrorsRow[];
  allowedDims: readonly Dim[];
  dim: Dim;
  onDimChange: (d: Dim) => void;
  classRows: FailureClassRow[];
  reasonRows: FailureReasonRow[];
  offenderRows: AgentFailureRow[];
  squadOffenderRows: SquadFailureRow[];
  allowSquadGrouping: boolean;
  agentName: (agentId: string) => string;
  squadName: (squadId: string) => string;
  colorScheme: "light" | "dark";
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const muted = palette.mutedForeground;

  // Affected-agent count is the offender-row count so the tile and the list
  // can never disagree (web parity).
  const affectedAgents = offenderRows.length;
  const worst = offenderRows[0];
  const worstName = worst
    ? worst.agentId === UNRESOLVED_AGENTS_ROW_ID
      ? t("usage.errors.otherAgents")
      : agentName(worst.agentId)
    : null;

  return (
    <View className="mt-3 px-4 gap-3">
      <View className="flex-row gap-3">
        <KpiCard
          icon="close-circle-outline"
          label={t("usage.errors.kpiFailedLabel", { days })}
          value={String(totals.failed)}
          hint={t("usage.errors.kpiFailedHint", { total: totals.total })}
        />
        <KpiCard
          icon="alert-circle-outline"
          label={t("usage.errors.kpiRateLabel", { days })}
          value={formatRate(totals.failed, totals.total)}
          hint={t("usage.errors.summary", {
            failed: totals.failed,
            total: totals.total,
            rate: formatRate(totals.failed, totals.total),
          })}
        />
        <KpiCard
          icon="people-outline"
          label={t("usage.errors.kpiAgentsLabel", { days })}
          value={String(affectedAgents)}
          hint={
            worst && worstName
              ? t("usage.errors.kpiAgentsHint", { name: worstName, count: worst.failed })
              : undefined
          }
        />
      </View>

      {totals.failed === 0 ? (
        <View className="items-center gap-2 py-12">
          <Ionicons name="alert-circle-outline" size={32} color={muted} />
          <Text className="text-center text-caption text-muted-foreground">
            {t("usage.errors.noData")}
          </Text>
        </View>
      ) : (
        <>
          <ErrorTrendSection
            dailyRows={dailyErrors}
            weeklyRows={weeklyErrors}
            allowedDims={allowedDims}
            dim={dim}
            onDimChange={onDimChange}
          />
          <ErrorMixCard
            totals={totals}
            classRows={classRows}
            reasonRows={reasonRows}
            colorScheme={colorScheme}
          />
          <OffendersCard
            rows={offenderRows}
            squadRows={squadOffenderRows}
            allowSquadGrouping={allowSquadGrouping}
            agentName={agentName}
            squadName={squadName}
            colorScheme={colorScheme}
          />
        </>
      )}
    </View>
  );
}

/** Failures over time, on the same bar style as the Trend tab. The grain is
 *  card-scoped like the trend card's, and both grains carry the same
 *  `{ date, label, failed }` reading so one bar renderer serves either. */
function ErrorTrendSection({
  dailyRows,
  weeklyRows,
  allowedDims,
  dim,
  onDimChange,
}: {
  dailyRows: DailyErrorsRow[];
  weeklyRows: WeeklyErrorsRow[];
  allowedDims: readonly Dim[];
  dim: Dim;
  onDimChange: (d: Dim) => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const destructive = palette.destructive;
  const weekly = dim === "weekly";
  const rows: { date: string; label: string; failed: number }[] = weekly
    ? weeklyRows.map((r) => ({ date: r.weekStart, label: r.label, failed: r.failed }))
    : dailyRows.map((r) => ({ date: r.date, label: r.label, failed: r.failed }));
  const max = rows.reduce((m, r) => Math.max(m, r.failed), 0);

  return (
    <View className="rounded-xl border border-border bg-card p-3">
      <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-caption font-medium text-foreground">
          {t(weekly ? "usage.errors.weekTrendTitle" : "usage.errors.trendTitle")}
        </Text>
        <DimPill allowedDims={allowedDims} value={dim} onChange={onDimChange} />
      </View>
      {rows.length === 0 ? (
        <Text className="text-caption text-muted-foreground">{t("usage.noData")}</Text>
      ) : (
        <BarPlot
          rows={rows}
          noDataLabel={t("usage.noData")}
          renderBar={(d) => {
            const h = max > 0 ? Math.max((d.failed / max) * CHART_HEIGHT, 2) : 2;
            return (
              <View
                style={{
                  height: h,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                  backgroundColor: destructive,
                  opacity: d.failed > 0 ? 0.85 : 0.15,
                  width: "100%",
                  maxWidth: 26,
                }}
              />
            );
          }}
        />
      )}
    </View>
  );
}

/** What kind of thing broke: the class mix, with the raw error codes one tap
 *  away. */
function ErrorMixCard({
  totals,
  classRows,
  reasonRows,
  colorScheme,
}: {
  totals: FailureTotals;
  classRows: FailureClassRow[];
  reasonRows: FailureReasonRow[];
  colorScheme: "light" | "dark";
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const [showReasons, setShowReasons] = useState(false);
  const colors = failureClassColors(palette.destructive, palette.card);
  const classLabel = (c: FailureClass) => t(FAILURE_CLASS_KEY[c]);

  return (
    <View className="rounded-xl border border-border bg-card">
      <View className="flex-row items-center justify-between border-b border-border/60 px-4 pb-2 pt-3">
        <Text className="text-caption font-medium text-foreground">
          {t("usage.errors.mixTitle", { failed: totals.failed })}
        </Text>
        <Pressable onPress={() => setShowReasons((v) => !v)} hitSlop={8}>
          <Text className="text-micro text-muted-foreground underline">
            {showReasons ? t("usage.errors.hideReasons") : t("usage.errors.showReasons")}
          </Text>
        </Pressable>
      </View>
      <View className="p-4">
        {showReasons ? (
          <ReasonList rows={reasonRows} colors={colors} />
        ) : (
          <ClassComposition rows={classRows} classLabel={classLabel} colors={colors} />
        )}
      </View>
    </View>
  );
}

/**
 * Class breakdown as one 100%-stacked bar plus a legend. Segments ordered by
 * count desc (the aggregator's order) so the bar reads heaviest-first.
 */
function ClassComposition({
  rows,
  classLabel,
  colors,
}: {
  rows: FailureClassRow[];
  classLabel: (c: FailureClass) => string;
  colors: Record<FailureClass, string>;
}) {
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  if (total === 0) return null;

  return (
    <View className="gap-2.5">
      <View className="h-2 w-full flex-row overflow-hidden rounded-full bg-muted">
        {rows.map((row) => (
          <View
            key={row.failureClass}
            style={{
              width: `${(row.count / total) * 100}%`,
              backgroundColor: colors[row.failureClass],
            }}
          />
        ))}
      </View>
      <View className="flex-row flex-wrap gap-x-4 gap-y-1.5">
        {rows.map((row) => (
          <View key={row.failureClass} className="flex-row items-center gap-1.5">
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                backgroundColor: colors[row.failureClass],
              }}
            />
            <Text className="text-micro text-foreground">{classLabel(row.failureClass)}</Text>
            <Text className="text-micro text-muted-foreground">{row.count}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Raw `failure_reason` values behind the class summary. Unlocalised on
 * purpose: they are the backend's wire enum, and an operator pasting one
 * into a log search needs the exact string.
 */
function ReasonList({
  rows,
  colors,
}: {
  rows: FailureReasonRow[];
  colors: Record<FailureClass, string>;
}) {
  return (
    <View className="gap-1.5">
      {rows.map((row) => (
        <View key={row.reason} className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                backgroundColor: colors[row.failureClass],
              }}
            />
            <Text className="text-micro text-muted-foreground" numberOfLines={1}>
              {row.reason}
            </Text>
          </View>
          <Text className="text-micro tabular-nums text-foreground">{row.count}</Text>
        </View>
      ))}
    </View>
  );
}

/** Top Offenders list: rank, stacked per-class bars, Failed/Rate sort toggle,
 *  By-agent / By-squad grouping switch, TOP-8 collapse and small-sample disclaimers. */
function OffendersCard({
  rows,
  squadRows,
  allowSquadGrouping,
  agentName,
  squadName,
  colorScheme,
}: {
  rows: AgentFailureRow[];
  squadRows: SquadFailureRow[];
  allowSquadGrouping: boolean;
  agentName: (agentId: string) => string;
  squadName: (squadId: string) => string;
  colorScheme: "light" | "dark";
}) {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const [sortBy, setSortBy] = useState<OffenderSort>("failed");
  const [groupBy, setGroupBy] = useState<"agent" | "squad">("agent");

  const effectiveGroupBy: "agent" | "squad" = allowSquadGrouping ? groupBy : "agent";

  const sorted = useMemo(() => sortAgentFailures(rows, sortBy), [rows, sortBy]);
  const sortedSquads = useMemo(
    () => sortSquadFailures(squadRows, sortBy),
    [squadRows, sortBy],
  );
  // The leader fills the track, measured over every row rather than the
  // visible ones (web parity) so a bar means the same thing collapsed and
  // expanded.
  const leader =
    effectiveGroupBy === "squad" ? sortedSquads[0] : sorted[0];
  const maxValue = leader
    ? sortBy === "failed"
      ? leader.failed
      : leader.rate
    : 0;
  const visible = showAll ? sorted : sorted.slice(0, TOP_OFFENDER_LIMIT);
  const visibleSquads = showAll
    ? sortedSquads
    : sortedSquads.slice(0, TOP_OFFENDER_LIMIT);
  const activeCount =
    effectiveGroupBy === "squad" ? sortedSquads.length : sorted.length;
  const offenderName = (agentId: string) =>
    agentId === UNRESOLVED_AGENTS_ROW_ID
      ? t("usage.errors.otherAgents")
      : agentName(agentId);

  return (
    <View className="rounded-xl border border-border bg-card">
      <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 pb-2 pt-3">
        <Text className="text-caption font-medium text-foreground">
          {effectiveGroupBy === "squad"
            ? t("usage.errors.bySquad")
            : t("usage.errors.byAgent")}
        </Text>
        <View className="flex-row flex-wrap items-center gap-1.5">
          {allowSquadGrouping ? (
            <View className="flex-row items-center gap-1 mr-1">
              <SortPill
                active={effectiveGroupBy === "agent"}
                label={t("usage.errors.groupAgent")}
                onPress={() => setGroupBy("agent")}
              />
              <SortPill
                active={effectiveGroupBy === "squad"}
                label={t("usage.errors.groupSquad")}
                onPress={() => setGroupBy("squad")}
              />
            </View>
          ) : null}
          <Text className="text-micro text-muted-foreground">{t("usage.errors.sortLabel")}</Text>
          <SortPill
            active={sortBy === "failed"}
            label={t("usage.errors.sortFailed")}
            onPress={() => setSortBy("failed")}
          />
          <SortPill
            active={sortBy === "rate"}
            label={t("usage.errors.sortRate")}
            onPress={() => setSortBy("rate")}
          />
        </View>
      </View>
      {activeCount > 0 ? (
        <View className="px-4">
          <View className="flex-row items-center gap-2 border-b border-border/60 py-2">
            <View className="w-5" />
            <Text className="flex-1 text-micro font-medium text-muted-foreground">
              {effectiveGroupBy === "squad"
                ? t("usage.errors.headerSquad")
                : t("usage.errors.headerAgent")}
            </Text>
            <Text
              className={cn(
                "w-12 text-right text-micro font-medium",
                sortBy === "failed" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {t("usage.errors.headerFailed")}
            </Text>
            <Text className="w-12 text-right text-micro font-medium text-muted-foreground">
              {t("usage.errors.headerRuns")}
            </Text>
            <Text
              className={cn(
                "w-14 text-right text-micro font-medium",
                sortBy === "rate" ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {t("usage.errors.headerRate")}
            </Text>
          </View>
          {effectiveGroupBy === "squad"
            ? visibleSquads.map((row) => (
                <SquadOffenderRow
                  key={row.squadId}
                  row={row}
                  name={squadName(row.squadId)}
                  maxValue={maxValue}
                  sortBy={sortBy}
                />
              ))
            : visible.map((row) => (
                <OffenderRow
                  key={row.agentId}
                  row={row}
                  name={offenderName(row.agentId)}
                  maxValue={maxValue}
                  sortBy={sortBy}
                  colorScheme={colorScheme}
                />
              ))}
          {activeCount > TOP_OFFENDER_LIMIT ? (
            <Pressable onPress={() => setShowAll((v) => !v)} className="py-2.5" hitSlop={8}>
              <Text className="text-center text-micro text-muted-foreground underline">
                {showAll
                  ? t("usage.errors.showLess", { count: TOP_OFFENDER_LIMIT })
                  : t("usage.errors.showAll", { count: activeCount })}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View className="py-6 items-center">
          <Text className="text-caption text-muted-foreground">
            {t("usage.noData")}
          </Text>
        </View>
      )}
    </View>
  );
}

function SquadOffenderRow({
  row,
  name,
  maxValue,
  sortBy,
}: {
  row: SquadFailureRow;
  name: string;
  maxValue: number;
  sortBy: OffenderSort;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const colors = failureClassColors(palette.destructive, palette.card);
  const synthetic = isSyntheticSquadRow(row.squadId);

  const segments = FAILURE_CLASSES.filter((c) => row.classes[c] > 0);
  const value = sortBy === "failed" ? row.failed : row.rate;
  const pct = maxValue > 0 ? Math.min(100, (value / maxValue) * 100) : 0;
  const weakSample = row.total < MIN_RATE_SAMPLE;

  return (
    <View className="border-b border-border/60 py-2.5">
      <View className="flex-row items-center gap-2">
        <View className="w-5">
          {synthetic ? (
            <Ionicons name="archive-outline" size={16} color={palette.mutedForeground} />
          ) : (
            <ActorAvatar type="squad" id={row.squadId} size={20} />
          )}
        </View>
        <View className="flex-1">
          {synthetic || !wsSlug ? (
            <Text
              className={cn(
                "text-caption",
                synthetic
                  ? "italic text-muted-foreground"
                  : "font-medium text-foreground",
              )}
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : (
            <Link href={`/${wsSlug}/more/squads/${row.squadId}`} asChild>
              <Pressable accessibilityRole="link">
                <Text
                  className="text-caption font-medium text-foreground"
                  numberOfLines={1}
                >
                  {name}
                </Text>
              </Pressable>
            </Link>
          )}
          <View className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <View
              style={{
                width: `${pct}%`,
                height: "100%",
                flexDirection: "row",
                overflow: "hidden",
                borderRadius: 999,
              }}
            >
              {segments.map((c) => (
                <View
                  key={c}
                  style={{
                    flex: row.classes[c] / row.failed,
                    backgroundColor: colors[c],
                  }}
                />
              ))}
            </View>
          </View>
        </View>
        <Text
          className={cn(
            "w-12 text-right text-caption tabular-nums",
            sortBy === "failed"
              ? "font-semibold text-foreground"
              : "text-muted-foreground",
          )}
        >
          {row.failed}
        </Text>
        <Text className="w-12 text-right text-caption tabular-nums text-muted-foreground">
          {row.total}
        </Text>
        <Text
          className={cn(
            "w-14 text-right text-caption tabular-nums",
            sortBy === "rate" && !weakSample
              ? "font-semibold text-foreground"
              : "text-muted-foreground",
          )}
        >
          {formatRate(row.failed, row.total)}
        </Text>
      </View>
      {weakSample ? (
        <Text className="mt-1 text-micro text-muted-foreground/70">
          {t("usage.errors.lowSample", { count: MIN_RATE_SAMPLE })}
        </Text>
      ) : null}
    </View>
  );
}

function SortPill({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={cn("rounded-full px-2.5 py-1", active ? "bg-foreground" : "bg-muted")}
    >
      <Text
        className={cn(
          "text-micro font-medium",
          active ? "text-background" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * One offender row: identity, a proportional per-class stacked bar, then one
 * column per number. The bar measures whatever the list is sorted by, and the
 * matching column is emphasised (web parity, incl. the white-emphasis rule:
 * a demoted small-sample row never takes the emphasis under Rate).
 */
function OffenderRow({
  row,
  name,
  maxValue,
  sortBy,
  colorScheme,
}: {
  row: AgentFailureRow;
  name: string;
  maxValue: number;
  sortBy: OffenderSort;
  colorScheme: "light" | "dark";
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const colors = failureClassColors(palette.destructive, palette.card);
  const unresolved = row.agentId === UNRESOLVED_AGENTS_ROW_ID;

  const segments = FAILURE_CLASSES.filter((c) => row.classes[c] > 0);
  const value = OFFENDER_METRIC[sortBy](row);
  // Clamped, not just scaled: under the Rate ranking a small-sample row is
  // demoted below the leader while still able to carry a higher rate, and an
  // unclamped width would overflow the track (web parity).
  const pct = maxValue > 0 ? Math.min(100, (value / maxValue) * 100) : 0;
  const weakSample = !hasRateSample(row);

  return (
    <View className="border-b border-border/60 py-2.5">
      <View className="flex-row items-center gap-2">
        <View className="w-5">
          {unresolved ? (
            <Ionicons name="archive-outline" size={16} color={palette.mutedForeground} />
          ) : (
            <ActorAvatar type="agent" id={row.agentId} size={20} />
          )}
        </View>
        <View className="flex-1">
          {/* A named agent links into its detail page — the drill-down from
              "this agent is the problem" to the failed runs themselves. An
              unresolved row has no page to open (the agent is hard-deleted or
              private to someone else) and no name to show, so it stays inert:
              rendering the id would leak a bare UUID and, for a private agent,
              its existence and failure profile to a member who cannot see it
              (web errors-tab.tsx:530-546). */}
          {unresolved || !wsSlug ? (
            <Text
              className={cn(
                "text-caption",
                unresolved ? "italic text-muted-foreground" : "font-medium text-foreground",
              )}
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : (
            <Link
              href={`/${wsSlug}/more/agents/${row.agentId}?view=overview`}
              asChild
            >
              <Pressable accessibilityRole="link">
                <Text className="text-caption font-medium text-foreground" numberOfLines={1}>
                  {name}
                </Text>
              </Pressable>
            </Link>
          )}
          <View className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <View
              style={{
                width: `${pct}%`,
                height: "100%",
                flexDirection: "row",
                overflow: "hidden",
                borderRadius: 999,
              }}
            >
              {segments.map((c) => (
                <View
                  key={c}
                  style={{
                    flex: row.classes[c] / row.failed,
                    backgroundColor: colors[c],
                  }}
                />
              ))}
            </View>
          </View>
        </View>
        <Text
          className={cn(
            "w-12 text-right text-caption tabular-nums",
            sortBy === "failed" ? "font-semibold text-foreground" : "text-muted-foreground",
          )}
        >
          {row.failed}
        </Text>
        <Text className="w-12 text-right text-caption tabular-nums text-muted-foreground">
          {row.total}
        </Text>
        <Text
          className={cn(
            "w-14 text-right text-caption tabular-nums",
            sortBy === "rate" && !weakSample
              ? "font-semibold text-foreground"
              : "text-muted-foreground",
          )}
        >
          {formatRate(row.failed, row.total)}
        </Text>
      </View>
      {weakSample ? (
        <Text className="mt-1 text-micro text-muted-foreground/70">
          {t("usage.errors.lowSample", { count: MIN_RATE_SAMPLE })}
        </Text>
      ) : null}
    </View>
  );
}