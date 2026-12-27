/**
 * Project detail screen. Three sub-tabs (iteration 304) over one project read:
 *
 *   ── 概览 (overview, the default) ──
 *   Header card (icon + title + description, tap → edit)
 *   Properties section (Status / Priority / Lead — tap chip → picker)
 *   Resources section (read-only by default, "Add" button → resource form)
 *   ── ProjectIssueSurface (iteration-68) ──
 *   Scope tabs (all/members/agents), saved-view bar, list ⇄ board toggle,
 *   filter/sort/grouping, batch multi-select — the meta block above becomes
 *   the list header in list mode (scrolls with content) and stays pinned
 *   above the board in board mode. Replaces the old read-only
 *   ProjectRelatedIssues list.
 *
 *   ── 进度 (progress) ──
 *   The server's summary bar (completed / started over `scope`, which excludes
 *   cancelled issues), the weekly trend with the forecast and due-date lines,
 *   the predicted-finish sentence, and the per-assignee / per-label breakdown.
 *   Tapping a breakdown row narrows the overview's issue list to it.
 *
 *   ── 活动 (activity) ──
 *   Every status / assignee / priority / date change across the project's
 *   issues, newest first, cursor-paginated. Each row opens its issue.
 *
 * Per-record realtime: `useProjectRealtime(id, onDeleted=back)` subscribes
 * to `project:updated` (full replace) and `project:deleted` (pop back).
 *
 * Right-top "…" menu (ActionSheetIOS) → Edit / Delete. Delete asks for
 * confirmation via `Alert.alert` per iOS HIG (destructive actions need
 * a second tap). The menu also carries Pin, the project subscription
 * (iteration 303 — 「订阅全部任务」 ⇄ 「取消订阅项目」, present only once the
 * subscription read has answered) and Archive / Restore (iteration 302).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { RefreshErrorBanner } from "@/components/ui/refresh-error-banner";
import { isTerminalResourceError } from "@/lib/network-resilience";
import { useFocusEffect } from "@react-navigation/native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Agent } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { AgentPickerSheet } from "@/components/chat/agent-picker-sheet";
import { ProjectChatView } from "@/components/project/project-chat-view";
import { ProjectHeaderCard } from "@/components/project/project-header-card";
import { ProjectPropertiesSection } from "@/components/project/project-properties-section";
import { ProjectIssueSurface } from "@/components/project/project-issue-surface";
import { ProjectResourcesSection } from "@/components/project/project-resources-section";
import { ProjectArchivedNotice } from "@/components/project/project-archived-notice";
import { ProjectProgressPanel } from "@/components/project/project-progress-panel";
import { ProjectBreakdown, type BreakdownFilter } from "@/components/project/project-breakdown";
import { ProjectActivityFeed } from "@/components/project/project-activity-feed";
import {
  ProjectTabs,
  type ProjectDetailTab,
  type ProjectTabItem,
} from "@/components/project/project-tabs";
import { useProjectIssuesViewStore } from "@/data/stores/project-issues-view-store";
import {
  projectDetailOptions,
  projectResourcesOptions,
} from "@/data/queries/projects";
import { agentListAllOptions } from "@/data/queries/agents";
import {
  pendingChatTaskOptions,
  syncChatSessionQueries,
} from "@/data/queries/chat";
import { memberListOptions } from "@/data/queries/members";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useDeleteProject, useUpdateProject } from "@/data/mutations/projects";
import { pinListOptions } from "@/data/queries/pins";
import { useCreatePin, useDeletePin } from "@/data/mutations/pins";
import { useAuthStore } from "@/data/auth-store";
import { useChatSessionRealtime } from "@/data/realtime/use-chat-session-realtime";
import { useProjectRealtime } from "@/data/realtime/use-project-realtime";
import { useWorkspaceStore } from "@/data/workspace-store";
import { getWebBaseUrl } from "@/data/server-config";
import { isProjectArchived } from "@multica/core/projects/archive";
import { canAssignAgent } from "@/lib/can-assign-agent";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import {
  canActivateProjectChat,
  canUseProjectChat,
  isLeadSwapToUnboundBlocked,
  isProjectWorkbenchEnabled,
} from "@/lib/project-chat";
import { useProjectChatReplies } from "@/lib/use-project-chat-replies";
import { useProjectArchiveActions } from "@/lib/use-project-archive";
import { useProjectSubscriptionFlow } from "@/lib/use-project-subscription";
import { projectSubscriptionActionKey } from "@/lib/project-subscription-known";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { ActionSheet } from "@/lib/action-sheet";
import { useTranslation } from "@/lib/i18n/react";

type LeadPickerMode = "activate" | "swap" | null;

export default function ProjectDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();

  const detail = useQuery(projectDetailOptions(wsId, id));
  const updateProject = useUpdateProject(id);
  const deleteProject = useDeleteProject(id);
  // Archive / restore (iteration 302). Same flow object the list's row menu
  // uses, so the two entry points ask the same question and speak the same
  // failure.
  const archiveFlow = useProjectArchiveActions();

  // Per-record realtime — when another client deletes or revokes access to
  // the project we're viewing, pop back so the user isn't stranded on a 404.
  useProjectRealtime(id, () => router.back());

  // Pull-to-refresh for the issue surface: refresh the detail + resources
  // caches down here (the surface refreshes its own issues query).
  const onRefreshMeta = useCallback(async () => {
    await Promise.all([
      detail.refetch(),
      qc.invalidateQueries({
        queryKey: projectResourcesOptions(wsId, id).queryKey,
      }),
    ]);
  }, [detail, qc, wsId, id]);

  const project = detail.data;

  // Subscription (iteration 303). The entry follows web's placement — right
  // after Pin, before Edit — and renders only once the read has answered: an
  // unknown subscription must not be painted as "not subscribed", because a tap
  // then sends a PUT for a state the member may already be in
  // (lib/project-subscription-known.ts).
  //
  // `EMPTY_PROJECT` carries an empty id when the detail read failed, so the
  // guard below also keeps this query from firing at
  // `/api/projects//subscription`.
  const subscription = useProjectSubscriptionFlow(
    project && project.id ? project : null,
  );
  const subscriptionKey = projectSubscriptionActionKey(subscription.state);

  // EMPTY_PROJECT carries an empty id — parseWithFallback returned the
  // fallback because the response shape drifted. Treat as "not found".
  const projectMissing = !project || project.id === "";

  // ── Project Chat access gating (multica_v1 + non-guest owner) ─────────
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));
  const role = members.find((m) => m.user_id === userId)?.role ?? null;
  const isGuest = role === "guest";
  const currentWorkspace = workspaces.find((w) => w.id === wsId);
  const workbenchEnabled = isProjectWorkbenchEnabled(currentWorkspace);

  const accessCtx = { workbenchEnabled, userId, isGuest };
  const canChat = !projectMissing && canUseProjectChat(project, accessCtx);
  const activeChatSessionId = canChat
    ? (project.chat_session_id ?? null)
    : null;
  const canActivate =
    !projectMissing && canActivateProjectChat(project, accessCtx);
  const isArchived = Boolean(project?.archived_at);

  // Keep per-session realtime mounted at screen level so switching between
  // Chat and Overview/Progress/Activity never drops live messages or traces.
  useChatSessionRealtime(activeChatSessionId);
  const pendingTaskQuery = useQuery(pendingChatTaskOptions(activeChatSessionId));
  useFocusEffect(
    useCallback(() => {
      if (!activeChatSessionId) return;
      void syncChatSessionQueries(qc, activeChatSessionId);
    }, [qc, activeChatSessionId]),
  );

  const { statusByProject: replyStatusByProject } = useProjectChatReplies();
  const chatReplyStatus = project?.id
    ? (replyStatusByProject.get(project.id) ?? null)
    : null;

  const invocableAgents = useMemo(
    () =>
      agents.filter(
        (a) => !a.archived_at && canAssignAgent(a, userId, role ?? undefined),
      ),
    [agents, userId, role],
  );

  const [leadPickerMode, setLeadPickerMode] = useState<LeadPickerMode>(null);

  // Sub-tabs: when Project Chat is enabled for this member, put 「对话」 first
  // and default directly into it on initial open; otherwise keep the classic
  // 概览 / 进度 / 活动 experience unchanged.
  const [tab, setTab] = useState<ProjectDetailTab>("overview");
  const userSelectedTabRef = useRef(false);
  const initializedProjectRef = useRef<string | null>(null);

  useEffect(() => {
    if (initializedProjectRef.current !== id) {
      initializedProjectRef.current = id ?? null;
      userSelectedTabRef.current = false;
      setTab("overview");
    }
  }, [id]);

  useEffect(() => {
    if (canChat && !userSelectedTabRef.current) {
      setTab("chat");
    } else if (!canChat && tab === "chat") {
      setTab("overview");
    }
  }, [canChat, tab]);

  const handleSelectTab = useCallback((next: ProjectDetailTab) => {
    userSelectedTabRef.current = true;
    setTab(next);
  }, []);

  // Breakdown rows narrow the issue surface. They write through the SAME
  // store the filter sheet writes to, so a tapped row shows up as a filter
  // chip the user can clear — rather than a hidden second filter layer that
  // would leave them unable to see (or undo) what they had done.
  const clearFilters = useProjectIssuesViewStore((s) => s.clearFilters);
  const toggleAssigneeFilter = useProjectIssuesViewStore((s) => s.toggleAssigneeFilter);
  const toggleNoAssignee = useProjectIssuesViewStore((s) => s.toggleNoAssignee);
  const toggleLabelFilter = useProjectIssuesViewStore((s) => s.toggleLabelFilter);
  // Built here, not at module scope: the labels are localized.
  const TABS: ProjectTabItem[] = useMemo(() => {
    const base: ProjectTabItem[] = [
      { value: "overview", label: t("project.tabOverview") },
      { value: "progress", label: t("project.tabProgress") },
      { value: "activity", label: t("project.tabActivity") },
    ];
    if (canChat) {
      return [
        {
          value: "chat",
          label: t("project.tabChat"),
          badge: tab !== "chat" ? chatReplyStatus : null,
          badgeLabel:
            chatReplyStatus === "failed"
              ? t("project.chat.leadFailed")
              : chatReplyStatus === "unread"
                ? t("project.chat.leadReply")
                : undefined,
        },
        ...base,
      ];
    }
    return base;
  }, [canChat, chatReplyStatus, t, tab]);

  const onBreakdownFilter = useCallback(
    (filter: BreakdownFilter) => {
      // Replace, not add: tapping "Alice" after "Bob" means "show me Alice",
      // and stacking the two would show an empty list on a project where
      // nobody is both.
      clearFilters();
      if (filter.kind === "assignee") {
        toggleAssigneeFilter({ type: filter.type, id: filter.id });
      } else if (filter.kind === "unassigned") {
        toggleNoAssignee();
      } else {
        toggleLabelFilter(filter.id);
      }
      // Land on the list that now reflects the filter.
      handleSelectTab("overview");
    },
    [
      clearFilters,
      toggleAssigneeFilter,
      toggleNoAssignee,
      toggleLabelFilter,
      handleSelectTab,
    ],
  );

  const handlePickLeadAgent = useCallback(
    async (agent: Agent) => {
      if (!project || updateProject.isPending) return;
      const mode = leadPickerMode;
      if (mode === "swap" && agent.id === project.lead_agent_id) return;
      if (
        mode === "swap" &&
        isLeadSwapToUnboundBlocked({
          targetRuntimeBound: isAgentRuntimeBound(agent),
          pendingTask: pendingTaskQuery.data,
          pendingTaskStatus: pendingTaskQuery.status,
          pendingTaskFetching: pendingTaskQuery.isFetching,
        })
      ) {
        const needsRefresh =
          pendingTaskQuery.status !== "success" || pendingTaskQuery.isFetching;
        if (needsRefresh) {
          Alert.alert(
            t("project.chat.swapBlockedTitle"),
            t("project.chat.swapBlockedUnverified"),
            [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("issue.retry"),
                onPress: () => {
                  void pendingTaskQuery.refetch();
                },
              },
            ],
          );
        } else {
          Alert.alert(
            t("project.chat.swapBlockedTitle"),
            t("project.chat.swapBlockedPending"),
          );
        }
        return;
      }

      try {
        await updateProject.mutateAsync(
          mode === "activate"
            ? { lead_agent_id: agent.id, trigger_lead_kickoff: true }
            : { lead_agent_id: agent.id },
        );
        if (mode === "activate") {
          handleSelectTab("chat");
        }
      } catch (err) {
        const title =
          mode === "activate"
            ? t("project.chat.activateFailed")
            : t("project.chat.swapFailed");
        Alert.alert(
          title,
          err instanceof Error ? err.message : t("common.unknownError"),
        );
      }
    },
    [leadPickerMode, pendingTaskQuery, project, t, updateProject, handleSelectTab],
  );

  const { data: pins } = useQuery(pinListOptions(wsId, userId));
  const isPinned =
    !!project &&
    !!pins?.some(
      (p) => p.item_type === "project" && p.item_id === project.id,
    );
  const createPin = useCreatePin();
  const deletePin = useDeletePin();

  const onPressMore = () => {
    if (!project) return;
    const wsUrl = getWebBaseUrl();
    type ActionEntry = { kind: string; label: string };
    const actions: ActionEntry[] = [
      { kind: "cancel", label: t("issue.cancel") },
      {
        kind: isPinned ? "unpin" : "pin",
        label: isPinned ? t("issue.unpin") : t("issue.pin"),
      },
      // Subscribe / unsubscribe (iteration 303), in web's slot
      // (project-detail.tsx:530-539). Absent — not disabled — until the read
      // answers: see `projectSubscriptionActionKey`.
      ...(subscriptionKey
        ? [{ kind: "subscription", label: t(subscriptionKey) }]
        : []),
      { kind: "edit", label: t("issue.editDetails") },
      // Archive / restore sits next to Edit because both are project-level
      // state, and above the destructive entry because archive is neither
      // destructive nor irreversible.
      isProjectArchived(project)
        ? { kind: "restore", label: t("project.restoreAction") }
        : { kind: "archive", label: t("project.archiveAction") },
      ...(wsUrl ? [{ kind: "openWeb", label: t("issue.openWeb") }] : []),
      { kind: "delete", label: t("issue.deleteIssue") },
    ];
    const destructiveIndex = actions.length - 1;
    ActionSheet.showActionSheetWithOptions(
      {
        options: actions.map((a) => a.label),
        cancelButtonIndex: 0,
        destructiveButtonIndex: destructiveIndex,
      },
      (i) => {
        const kind = actions[i]?.kind;
        if (kind === "pin") {
          createPin.mutate({ item_type: "project", item_id: project.id });
          return;
        }
        if (kind === "unpin") {
          deletePin.mutate({ itemType: "project", itemId: project.id });
          return;
        }
        if (kind === "edit") {
          if (wsSlug) router.push(`/${wsSlug}/project/${id}/edit`);
          return;
        }
        if (kind === "subscription") {
          subscription.toggle();
          return;
        }
        if (kind === "archive") {
          archiveFlow.requestArchive(project);
          return;
        }
        if (kind === "restore") {
          archiveFlow.requestRestore(project);
          return;
        }
        if (kind === "openWeb" && wsUrl) {
          Linking.openURL(`${wsUrl}/${wsSlug}/projects/${id}`);
          return;
        }
        if (i === destructiveIndex) {
          onDelete();
        }
      },
    );
  };

  const onDelete = () => {
    Alert.alert(
      t("project.deleteTitle"),
      t("project.deleteMessage"),
      [
        { text: t("issue.cancel"), style: "cancel" },
        {
          text: t("issue.delete"),
          style: "destructive",
          onPress: () => {
            deleteProject.mutate(undefined, {
              onSuccess: () => router.back(),
            });
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: project?.title || t("screen.project"),
          headerBackTitle: t("common.back"),
          headerRight: project
            ? () => (
                <HeaderSearchGroup>
                  <IconButton
                    name="ellipsis-horizontal"
                    onPress={onPressMore}
                    accessibilityLabel={t("project.actions")}
                  />
                </HeaderSearchGroup>
              )
            : undefined,
        }}
      />
      {detail.isLoading && !project ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : projectMissing || !project || isTerminalResourceError(detail.error) ? (
        <View className="flex-1 items-center justify-center px-6 gap-3">
          <Text className="text-body text-destructive text-center">
            {t("project.loadError")}
            {detail.error instanceof Error
              ? detail.error.message
              : t("project.notFound")}
          </Text>
          <Button variant="outline" onPress={() => detail.refetch()}>
            <Text>{t("issue.retry")}</Text>
          </Button>
        </View>
      ) : (
        <View className="flex-1">
          {detail.error ? (
            <RefreshErrorBanner
              retrying={detail.isRefetching}
              onRetry={() => void onRefreshMeta()}
            />
          ) : null}
          {/* Pinned above every panel, including the overview and chat. */}
          <ProjectTabs tabs={TABS} value={tab} onChange={handleSelectTab} />

          {tab === "chat" && canChat && project.chat_session_id ? (
            <ProjectChatView
              key={project.id}
              project={project}
              sessionId={project.chat_session_id}
              onPressSwapLead={() => setLeadPickerMode("swap")}
              swapLeadDisabled={
                isArchived ||
                updateProject.isPending ||
                invocableAgents.length === 0
              }
            />
          ) : tab === "progress" ? (
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ paddingBottom: 32 }}
              refreshControl={
                <RefreshControl
                  refreshing={detail.isRefetching}
                  onRefresh={() => void onRefreshMeta()}
                />
              }
            >
              <View className="px-4 pt-3">
                <ProjectProgressPanel project={project} />
              </View>
              <View className="mt-4 px-4">
                <ProjectBreakdown project={project} onFilter={onBreakdownFilter} />
              </View>
            </ScrollView>
          ) : tab === "activity" ? (
            <ScrollView
              className="flex-1"
              contentContainerStyle={{ paddingBottom: 32 }}
              refreshControl={
                <RefreshControl
                  refreshing={detail.isRefetching}
                  onRefresh={() => void onRefreshMeta()}
                />
              }
            >
              <View className="px-4 pt-3 pb-2">
                <Text className="text-caption text-muted-foreground">
                  {t("project.activityHint")}
                </Text>
              </View>
              <ProjectActivityFeed projectId={id} />
            </ScrollView>
          ) : (
            <ProjectIssueSurface
              projectId={id}
              onRefreshMeta={onRefreshMeta}
              refreshingMeta={detail.isRefetching}
              header={
                <View>
                  {isProjectArchived(project) ? (
                    <ProjectArchivedNotice
                      onRestore={() => archiveFlow.requestRestore(project)}
                      restoring={archiveFlow.pending}
                    />
                  ) : null}
                  {canActivate && invocableAgents.length > 0 ? (
                    <Pressable
                      onPress={() => setLeadPickerMode("activate")}
                      disabled={updateProject.isPending}
                      accessibilityRole="button"
                      className="mx-4 mt-3 flex-row items-center gap-3 rounded-2xl border border-brand/30 bg-brand/5 px-4 py-3.5 active:bg-brand/10"
                    >
                      <View className="size-9 items-center justify-center rounded-xl bg-brand/15">
                        <Ionicons
                          name="chatbubble-ellipses-outline"
                          size={18}
                          color={palette.brand}
                        />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="text-body font-semibold text-foreground">
                          {t("project.chat.activateTitle")}
                        </Text>
                        <Text className="text-caption text-muted-foreground">
                          {t("project.chat.activateDescription")}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={palette.mutedForeground}
                      />
                    </Pressable>
                  ) : null}
                  <ProjectHeaderCard
                    project={project}
                    onEdit={() => {
                      if (wsSlug) router.push(`/${wsSlug}/project/${id}/edit`);
                    }}
                  />
                  <ProjectPropertiesSection
                    project={project}
                    onPressStatus={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/status",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressPriority={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/priority",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressLead={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/lead",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressLeadAgent={
                      canChat ? () => setLeadPickerMode("swap") : undefined
                    }
                    leadAgentDisabled={
                      isArchived ||
                      updateProject.isPending ||
                      invocableAgents.length === 0
                    }
                    onPressStartDate={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/start-date",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressDueDate={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/due-date",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressWorkflow={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/workflow",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                    onPressAccess={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/picker/access",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                  />
                  <ProjectResourcesSection
                    projectId={id}
                    onAdd={() => {
                      if (wsSlug)
                        router.push({
                          pathname: "/[workspace]/project/[id]/add-resource",
                          params: { workspace: wsSlug, id },
                        });
                    }}
                  />
                  <View className="h-3" />
                </View>
              }
            />
          )}
        </View>
      )}

      <AgentPickerSheet
        visible={leadPickerMode !== null}
        agents={invocableAgents}
        currentAgentId={project?.lead_agent_id ?? null}
        title={
          leadPickerMode === "activate"
            ? t("project.chat.activatePickerTitle")
            : t("project.chat.swapPickerTitle")
        }
        subtitle={
          leadPickerMode === "activate"
            ? t("project.chat.privateNote")
            : t("project.chat.swapPickerHint")
        }
        allowUnbound
        onPick={(agent) => {
          void handlePickLeadAgent(agent);
        }}
        onClose={() => setLeadPickerMode(null)}
      />
    </SafeAreaView>
  );
}