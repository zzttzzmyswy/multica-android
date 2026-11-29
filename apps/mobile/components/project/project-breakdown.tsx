/**
 * Where a project's issues sit, by assignee or by label (iteration 304) —
 * phone port of web's `ProjectBreakdown`
 * (`packages/views/projects/components/project-progress-section.tsx:288-458`).
 *
 * Each row reads `completed / scope` on the same terms as the summary bar, and
 * tapping one narrows the issue list to it. Two behaviours are deliberate:
 *
 *   - **The unassigned and unlabelled rows are real rows.** They are 35 of
 *     this project's 349 issues, so dropping them would hide a tenth of the
 *     work; they are also the rows a lead most wants to see. Their keys
 *     (`unassigned` / `unlabeled`) are fixed strings, not index-derived, so
 *     they stay stable while the data refreshes.
 *   - **Only the rows that have a corresponding issue filter are tappable.**
 *     There is no "has no label" filter in the issue surface, so the
 *     unlabelled row renders inert rather than linking somewhere that would
 *     silently show everything — a dead-end that looks like a broken filter.
 */
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Project } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { projectProgressOptions } from "@/data/queries/projects";
import { labelListOptions } from "@/data/queries/labels";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import {
  breakdownRows,
  breakdownShare,
  type BreakdownAxis,
  type BreakdownRow,
} from "@/lib/project-progress-presentation";

/** What a tapped row asks the issue surface to filter by. */
export type BreakdownFilter =
  | { kind: "assignee"; type: "member" | "agent" | "squad"; id: string }
  | { kind: "unassigned" }
  | { kind: "label"; id: string };

export function ProjectBreakdown({
  project,
  onFilter,
}: {
  project: Project;
  onFilter?: (filter: BreakdownFilter) => void;
}) {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const detail = useQuery(projectProgressOptions(wsId, project.id));
  const [axis, setAxis] = useState<BreakdownAxis>("assignee");

  // Nothing to break down, and nothing honest to draw: rendering an empty
  // axis selector over a zero-issue project just adds two dead tabs.
  if (detail.isPending) {
    return (
      <View className="gap-2">
        <Skeleton className="h-7 w-full rounded-md" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
      </View>
    );
  }
  if (!detail.data || detail.data.progress.scope === 0) return null;

  return (
    <View className="gap-2.5">
      <SegmentedControl<BreakdownAxis>
        options={[
          { value: "assignee", label: t("project.breakdownAxisAssignee") },
          { value: "label", label: t("project.breakdownAxisLabel") },
        ]}
        value={axis}
        onChange={setAxis}
      />
      {axis === "assignee" ? (
        <BreakdownList
          rows={breakdownRows(detail.data.by_assignee, "assignee")}
          axis="assignee"
          onFilter={onFilter}
        />
      ) : (
        <LabelBreakdown
          rows={breakdownRows(detail.data.by_label, "label")}
          onFilter={onFilter}
        />
      )}
      {onFilter ? (
        <Text className="text-micro text-muted-foreground">
          {t("project.breakdownFilterHint")}
        </Text>
      ) : null}
    </View>
  );
}

function LabelBreakdown({
  rows,
  onFilter,
}: {
  rows: BreakdownRow[];
  onFilter?: (filter: BreakdownFilter) => void;
}) {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const labels = useQuery(labelListOptions(wsId)).data ?? [];

  if (rows.length === 0) {
    return (
      <Text className="text-caption text-muted-foreground">
        {t("project.breakdownNoLabels")}
      </Text>
    );
  }

  return (
    <View accessibilityLabel={t("project.breakdownLabel")}>
      {rows.map((row) => {
        const label =
          row.kind === "label" ? labels.find((l) => l.id === row.labelId) : undefined;
        const name =
          row.kind === "label"
            ? // A label row whose label is not in the catalogue (deleted
              // between the progress read and the label read) shows an
              // ellipsis rather than an empty cell — the row's counts are
              // still true even though its name is momentarily unknown.
              (label?.name ?? "…")
            : t("project.breakdownUnlabeled");
        return (
          <BreakdownRowView
            key={row.key}
            // No "has no label" filter exists on the issue surface, so the
            // unlabelled row is inert rather than linking to a filter that
            // would show everything.
            onPress={
              onFilter && row.kind === "label"
                ? () => onFilter({ kind: "label", id: row.labelId })
                : undefined
            }
            row={row}
            name={name}
            icon={
              <View className="h-5 w-5 items-center justify-center">
                <View
                  className={
                    label
                      ? "h-2.5 w-2.5 rounded-full"
                      : "h-2.5 w-2.5 rounded-full border border-dashed border-muted-foreground"
                  }
                  style={label ? { backgroundColor: label.color } : undefined}
                />
              </View>
            }
          />
        );
      })}
    </View>
  );
}

function BreakdownList({
  rows,
  axis,
  onFilter,
}: {
  rows: BreakdownRow[];
  axis: BreakdownAxis;
  onFilter?: (filter: BreakdownFilter) => void;
}) {
  const { t } = useTranslation();
  const { getName } = useActorLookup();

  return (
    <View accessibilityLabel={t("project.breakdownAssignee")}>
      {rows.map((row) => {
        if (row.kind === "actor") {
          return (
            <BreakdownRowView
              key={row.key}
              row={row}
              name={getName(row.actorType, row.actorId)}
              tag={row.actorType === "agent" ? t("project.breakdownAgentTag") : undefined}
              icon={<ActorAvatar type={row.actorType} id={row.actorId} size={20} />}
              onPress={
                onFilter
                  ? () =>
                      onFilter({
                        kind: "assignee",
                        type: row.actorType,
                        id: row.actorId,
                      })
                  : undefined
              }
            />
          );
        }
        if (row.kind === "unassigned") {
          return (
            <BreakdownRowView
              key={row.key}
              row={row}
              name={t("project.breakdownUnassigned")}
              icon={
                <View className="h-5 w-5 items-center justify-center rounded-full bg-secondary">
                  <Ionicons name="person-outline" size={12} color="#8a8a8a" />
                </View>
              }
              onPress={onFilter ? () => onFilter({ kind: "unassigned" }) : undefined}
            />
          );
        }
        // A label row can only appear on the label axis; render it through the
        // same shell so a mixed payload degrades instead of crashing.
        return (
          <BreakdownRowView
            key={row.key}
            row={row}
            name={row.kind === "label" ? "…" : t("project.breakdownUnlabeled")}
            icon={<View className="h-5 w-5" />}
          />
        );
      })}
    </View>
  );
}

function BreakdownRowView({
  row,
  name,
  icon,
  tag,
  onPress,
}: {
  row: BreakdownRow;
  name: string;
  icon: React.ReactElement;
  tag?: string;
  onPress?: () => void;
}) {
  const theme = useThemePalette();
  const share = breakdownShare(row);

  const content = (
    <View className="flex-row items-center gap-2 py-1.5">
      {icon}
      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
        <Text className="shrink text-caption text-foreground" numberOfLines={1}>
          {name}
        </Text>
        {tag ? (
          <View className="rounded-sm border border-border px-1">
            <Text className="text-micro text-muted-foreground">{tag}</Text>
          </View>
        ) : null}
      </View>
      <View className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
        <View
          className="h-full rounded-full"
          style={{ width: `${share * 100}%`, backgroundColor: theme.info }}
        />
      </View>
      <Text className="w-12 shrink-0 text-right text-caption tabular-nums text-muted-foreground">
        {row.completed}/{row.scope}
      </Text>
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name} ${row.completed}/${row.scope}`}
      className="rounded-md active:bg-secondary/60"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      {content}
    </Pressable>
  );
}
