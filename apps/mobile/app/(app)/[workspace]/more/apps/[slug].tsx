/**
 * Single Connected App Detail screen (`/[workspace]/more/apps/[slug]`).
 *
 * Mirrors Web `packages/views/apps/components/app-detail-page.tsx`:
 *   - Identity header (logo/initial, name, category)
 *   - Team & Personal Account cards (Feishu/Lark shows coming-soon on Team,
 *     region badge + account name + granted domains + Manage domains on Personal)
 *   - Disconnect impact confirmation modal
 *   - Capabilities boundary card (Read / Write / Send / Delete / Share)
 *   - Authorized Agents list with toggle & scope switching + jump to agent
 *   - Recent Activity log (`GET /api/apps/activity` merging team & personal)
 */
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  Agent,
  AppAccountScope,
  AppCatalogEntry,
  AppConnection,
  AppsOverview,
  AppToolCall,
} from "@multica/core/types";
import { canEditAgent } from "@multica/core/permissions";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { AppLogo } from "@/components/apps/app-logo";
import { ConnectAppSheet } from "@/components/apps/connect-app-sheet";
import { DisconnectAppSheet } from "@/components/apps/disconnect-app-sheet";
import { SavedAppRestrictionBanner } from "@/components/apps/saved-app-restriction-banner";
import { LarkCliReadinessSection } from "@/components/apps/lark-cli-readiness";
import {
  appAccountStatusLabel,
  appCallOutcomeLabel,
  appClassDescription,
  appClassLabel,
  appEntryCategoryLabel,
  appScopeLabel,
} from "@/components/apps/app-labels";
import {
  appActivityOptions,
  appCatalogOptions,
  appsOverviewOptions,
  useComposioAvailable,
  useTeamAppAccess,
} from "@/data/queries/connected-apps";
import {
  useDismissTeamAppRequests,
  useRequestTeamApp,
  useRestoreAppAccess,
  useUpdateAgentApps,
} from "@/data/mutations/connected-apps";
import { agentListAllOptions } from "@/data/queries/agents";
import { memberListOptions } from "@/data/queries/members";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import {
  APP_ACTION_CLASSES,
  accountAction,
  accountFor,
  agentAppsWith,
  appAccountStatus,
  isLarkCliApp,
  scopeForNewApp,
  teamRequestFor,
  toolLabel,
  viewerTeamAsk,
} from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

type ScopedCall = AppToolCall & { scope: AppAccountScope };

export default function AppDetailScreen() {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const timeAgo = useTimeAgo();
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = decodeURIComponent(rawSlug ?? "");
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const viewerId = useAuthStore((s) => s.user?.id ?? null);
  const available = useComposioAvailable();
  const { resolveActorName } = useActorLookup();

  const overview = useQuery({
    ...appsOverviewOptions(wsId),
    enabled: available && !!wsId,
  });
  const catalog = useQuery({
    ...appCatalogOptions(wsId),
    enabled: available && !!wsId,
  });
  const agents = useQuery({
    ...agentListAllOptions(wsId),
    enabled: available && !!wsId,
  });
  const members = useQuery({
    ...memberListOptions(wsId),
    enabled: available && !!wsId,
  });

  const canManage = overview.data?.can_manage ?? false;
  const teamActivity = useQuery({
    ...appActivityOptions(wsId, slug, "team"),
    enabled: available && !!wsId && !!slug && canManage,
  });
  const personalActivity = useQuery({
    ...appActivityOptions(wsId, slug, "personal"),
    enabled: available && !!wsId && !!slug,
  });

  const teamAccess = useTeamAppAccess(wsId, overview.data);
  const restore = useRestoreAppAccess();
  const requestTeam = useRequestTeamApp();
  const dismissTeam = useDismissTeamAppRequests();

  const [connecting, setConnecting] = useState<{
    scope: AppAccountScope;
    initialStep?: "disclosure" | "auth";
  } | null>(null);
  const [disconnecting, setDisconnecting] = useState<{
    scope: AppAccountScope;
    connection: AppConnection;
  } | null>(null);

  const entry = useMemo(
    () => catalog.data?.apps.find((a) => a.slug === slug),
    [catalog.data, slug],
  );
  const name = entry?.name || slug;
  const category = appEntryCategoryLabel(entry, t);
  const isCLI = isLarkCliApp(slug, entry?.provider);

  const liveAgents = useMemo(
    () =>
      (agents.data ?? [])
        .filter((a) => !a.archived_at)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [agents.data],
  );

  const currentMember = useMemo(
    () => members.data?.find((m) => m.user_id === viewerId) ?? null,
    [members.data, viewerId],
  );

  const activityCalls = useMemo<ScopedCall[]>(() => {
    const merged: ScopedCall[] = [
      ...(canManage ? (teamActivity.data ?? []) : []).map((c) => ({
        ...c,
        scope: "team" as const,
      })),
      ...(personalActivity.data ?? []).map((c) => ({
        ...c,
        scope: "personal" as const,
      })),
    ];
    return merged
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 15);
  }, [canManage, teamActivity.data, personalActivity.data]);

  const handleRefresh = () => {
    void overview.refetch();
    void catalog.refetch();
    void personalActivity.refetch();
    if (canManage) void teamActivity.refetch();
  };

  if (!available) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: name }} />
        <View className="flex-1 items-center justify-center px-6">
          <EmptyState
            icon="apps-outline"
            title={t("apps.hub.unavailable")}
            description={t("apps.hub.unavailableDesc")}
          />
        </View>
      </View>
    );
  }

  if (overview.isError) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: name }} />
        <View className="flex-1 items-center justify-center px-6 gap-3">
          <Text className="text-body text-destructive text-center">
            {t("apps.loadFailed")}
          </Text>
          <Button variant="outline" onPress={handleRefresh}>
            <Text>{t("apps.hub.retry")}</Text>
          </Button>
        </View>
      </View>
    );
  }

  const data = overview.data;
  const personalAccount = data ? accountFor(data, "personal", slug) : undefined;
  const larkMeta = isCLI ? personalAccount?.metadata : undefined;
  const grantedDomainCount = larkMeta?.granted_domains?.length ?? 0;

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: name }} />
      {!data ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.mutedForeground} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 36 }}
          refreshControl={
            <RefreshControl
              refreshing={overview.isRefetching}
              onRefresh={handleRefresh}
              tintColor={theme.mutedForeground}
            />
          }
        >
          {/* App Identity Header */}
          <View className="flex-row items-center gap-3.5 rounded-2xl border border-border/70 bg-card p-4">
            <AppLogo slug={slug} name={name} logo={entry?.logo} size={48} />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-title-sm font-semibold text-foreground" numberOfLines={1}>
                {name}
              </Text>
              {category ? (
                <Text className="text-caption text-muted-foreground" numberOfLines={1}>
                  {category}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Accounts Section */}
          <View className="gap-2">
            <Text className="text-body font-semibold text-foreground">
              {t("apps.detail.accountsTitle")}
            </Text>
            <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
              {/* Team account */}
              {isCLI ? (
                <View className="px-4 py-3.5 gap-1">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-body font-medium text-foreground">
                      {t("apps.owner.team")}
                    </Text>
                    <View className="rounded-full bg-muted px-2 py-0.5">
                      <Text className="text-micro font-medium text-muted-foreground">
                        {t("apps.lark.teamComingSoonBadge")}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-caption text-muted-foreground">
                    {t("apps.lark.teamComingSoonHint")}
                  </Text>
                </View>
              ) : (
                <DetailAccountRow
                  scope="team"
                  slug={slug}
                  name={name}
                  overview={data}
                  viewerId={viewerId}
                  needsUpgrade={teamAccess.needsUpgrade(slug)}
                  onConnect={() => setConnecting({ scope: "team" })}
                  onDisconnect={(connection) =>
                    setDisconnecting({ scope: "team", connection })
                  }
                  onAskAdmin={() =>
                    void requestTeam.mutateAsync({ slug }).catch((e) => {
                      Alert.alert(
                        t("common.error"),
                        e instanceof Error && e.message
                          ? e.message
                          : t("apps.toast.failed"),
                      );
                    })
                  }
                  onDismiss={() =>
                    void dismissTeam.mutateAsync(slug).catch((e) => {
                      Alert.alert(
                        t("common.error"),
                        e instanceof Error && e.message
                          ? e.message
                          : t("apps.toast.failed"),
                      );
                    })
                  }
                  onRestore={() =>
                    restore.mutateAsync({ slug, scope: "team" })
                  }
                  wsSlug={wsSlug}
                />
              )}

              <View className="h-px bg-border/60" />

              {/* Personal account */}
              <DetailAccountRow
                scope="personal"
                slug={slug}
                name={name}
                overview={data}
                viewerId={viewerId}
                needsUpgrade={false}
                isLarkCLI={isCLI}
                larkBrand={larkMeta?.brand}
                larkAccountName={
                  personalAccount?.status === "active"
                    ? larkMeta?.account_name
                    : undefined
                }
                larkGrantedDomainsCount={
                  personalAccount?.status === "active" ? grantedDomainCount : 0
                }
                onManageDomains={
                  isCLI
                    ? () =>
                        setConnecting({
                          scope: "personal",
                          initialStep: "auth",
                        })
                    : undefined
                }
                onConnect={() => setConnecting({ scope: "personal" })}
                onDisconnect={(connection) =>
                  setDisconnecting({ scope: "personal", connection })
                }
                onRestore={() =>
                  restore.mutateAsync({ slug, scope: "personal" })
                }
                wsSlug={wsSlug}
              />
            </View>
          </View>

          {/* Feishu / Lark local runtime CLI readiness & one-tap install */}
          {isCLI ? (
            <LarkCliReadinessSection
              workspaceId={wsId}
              wsSlug={wsSlug}
              overview={data}
              agents={liveAgents}
              currentUserId={viewerId}
              isAdmin={
                currentMember?.role === "owner" ||
                currentMember?.role === "admin"
              }
            />
          ) : null}

          {/* Capabilities Section */}
          <View className="gap-2">
            <Text className="text-body font-semibold text-foreground">
              {t("apps.detail.capabilitiesTitle")}
            </Text>
            <View className="rounded-2xl border border-border/70 bg-card p-4 gap-2">
              {APP_ACTION_CLASSES.map((cls) => (
                <View key={cls} className="flex-row items-start gap-2">
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={16}
                    color={theme.success}
                    style={{ marginTop: 1 }}
                  />
                  <Text className="flex-1 text-caption leading-5 text-foreground">
                    <Text className="font-medium text-foreground">
                      {appClassLabel(cls, t)}
                    </Text>
                    {" · "}
                    <Text className="text-muted-foreground">
                      {appClassDescription(cls, t)}
                    </Text>
                  </Text>
                </View>
              ))}
              <Text className="pt-1 text-micro leading-4 text-muted-foreground">
                {isCLI
                  ? t("apps.lark.capabilitiesNote")
                  : t("apps.detail.capabilitiesNote")}
              </Text>
            </View>
          </View>

          {/* Agents Using This App */}
          <View className="gap-2">
            <Text className="text-body font-semibold text-foreground">
              {t("apps.detail.agentsTitle")} ({liveAgents.length})
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("apps.detail.agentsDescription")}
            </Text>
            {liveAgents.length === 0 ? (
              <View className="rounded-xl border border-dashed border-border px-4 py-5 items-center">
                <Text className="text-caption text-muted-foreground">
                  {t("apps.detail.agentsEmpty")}
                </Text>
              </View>
            ) : (
              <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
                {liveAgents.map((agent, idx) => (
                  <View
                    key={agent.id}
                    className={cn(idx > 0 && "border-t border-border/60")}
                  >
                    <AppAgentRow
                      agent={agent}
                      slug={slug}
                      entry={entry}
                      overview={data}
                      canAddTeam={teamAccess.canAdd}
                      canEdit={
                        canEditAgent(agent, {
                          userId: viewerId,
                          role: currentMember?.role ?? null,
                        }).allowed
                      }
                      wsSlug={wsSlug}
                    />
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Recent Activity */}
          <View className="gap-2">
            <Text className="text-body font-semibold text-foreground">
              {t("apps.detail.activityTitle")}
            </Text>
            {personalActivity.isLoading || (canManage && teamActivity.isLoading) ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color={theme.mutedForeground} />
              </View>
            ) : personalActivity.isError || teamActivity.isError ? (
              <Text className="text-caption text-muted-foreground">
                {t("apps.detail.activityFailed")}
              </Text>
            ) : activityCalls.length === 0 ? (
              <View className="rounded-xl border border-dashed border-border px-4 py-5 items-center">
                <Text className="text-caption text-muted-foreground">
                  {t("apps.detail.activityEmpty", { app: name })}
                </Text>
              </View>
            ) : (
              <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
                {activityCalls.map((call, idx) => {
                  const failed =
                    call.outcome === "error" || call.outcome === "blocked";
                  return (
                    <Pressable
                      key={`${call.scope}:${call.id}`}
                      disabled={!call.issue_id || !wsSlug}
                      onPress={() => {
                        if (call.issue_id && wsSlug) {
                          router.push(
                            `/${wsSlug}/issue/${call.issue_id}` as never,
                          );
                        }
                      }}
                      className={cn(
                        "px-3.5 py-3 gap-0.5",
                        idx > 0 && "border-t border-border/60",
                        call.issue_id && "active:bg-secondary",
                      )}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text
                          className="flex-1 text-body font-medium text-foreground"
                          numberOfLines={1}
                        >
                          {actorNameText(resolveActorName("agent", call.agent_id))}{" "}
                          <Text
                            className={
                              failed
                                ? "text-destructive"
                                : "text-muted-foreground font-normal"
                            }
                          >
                            {toolLabel(slug, call.tool_slug)}
                          </Text>
                        </Text>
                        <Text className="text-micro text-muted-foreground">
                          {appCallOutcomeLabel(call.outcome, t)}
                        </Text>
                      </View>
                      <Text className="text-caption text-muted-foreground">
                        {call.scope === "team"
                          ? t("apps.detail.asTeam")
                          : t("apps.detail.asYou")}
                        {" · "}
                        {call.issue_id
                          ? t("apps.detail.inIssue")
                          : t("apps.detail.inChat")}
                        {" · "}
                        {timeAgo(call.created_at)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      {connecting ? (
        <ConnectAppSheet
          visible
          onClose={() => setConnecting(null)}
          scope={connecting.scope}
          slug={slug}
          name={name}
          logo={entry?.logo}
          initialStep={connecting.initialStep}
        />
      ) : null}

      {disconnecting ? (
        <DisconnectAppSheet
          visible
          scope={disconnecting.scope}
          connectionId={disconnecting.connection.id}
          slug={slug}
          name={name}
          logo={entry?.logo}
          onClose={() => setDisconnecting(null)}
        />
      ) : null}
    </View>
  );
}

function DetailAccountRow({
  scope,
  slug,
  overview,
  viewerId,
  needsUpgrade,
  isLarkCLI,
  larkBrand,
  larkAccountName,
  larkGrantedDomainsCount = 0,
  onManageDomains,
  onConnect,
  onDisconnect,
  onAskAdmin,
  onDismiss,
  onRestore,
  wsSlug,
}: {
  scope: AppAccountScope;
  slug: string;
  name: string;
  overview: AppsOverview;
  viewerId: string | null;
  needsUpgrade: boolean;
  isLarkCLI?: boolean;
  larkBrand?: string;
  larkAccountName?: string;
  larkGrantedDomainsCount?: number;
  onManageDomains?: () => void;
  onConnect: () => void;
  onDisconnect: (connection: AppConnection) => void;
  onAskAdmin?: () => void;
  onDismiss?: () => void;
  onRestore: () => Promise<unknown>;
  wsSlug: string | null;
}) {
  const { t } = useTranslation();
  const canManage = overview.can_manage;
  const account = accountFor(overview, scope, slug);
  const status = appAccountStatus(overview, scope, slug);
  const ask = scope === "team" ? viewerTeamAsk(overview, slug, viewerId) : null;
  const action = accountAction({
    scope,
    status,
    canManage,
    needsUpgrade: scope === "team" && needsUpgrade,
    viewerAsk: ask,
  });
  const req = scope === "team" ? teamRequestFor(overview, slug) : undefined;
  const canDisconnect =
    Boolean(account) && (scope === "personal" || canManage);

  return (
    <View className="px-4 py-3.5 gap-2.5">
      <View className="flex-row items-start justify-between gap-2">
        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Text className="text-body font-medium text-foreground">
              {scope === "team" ? t("apps.owner.team") : t("apps.owner.personal")}
            </Text>
            {isLarkCLI && larkAccountName ? (
              <Text className="text-caption text-muted-foreground">
                · {larkAccountName}
              </Text>
            ) : null}
            {isLarkCLI && larkBrand ? (
              <View className="rounded-full border border-border px-2 py-0.5">
                <Text className="text-micro text-muted-foreground">
                  {larkBrand === "lark"
                    ? t("apps.lark.regionLark")
                    : t("apps.lark.regionFeishu")}
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-caption text-muted-foreground">
            {appAccountStatusLabel(status, t)}
            {isLarkCLI && larkGrantedDomainsCount > 0
              ? ` · ${t("apps.lark.grantedDomainsSummary", { count: larkGrantedDomainsCount })}`
              : ""}
            {status === "requested" && req
              ? ` · ${t("apps.hub.membersAsked", { count: req.requested_by.length })}`
              : ""}
          </Text>
        </View>
      </View>

      <View className="flex-row flex-wrap items-center gap-2">
        {action === "connect" || action === "reconnect" ? (
          <Button
            size="sm"
            variant={
              status === "requested" || action === "reconnect"
                ? "default"
                : "outline"
            }
            onPress={onConnect}
          >
            <Text>
              {action === "reconnect"
                ? t("apps.hub.reconnect")
                : t("apps.hub.connect")}
            </Text>
          </Button>
        ) : action === "upgrade" ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              if (wsSlug) {
                router.push(`/${wsSlug}/more/settings/billing` as never);
              }
            }}
          >
            <Text>{t("apps.upgrade")}</Text>
          </Button>
        ) : action === "ask_admin" && onAskAdmin ? (
          <Button size="sm" variant="outline" onPress={onAskAdmin}>
            <Text>{t("apps.hub.askAdmin")}</Text>
          </Button>
        ) : action === "withdraw" && onDismiss ? (
          <Button size="sm" variant="ghost" onPress={onDismiss}>
            <Text>{t("apps.accountRow.withdraw")}</Text>
          </Button>
        ) : null}

        {canManage && status === "requested" && onDismiss ? (
          <Button size="sm" variant="ghost" onPress={onDismiss}>
            <Text>{t("apps.accountRow.decline")}</Text>
          </Button>
        ) : null}

        {status === "connected" && onManageDomains ? (
          <Button size="sm" variant="outline" onPress={onManageDomains}>
            <Text>{t("apps.lark.manageScopes")}</Text>
          </Button>
        ) : null}

        {canDisconnect && account ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => onDisconnect(account)}
          >
            <Text className="text-destructive">
              {t("apps.disconnect.action")}
            </Text>
          </Button>
        ) : null}
      </View>

      {account?.actions_blocked ? (
        <SavedAppRestrictionBanner
          kind="account"
          onRestore={scope === "personal" || canManage ? onRestore : undefined}
        />
      ) : null}
    </View>
  );
}

function AppAgentRow({
  agent,
  slug,
  entry,
  overview,
  canAddTeam,
  canEdit,
  wsSlug,
}: {
  agent: Agent;
  slug: string;
  entry: AppCatalogEntry | undefined;
  overview: AppsOverview;
  canAddTeam: boolean;
  canEdit: boolean;
  wsSlug: string | null;
}) {
  const { t } = useTranslation();
  const update = useUpdateAgentApps(agent.id);
  const isCLI = isLarkCliApp(slug, entry?.provider);
  const current = overview.agent_apps.find(
    (a) => a.agent_id === agent.id && a.toolkit_slug === slug,
  );
  const teamLocked = current?.account_scope === "team" && !overview.can_manage;
  const disabled = !canEdit || update.isPending || teamLocked;

  const save = (scope: AppAccountScope | null) => {
    update.mutate(agentAppsWith(overview, agent.id, slug, scope));
  };

  return (
    <View className="px-3.5 py-3 gap-2">
      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() => {
            if (wsSlug) {
              router.push(`/${wsSlug}/more/agents/${agent.id}` as never);
            }
          }}
          className="flex-1 flex-row items-center gap-2.5 min-w-0"
        >
          <ActorAvatar type="agent" id={agent.id} size={30} />
          <View className="min-w-0 flex-1">
            <Text className="text-body font-medium text-foreground" numberOfLines={1}>
              {agent.name}
            </Text>
            <Text className="text-caption text-muted-foreground" numberOfLines={1}>
              {current
                ? appScopeLabel(current.account_scope, t)
                : t("apps.detail.notUsing")}
            </Text>
          </View>
        </Pressable>

        <Switch
          checked={Boolean(current)}
          disabled={disabled}
          onCheckedChange={(on) =>
            save(
              on
                ? scopeForNewApp(
                    overview,
                    slug,
                    entry?.recommended_scope,
                    canAddTeam && !isCLI,
                  )
                : null,
            )
          }
        />
      </View>

      {current && !isCLI && canEdit && overview.can_manage ? (
        <View className="flex-row gap-1.5 pl-10">
          {(["team", "personal"] as const).map((scope) => {
            const selected = current.account_scope === scope;
            const scopeDisabled =
              disabled || (scope === "team" && !canAddTeam && !selected);
            return (
              <Pressable
                key={scope}
                disabled={scopeDisabled}
                onPress={() => {
                  if (!selected) save(scope);
                }}
                className={cn(
                  "rounded-lg border px-2.5 py-1",
                  selected
                    ? "border-brand bg-brand/15"
                    : "border-border bg-background",
                  scopeDisabled && "opacity-50",
                )}
              >
                <Text
                  className={cn(
                    "text-micro font-medium",
                    selected ? "text-brand" : "text-muted-foreground",
                  )}
                >
                  {appScopeLabel(scope, t)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
