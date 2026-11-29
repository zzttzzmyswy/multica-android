/**
 * The project's progress panel (iteration 304) — summary bar, weekly trend and
 * forecast sentence. Phone port of web's `ProjectProgressSection`
 * (`packages/views/projects/components/project-progress-section.tsx`).
 *
 * Three decisions worth stating, because each one is a bug the panel would
 * otherwise ship:
 *
 * **1. The percentage comes from the server.** `progress` is resolved through
 * `getProjectProgress` (`@multica/core/projects/progress`), which returns
 * `project.progress` verbatim when the server sends it and only derives
 * `done_count / issue_count` when the field is ABSENT. Those are different
 * numbers by construction — `progress.scope` excludes cancelled issues while
 * `issue_count` includes them — so dividing locally reports a different
 * percentage than the browser shows for the same project. Measured on the
 * deployment while writing this: the server answers 96%, local division says
 * 97%.
 *
 * **2. A missing series is not a flat series.** The trend draws only from
 * `history` (two points minimum) and the forecast line only from `forecast`;
 * neither is invented from the summary. `trendOrNull` owns that boundary so
 * the chart and the summary cannot disagree about whether there is a history.
 *
 * **3. Everything degrades.** The detail read can fail while the project read
 * succeeds, so the panel renders the summary from the project alone and
 * simply omits the parts it has no data for. That is why the summary bar is
 * driven by `progress` rather than by this query.
 */
import { useMemo } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Svg, { Line, Polygon, Polyline } from "react-native-svg";
import type { Project, ProjectProgress } from "@multica/core/types";
import { getProjectProgress, progressShare } from "@multica/core/projects/progress";
import { Text } from "@/components/ui/text";
import { Skeleton } from "@/components/ui/skeleton";
import { projectProgressOptions } from "@/data/queries/projects";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import {
  CHART_HEIGHT,
  CHART_TOP,
  CHART_WIDTH,
  chartGeometry,
  forecastSentence,
  progressLegend,
  trendOrNull,
} from "@/lib/project-progress-presentation";
import { formatIssueDate } from "@/lib/format-date";

/**
 * `project.progress` when the server sent it, else the older counts. Exported
 * for the header card, so the card and this panel cannot drift onto two
 * different percentages.
 */
export function resolveProjectProgress(project: Project | null | undefined): ProjectProgress {
  return getProjectProgress(project);
}

export function ProjectProgressPanel({ project }: { project: Project }) {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const progress = resolveProjectProgress(project);
  const detail = useQuery(projectProgressOptions(wsId, project.id));

  // The series and the forecast are only trustworthy once the read answered;
  // a pending read must not render as "no trend" (that is what the query's
  // own data would say if it were empty, and the two look identical).
  const history = detail.data?.history;
  const forecast = detail.data?.forecast;

  if (progress.scope === 0) {
    return (
      <View className="gap-1.5">
        <View className="flex-row items-baseline gap-2">
          <Text className="text-title font-semibold tabular-nums text-foreground">0%</Text>
          <Text className="text-caption text-muted-foreground">
            {t("project.progressNoIssues")}
          </Text>
        </View>
        <View className="h-2 rounded-full bg-secondary" />
        {progress.cancelled > 0 ? (
          <Text className="text-caption text-muted-foreground">
            {t("project.progressCancelled", { count: progress.cancelled })}
          </Text>
        ) : null}
        {!project.archived_at ? (
          <Text className="text-caption text-muted-foreground">
            {t("project.progressEmptyHint")}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View className="gap-3">
      <ProgressSummary progress={progress} />

      {detail.isPending ? (
        <Skeleton className="h-24 w-full rounded-md" />
      ) : (
        <>
          {trendOrNull(history) ? (
            <ProgressTrend
              history={history!}
              forecast={forecast ?? null}
              dueDate={project.due_date}
            />
          ) : null}
          <ForecastNote
            progress={progress}
            history={history}
            forecast={forecast ?? null}
            dueDate={project.due_date}
          />
        </>
      )}
    </View>
  );
}

function ProgressSummary({ progress }: { progress: ProjectProgress }) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const legend = progressLegend(progress);
  const completedShare = progressShare(progress, progress.completed);
  const startedShare = progressShare(progress, progress.started);

  return (
    <View className="gap-1.5">
      <View className="flex-row items-baseline gap-2">
        <Text className="text-title font-semibold tabular-nums text-foreground">
          {progress.percent}%
        </Text>
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {t("project.progressSummary", {
            count: progress.scope,
            completed: progress.completed,
          })}
        </Text>
      </View>

      {/* Two-segment bar: completed then started. Unstarted is the track
          showing through, which is why it needs no third segment — drawing it
          would only paint the background colour over the background. */}
      <View
        className="h-2 flex-row overflow-hidden rounded-full bg-secondary"
        accessibilityRole="image"
        accessibilityLabel={t("project.progressA11y", {
          completed: progress.completed,
          started: progress.started,
          unstarted: progress.unstarted,
        })}
      >
        <View
          className="h-full"
          style={{ width: `${completedShare * 100}%`, backgroundColor: theme.info }}
        />
        <View
          className="h-full"
          style={{ width: `${startedShare * 100}%`, backgroundColor: theme.warning }}
        />
      </View>

      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        {legend.map((band) => (
          <View key={band.key} className="flex-row items-center gap-1.5">
            <View
              className="h-2 w-2 rounded-sm"
              style={{
                backgroundColor:
                  band.key === "completed"
                    ? theme.info
                    : band.key === "started"
                      ? theme.warning
                      : theme.muted,
              }}
            />
            <Text className="text-caption text-muted-foreground">{t(band.labelKey)}</Text>
            <Text className="text-caption tabular-nums text-foreground">{band.count}</Text>
          </View>
        ))}
      </View>

      {progress.cancelled > 0 ? (
        <Text className="text-caption text-muted-foreground">
          {t("project.progressCancelled", { count: progress.cancelled })}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The weekly trend. Deliberately a static SVG with no entry animation: the app
 * ships a reduce-motion setting, and a chart that animates its reveal is
 * exactly the kind of motion that setting exists to suppress — so the honest
 * implementation is the one that never needs suppressing.
 */
function ProgressTrend({
  history,
  forecast,
  dueDate,
}: {
  history: NonNullable<ReturnType<typeof trendOrNull>>;
  forecast: import("@multica/core/types").ProjectProgressForecast | null;
  dueDate: string | null;
}) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const theme = useThemePalette();

  const geometry = useMemo(
    () => chartGeometry(history, forecast, dueDate),
    [history, forecast, dueDate],
  );
  if (!geometry) return null;

  const formatDay = (date: string) => formatIssueDate(date, undefined, locale);
  const forecastX = geometry.forecastDate ? geometry.xOfDate(geometry.forecastDate) : null;
  const dueX = geometry.dueDate ? geometry.xOfDate(geometry.dueDate) : null;

  // The last sample's own values, for the forecast line's starting point.
  const today = history[history.length - 1]!;

  return (
    <View
      className="gap-1"
      accessibilityRole="image"
      accessibilityLabel={t("project.progressChartLabel")}
    >
      <Svg
        width="100%"
        height={CHART_HEIGHT}
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        preserveAspectRatio="none"
      >
        {/* Baseline */}
        <Line
          x1={0}
          y1={CHART_HEIGHT}
          x2={CHART_WIDTH}
          y2={CHART_HEIGHT}
          stroke={theme.border}
          strokeWidth={1}
        />

        {/* Bands first, so the lines sit on top of them. */}
        <Polygon points={geometry.bands.started} fill={theme.warning} fillOpacity={0.22} />
        <Polygon points={geometry.bands.completed} fill={theme.info} fillOpacity={0.22} />

        {/* Scope (total) — the ceiling the other two approach. */}
        <Polyline
          points={geometry.lines.scope}
          fill="none"
          stroke={theme.mutedForeground}
          strokeWidth={1.5}
        />
        <Polyline
          points={geometry.lines.startedPlusCompleted}
          fill="none"
          stroke={theme.warning}
          strokeWidth={1.5}
        />
        <Polyline
          points={geometry.lines.completed}
          fill="none"
          stroke={theme.info}
          strokeWidth={2}
        />

        {/* The projected run from today's completed count up to the scope. */}
        {forecastX !== null && forecast ? (
          <>
            <Line
              x1={geometry.xOfToday}
              y1={geometry.yOfScope(today.completed)}
              x2={forecastX}
              y2={geometry.yOfScope(today.scope)}
              stroke={theme.info}
              strokeWidth={1.5}
              strokeDasharray="3 3"
            />
            <Line
              x1={forecastX}
              y1={CHART_TOP}
              x2={forecastX}
              y2={CHART_HEIGHT}
              stroke={theme.info}
              strokeOpacity={0.5}
              strokeDasharray="2 2"
            />
          </>
        ) : null}

        {/* The due-date marker: the line the forecast is racing. */}
        {dueX !== null ? (
          <Line
            x1={dueX}
            y1={CHART_TOP}
            x2={dueX}
            y2={CHART_HEIGHT}
            stroke={theme.destructive}
            strokeOpacity={0.7}
            strokeDasharray="2 2"
          />
        ) : null}
      </Svg>

      {/* Axis captions. Laid out as a row rather than absolutely positioned:
          on a phone the chart is full-bleed, so the three labels' own widths
          are what decide where they sit, and letting flex place them keeps
          them from overlapping at large system font scales. */}
      <View className="flex-row items-center justify-between">
        <Text className="text-micro text-muted-foreground">
          {formatDay(geometry.firstDate)}
        </Text>
        {geometry.dueDate ? (
          <Text className="text-micro text-destructive" numberOfLines={1}>
            {formatDay(geometry.dueDate)}
          </Text>
        ) : (
          <Text className="text-micro text-muted-foreground">
            {t("project.progressChartToday")}
          </Text>
        )}
      </View>
    </View>
  );
}

function ForecastNote({
  progress,
  history,
  forecast,
  dueDate,
}: {
  progress: ProjectProgress;
  history: ReturnType<typeof trendOrNull> | undefined;
  forecast: import("@multica/core/types").ProjectProgressForecast | null;
  dueDate: string | null;
}) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const theme = useThemePalette();

  const sentence = forecastSentence({ progress, history, forecast, dueDate });
  if (!sentence) return null;

  const text =
    sentence.kind === "none"
      ? t("project.forecastNone")
      : sentence.kind === "no_due"
        ? t("project.forecastNoDue", { date: formatIssueDate(sentence.date, undefined, locale) })
        : sentence.kind === "ahead"
          ? t("project.forecastAhead", {
              date: formatIssueDate(sentence.date, undefined, locale),
              count: sentence.days,
            })
          : sentence.kind === "behind"
            ? t("project.forecastBehind", {
                date: formatIssueDate(sentence.date, undefined, locale),
                count: sentence.days,
              })
            : t("project.forecastOnDue", { date: formatIssueDate(sentence.date, undefined, locale) });

  const late = sentence.kind === "behind";

  return (
    <View className="flex-row items-start gap-1.5">
      {late ? (
        <View
          className="mt-1.5 h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: theme.destructive }}
        />
      ) : null}
      <Text className="flex-1 text-caption text-muted-foreground">{text}</Text>
    </View>
  );
}
