/**
 * Connected Apps center (`/[workspace]/more/apps`).
 *
 * Mirrors Web `packages/views/apps/components/apps-page.tsx`:
 *   - Gated by `useComposioAvailable()`
 *   - 4 tabs: In use (`in_use`), Needs attention (`attention`), Accounts
 *     (`accounts`), All directory (`all`, with category filter, keyword search,
 *     and incremental pagination for 1000+ apps)
 *   - Popular curated apps strip on the `in_use` tab
 *   - Primary card actions (Connect / Reconnect / Ask admin / Withdraw / Open)
 *   - Legacy catalog restriction one-click restore banner
 */
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  AppAccountScope,
  AppConnection,
} from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Text } from "@/components/ui/text";
import { EmptyState } from "@/components/ui/empty-state";
import { AppLogo } from "@/components/apps/app-logo";
import { ConnectAppSheet } from "@/components/apps/connect-app-sheet";
import { DisconnectAppSheet } from "@/components/apps/disconnect-app-sheet";
import { SavedAppRestrictionBanner } from "@/components/apps/saved-app-restriction-banner";
import {
  appAccountStatusLabel,
  appCategoryGroupLabel,
  appEntryCategoryLabel,
} from "@/components/apps/app-labels";
import {
  appCatalogOptions,
  appsOverviewOptions,
  myPendingAppRequestsOptions,
  useComposioAvailable,
  useTeamAppAccess,
  useViewerAppsOverview,
} from "@/data/queries/connected-apps";
import {
  useDismissTeamAppRequests,
  useRequestTeamApp,
  useRestoreAppAccess,
} from "@/data/mutations/connected-apps";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import {
  accountAction,
  accountFor,
  appAccountStatus,
  buildAppDirectory,
  groupAppsByCategory,
  matchesAppSearch,
  teamRequestFor,
  viewerTeamAsk,
  type AppAccountStatus,
  type DirectoryApp,
} from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

type DirectoryTab = "in_use" | "attention" | "accounts" | "all";
const TABS: readonly DirectoryTab[] = [
  "in_use",
  "attention",
  "accounts",
  "all",
];
const PAGE_SIZE = 60;
const CURATED_KEY = "curated";

function parseTab(value: string | undefined): DirectoryTab {
  return (TABS as readonly string[]).includes(value ?? "")
    ? (value as DirectoryTab)
    : "in_use";
}

const ACCOUNT_STATUS_ORDER: Record<AppAccountStatus, number> = {
  needs_reconnecting: 0,
  requested: 1,
  not_connected: 2,
  connected: 3,
};

type ConnectTarget = {
  slug: string;
  name: string;
  logo?: string;
  scope: AppAccountScope;
};

type DisconnectTarget = {
  slug: string;
  name: string;
  logo?: string;
  scope: AppAccountScope;
  connection: AppConnection;
};

export default function ConnectedAppsScreen() {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const available = useComposioAvailable();

  if (!available) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("screen.apps") }} />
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

  return <ConnectedAppsDirectory theme={theme} />;
}

function ConnectedAppsDirectory({
  theme,
}: {
  theme: ReturnType<typeof useThemePalette>;
}) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ tab?: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const viewerId = useAuthStore((s) => s.user?.id ?? null);
  const { resolveActorName } = useActorLookup();

  const [tab, setTab] = useState<DirectoryTab>(() => parseTab(params.tab));
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const [connecting, setConnecting] = useState<ConnectTarget | null>(null);
  const [disconnecting, setDisconnecting] = useState<DisconnectTarget | null>(
    null,
  );
  const [askingSlug, setAskingSlug] = useState<string | null>(null);

  const overview = useQuery(appsOverviewOptions(wsId));
  const catalog = useQuery(appCatalogOptions(wsId));
  const pendingRequests = useQuery(myPendingAppRequestsOptions(wsId));
  const viewerOverview = useViewerAppsOverview(wsId, overview.data);
  const teamAccess = useTeamAppAccess(wsId, overview.data);

  const restore = useRestoreAppAccess();
  const requestTeam = useRequestTeamApp();
  const dismissTeam = useDismissTeamAppRequests();

  const catalogApps = useMemo(() => catalog.data?.apps ?? [], [catalog.data]);
  const catalogReady = Boolean(catalog.data);

  const directory = useMemo(() => {
    if (!viewerOverview) return null;
    return buildAppDirectory({
      overview: viewerOverview,
      catalog: catalogApps,
      viewerId,
    });
  }, [viewerOverview, catalogApps, viewerId]);

  const categories = useMemo(
    () => groupAppsByCategory(catalogReady ? (directory?.all ?? []) : []),
    [catalogReady, directory],
  );

  const needle = query.trim().toLowerCase();

  const matches = useCallback(
    (app: DirectoryApp) => {
      if (!needle) return true;
      if (matchesAppSearch(app, needle)) return true;
      const cat = appEntryCategoryLabel(app.entry, t);
      return Boolean(cat && cat.toLowerCase().includes(needle));
    },
    [needle, t],
  );

  const inUse = useMemo(
    () => directory?.inUse.filter(matches) ?? [],
    [directory, matches],
  );
  const attention = useMemo(
    () => directory?.attention.filter(matches) ?? [],
    [directory, matches],
  );
  const allFiltered = useMemo(() => {
    if (!directory || !catalogReady) return [];
    return directory.all.filter((app) => {
      if (!matches(app)) return false;
      if (!category) return true;
      if (category === CURATED_KEY) return Boolean(app.entry?.curated);
      return categories.categoryOf.get(app.slug) === category;
    });
  }, [directory, catalogReady, matches, category, categories.categoryOf]);

  // Accounts tab rows
  const accountRows = useMemo(() => {
    const empty = {
      team: [] as { slug: string; name: string; logo?: string }[],
      personal: [] as { slug: string; name: string; logo?: string }[],
    };
    if (!viewerOverview) return empty;
    const bySlug = new Map(catalogApps.map((a) => [a.slug, a]));
    const waitingPersonal = (pendingRequests.data ?? []).filter(
      (r) =>
        r.kind === "connect" &&
        r.status === "pending" &&
        r.account_scope === "personal",
    );
    const buildScope = (scope: AppAccountScope) => {
      const slugs = new Set<string>();
      for (const c of viewerOverview[scope]) {
        if (c.status !== "revoked") slugs.add(c.toolkit_slug);
      }
      for (const a of viewerOverview.agent_apps) {
        if (a.account_scope === scope) slugs.add(a.toolkit_slug);
      }
      if (scope === "team") {
        for (const r of viewerOverview.team_requests ?? []) {
          slugs.add(r.toolkit_slug);
        }
      } else {
        for (const r of waitingPersonal) slugs.add(r.toolkit_slug);
      }
      return [...slugs]
        .map((slug) => {
          const entry = bySlug.get(slug);
          const name = entry?.name || slug;
          return {
            slug,
            name,
            logo: entry?.logo,
            status: appAccountStatus(viewerOverview, scope, slug),
          };
        })
        .filter(
          (row) =>
            !needle ||
            row.name.toLowerCase().includes(needle) ||
            row.slug.toLowerCase().includes(needle),
        )
        .sort(
          (a, b) =>
            ACCOUNT_STATUS_ORDER[a.status] - ACCOUNT_STATUS_ORDER[b.status] ||
            a.name.localeCompare(b.name),
        );
    };
    return { team: buildScope("team"), personal: buildScope("personal") };
  }, [viewerOverview, catalogApps, pendingRequests.data, needle]);

  const openDetail = useCallback(
    (slug: string) => {
      if (!wsSlug) return;
      router.push(`/${wsSlug}/more/apps/${encodeURIComponent(slug)}` as never);
    },
    [wsSlug],
  );

  const handleAsk = useCallback(
    (app: DirectoryApp) => {
      setAskingSlug(app.slug);
      requestTeam
        .mutateAsync({ slug: app.slug })
        .catch((e) => {
          Alert.alert(
            t("common.error"),
            e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
          );
        })
        .finally(() => setAskingSlug(null));
    },
    [requestTeam, t],
  );

  const handleWithdraw = useCallback(
    (slug: string) => {
      setAskingSlug(slug);
      dismissTeam
        .mutateAsync(slug)
        .catch((e) => {
          Alert.alert(
            t("common.error"),
            e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
          );
        })
        .finally(() => setAskingSlug(null));
    },
    [dismissTeam, t],
  );

  const handleTabChange = (next: DirectoryTab) => {
    setTab(next);
    setPageLimit(PAGE_SIZE);
    if (next !== "all") setCategory(null);
  };

  const handleRefresh = useCallback(() => {
    void overview.refetch();
    void catalog.refetch();
    void pendingRequests.refetch();
  }, [overview, catalog, pendingRequests]);

  const listData =
    tab === "in_use" ? inUse : tab === "attention" ? attention : allFiltered;
  const pagedData = useMemo(
    () => (tab === "all" ? listData.slice(0, pageLimit) : listData),
    [tab, listData, pageLimit],
  );

  const onEndReached = useCallback(() => {
    if (tab === "all" && pageLimit < listData.length) {
      setPageLimit((prev) => prev + PAGE_SIZE);
    }
  }, [tab, pageLimit, listData.length]);

  const renderAppRow = useCallback(
    ({ item }: { item: DirectoryApp }) => {
      const catLabel = appEntryCategoryLabel(item.entry, t);
      const isAsking = askingSlug === item.slug;
      const scopeLine =
        item.scopes.length === 2
          ? t("apps.hub.scopeBoth")
          : item.scopes[0] === "team"
            ? t("apps.hub.scopeTeam")
            : item.scopes[0] === "personal"
              ? t("apps.hub.scopePersonal")
              : null;

      return (
        <Pressable
          onPress={() => openDetail(item.slug)}
          className="mx-4 mb-2.5 flex-row items-center gap-3 rounded-2xl border border-border/70 bg-card px-3.5 py-3 active:bg-secondary"
        >
          <AppLogo
            slug={item.slug}
            name={item.name}
            logo={item.entry?.logo}
            size={38}
          />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text
              className="text-body font-semibold text-foreground"
              numberOfLines={1}
            >
              {item.name}
            </Text>
            {item.status ? (
              <View className="flex-row flex-wrap items-center gap-1.5">
                <StatusDot status={item.status} />
                <Text
                  className={cn(
                    "text-caption font-medium",
                    item.status === "connected"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : item.status === "needs_reconnecting"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground",
                  )}
                >
                  {appAccountStatusLabel(item.status, t)}
                </Text>
                {scopeLine ? (
                  <Text
                    className="text-caption text-muted-foreground"
                    numberOfLines={1}
                  >
                    · {scopeLine}
                  </Text>
                ) : null}
              </View>
            ) : catLabel ? (
              <Text
                className="text-caption text-muted-foreground"
                numberOfLines={1}
              >
                {catLabel}
              </Text>
            ) : null}
          </View>

          {item.action?.kind === "connect" ? (
            item.action.scope === "team" && teamAccess.needsUpgrade(item.slug) ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  if (wsSlug) {
                    router.push(`/${wsSlug}/more/settings/billing` as never);
                  }
                }}
                className="rounded-lg border border-border bg-muted px-2.5 py-1.5"
              >
                <Text className="text-caption font-medium text-primary">
                  {t("apps.upgrade")}
                </Text>
              </Pressable>
            ) : (
              <Button
                size="sm"
                variant={item.action.reconnect ? "default" : "outline"}
                onPress={(e) => {
                  e.stopPropagation();
                  setConnecting({
                    slug: item.slug,
                    name: item.name,
                    logo: item.entry?.logo,
                    scope: item.action!.kind === "connect" ? item.action!.scope : "personal",
                  });
                }}
              >
                <Text>
                  {item.action.reconnect
                    ? t("apps.hub.reconnect")
                    : t("apps.hub.connect")}
                </Text>
              </Button>
            )
          ) : item.action?.kind === "ask_admin" ? (
            <Button
              size="sm"
              variant="outline"
              disabled={askingSlug !== null}
              onPress={(e) => {
                e.stopPropagation();
                handleAsk(item);
              }}
            >
              {isAsking ? <ActivityIndicator size="small" /> : null}
              <Text>{t("apps.hub.askAdmin")}</Text>
            </Button>
          ) : item.action?.kind === "withdraw" ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={askingSlug !== null}
              onPress={(e) => {
                e.stopPropagation();
                handleWithdraw(item.slug);
              }}
            >
              {isAsking ? <ActivityIndicator size="small" /> : null}
              <Text>{t("apps.accountRow.withdraw")}</Text>
            </Button>
          ) : (
            <Ionicons
              name="chevron-forward"
              size={16}
              color={theme.mutedForeground}
            />
          )}
        </Pressable>
      );
    },
    [
      askingSlug,
      handleAsk,
      handleWithdraw,
      openDetail,
      t,
      teamAccess,
      theme.mutedForeground,
      wsSlug,
    ],
  );

  const tabCounts: Record<DirectoryTab, number | null> = {
    in_use: directory ? inUse.length : null,
    attention: directory ? attention.length : null,
    accounts: directory
      ? accountRows.team.length + accountRows.personal.length
      : null,
    all: catalogReady ? (directory?.all.filter(matches).length ?? 0) : null,
  };

  if (overview.isError) {
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("screen.apps") }} />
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

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("screen.apps") }} />

      {/* Search + Tab strip */}
      <View className="border-b border-border/70 bg-background px-4 pt-3 pb-2.5 gap-2.5">
        <SearchField
          value={query}
          onChange={(next) => {
            setQuery(next);
            setPageLimit(PAGE_SIZE);
          }}
          placeholder={t("apps.hub.search")}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {TABS.map((key) => {
            const active = tab === key;
            const count = tabCounts[key];
            const label =
              key === "in_use"
                ? t("apps.hub.tabs.inUse")
                : key === "attention"
                  ? t("apps.hub.tabs.attention")
                  : key === "accounts"
                    ? t("apps.hub.tabs.accounts")
                    : t("apps.hub.tabs.all");
            return (
              <Pressable
                key={key}
                onPress={() => handleTabChange(key)}
                className={cn(
                  "flex-row items-center gap-1.5 rounded-full border px-3 py-1.5",
                  active
                    ? "border-primary bg-primary"
                    : "border-border bg-card",
                )}
              >
                <Text
                  className={cn(
                    "text-caption font-medium",
                    active ? "text-primary-foreground" : "text-foreground",
                  )}
                >
                  {label}
                </Text>
                {count !== null ? (
                  <Text
                    className={cn(
                      "text-micro tabular-nums",
                      active
                        ? "text-primary-foreground/80"
                        : key === "attention" && count > 0
                          ? "text-amber-600 dark:text-amber-400 font-semibold"
                          : "text-muted-foreground",
                    )}
                  >
                    {count}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Category chips on All tab */}
        {tab === "all" && catalogReady ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            <CategoryChip
              label={t("apps.hub.tabs.all")}
              active={category === null}
              onPress={() => {
                setCategory(null);
                setPageLimit(PAGE_SIZE);
              }}
            />
            <CategoryChip
              label={t("apps.hub.categoryCurated")}
              active={category === CURATED_KEY}
              onPress={() => {
                setCategory(CURATED_KEY);
                setPageLimit(PAGE_SIZE);
              }}
            />
            {categories.groups.map((group) => (
              <CategoryChip
                key={group.key}
                label={appCategoryGroupLabel(group, t)}
                active={category === group.key}
                onPress={() => {
                  setCategory(group.key);
                  setPageLimit(PAGE_SIZE);
                }}
              />
            ))}
          </ScrollView>
        ) : null}
      </View>

      {/* Body */}
      {!viewerOverview || !directory ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.mutedForeground} />
        </View>
      ) : tab === "accounts" ? (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={overview.isRefetching}
              onRefresh={handleRefresh}
              tintColor={theme.mutedForeground}
            />
          }
        >
          {viewerOverview.catalog_mode !== "all" ? (
            <SavedAppRestrictionBanner
              kind="catalog"
              onRestore={
                viewerOverview.can_manage
                  ? () => restore.mutateAsync({ catalog: true })
                  : undefined
              }
            />
          ) : null}

          {(["team", "personal"] as const).map((scope) => {
            const rows = accountRows[scope];
            return (
              <View key={scope} className="gap-2">
                <Text className="text-body font-semibold text-foreground">
                  {scope === "team"
                    ? t("apps.accounts.teamTitle")
                    : t("apps.accounts.yoursTitle")}
                </Text>
                <Text className="text-caption text-muted-foreground">
                  {scope === "personal"
                    ? t("apps.accounts.yoursDesc")
                    : viewerOverview.can_manage
                      ? t("apps.accounts.teamDescAdmin")
                      : t("apps.accounts.teamDescMember")}
                </Text>
                {rows.length === 0 ? (
                  <View className="rounded-xl border border-dashed border-border px-4 py-5 items-center">
                    <Text className="text-caption text-muted-foreground text-center">
                      {scope === "team"
                        ? t("apps.accounts.teamEmpty")
                        : t("apps.accounts.empty")}
                    </Text>
                  </View>
                ) : (
                  <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
                    {rows.map((row, idx) => {
                      const status = appAccountStatus(
                        viewerOverview,
                        scope,
                        row.slug,
                      );
                      const account = accountFor(viewerOverview, scope, row.slug);
                      const ask =
                        scope === "team"
                          ? viewerTeamAsk(viewerOverview, row.slug, viewerId)
                          : null;
                      const action = accountAction({
                        scope,
                        status,
                        canManage: viewerOverview.can_manage,
                        needsUpgrade:
                          scope === "team" && teamAccess.needsUpgrade(row.slug),
                        viewerAsk: ask,
                      });
                      const agentNames = [
                        ...new Set(
                          viewerOverview.agent_apps
                            .filter(
                              (a) =>
                                a.toolkit_slug === row.slug &&
                                a.account_scope === scope,
                            )
                            .map((a) =>
                              actorNameText(
                                resolveActorName("agent", a.agent_id),
                              ),
                            ),
                        ),
                      ];
                      const req =
                        scope === "team"
                          ? teamRequestFor(viewerOverview, row.slug)
                          : undefined;

                      return (
                        <Pressable
                          key={`${scope}:${row.slug}`}
                          onPress={() => openDetail(row.slug)}
                          className={cn(
                            "px-3.5 py-3 gap-2 active:bg-secondary",
                            idx > 0 && "border-t border-border/60",
                          )}
                        >
                          <View className="flex-row items-center gap-3">
                            <AppLogo
                              slug={row.slug}
                              name={row.name}
                              logo={row.logo}
                              size={34}
                            />
                            <View className="min-w-0 flex-1 gap-0.5">
                              <Text
                                className="text-body font-medium text-foreground"
                                numberOfLines={1}
                              >
                                {row.name}
                              </Text>
                              <View className="flex-row flex-wrap items-center gap-1.5">
                                <StatusDot status={status} />
                                <Text className="text-caption text-muted-foreground">
                                  {appAccountStatusLabel(status, t)}
                                  {agentNames.length > 0
                                    ? ` · ${t("apps.accounts.usedBy", { agents: agentNames.join(", ") })}`
                                    : req
                                      ? ` · ${t("apps.hub.membersAsked", { count: req.requested_by.length })}`
                                      : ""}
                                </Text>
                              </View>
                            </View>
                            <View className="flex-row items-center gap-1.5">
                              {action === "connect" || action === "reconnect" ? (
                                <Button
                                  size="sm"
                                  variant={
                                    action === "reconnect"
                                      ? "default"
                                      : "outline"
                                  }
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    setConnecting({
                                      slug: row.slug,
                                      name: row.name,
                                      logo: row.logo,
                                      scope,
                                    });
                                  }}
                                >
                                  <Text>
                                    {action === "reconnect"
                                      ? t("apps.hub.reconnect")
                                      : t("apps.hub.connect")}
                                  </Text>
                                </Button>
                              ) : action === "ask_admin" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    setAskingSlug(row.slug);
                                    void requestTeam
                                      .mutateAsync({ slug: row.slug })
                                      .finally(() => setAskingSlug(null));
                                  }}
                                >
                                  <Text>{t("apps.hub.askAdmin")}</Text>
                                </Button>
                              ) : action === "withdraw" ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    handleWithdraw(row.slug);
                                  }}
                                >
                                  <Text>{t("apps.accountRow.withdraw")}</Text>
                                </Button>
                              ) : account &&
                                (scope === "personal" ||
                                  viewerOverview.can_manage) ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    setDisconnecting({
                                      slug: row.slug,
                                      name: row.name,
                                      logo: row.logo,
                                      scope,
                                      connection: account,
                                    });
                                  }}
                                >
                                  <Text className="text-destructive">
                                    {t("apps.disconnect.action")}
                                  </Text>
                                </Button>
                              ) : null}
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      ) : tab === "all" && catalog.isError && !catalogReady ? (
        <View className="flex-1 items-center justify-center px-6 gap-3">
          <Text className="text-body text-destructive text-center">
            {t("apps.hub.catalogFailed")}
          </Text>
          <Button variant="outline" onPress={() => void catalog.refetch()}>
            <Text>{t("apps.hub.retry")}</Text>
          </Button>
        </View>
      ) : tab === "all" && !catalogReady ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.mutedForeground} />
        </View>
      ) : (
        <FlashList
          data={pagedData}
          keyExtractor={(item) => item.slug}
          renderItem={renderAppRow}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingTop: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={overview.isRefetching || catalog.isRefetching}
              onRefresh={handleRefresh}
              tintColor={theme.mutedForeground}
            />
          }
          ListHeaderComponent={
            viewerOverview.catalog_mode !== "all" ? (
              <View className="px-4 pb-3">
                <SavedAppRestrictionBanner
                  kind="catalog"
                  onRestore={
                    viewerOverview.can_manage
                      ? () => restore.mutateAsync({ catalog: true })
                      : undefined
                  }
                />
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View className="px-6 py-10 items-center">
              <EmptyState
                icon="apps-outline"
                title={
                  needle
                    ? t("apps.hub.noMatches")
                    : tab === "attention"
                      ? t("apps.hub.emptyAttention")
                      : tab === "in_use"
                        ? t("apps.hub.emptyInUse")
                        : t("apps.hub.noMatches")
                }
              />
            </View>
          }
          ListFooterComponent={
            tab === "in_use" &&
            !needle &&
            directory.popular.length > 0 ? (
              <View className="mt-4 px-4 gap-2.5">
                <Text className="text-body font-semibold text-foreground">
                  {t("apps.hub.popularTitle")}
                </Text>
                <View className="gap-2">
                  {directory.popular.map((app) => (
                    <Pressable
                      key={app.slug}
                      onPress={() => openDetail(app.slug)}
                      className="flex-row items-center gap-3 rounded-2xl border border-border/70 bg-card px-3.5 py-3 active:bg-secondary"
                    >
                      <AppLogo
                        slug={app.slug}
                        name={app.name}
                        logo={app.entry?.logo}
                        size={36}
                      />
                      <View className="min-w-0 flex-1">
                        <Text
                          className="text-body font-medium text-foreground"
                          numberOfLines={1}
                        >
                          {app.name}
                        </Text>
                        {appEntryCategoryLabel(app.entry, t) ? (
                          <Text
                            className="text-caption text-muted-foreground"
                            numberOfLines={1}
                          >
                            {appEntryCategoryLabel(app.entry, t)}
                          </Text>
                        ) : null}
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={theme.mutedForeground}
                      />
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : tab === "all" && pageLimit < listData.length ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color={theme.mutedForeground} />
              </View>
            ) : null
          }
        />
      )}

      {connecting ? (
        <ConnectAppSheet
          visible
          onClose={() => setConnecting(null)}
          scope={connecting.scope}
          slug={connecting.slug}
          name={connecting.name}
          logo={connecting.logo}
        />
      ) : null}

      {disconnecting ? (
        <DisconnectAppSheet
          visible
          scope={disconnecting.scope}
          connectionId={disconnecting.connection.id}
          slug={disconnecting.slug}
          name={disconnecting.name}
          logo={disconnecting.logo}
          onClose={() => setDisconnecting(null)}
        />
      ) : null}
    </View>
  );
}

function CategoryChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={cn(
        "rounded-full border px-2.5 py-1",
        active
          ? "border-brand bg-brand/15"
          : "border-border/80 bg-background",
      )}
    >
      <Text
        className={cn(
          "text-micro font-medium",
          active ? "text-brand" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function StatusDot({ status }: { status: AppAccountStatus }) {
  const color =
    status === "connected"
      ? "bg-emerald-500"
      : status === "needs_reconnecting"
        ? "bg-amber-500"
        : status === "requested"
          ? "bg-brand"
          : "bg-muted-foreground/50";
  return <View className={cn("h-2 w-2 rounded-full", color)} />;
}
