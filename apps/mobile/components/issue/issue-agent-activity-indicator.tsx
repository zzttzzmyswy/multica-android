/**
 * Compact "an agent is on this issue right now" badge for the dense issue
 * surfaces — list rows, board cards, inbox rows.
 *
 * Mobile port of web's `IssueAgentActivityIndicator`
 * (packages/views/issues/components/issue-agent-activity-indicator.tsx), which
 * renders in all three of those surfaces. Before this, mobile's only live
 * activity surface was the issue detail page's `AgentActivityRow`, so a list
 * of issues looked idle while agents were working them.
 *
 *   ≥1 running task        → avatar stack + pulsing dot + "Working"
 *   0 running, ≥1 queued   → half-opacity stack + muted "Queued"
 *   nothing                → null (no chrome, no placeholder)
 *
 * Deliberately non-interactive. Web hangs a hover card off this badge; a phone
 * has no hover, and nesting a press target inside the row's own Pressable
 * would shadow the row tap. The drill-down (task list, elapsed time) stays on
 * the detail page's `AgentActivityRow` — here the badge is a cue only.
 *
 * Data comes from the one workspace-wide `agentTaskSnapshot` query: the same
 * cache the "agents working now" filter reads and `use-presence-realtime`
 * invalidates on task lifecycle events. Adding the badge to a row therefore
 * costs no extra request and no extra polling. The `select` keeps the returned
 * slice referentially stable when this issue's tasks have not moved, so an
 * unrelated task changing does not re-render every row.
 */
import { memo, useCallback } from "react";
import { View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { AgentTask, PausedWakeup } from "@multica/core/types";
import {
  selectIssueTasks,
  summarizeIssueActivity,
} from "@multica/core/issues/surface/issue-activity";
import { Text } from "@/components/ui/text";
import { AvatarStack, type StackActor } from "@/components/ui/avatar-stack";
import { PulseDot } from "@/components/ui/pulse-dot";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import { pausedWakeupsOptions } from "@/data/queries/issue-wakeups";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  useIssueActivityContext,
  usePausedWakeupIssuesContext,
  type IssueActivitySummary,
} from "@/data/actor-display-context";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

interface Props {
  /** Empty ids are not a query — see the inbox row, which guards `issue_id`
   *  because notification rows may carry none. */
  issueId: string;
  /**
   * Surface colour painted between the stacked avatars. Defaults to the page
   * background; board cards pass their own (`bg-card`).
   */
  ringClassName?: string;
}

export const IssueAgentActivityIndicator = memo(
  function IssueAgentActivityIndicator({
    issueId,
    ringClassName = "bg-background",
  }: Props) {
    const activityByIssue = useIssueActivityContext();
    const pausedIssueIds = usePausedWakeupIssuesContext();
    if (activityByIssue) {
      const data = issueId ? activityByIssue.get(issueId) : undefined;
      if (data && data.agentIds.length > 0) {
        return (
          <IssueAgentActivityBadge data={data} ringClassName={ringClassName} />
        );
      }
      if (issueId && pausedIssueIds?.has(issueId)) {
        return <IssueWakeupPausedBadge />;
      }
      return null;
    }
    return (
      <IssueAgentActivityStandalone
        issueId={issueId}
        ringClassName={ringClassName}
      />
    );
  },
);

function IssueAgentActivityStandalone({
  issueId,
  ringClassName,
}: {
  issueId: string;
  ringClassName: string;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const select = useCallback(
    (snapshot: AgentTask[]) =>
      summarizeIssueActivity(selectIssueTasks(snapshot, issueId)),
    [issueId],
  );
  const selectPaused = useCallback(
    (rows: PausedWakeup[]) => rows.some((row) => row.issue_id === issueId),
    [issueId],
  );
  const { data } = useQuery({ ...agentTaskSnapshotOptions(wsId), select });
  const { data: paused = false } = useQuery({
    ...pausedWakeupsOptions(wsId),
    select: selectPaused,
  });
  if (data && data.agentIds.length > 0) {
    return (
      <IssueAgentActivityBadge data={data} ringClassName={ringClassName} />
    );
  }
  if (paused) return <IssueWakeupPausedBadge />;
  return null;
}

function IssueWakeupPausedBadge() {
  const { t } = useTranslation();
  const theme = useThemePalette();
  return (
    <View className="shrink-0 flex-row items-center gap-1">
      <Ionicons name="warning-outline" size={12} color={theme.warning} />
      <Text className="text-micro text-amber-600 dark:text-amber-500">
        {t("wakeups.wait.paused")}
      </Text>
    </View>
  );
}

function IssueAgentActivityBadge({
  data,
  ringClassName,
}: {
  data: IssueActivitySummary;
  ringClassName: string;
}) {
  const { t } = useTranslation();
  const isRunning = data.state === "running";

  return (
    <View className="shrink-0 flex-row items-center gap-1">
      <View style={isRunning ? undefined : { opacity: 0.5 }}>
        <AvatarStack
          actors={data.agentIds.map<StackActor>((id) => ({
            type: "agent",
            id,
          }))}
          max={3}
          size={16}
          ringClassName={ringClassName}
        />
      </View>
      {isRunning ? <PulseDot size={6} /> : null}
      <Text
        className={cn(
          "text-micro",
          isRunning ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {isRunning ? t("issue.working") : t("status.queued")}
      </Text>
    </View>
  );
}
