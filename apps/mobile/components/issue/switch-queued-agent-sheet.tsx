/**
 * Switch-queued-agent button and modal picker for queued issue runs
 * (`POST /api/tasks/:id/reassign`). Mirrors web
 * `packages/views/issues/components/switch-queued-agent-picker.tsx`:
 *   - Renders nothing for non-queued or non-switchable tasks (0 observer overhead)
 *   - Groups eligible agents into Available / Busy / Offline with live search
 *   - Shows whether switching will also update the issue assignee
 *   - Uses `mutateAsync().then(...)` so conflict/success feedback survives row unmount
 */
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { AgentTask } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { SearchField } from "@/components/ui/search-field";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import { agentListOptions } from "@/data/queries/agents";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import { issueDetailOptions, issueTasksOptions } from "@/data/queries/issues";
import { memberListOptions } from "@/data/queries/members";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { useReassignQueuedIssueRun } from "@/data/mutations/issues";
import { canAssignAgent } from "@/lib/can-assign-agent";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import {
  canSwitchQueuedTask,
  classifySwitchCandidates,
  classifySwitchError,
  willSwitchUpdateIssueAssignee,
  type SwitchAgentCandidate,
} from "@/lib/queued-agent-switch";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function SwitchQueuedAgentButton({
  task,
  issueId,
  variant = "compact",
  onSwitched,
}: {
  task: AgentTask;
  issueId: string;
  variant?: "compact" | "icon";
  onSwitched?: () => void;
}) {
  if (!canSwitchQueuedTask(task)) return null;
  return (
    <SwitchQueuedAgentButtonInner
      task={task}
      issueId={issueId}
      variant={variant}
      onSwitched={onSwitched}
    />
  );
}

function SwitchQueuedAgentButtonInner({
  task,
  issueId,
  variant,
  onSwitched,
}: {
  task: AgentTask;
  issueId: string;
  variant: "compact" | "icon";
  onSwitched?: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const [open, setOpen] = useState(false);
  const reassign = useReassignQueuedIssueRun(issueId);

  const currentAgentName =
    actorNameText(resolveActorName("agent", task.agent_id)) ||
    task.agent_id.slice(0, 8);
  const switching = reassign.isPending;

  const handleSelect = (candidate: SwitchAgentCandidate) => {
    if (switching) return;
    setOpen(false);
    void reassign
      .mutateAsync({ taskId: task.id, agentId: candidate.agent.id })
      .then(
        (res) => {
          Alert.alert(
            res.coalesced
              ? t("inlineRun.switchCoalesced", { name: candidate.agent.name })
              : t("inlineRun.switchSuccess", { name: candidate.agent.name }),
          );
          onSwitched?.();
        },
        (err: unknown) => {
          const kind = classifySwitchError(err);
          if (kind === "task_no_longer_queued") {
            Alert.alert(
              t("inlineRun.switchAlreadyStarted", { name: currentAgentName }),
            );
          } else if (kind === "target_already_pending") {
            Alert.alert(
              t("inlineRun.switchTargetPending", { name: candidate.agent.name }),
            );
          } else if (kind === "invocation_not_allowed") {
            Alert.alert(t("inlineRun.switchForbidden"));
          } else {
            Alert.alert(t("inlineRun.switchFailed"));
          }
        },
      );
  };

  return (
    <>
      {variant === "icon" ? (
        <Pressable
          onPress={() => setOpen(true)}
          disabled={switching}
          accessibilityRole="button"
          accessibilityLabel={
            switching
              ? t("inlineRun.switchingAgent")
              : t("inlineRun.switchAgent")
          }
          hitSlop={8}
          className="rounded-md p-1.5 active:opacity-70 disabled:opacity-50"
        >
          {switching ? (
            <ActivityIndicator size="small" color={palette.mutedForeground} />
          ) : (
            <Ionicons
              name="swap-horizontal-outline"
              size={16}
              color={palette.mutedForeground}
            />
          )}
        </Pressable>
      ) : (
        <Pressable
          onPress={() => setOpen(true)}
          disabled={switching}
          accessibilityRole="button"
          accessibilityLabel={
            switching
              ? t("inlineRun.switchingAgent")
              : t("inlineRun.switchAgent")
          }
          className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2 py-1 active:bg-secondary disabled:opacity-50"
        >
          {switching ? (
            <ActivityIndicator size="small" color={palette.foreground} />
          ) : (
            <Ionicons
              name="swap-horizontal-outline"
              size={13}
              color={palette.foreground}
            />
          )}
          <Text className="text-caption font-medium text-foreground">
            {t("inlineRun.switchAgentShort")}
          </Text>
        </Pressable>
      )}

      {open ? (
        <SwitchQueuedAgentSheet
          task={task}
          issueId={issueId}
          onSelect={handleSelect}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function SwitchQueuedAgentSheet({
  task,
  issueId,
  onSelect,
  onClose,
}: {
  task: AgentTask;
  issueId: string;
  onSelect: (candidate: SwitchAgentCandidate) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id);
  const [filter, setFilter] = useState("");

  const { data: issue } = useQuery({
    ...issueDetailOptions(wsId, issueId),
    enabled: Boolean(wsId && issueId),
  });
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { data: agents = [] } = useQuery(agentListOptions(wsId));
  const { data: runtimes = [] } = useQuery(runtimeListOptions(wsId));
  const { data: snapshot = [] } = useQuery(agentTaskSnapshotOptions(wsId));
  const { data: issueTasks = [] } = useQuery(issueTasksOptions(wsId, issueId));
  const { byAgent } = useWorkspacePresenceMap(wsId);

  const memberRole = members.find((m) => m.user_id === userId)?.role;
  const query = filter.trim().toLowerCase();

  const grouped = useMemo(() => {
    const eligible = agents.filter(
      (a) =>
        !a.archived_at &&
        isAgentRuntimeBound(a) &&
        canAssignAgent(a, userId, memberRole) &&
        (!query || a.name.toLowerCase().includes(query)),
    );
    return classifySwitchCandidates({
      agents: eligible,
      runtimes,
      snapshot,
      issueTasks,
      currentAgentId: task.agent_id,
      issueId,
      presenceByAgent: byAgent,
    });
  }, [
    agents,
    userId,
    memberRole,
    query,
    runtimes,
    snapshot,
    issueTasks,
    task.agent_id,
    issueId,
    byAgent,
  ]);

  const updatesAssignee = willSwitchUpdateIssueAssignee(task, issue);
  const totalCount =
    grouped.available.length + grouped.busy.length + grouped.offline.length;

  const renderCandidate = (candidate: SwitchAgentCandidate) => {
    const { agent, presence, bucket, busyReason } = candidate;
    const isAvailable = bucket === "available";
    const metaLabel = isAvailable
      ? presence.capacity > 0
        ? t("inlineRun.switchMetaAvailableSlots", {
            running: presence.runningCount,
            capacity: presence.capacity,
          })
        : t("inlineRun.switchMetaAvailable")
      : bucket === "offline"
        ? t("inlineRun.switchMetaOffline")
        : busyReason === "runtime_full"
          ? t("inlineRun.switchMetaRuntimeFull")
          : busyReason === "busy_on_issue"
            ? t("inlineRun.switchMetaBusyOnIssue")
            : t("inlineRun.switchMetaBusySlots", {
                running: presence.runningCount,
                capacity: presence.capacity,
              });

    return (
      <Pressable
        key={agent.id}
        onPress={() => onSelect(candidate)}
        accessibilityRole="button"
        className="flex-row items-center gap-2.5 rounded-lg px-3 py-2.5 active:bg-secondary"
      >
        <ActorAvatar type="agent" id={agent.id} size={28} showPresence />
        <Text
          numberOfLines={1}
          className={`min-w-0 flex-1 text-body ${
            isAvailable ? "font-medium text-foreground" : "text-muted-foreground"
          }`}
        >
          {agent.name}
        </Text>
        {agent.visibility === "private" ? (
          <Ionicons
            name="lock-closed-outline"
            size={13}
            color={palette.mutedForeground}
          />
        ) : null}
        <Text
          numberOfLines={1}
          className={`shrink-0 text-micro tabular-nums ${
            isAvailable
              ? "font-medium text-success"
              : bucket === "offline"
                ? "text-muted-foreground/60"
                : "text-muted-foreground"
          }`}
        >
          {metaLabel}
        </Text>
      </Pressable>
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
          <Text className="text-title-sm font-semibold text-foreground">
            {t("inlineRun.switchAgent")}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t("a11y.close")}
            hitSlop={8}
            className="rounded-md p-1 active:bg-secondary"
          >
            <Ionicons name="close" size={20} color={palette.mutedForeground} />
          </Pressable>
        </View>

        <View className="px-4 py-2.5 border-b border-border">
          <SearchField
            value={filter}
            onChange={setFilter}
            placeholder={t("inlineRun.switchSearchPlaceholder")}
          />
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-3 py-3 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          {totalCount === 0 ? (
            <View className="items-center py-12 px-4">
              <Text className="text-center text-body text-muted-foreground">
                {query
                  ? t("inlineRun.switchNoMatches")
                  : t("inlineRun.switchNoOtherAgents")}
              </Text>
            </View>
          ) : (
            <>
              {grouped.available.length > 0 ? (
                <CandidateSection
                  label={t("inlineRun.switchGroupAvailable")}
                >
                  {grouped.available.map(renderCandidate)}
                </CandidateSection>
              ) : null}
              {grouped.busy.length > 0 ? (
                <CandidateSection label={t("inlineRun.switchGroupBusy")}>
                  {grouped.busy.map(renderCandidate)}
                </CandidateSection>
              ) : null}
              {grouped.offline.length > 0 ? (
                <CandidateSection label={t("inlineRun.switchGroupOffline")}>
                  {grouped.offline.map(renderCandidate)}
                </CandidateSection>
              ) : null}
            </>
          )}
        </ScrollView>

        <View className="border-t border-border bg-surface-1 px-4 py-3">
          <Text className="text-caption text-muted-foreground">
            {updatesAssignee
              ? t("inlineRun.switchFooterUpdatesAssignee")
              : t("inlineRun.switchFooterRunOnly")}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

function CandidateSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-1">
      <Text className="px-3 text-micro font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </Text>
      <View className="rounded-xl border border-border bg-card py-1">
        {children}
      </View>
    </View>
  );
}
