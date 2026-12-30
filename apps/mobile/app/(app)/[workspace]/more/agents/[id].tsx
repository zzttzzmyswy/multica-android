/**
 * Agent detail screen. Reached from the agents list row. Mirrors
 * `packages/views/agents` semantics — the management surface (edit / archive /
 * restore / environment) lives behind the header "⋯" menu (MYS-330):
 *
 *  - Header: avatar + name + lifecycle pill + "⋯" action menu + 2-line
 *    description. Archived agents show a banner with a Restore action.
 *  - Profile: model, visibility, runtime mode, runtime presence (dot +
 *    availability label), owner, created date.
 *  - Access (owner editable, MUL-3963 parity) and MCP servers.
 *  - Activity: `AgentActivitySection` — web Activity-tab port (Now / Last 30
 *    days / Recent work), replacing the old mixed snapshot list.
 *
 * Archived agents render dimmed with the archived availability; their
 * leftover snapshot tasks would still read as stale, so the activity
 * section hides them (a retired agent can't have "running" work).
 *
 * The row comes out of the workspace agent list, resolved through `recordRead`
 * (MYS-1908). `isLoading` only covers the first attempt, so a failed list read
 * used to fall into `!agent` and report 「还没有智能体」 for an agent that was
 * merely unreachable — with no retry.
 */
import { Alert, FlatList, Pressable, RefreshControl, View } from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { PresenceDot } from "@/components/ui/presence-dot";
import { AgentDetailActions } from "@/components/agent/agent-detail-actions";
import { AgentPrimaryActions } from "@/components/agent/agent-primary-actions";
import { AgentMcpSection } from "@/components/agent/agent-mcp-section";
import { AgentSkillsSection } from "@/components/agent/agent-skills-section";
import { AgentAppsSection } from "@/components/agent/agent-apps-section";
import { AgentAccessPicker } from "@/components/agent/agent-access-picker";
import { AgentConcurrencyField } from "@/components/agent/agent-concurrency-field";
import { AgentActivitySection } from "@/components/agent/agent-activity-section";
import { AgentNoAccess } from "@/components/agent/agent-no-access";
import { AgentSystemLayerCard } from "@/components/agent/agent-system-layer-card";
import { CatalogStatus } from "@/components/catalog/catalog-status";
import { ActorIssuesPanel } from "@/components/issue/actor-issues-panel";
import { catalogRead, recordRead } from "@/lib/catalog-read";
import { isAgentAccessDenied, shouldProbeAgentAccess } from "@/lib/agent-detail-access";
import { agentAccessProbeOptions, agentListAllOptions } from "@/data/queries/agents";
import { issueKeys } from "@/data/queries/issue-keys";
import { memberListOptions } from "@/data/queries/members";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { useRestoreAgent, useUpdateAgent } from "@/data/mutations/agents";
import { canEditAgent } from "@multica/core/permissions";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAuthStore } from "@/data/auth-store";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import { useTranslation } from "@/lib/i18n/react";
import { formatDateTime } from "@/lib/autopilot-format";
import { isArchivedAgent as isArchived } from "@/lib/filter-agents";
import { openclawRoutingAvailability } from "@/lib/openclaw-routing-availability";
import { hasSystemPromptLayer, systemPromptLayer } from "@/lib/agent-system-prompt";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

// availability enum → i18n key + text color for the detail presence line.
const AVAILABILITY: Record<
  string,
  { label: string; className: string }
> = {
  online: { label: "agents.availability.online", className: "text-success" },
  unstable: { label: "agents.availability.unstable", className: "text-warning" },
  offline: { label: "agents.availability.offline", className: "text-muted-foreground" },
  archived: { label: "agents.availability.archived", className: "text-muted-foreground" },
};

function availabilityVisual(a: string) {
  return AVAILABILITY[a] ?? {
    label: "agents.availability.offline",
    className: "text-muted-foreground",
  };
}

const RUNTIME_MODE_KEY: Record<string, string> = {
  local: "agents.runtime.local",
  cloud: "agents.runtime.cloud",
};

const VISIBILITY_KEY: Record<string, string> = {
  workspace: "agents.visibility.workspace",
  private: "agents.visibility.private",
};

export default function AgentDetailPage() {
  const { id } = useLocalSearchParams<{ id: string; workspace: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { t } = useTranslation();
  const theme = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const queryClient = useQueryClient();

  const agents = useQuery(agentListAllOptions(wsId));
  const runtimes = useQuery(runtimeListOptions(wsId));
  const membersRead = catalogRead(useQuery(memberListOptions(wsId)));
  // `replace`, not `push`: the no-access face exists to leave a dead end, and
  // pushing would stack a second agents list behind it (the deep-link entry
  // that reaches this page has no list to go back to — see AgentNoAccess).
  const agentsListHref = wsSlug ? `/${wsSlug}/more/agents` : "/select-workspace";
  const members = membersRead.items;
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const presence = useWorkspacePresenceMap(wsId);
  const restoreAgent = useRestoreAgent();
  const updateAgent = useUpdateAgent(id ?? "");

  const agent = agents.data?.find((a) => a.id === id);
  const read = recordRead(agent, [agents]);
  const archived = agent != null && isArchived(agent);

  // The product half of a system agent's prompt, when there is one (MYS-2162).
  // Read-only everywhere on mobile — the field has no write path in the edit
  // form either — so this is a review surface, not a second editor.
  const hasSystemLayer = hasSystemPromptLayer(agent);
  const systemLayer = hasSystemLayer ? systemPromptLayer(agent) : "";

  // Fallback probe: when this agent is missing from the workspace list, ask
  // GET /api/agents/{id} to tell "doesn't exist" (404) apart from "you can't
  // see this private agent" (403). The list is filtered server-side by
  // `memberAllowedToViewAgent`, so an inaccessible private agent is simply
  // absent from it — previously the page reported that as 「不存在或已被删除」,
  // a false statement (web renders 「你没有访问该权限」 off this same probe:
  // packages/views/agents/…/agent-detail-page.tsx:93-105, 199-236).
  //
  // Gated on `shouldProbeAgentAccess`: it fires only once the list has settled
  // AND still lacks this id, so the common path — an agent reached from the
  // agents list — makes zero extra requests. `read.isResolved` is the settled
  // test because `recordRead` is pessimistic in the direction that matters:
  // a failed list read keeps the page on the loading/error face instead of
  // probing (and asserting a permission verdict) off data we never got.
  const accessProbe = useQuery(
    agentAccessProbeOptions(
      wsId,
      id,
      shouldProbeAgentAccess({
        listSettled: read.isResolved,
        agentFound: agent != null,
        agentId: id,
      }),
    ),
  );

  // Permission gate for the editable properties. `canEditAgent` is core's
  // single source of truth (packages/core/permissions/rules.ts:32-42): admin
  // OR owner. Reusing the rule rather than hand-rolling the same OR keeps this
  // page, the agents list's row menu and the backend handler in agreement.
  const currentMember = members.find((m) => m.user_id === currentUserId);
  const canEdit =
    agent != null &&
    canEditAgent(agent, {
      userId: currentUserId,
      role: currentMember?.role ?? null,
    }).allowed;
  const restoreWithFeedback = () => {
    if (!agent) return;
    restoreAgent.mutate(agent.id, {
      onError: (err) =>
        Alert.alert(
          t("agents.detail.restoreFailedTitle"),
          err instanceof Error && err.message
            ? err.message
            : t("agents.detail.restoreFailedMessage"),
        ),
    });
  };
  const detail = agent ? presence.byAgent.get(agent.id) : undefined;
  const availability = archived
    ? "archived"
    : (detail?.availability ?? "offline");
  const visual = availabilityVisual(availability);

  const runtime = runtimes.data?.find((r) => r.id === agent?.runtime_id) ?? null;
  const runtimeBound = runtime != null;

  // Whether the OpenClaw routing surface applies. Resolved here rather than in
  // the menu because this is the surface holding both reads, and because the
  // answer has to distinguish "the runtime is not OpenClaw" from "the runtime
  // read has not answered" — passing the raw `runtime` down would let a slow
  // read render as a provider verdict (see lib/openclaw-routing-availability).
  const routingAvailability = agent
    ? openclawRoutingAvailability({
        agent,
        runtime,
        runtimesSettled: runtimes.isSuccess,
        runtimesFailed: runtimes.isError,
      })
    : null;
  const showRouting = routingAvailability?.state === "shown";

  if (!read.isResolved) {
    return (
      <View className="flex-1 justify-center bg-background">
        <CatalogStatus state={read.state} onRetry={read.retry} layout="centered" />
      </View>
    );
  }

  if (!agent && isAgentAccessDenied(accessProbe.error)) {
    // The agent exists; this member may not open it. Checked BEFORE the
    // not-found branch below, which is what makes the two faces exclusive: a
    // 403 in hand means the 「不存在或已被删除」 sentence must not be reachable.
    // (The list read is already known settled here — the branch above returned
    // on every unresolved state — so `!agent` is a fact, not an in-flight gap.)
    return (
      <AgentNoAccess onBackToAgents={() => router.replace(agentsListHref)} />
    );
  }

  // The probe is still answering, so neither sentence is earned yet. Rendering
  // 「不存在或已被删除」 here would be the very claim this route is being fixed
  // to stop making — just briefly, and on the one path where the answer is
  // genuinely still unknown. Spinner beats a falsehood: the same rule MYS-1908
  // established for a record read (`isLoading` is not "it is gone").
  //
  // `isFetching`, not `isPending`: a DISABLED query is `pending` in TanStack v5
  // and would spin here forever on the no-id path, where no probe was ever
  // issued and the not-found branch below is the honest answer.
  if (!agent && accessProbe.isFetching) {
    return (
      <View className="flex-1 justify-center bg-background">
        <CatalogStatus state="loading" onRetry={read.retry} layout="centered" />
      </View>
    );
  }

  if (!agent) {
    return (
      <View className="flex-1 justify-center bg-background">
        <CatalogStatus
          state="empty"
          onRetry={read.retry}
          emptyMessage={t("agents.notFound")}
          layout="centered"
        />
      </View>
    );
  }

  return (
    <FlatList
      className="flex-1 bg-background"
      contentContainerClassName="pb-8"
      data={[]}
      keyExtractor={(item) => String(item)}
      renderItem={() => null}
      refreshControl={
        <RefreshControl
          refreshing={agents.isRefetching || runtimes.isRefetching}
          onRefresh={() => {
            void agents.refetch();
            void runtimes.refetch();
            // The activity section's task/activity queries are workspace
            // scoped — invalidate their prefixes so a pull also refreshes the
            // Now / Last 30 days / Recent work panels.
            queryClient.invalidateQueries({ queryKey: ["agent-task-snapshot", wsId] });
            queryClient.invalidateQueries({ queryKey: ["agent-tasks", wsId] });
            queryClient.invalidateQueries({ queryKey: ["agent-activity", wsId] });
            queryClient.invalidateQueries({ queryKey: issueKeys.actorAll(wsId) });
          }}
          tintColor={theme.mutedForeground}
        />
      }
      ListHeaderComponent={
        <>
          {/* Header */}
          <View className="px-4 pt-4 flex-row items-center gap-3">
            <View className={cn(archived && "opacity-60")}>
              <ActorAvatar type="agent" id={agent.id} size={56} />
            </View>
            <View className={cn("flex-1 min-w-0 gap-0.5", archived && "opacity-60")}>
              <Text className="text-title-sm font-semibold text-foreground">
                {agent.name}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <PresenceDot availability={availability} size={8} />
                <Text className={cn("text-caption", visual.className)}>
                  {t(visual.label)}
                </Text>
              </View>
            </View>
            {archived ? (
              <View className="px-2 py-0.5 rounded-full border border-border bg-muted">
                <Text className="text-micro font-medium text-muted-foreground">
                  {t("agents.status.archived")}
                </Text>
              </View>
            ) : null}
            {/* presence drives "Cancel all tasks" visibility (running + queued > 0) */}
            <AgentDetailActions
              agent={agent}
              presence={detail}
              showRouting={showRouting}
            />
          </View>
          {agent.description ? (
            <Text className="px-4 pt-2 text-body text-muted-foreground">
              {agent.description}
            </Text>
          ) : null}
          {archived ? (
            <View className="mx-4 mt-3 flex-row items-center justify-between gap-3 rounded-md border border-border bg-secondary/50 px-3 py-2.5">
              <Text className="flex-1 text-caption text-muted-foreground leading-5">
                {t("agents.detail.archivedBanner")}
              </Text>
              <Pressable
                onPress={restoreWithFeedback}
                disabled={restoreAgent.isPending}
                accessibilityRole="button"
                accessibilityLabel={t("agents.detail.menu.restore")}
                className="active:opacity-70"
              >
                <Text className="text-caption font-semibold text-brand">
                  {restoreAgent.isPending
                    ? t("agents.detail.restoring")
                    : t("agents.detail.menu.restore")}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Chat / Assign work — web's two primary detail actions
              (`agent-detail-page.tsx:521-542`). Placed above the profile block
              because they are the reason most people open this screen; the
              ⋯ management menu in the header row sits beside them without
              competing. The component owns its own gating (mounted vs. denied)
              — see its module doc. */}
          <AgentPrimaryActions agent={agent} />

          {/* Profile */}
          <SectionTitle>{t("agents.detail.properties")}</SectionTitle>
          <View className="px-4 gap-3">
            {agent.model ? (
              <PropertyRow label={t("agents.detail.fieldModel")} icon="cog-outline">
                <Text className="flex-1 text-body text-foreground">
                  {agent.model}
                </Text>
              </PropertyRow>
            ) : null}
            <PropertyRow
              label={t("agents.detail.fieldConcurrency")}
              icon="layers-outline"
            >
              <AgentConcurrencyField
                value={agent.max_concurrent_tasks}
                canEdit={canEdit}
                saving={updateAgent.isPending}
                onSave={(next) =>
                  updateAgent.mutate(
                    { max_concurrent_tasks: next },
                    {
                      onError: () =>
                        Alert.alert(t("agents.detail.concurrencySaveFailed")),
                    },
                  )
                }
              />
            </PropertyRow>
            <PropertyRow label={t("agents.detail.fieldVisibility")} icon="eye-outline">
              <Text className="flex-1 text-body text-foreground">
                {VISIBILITY_KEY[agent.visibility]
                  ? t(VISIBILITY_KEY[agent.visibility])
                  : agent.visibility}
              </Text>
            </PropertyRow>
            <PropertyRow label={t("agents.detail.fieldRuntimeMode")} icon="git-branch-outline">
              <Text className="flex-1 text-body text-foreground">
                {RUNTIME_MODE_KEY[agent.runtime_mode]
                  ? t(RUNTIME_MODE_KEY[agent.runtime_mode])
                  : agent.runtime_mode}
              </Text>
            </PropertyRow>
            <PropertyRow label={t("agents.detail.fieldRuntime")} icon="hardware-chip-outline">
              {runtimeBound ? (
                <View className="flex-1 flex-row items-center gap-1.5">
                  <PresenceDot availability={availability} size={7} />
                  <Text className="shrink text-body text-foreground" numberOfLines={1}>
                    {runtime.name}
                  </Text>
                </View>
              ) : (
                <Text className="flex-1 text-body text-muted-foreground">
                  {t("agents.runtime.unbound")}
                </Text>
              )}
            </PropertyRow>
            {agent.owner_id ? (
              <PropertyRow label={t("agents.detail.fieldOwner")} icon="person-outline">
                {/* An owner is an identity printed as a property value: until
                 *  the MEMBER directory answers there is no name to state
                 *  (MYS-2227). Only that one directory can answer — an owner
                 *  is always a user id — so this waits on `member` alone and
                 *  is unaffected by a slow agent list. */}
                <ActorNameText
                  state={resolveActorName("member", agent.owner_id)}
                  className="flex-1 text-body text-foreground"
                />
              </PropertyRow>
            ) : null}
            {agent.created_at ? (
              <PropertyRow label={t("agents.detail.fieldCreated")} icon="time-outline">
                <Text className="flex-1 text-body text-foreground tabular-nums">
                  {formatDateTime(agent.created_at)}
                </Text>
              </PropertyRow>
            ) : null}
          </View>

          {/* Instructions — the review surface for a system agent's prompt
              (MYS-2162). Both halves are shown, read-only: the product half
              Multica maintains (card, expandable) and this workspace's own
              notes. Showing only the product half would repeat the defect in
              reverse — the reader would take it for the whole prompt.

              Rendered ONLY when a system half exists. An ordinary agent's
              instructions are editable in the edit form and adding a
              read-only echo of them here would change a screen this
              iteration has no business changing. */}
          {hasSystemLayer ? (
            <>
              <SectionTitle>{t("agents.detail.instructions")}</SectionTitle>
              <View className="px-4 gap-3">
                <AgentSystemLayerCard instructions={systemLayer} />
                <View className="gap-1">
                  <Text className="text-caption font-medium uppercase tracking-wide text-muted-foreground">
                    {t("agents.instructions.workspaceLabel")}
                  </Text>
                  {agent.instructions?.trim() ? (
                    <Text className="text-caption leading-5 text-foreground">
                      {agent.instructions}
                    </Text>
                  ) : (
                    <Text className="text-caption leading-5 text-muted-foreground/70 italic">
                      {t("agents.detail.instructionsWorkspaceEmpty")}
                    </Text>
                  )}
                </View>
              </View>
            </>
          ) : null}

          {/* Access — owner edits grants, everyone else sees a read-only
              summary (iteration-84 A8, MUL-3963 parity). The picker renders
              its own section header (px-4 title), so the wrapper only adds
              the section gap. */}
          {!archived ? (
            <View className="pt-5">
              <AgentAccessPicker
                agent={agent}
                members={membersRead.items}
                currentUserId={currentUserId}
                membersState={membersRead.state}
                onRetryMembers={membersRead.retry}
              />
            </View>
          ) : null}

          {/* MCP servers — agent-owned config, workspace assignments, and the
              runtime's own inventory. Archived agents render none (a retired
              agent can't run). */}
          {!archived ? <AgentMcpSection agent={agent} runtime={runtime} /> : null}

          {/* Skills — assigned workspace skills + inherited runtime-local
              skills (web skills-tab parity). Archived agents render none. */}
          {!archived ? <AgentSkillsSection agent={agent} runtime={runtime} /> : null}

          {/* Connected Apps — external app authorizations for this agent
              (web AgentAppsTab parity). Archived agents render none. */}
          {!archived ? <AgentAppsSection agent={agent} /> : null}

          {/* Related Issues — this agent's assigned/created issues (web
              agent-overview-pane Work tab → ActorIssuesPanel). Shown for
              archived agents too, matching web (issue records stay relevant). */}
          <ActorIssuesPanel
            actorType="agent"
            actorId={agent.id}
            sectionTitleKey="agents.detail.workIssues"
          />

          {/* Activity — Now / Last 30 days / Recent work (web activity-tab
              port). Archived agents hide it: leftover snapshot tasks would
              read as stale. */}
          {!archived ? (
            <AgentActivitySection
              agent={agent}
              wsSlug={wsSlug}
              agents={agents.data}
            />
          ) : null}
        </>
      }
    />
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text className="px-4 pt-5 pb-2 text-caption uppercase tracking-wider text-muted-foreground font-medium">
      {children}
    </Text>
  );
}

function PropertyRow({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  children: React.ReactNode;
}) {
  const palette = useThemePalette();
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons
        name={icon}
        size={15}
        color={palette.mutedForeground}
      />
      <Text className="w-20 text-caption text-muted-foreground">{label}</Text>
      <View className="flex-1 flex-row items-center">{children}</View>
    </View>
  );
}