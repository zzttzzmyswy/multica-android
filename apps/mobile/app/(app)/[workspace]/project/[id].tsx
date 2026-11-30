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
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { ProjectHeaderCard } from "@/components/project/project-header-card";
import { ProjectPropertiesSection } from "@/components/project/project-properties-section";
import { ProjectIssueSurface } from "@/components/project/project-issue-surface";
import { ProjectResourcesSection } from "@/components/project/project-resources-section";
import { ProjectArchivedNotice } from "@/components/project/project-archived-notice";
import { ProjectProgressPanel } from "@/components/project/project-progress-panel";
import { ProjectBreakdown, type BreakdownFilter } from "@/components/project/project-breakdown";
import { ProjectActivityFeed } from "@/components/project/project-activity-feed";
import { ProjectTabs, type ProjectDetailTab } from "@/components/project/project-tabs";
import { useProjectIssuesViewStore } from "@/data/stores/project-issues-view-store";
import {
  projectDetailOptions,
  projectResourcesOptions,
} from "@/data/queries/projects";
import { useDeleteProject } from "@/data/mutations/projects";
import { pinListOptions } from "@/data/queries/pins";
import { useCreatePin, useDeletePin } from "@/data/mutations/pins";
import { useAuthStore } from "@/data/auth-store";
import { useProjectRealtime } from "@/data/realtime/use-project-realtime";
import { useWorkspaceStore } from "@/data/workspace-store";
import { getWebBaseUrl } from "@/data/server-config";
import { isProjectArchived } from "@multica/core/projects/archive";
import { useProjectArchiveActions } from "@/lib/use-project-archive";
import { useProjectSubscriptionFlow } from "@/lib/use-project-subscription";
import { projectSubscriptionActionKey } from "@/lib/project-subscription-known";
import { ActionSheet } from "@/lib/action-sheet";
import { useTranslation } from "@/lib/i18n/react";

export default function ProjectDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { t } = useTranslation();
  const qc = useQueryClient();

  const detail = useQuery(projectDetailOptions(wsId, id));
  const deleteProject = useDeleteProject(id);
  // Archive / restore (iteration 302). Same flow object the list's row menu
  // uses, so the two entry points ask the same question and speak the same
  // failure.
  const archiveFlow = useProjectArchiveActions();

  // Per-record realtime — when another client deletes the project we're
  // viewing, pop back so the user isn't stranded on a 404.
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

  // Sub-tabs (iteration 304): 概览 / 进度 / 活动, mirroring web's project
  // detail split. Overview keeps the existing header + properties + resources
  // + issue workbench; 进度 adds the trend, forecast and per-assignee split;
  // 活动 is the project-wide issue history.
  const [tab, setTab] = useState<ProjectDetailTab>("overview");

  // Breakdown rows narrow the issue surface. They write through the SAME
  // store the filter sheet writes to, so a tapped row shows up as a filter
  // chip the user can clear — rather than a hidden second filter layer that
  // would leave them unable to see (or undo) what they had done.
  const clearFilters = useProjectIssuesViewStore((s) => s.clearFilters);
  const toggleAssigneeFilter = useProjectIssuesViewStore((s) => s.toggleAssigneeFilter);
  const toggleNoAssignee = useProjectIssuesViewStore((s) => s.toggleNoAssignee);
  const toggleLabelFilter = useProjectIssuesViewStore((s) => s.toggleLabelFilter);
  // Built here, not at module scope: the labels are localized.
  const TABS: { value: ProjectDetailTab; label: string }[] = [
    { value: "overview", label: t("project.tabOverview") },
    { value: "progress", label: t("project.tabProgress") },
    { value: "activity", label: t("project.tabActivity") },
  ];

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
      setTab("overview");
    },
    [clearFilters, toggleAssigneeFilter, toggleNoAssignee, toggleLabelFilter],
  );

  const userId = useAuthStore((s) => s.user?.id ?? null);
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
      {detail.isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : detail.error || projectMissing ? (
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
          {/* Pinned above every panel, including the overview. It was
              originally inside the overview's scrolling header, which put the
              same control in two different places on one screen — it scrolled
              away here and stayed put on the other two tabs, so switching tabs
              moved the thing you had just tapped. */}
          <ProjectTabs tabs={TABS} value={tab} onChange={setTab} />

          {tab === "progress" ? (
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
    </SafeAreaView>
  );
}