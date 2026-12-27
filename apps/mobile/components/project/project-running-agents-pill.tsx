/**
 * Compact "Running Agents" pill anchored above the Project Chat composer.
 *
 * Reads `GET /api/working-agents?type=issue&project=<projectId>` alongside the
 * warm `agentTaskSnapshotOptions(wsId)` cache (kept live via WS task lifecycle
 * invalidations in `use-presence-realtime.ts`). Renders zero layout height
 * when no issues are running in this project.
 *
 * Tapping opens a bottom-sheet modal listing each `(agent, issue)` entry with
 * a live elapsed counter; issue metadata is read from cached lists first and
 * lazily fetched via `issueDetailOptions` ONLY while the modal is open and
 * only for issues missing from cache.
 */
import { memo, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AgentTask,
  Issue,
  WorkspaceWorkingAgent,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Skeleton } from "@/components/ui/skeleton";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import { projectWorkingAgentsOptions } from "@/data/queries/working-agents";
import { issueDetailOptions } from "@/data/queries/issues";
import { issueKeys } from "@/data/queries/issue-keys";
import { readIssueRows, type IssueListCache } from "@/data/queries/issue-list-cache";
import {
  buildRunningAgentIssueEntries,
  formatRunningElapsed,
  uniqueRunningAgentIds,
  uniqueRunningIssueCount,
  type RunningAgentIssueEntry,
} from "@/lib/project-running-agents";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

const EMPTY_WORKING_AGENTS: WorkspaceWorkingAgent[] = [];
const EMPTY_TASK_SNAPSHOT: AgentTask[] = [];

interface Props {
  projectId: string;
  visible?: boolean;
}

export const ProjectRunningAgentsPill = memo(function ProjectRunningAgentsPill({
  projectId,
  visible = true,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const [open, setOpen] = useState(false);

  const { data: workingAgents = EMPTY_WORKING_AGENTS } = useQuery(
    projectWorkingAgentsOptions(wsId, projectId, { enabled: visible }),
  );
  const { data: snapshot = EMPTY_TASK_SNAPSHOT } = useQuery({
    ...agentTaskSnapshotOptions(wsId),
    enabled: Boolean(wsId) && visible && workingAgents.length > 0,
  });

  const entries = useMemo(
    () => buildRunningAgentIssueEntries(workingAgents, snapshot),
    [workingAgents, snapshot],
  );
  const uniqueAgentIds = useMemo(() => uniqueRunningAgentIds(entries), [entries]);
  const uniqueIssueCount = useMemo(
    () => uniqueRunningIssueCount(entries),
    [entries],
  );

  const hasRunning = uniqueIssueCount > 0;

  useEffect(() => {
    if (!hasRunning || !visible) setOpen(false);
  }, [hasRunning, visible]);

  if (!hasRunning) return null;

  const pillLabel =
    uniqueIssueCount === 1
      ? t("project.runningAgents.pillOne", { count: uniqueIssueCount })
      : t("project.runningAgents.pillOther", { count: uniqueIssueCount });
  const visibleAvatars = uniqueAgentIds.slice(0, 3);

  return (
    <>
      <View className="px-3 pb-1.5">
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={pillLabel}
          className="self-start flex-row items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1.5 active:bg-secondary"
        >
          <View className="flex-row items-center">
            {visibleAvatars.map((agentId, idx) => (
              <View
                key={agentId}
                style={idx > 0 ? { marginLeft: -6 } : undefined}
                className="rounded-full border border-background bg-background"
              >
                <ActorAvatar type="agent" id={agentId} size={18} />
              </View>
            ))}
          </View>
          <Text className="text-caption font-medium tabular-nums text-foreground">
            {pillLabel}
          </Text>
          <Ionicons
            name="chevron-up"
            size={13}
            color={palette.mutedForeground}
          />
        </Pressable>
      </View>

      <Modal
        visible={open}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setOpen(false)}
      >
        <View className="flex-1 justify-end">
          <Pressable
            className="absolute inset-0 bg-black/40"
            accessible={false}
            onPress={() => setOpen(false)}
          />
          <View
            accessibilityViewIsModal
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
            className="max-h-[70%] w-full overflow-hidden rounded-t-2xl border-t border-border bg-popover"
          >
            <RunningAgentsModalBody
              wsId={wsId}
              wsSlug={wsSlug}
              projectId={projectId}
              entries={entries}
              uniqueAgentCount={uniqueAgentIds.length}
              onClose={() => setOpen(false)}
            />
          </View>
        </View>
      </Modal>
    </>
  );
});

function RunningAgentsModalBody({
  wsId,
  wsSlug,
  projectId,
  entries,
  uniqueAgentCount,
  onClose,
}: {
  wsId: string | null;
  wsSlug: string | null;
  projectId: string;
  entries: readonly RunningAgentIssueEntry[];
  uniqueAgentCount: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();

  // Build issue metadata map from already-warm list caches (zero extra list
  // requests when opening the sheet). Missing issues fall back to a per-row
  // `issueDetailOptions` fetch mounted strictly inside this open modal.
  const cachedIssueById = useMemo(() => {
    const map = new Map<string, Issue>();
    if (!wsId) return map;
    const projectRows = readIssueRows(
      qc.getQueryData<IssueListCache>([
        ...issueKeys.list(wsId),
        "byProject",
        projectId,
      ]),
    );
    const allRows = readIssueRows(
      qc.getQueryData<IssueListCache>(issueKeys.list(wsId)),
    );
    for (const issue of allRows) map.set(issue.id, issue);
    for (const issue of projectRows) map.set(issue.id, issue);
    return map;
  }, [qc, wsId, projectId]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasStartTime = entries.some((e) => e.startedAt !== null);
  useEffect(() => {
    if (!hasStartTime) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasStartTime]);

  const agentCountLabel =
    uniqueAgentCount === 1
      ? t("project.runningAgents.agentsOne", { count: uniqueAgentCount })
      : t("project.runningAgents.agentsOther", { count: uniqueAgentCount });

  return (
    <>
      <View className="flex-row items-center gap-2 border-b border-border py-2 pl-4 pr-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          <Text
            accessibilityRole="header"
            className="text-title-sm font-semibold text-foreground"
          >
            {t("project.runningAgents.title")}
          </Text>
          <Text className="text-caption tabular-nums text-muted-foreground">
            {agentCountLabel}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          className="size-10 items-center justify-center rounded-xl active:bg-secondary"
        >
          <Ionicons name="close" size={20} color={palette.mutedForeground} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerClassName="px-2 py-2 gap-1"
        keyboardShouldPersistTaps="handled"
      >
        {entries.map((entry) => (
          <RunningAgentIssueRow
            key={entry.key}
            wsId={wsId}
            wsSlug={wsSlug}
            entry={entry}
            cachedIssue={cachedIssueById.get(entry.issueId)}
            nowMs={nowMs}
            onNavigate={onClose}
          />
        ))}
      </ScrollView>
    </>
  );
}

function RunningAgentIssueRow({
  wsId,
  wsSlug,
  entry,
  cachedIssue,
  nowMs,
  onNavigate,
}: {
  wsId: string | null;
  wsSlug: string | null;
  entry: RunningAgentIssueEntry;
  cachedIssue: Issue | undefined;
  nowMs: number;
  onNavigate: () => void;
}) {
  const palette = useThemePalette();
  const { getName } = useActorLookup();

  // Lazily fetch issue metadata ONLY while this row is mounted inside the open
  // sheet and only when absent from the warm list cache.
  const { data: fetchedIssue } = useQuery({
    ...issueDetailOptions(wsId, entry.issueId),
    enabled: Boolean(wsId) && !cachedIssue,
  });

  const issue = cachedIssue ?? fetchedIssue;
  const resolvedAgentName = getName("agent", entry.agentId);
  const displayAgentName =
    resolvedAgentName && resolvedAgentName !== entry.agentId
      ? resolvedAgentName
      : entry.agentName;
  const elapsed = formatRunningElapsed(entry.startedAt, nowMs);

  return (
    <Pressable
      onPress={() => {
        onNavigate();
        if (wsSlug) {
          router.push(`/${wsSlug}/issue/${entry.issueId}`);
        }
      }}
      accessibilityRole="button"
      className="min-h-12 flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:bg-secondary"
    >
      <ActorAvatar type="agent" id={entry.agentId} size={28} />
      <View className="min-w-0 flex-1 gap-0.5">
        {issue?.title ? (
          <Text
            className="text-body font-medium text-foreground"
            numberOfLines={1}
          >
            {issue.title}
          </Text>
        ) : (
          <Skeleton className="my-0.5 h-3.5 w-36" />
        )}
        <View className="flex-row items-center gap-1.5">
          {issue?.identifier ? (
            <>
              <Text className="font-mono text-caption text-muted-foreground">
                {issue.identifier}
              </Text>
              <Text className="text-caption text-muted-foreground">·</Text>
            </>
          ) : null}
          <Text
            className="min-w-0 flex-1 text-caption text-muted-foreground"
            numberOfLines={1}
          >
            {displayAgentName}
          </Text>
        </View>
      </View>

      <View className="flex-row items-center gap-1.5">
        {elapsed ? (
          <Text className="font-mono text-caption tabular-nums text-muted-foreground">
            {elapsed}
          </Text>
        ) : null}
        <Ionicons
          name="arrow-forward"
          size={14}
          color={palette.mutedForeground}
        />
      </View>
    </Pressable>
  );
}
