/**
 * Agent Connected Apps management section (`AgentAppsSection`).
 *
 * Mounted inline in `more/agents/[id].tsx` (hidden for archived agents) and
 * also used by the standalone route `more/agents/[id]/apps.tsx`.
 *
 * Mirrors Web `packages/views/agents/components/tabs/agent-apps-tab.tsx`:
 *   - Lists apps assigned to this agent plus active workspace connected apps
 *   - Toggle enable/remove, switch team vs personal scope, switch read vs write
 *     access level
 *   - Inline Connect / Reconnect or Ask Admin / Withdraw when the chosen scope
 *     is not connected or expired
 *   - Optimistic updates + concurrent mutation guard + per-agent rollback via
 *     `useUpdateAgentApps`, plus `feature_locked` handling (`team_app_accounts`)
 */
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  Agent,
  AgentApp,
  AppAccessLevel,
  AppAccountScope,
  AppCatalogEntry,
} from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import { ConnectAppSheet } from "@/components/apps/connect-app-sheet";
import { SavedAppRestrictionBanner } from "@/components/apps/saved-app-restriction-banner";
import {
  appAccountStatusLabel,
  appScopeLabel,
} from "@/components/apps/app-labels";
import {
  agentAppsOptions,
  appCatalogOptions,
  appsOverviewOptions,
  useComposioAvailable,
  usePaidFeatureAccess,
} from "@/data/queries/connected-apps";
import {
  useDismissTeamAppRequests,
  useRequestTeamApp,
  useRestoreAppAccess,
  useUpdateAgentApps,
} from "@/data/mutations/connected-apps";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  appAccountStatus,
  isLarkCliApp,
  scopeForNewApp,
  viewerTeamAsk,
} from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const SCOPES: readonly AppAccountScope[] = ["team", "personal"];
const LEVELS: readonly { value: AppAccessLevel; labelKey: string }[] = [
  { value: "read", labelKey: "apps.levels.read" },
  { value: "write", labelKey: "apps.levels.write" },
];

export function AgentAppsSection({
  agent,
  standalone = false,
}: {
  agent: Agent;
  standalone?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const currentWorkspaceId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsId = agent.workspace_id || currentWorkspaceId;
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const viewerId = useAuthStore((s) => s.user?.id ?? null);
  const available = useComposioAvailable();

  const appsQuery = useQuery({
    ...agentAppsOptions(wsId, agent.id),
    enabled: available && !!wsId,
  });
  const overview = useQuery({
    ...appsOverviewOptions(wsId),
    enabled: available && !!wsId,
  });
  const catalog = useQuery({
    ...appCatalogOptions(wsId),
    enabled: available && !!wsId,
  });

  const update = useUpdateAgentApps(agent.id);
  const restore = useRestoreAppAccess();
  const requestTeam = useRequestTeamApp();
  const dismissTeam = useDismissTeamAppRequests();

  const [connectTarget, setConnectTarget] = useState<{
    scope: AppAccountScope;
    slug: string;
    name: string;
    logo?: string;
  } | null>(null);

  const canManageTeam = overview.data?.can_manage ?? false;
  const apps = useMemo(() => appsQuery.data ?? [], [appsQuery.data]);
  const appBySlug = useMemo(() => {
    const map = new Map<string, AppCatalogEntry>();
    for (const entry of catalog.data?.apps ?? []) map.set(entry.slug, entry);
    return map;
  }, [catalog.data]);

  const connected = useMemo(() => {
    const set = new Set<string>();
    for (const c of overview.data?.team ?? []) {
      if (c.status === "active") set.add(`team:${c.toolkit_slug}`);
    }
    for (const c of overview.data?.personal ?? []) {
      if (c.status === "active") set.add(`personal:${c.toolkit_slug}`);
    }
    return set;
  }, [overview.data]);

  const teamAccess = usePaidFeatureAccess(wsId, "team_app_accounts", {
    hasExistingConfig: apps.some((a) => a.account_scope === "team"),
  });
  const canAddTeam = teamAccess.canAdd;

  const visibleSlugs = useMemo(() => {
    const slugs = new Set(apps.map((a) => a.toolkit_slug));
    for (const scope of SCOPES) {
      for (const c of overview.data?.[scope] ?? []) {
        if (c.status === "active") slugs.add(c.toolkit_slug);
      }
    }
    return [...slugs];
  }, [apps, overview.data]);

  if (!available) return null;

  const save = (next: AgentApp[]) => {
    update.mutate({
      apps: next.map((a) => ({
        toolkit_slug: a.toolkit_slug,
        account_scope: a.account_scope,
        level: a.level,
      })),
    });
  };

  const patch = (slug: string, change: Partial<AgentApp>) => {
    save(apps.map((a) => (a.toolkit_slug === slug ? { ...a, ...change } : a)));
  };

  return (
    <View className={standalone ? "px-4 py-4 gap-3.5" : "pt-5 px-4 gap-3"}>
      {!standalone ? (
        <View className="flex-row items-center justify-between">
          <Text className="text-caption uppercase tracking-wider text-muted-foreground font-medium">
            {t("apps.agentTab.sectionTitle")}
          </Text>
          {wsSlug ? (
            <Pressable
              onPress={() =>
                router.push(`/${wsSlug}/more/agents/${agent.id}/apps` as never)
              }
              hitSlop={8}
              className="flex-row items-center gap-0.5 active:opacity-70"
            >
              <Text className="text-caption font-medium text-primary">
                {t("apps.agentTab.manageFull")}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={13}
                color={theme.primary}
              />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Scope help */}
      <View className="gap-1.5 rounded-xl bg-muted/50 px-3 py-2.5">
        <Text className="text-caption text-muted-foreground leading-4">
          <Text className="font-medium text-foreground">
            {appScopeLabel("team", t)}
          </Text>
          {" · "}
          {t("apps.agentTab.teamHelp")}
        </Text>
        <Text className="text-caption text-muted-foreground leading-4">
          <Text className="font-medium text-foreground">
            {appScopeLabel("personal", t)}
          </Text>
          {" · "}
          {t("apps.agentTab.personalHelp")}
        </Text>
      </View>

      {overview.data && overview.data.catalog_mode !== "all" ? (
        <SavedAppRestrictionBanner
          kind="catalog"
          onRestore={
            canManageTeam
              ? () => restore.mutateAsync({ catalog: true })
              : undefined
          }
        />
      ) : null}

      {canManageTeam &&
      (teamAccess.state === "read_only" || teamAccess.state === "unavailable") &&
      (overview.data?.team ?? []).some((c) => c.status === "active") ? (
        <View className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 gap-1.5">
          <Text className="text-caption leading-5 text-foreground">
            {t("apps.agentTab.teamFeatureLockedNotice")}
          </Text>
          {wsSlug ? (
            <Pressable
              onPress={() =>
                router.push(`/${wsSlug}/more/settings/billing` as never)
              }
            >
              <Text className="text-caption font-semibold text-primary">
                {t("apps.upgrade")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {appsQuery.isLoading || overview.isLoading ? (
        <View className="py-4 items-center">
          <ActivityIndicator size="small" color={theme.mutedForeground} />
        </View>
      ) : appsQuery.isError || overview.isError ? (
        <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 gap-2">
          <Text className="text-caption text-destructive">
            {t("apps.agentTab.loadFailed")}
          </Text>
          <View className="flex-row">
            <Button
              size="sm"
              variant="outline"
              onPress={() => {
                void appsQuery.refetch();
                void overview.refetch();
              }}
            >
              <Text>{t("apps.hub.retry")}</Text>
            </Button>
          </View>
        </View>
      ) : visibleSlugs.length === 0 ? (
        <View className="rounded-xl border border-dashed border-border px-4 py-5 items-center gap-2">
          <Ionicons
            name="apps-outline"
            size={20}
            color={theme.mutedForeground}
          />
          <Text className="text-caption text-center text-muted-foreground">
            {t("apps.agentTab.empty")}
          </Text>
        </View>
      ) : (
        <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
          {visibleSlugs.map((slug, idx) => {
            const app = apps.find((item) => item.toolkit_slug === slug);
            const entry = appBySlug.get(slug);
            const name = entry?.name || slug;
            const isCLI = isLarkCliApp(slug, entry?.provider);
            const hasTeam = !isCLI && connected.has(`team:${slug}`);
            const hasPersonal = connected.has(`personal:${slug}`);
            const availableScopes = SCOPES.filter(
              (s) => (s !== "team" || !isCLI) && connected.has(`${s}:${slug}`),
            );
            const canUseTeam =
              !isCLI &&
              canManageTeam &&
              (canAddTeam || app?.account_scope === "team");
            const defaultScope = scopeForNewApp(
              overview.data,
              slug,
              entry?.recommended_scope,
              canAddTeam && !isCLI,
            );
            const scope = app?.account_scope ?? defaultScope;
            const accountStatus = appAccountStatus(overview.data, scope, slug);
            const isConnected = accountStatus === "connected";
            const lockedTeam = scope === "team" && !canManageTeam;
            const canEnable =
              catalog.isSuccess && Boolean(entry) && entry?.allowed !== false;
            const canRaiseLevel = scope !== "team" || canAddTeam;
            const canConnect =
              Boolean(app) &&
              !isConnected &&
              (scope === "personal" ||
                (canManageTeam &&
                  (canAddTeam || accountStatus === "needs_reconnecting")));
            const viewerAsk =
              scope === "team"
                ? viewerTeamAsk(overview.data, slug, viewerId)
                : null;
            const showAskAdmin =
              Boolean(app) &&
              !isConnected &&
              scope === "team" &&
              !canManageTeam &&
              viewerAsk !== "waiting";
            const normalizedLevel: AppAccessLevel =
              app?.level === "read" ? "read" : "write";

            return (
              <View
                key={slug}
                className={cn(
                  "px-3.5 py-3 gap-2.5",
                  idx > 0 && "border-t border-border/60",
                )}
              >
                <View className="flex-row items-center gap-3">
                  <AppLogo
                    slug={slug}
                    name={name}
                    logo={entry?.logo}
                    size={34}
                    dimmed={!app}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      className={cn(
                        "text-body font-medium",
                        app ? "text-foreground" : "text-muted-foreground",
                      )}
                      numberOfLines={1}
                    >
                      {name}
                    </Text>
                    <Text
                      className={cn(
                        "text-caption",
                        app && !isConnected
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground",
                      )}
                      numberOfLines={2}
                    >
                      {app
                        ? `${appScopeLabel(scope, t)} · ${appAccountStatusLabel(accountStatus, t)}`
                        : t("apps.agentTab.availableAccounts", {
                            accounts: availableScopes
                              .map((v) =>
                                v === "personal"
                                  ? t("apps.owner.personal")
                                  : appScopeLabel(v, t),
                              )
                              .join(" / "),
                          })}
                    </Text>
                    {app?.account_scope === "team" &&
                    agent.permission_mode !== "private" ? (
                      <Text className="text-micro text-amber-600 dark:text-amber-400">
                        {t("apps.agentTab.teamSharedWarning")}
                      </Text>
                    ) : null}
                  </View>

                  <Switch
                    checked={Boolean(app)}
                    disabled={
                      update.isPending || (app ? lockedTeam : !canEnable)
                    }
                    onCheckedChange={(checked) => {
                      if (checked && canEnable) {
                        save([
                          ...apps,
                          {
                            agent_id: agent.id,
                            toolkit_slug: slug,
                            account_scope: defaultScope,
                            level: "write",
                          },
                        ]);
                      } else if (!checked && app && !lockedTeam) {
                        save(apps.filter((item) => item.toolkit_slug !== slug));
                      }
                    }}
                  />
                </View>

                {/* Controls row when enabled on this agent */}
                {app ? (
                  <View className="flex-row flex-wrap items-center gap-2 pl-11">
                    {/* Scope toggle (Team / Personal) */}
                    {hasTeam && hasPersonal ? (
                      <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
                        {SCOPES.map((val) => {
                          const selected = scope === val;
                          const disabledScope =
                            update.isPending ||
                            lockedTeam ||
                            entry?.allowed === false ||
                            (val === "team" && !canUseTeam);
                          return (
                            <Pressable
                              key={val}
                              disabled={disabledScope}
                              onPress={() => {
                                if (!selected && !disabledScope) {
                                  patch(slug, { account_scope: val });
                                }
                              }}
                              className={cn(
                                "rounded-md px-2.5 py-1",
                                selected ? "bg-background" : "bg-transparent",
                                disabledScope && "opacity-50",
                              )}
                            >
                              <Text
                                className={cn(
                                  "text-micro font-medium",
                                  selected
                                    ? "text-foreground"
                                    : "text-muted-foreground",
                                )}
                              >
                                {appScopeLabel(val, t)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}

                    {/* Access level toggle (Read / Write) */}
                    <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
                      {LEVELS.map(({ value, labelKey }) => {
                        const selected = normalizedLevel === value;
                        const disabledLevel =
                          update.isPending ||
                          lockedTeam ||
                          (value === "write" && !canRaiseLevel);
                        return (
                          <Pressable
                            key={value}
                            disabled={disabledLevel}
                            onPress={() => {
                              if (!selected && !disabledLevel) {
                                patch(slug, { level: value });
                              }
                            }}
                            className={cn(
                              "rounded-md px-2.5 py-1",
                              selected ? "bg-background" : "bg-transparent",
                              disabledLevel && "opacity-50",
                            )}
                          >
                            <Text
                              className={cn(
                                "text-micro font-medium",
                                selected
                                  ? "text-foreground"
                                  : "text-muted-foreground",
                              )}
                            >
                              {t(labelKey)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {/* Connect / Reconnect or Ask Admin / Withdraw */}
                    {canConnect ? (
                      <Button
                        size="sm"
                        variant={
                          scope === "personal" &&
                          accountStatus === "not_connected"
                            ? "default"
                            : "outline"
                        }
                        onPress={() =>
                          setConnectTarget({
                            scope,
                            slug,
                            name,
                            logo: entry?.logo,
                          })
                        }
                      >
                        <Text>
                          {accountStatus === "needs_reconnecting"
                            ? t("apps.hub.reconnect")
                            : scope === "team"
                              ? t("apps.request.connectTeam")
                              : t("apps.agentTab.connectYours")}
                        </Text>
                      </Button>
                    ) : showAskAdmin ? (
                      viewerAsk === "asked" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={dismissTeam.isPending}
                          onPress={() => void dismissTeam.mutateAsync(slug)}
                        >
                          <Text>{t("apps.accountRow.withdraw")}</Text>
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={requestTeam.isPending}
                          onPress={() =>
                            void requestTeam.mutateAsync({
                              slug,
                              agentId: agent.id,
                            })
                          }
                        >
                          <Text>{t("apps.hub.askAdmin")}</Text>
                        </Button>
                      )
                    ) : null}
                  </View>
                ) : null}

                {app?.level === "read" ? (
                  <SavedAppRestrictionBanner
                    kind="agent"
                    restoreHint={
                      !lockedTeam && !canRaiseLevel
                        ? t("apps.paidFeatureLockedError")
                        : undefined
                    }
                    onRestore={
                      lockedTeam || !canRaiseLevel
                        ? undefined
                        : () =>
                            update.mutateAsync({
                              apps: apps.map((a) => ({
                                toolkit_slug: a.toolkit_slug,
                                account_scope: a.account_scope,
                                level: a.toolkit_slug === slug ? "write" : a.level,
                              })),
                            })
                    }
                  />
                ) : null}

                {app &&
                (overview.data?.[scope]?.some(
                  (c) => c.toolkit_slug === slug && c.actions_blocked === true,
                ) ?? false) ? (
                  <Text className="pl-11 text-micro text-amber-600 dark:text-amber-400">
                    {t("apps.savedAccess.accountLink")}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {/* Footer link to Apps hub */}
      {wsSlug ? (
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-caption text-muted-foreground">
            {t("apps.agentTab.connectHint")}
          </Text>
          <Pressable
            onPress={() =>
              router.push(`/${wsSlug}/more/apps?tab=accounts` as never)
            }
            className="flex-row items-center gap-1 active:opacity-70"
          >
            <Text className="text-caption font-medium text-primary">
              {t("apps.agentTab.manageLink")}
            </Text>
            <Ionicons name="open-outline" size={13} color={theme.primary} />
          </Pressable>
        </View>
      ) : null}

      {connectTarget ? (
        <ConnectAppSheet
          visible
          onClose={() => setConnectTarget(null)}
          scope={connectTarget.scope}
          slug={connectTarget.slug}
          name={connectTarget.name}
          logo={connectTarget.logo}
        />
      ) : null}
    </View>
  );
}
