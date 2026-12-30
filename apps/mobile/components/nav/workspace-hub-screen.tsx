/**
 * WorkspaceHubScreen — full-screen Multica 1.0 navigation hub mounted on the
 * 5th bottom tab (`(tabs)/more.tsx`).
 *
 * Replaces the legacy 15-item ungrouped floating popover (`MoreTabDropdownAnchor`)
 * with an ergonomic, thumb-friendly full-screen directory aligned with Web's
 * Multica 1.0 sidebar (`packages/views/layout/v1-sidebar.tsx`):
 *   1. Account + Workspace switcher card (with cross-workspace unread dot)
 *   2. 2×2 Quick Grid: Docs, Autopilots, Pinned (with live count), All Issues
 *   3. Inline Pinned Quick Strip (only rendered when the user has pinned items)
 *   4. Three semantic grouped sections: Agents & Team, Views & Config, Runtimes & App
 */
import { memo, useCallback, useEffect, useMemo } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import type { PinnedItem, User, Workspace } from "@multica/core/types";
import { IssueUnreadDot } from "@/components/issue/issue-unread-dot";
import { Text } from "@/components/ui/text";
import { WorkspaceAvatar } from "@/components/workspace/workspace-avatar";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { inboxUnreadSummaryOptions } from "@/data/queries/inbox";
import { pinListOptions } from "@/data/queries/pins";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { issueDetailOptions } from "@/data/queries/issues";
import { projectDetailOptions } from "@/data/queries/projects";
import { issueViewDetailOptions } from "@/data/queries/issue-views";
import {
  appsOverviewOptions,
  useComposioAvailable,
  useViewerAppsOverview,
} from "@/data/queries/connected-apps";
import { countAppsAttentionBadge } from "@/lib/connected-apps";
import {
  issueViewContainerKey,
  useActiveIssueViewStore,
} from "@/data/stores/active-issue-view-store";
import { useAuthStore } from "@/data/auth-store";
import { useUpdateStore } from "@/data/update-store";
import { useActiveDownloadCount, useDownloadsStore } from "@/data/downloads-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { workspaceUnreadBadge } from "@/lib/workspace-unread-badge";
import {
  HUB_QUICK_ENTRIES,
  HUB_SECTIONS,
  type HubNavEntry,
} from "@/lib/mobile-nav-architecture";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const INLINE_PIN_LIMIT = 5;
const CONTENT_STYLE = { paddingBottom: 32 } as const;

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

export function WorkspaceHubBody() {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const slug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? null;

  const currentWorkspace = useCurrentWorkspace(slug);

  // Cross-workspace unread dot (shared derivation with switch-workspace sheet).
  const { data: unreadSummary = [] } = useQuery({
    ...inboxUnreadSummaryOptions(),
    enabled: !!wsId && isFocused,
  });
  const otherWorkspaceUnread = workspaceUnreadBadge(unreadSummary, wsId)
    .showAggregateDot;

  const { data: pins = [] } = useQuery({
    ...pinListOptions(wsId, userId),
    enabled: !!wsId && !!userId && isFocused,
  });

  const { data: runtimes = [] } = useQuery({
    ...runtimeListOptions(wsId),
    enabled: !!wsId && isFocused,
  });
  const offlineRuntimeCount = useMemo(
    () => runtimes.filter((r) => r.status === "offline").length,
    [runtimes],
  );

  const appsAvailable = useComposioAvailable();
  const appsOverview = useQuery({
    ...appsOverviewOptions(wsId),
    enabled: !!wsId && isFocused && appsAvailable,
  });
  const viewerAppsOverview = useViewerAppsOverview(wsId, appsOverview.data);
  const appsAttentionCount = useMemo(
    () =>
      appsAvailable
        ? countAppsAttentionBadge(viewerAppsOverview, userId)
        : 0,
    [appsAvailable, viewerAppsOverview, userId],
  );

  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  const activeDownloads = useActiveDownloadCount();

  useEffect(() => {
    void useDownloadsStore.getState().hydrate();
  }, []);

  const navigateTo = useCallback(
    (path: string) => {
      if (!slug) return;
      router.push(`/${slug}${path}` as never);
    },
    [slug],
  );

  const previewPins = useMemo(
    () => pins.slice(0, INLINE_PIN_LIMIT),
    [pins],
  );

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={CONTENT_STYLE}
      showsVerticalScrollIndicator={false}
    >
      <View className="px-4 pt-3 gap-5">
        {/* 1. Workspace & Account Switcher Card */}
        <View className="rounded-2xl border border-border/70 bg-surface-1 overflow-hidden">
          <WorkspaceCard
            currentWorkspaceName={currentWorkspace?.name}
            currentWorkspaceSlug={currentWorkspace?.slug}
            currentWorkspaceAvatarUrl={currentWorkspace?.avatar_url}
            showUnreadDot={otherWorkspaceUnread}
            dotTint={palette.brand}
            chevronTint={palette.mutedForeground}
            onPress={() => slug && router.push(`/${slug}/switch-workspace`)}
          />
          <View className="h-px bg-border/60 ml-14" />
          <UserCard
            user={user}
            chevronTint={palette.mutedForeground}
            onPress={() => navigateTo("/more/settings")}
          />
        </View>

        {/* 2. 2×2 Quick Grid — Web 1.0 secondary daily destinations */}
        <View className="flex-row flex-wrap gap-2.5">
          {HUB_QUICK_ENTRIES.map((entry) => (
            <QuickTile
              key={entry.id}
              entry={entry}
              pinCount={entry.badgeKind === "pins" ? pins.length : undefined}
              onPress={() => navigateTo(entry.path)}
              iconColor={palette.foreground}
            />
          ))}
        </View>

        {/* 3. Inline Pinned Quick Strip — zero height when empty */}
        {previewPins.length > 0 && wsId && slug ? (
          <View className="gap-2">
            <View className="flex-row items-center justify-between px-1">
              <Text className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">
                {t("nav.pinned")}
              </Text>
              <Pressable
                onPress={() => navigateTo("/more/pins")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("hub.pinnedViewAll")}
                className="flex-row items-center gap-0.5 active:opacity-60"
              >
                <Text className="text-caption font-medium text-primary">
                  {t("hub.pinnedViewAll")}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={13}
                  color={palette.primary}
                />
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {previewPins.map((pin) => (
                <PinnedQuickChip
                  key={pin.id}
                  pin={pin}
                  wsId={wsId}
                  wsSlug={slug}
                  iconColor={palette.mutedForeground}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* 4. Semantic Grouped Sections mirroring Web 1.0 Sidebar & Bottom Toolbar */}
        {HUB_SECTIONS.map((section) => {
          const visibleItems = section.items.filter(
            (item) => item.id !== "apps" || appsAvailable,
          );
          if (visibleItems.length === 0) return null;
          return (
          <View key={section.id} className="gap-1.5">
            <Text className="px-1 text-caption font-semibold uppercase tracking-wider text-muted-foreground">
              {t(section.titleKey)}
            </Text>
            <View className="rounded-2xl border border-border/70 bg-surface-1 overflow-hidden">
              {visibleItems.map((item, idx) => (
                <View key={item.id}>
                  {idx > 0 ? <View className="h-px bg-border/60 ml-12" /> : null}
                  <HubSectionRow
                    entry={item}
                    hasUpdate={hasUpdate}
                    activeDownloads={activeDownloads}
                    offlineRuntimeCount={offlineRuntimeCount}
                    appsAttentionCount={appsAttentionCount}
                    iconColor={palette.mutedForeground}
                    chevronColor={palette.mutedForeground}
                    onPress={() => navigateTo(item.path)}
                  />
                </View>
              ))}
            </View>
          </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const QuickTile = memo(function QuickTile({
  entry,
  pinCount,
  iconColor,
  onPress,
}: {
  entry: HubNavEntry;
  pinCount?: number;
  iconColor: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t(entry.labelKey)}
      style={{ flexBasis: "48%", flexGrow: 1 }}
      className="min-h-[76px] rounded-2xl border border-border/70 bg-surface-1 p-3.5 justify-between active:bg-secondary"
    >
      <View className="flex-row items-center justify-between">
        <View className="h-8 w-8 rounded-xl bg-brand/[0.12] items-center justify-center">
          <Ionicons name={entry.icon as IoniconName} size={18} color={iconColor} />
        </View>
        {pinCount !== undefined && pinCount > 0 ? (
          <View className="min-w-[20px] h-5 rounded-full bg-muted px-1.5 items-center justify-center">
            <Text className="text-micro font-semibold text-foreground tabular-nums">
              {pinCount > 99 ? "99+" : pinCount}
            </Text>
          </View>
        ) : null}
      </View>
      <View className="mt-2.5">
        <Text className="text-body font-semibold text-foreground" numberOfLines={1}>
          {t(entry.labelKey)}
        </Text>
        {entry.descKey ? (
          <Text className="text-caption text-muted-foreground" numberOfLines={1}>
            {t(entry.descKey)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

const HubSectionRow = memo(function HubSectionRow({
  entry,
  hasUpdate,
  activeDownloads,
  offlineRuntimeCount,
  appsAttentionCount,
  iconColor,
  chevronColor,
  onPress,
}: {
  entry: HubNavEntry;
  hasUpdate: boolean;
  activeDownloads: number;
  offlineRuntimeCount: number;
  appsAttentionCount: number;
  iconColor: string;
  chevronColor: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t(entry.labelKey)}
      className="min-h-[50px] flex-row items-center gap-3 px-3.5 py-2.5 active:bg-secondary"
    >
      <View className="w-6 items-center justify-center">
        <Ionicons name={entry.icon as IoniconName} size={19} color={iconColor} />
      </View>
      <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
        {t(entry.labelKey)}
      </Text>
      {entry.badgeKind === "update" && hasUpdate ? (
        <View
          className="size-2 rounded-full bg-destructive mr-1"
          accessibilityLabel={t("update.hasNew")}
        />
      ) : null}
      {entry.badgeKind === "downloads" && activeDownloads > 0 ? (
        <View
          className="min-w-[20px] h-5 rounded-full bg-primary items-center justify-center px-1.5 mr-1"
          accessibilityLabel={t("downloads.tab.active")}
        >
          <Text className="text-micro font-semibold text-primary-foreground tabular-nums">
            {activeDownloads}
          </Text>
        </View>
      ) : null}
      {entry.badgeKind === "runtimeOffline" && offlineRuntimeCount > 0 ? (
        <View className="rounded-full bg-amber-500/15 px-2 py-0.5 mr-1">
          <Text className="text-micro font-medium text-amber-600 dark:text-amber-400 tabular-nums">
            {t("hub.runtimeOffline", { count: offlineRuntimeCount })}
          </Text>
        </View>
      ) : null}
      {entry.badgeKind === "appsAttention" && appsAttentionCount > 0 ? (
        <View className="min-w-[20px] h-5 rounded-full bg-amber-500/20 px-1.5 items-center justify-center mr-1">
          <Text className="text-micro font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
            {appsAttentionCount > 99 ? "99+" : appsAttentionCount}
          </Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={15} color={chevronColor} />
    </Pressable>
  );
});

/**
 * Compact 1-tap chip for a pinned issue, project, or saved view inside the
 * inline Pinned Quick Strip. Uses the exact same per-item query caches as
 * `PinnedScreen` so status/title edits stay live automatically.
 */
const PinnedQuickChip = memo(function PinnedQuickChip({
  pin,
  wsId,
  wsSlug,
  iconColor,
}: {
  pin: PinnedItem;
  wsId: string;
  wsSlug: string;
  iconColor: string;
}) {
  const isIssue = pin.item_type === "issue";
  const isProject = pin.item_type === "project";
  const isView = pin.item_type === "view";

  const { data: issue } = useQuery({
    ...issueDetailOptions(wsId, pin.item_id),
    enabled: isIssue,
  });
  const { data: project } = useQuery({
    ...projectDetailOptions(wsId, pin.item_id),
    enabled: isProject,
  });
  const { data: view } = useQuery({
    ...issueViewDetailOptions(wsId, pin.item_id),
    enabled: isView,
  });

  const label = isIssue
    ? issue
      ? `${issue.identifier} ${issue.title}`
      : null
    : isProject
      ? (project?.title ?? null)
      : isView
        ? (view?.name ?? null)
        : null;

  if (!label) return null;

  const icon: IoniconName = isIssue
    ? "document-outline"
    : isProject
      ? "layers-outline"
      : "albums-outline";

  const onPress = () => {
    if (isIssue) {
      router.push(`/${wsSlug}/issue/${pin.item_id}`);
      return;
    }
    if (isProject) {
      router.push(`/${wsSlug}/project/${pin.item_id}`);
      return;
    }
    if (isView && view) {
      const scopeType: "workspace" | "my" | "project" =
        view.scope_type === "my"
          ? "my"
          : view.scope_type === "project" && view.scope_id
            ? "project"
            : "workspace";
      const containerKey = issueViewContainerKey(wsId, {
        scope_type: scopeType,
        scope_id: scopeType === "project" ? view.scope_id : null,
      });
      useActiveIssueViewStore.getState().setActive(containerKey, view.id);
      if (scopeType === "project" && view.scope_id) {
        router.push(`/${wsSlug}/project/${view.scope_id}`);
      } else if (scopeType === "my") {
        router.push(`/${wsSlug}/my-issues`);
      } else {
        router.push(`/${wsSlug}/more/issues`);
      }
    }
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="max-w-[200px] flex-row items-center gap-1.5 rounded-full border border-border/80 bg-surface-1 px-3 py-2 active:bg-secondary"
    >
      <Ionicons name={icon} size={14} color={iconColor} />
      {isIssue ? <IssueUnreadDot issueId={pin.item_id} compact /> : null}
      <Text className="text-caption font-medium text-foreground" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
});

function WorkspaceCard({
  currentWorkspaceName,
  currentWorkspaceSlug,
  currentWorkspaceAvatarUrl,
  showUnreadDot,
  dotTint,
  chevronTint,
  onPress,
}: {
  currentWorkspaceName: string | undefined;
  currentWorkspaceSlug: string | undefined;
  currentWorkspaceAvatarUrl: string | null | undefined;
  showUnreadDot: boolean;
  dotTint: string;
  chevronTint: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const displayName = currentWorkspaceName ?? t("settings.workspace");
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("settings.switchWorkspace")}
      className="min-h-[60px] flex-row items-center gap-3 px-3.5 py-2.5 active:bg-secondary"
    >
      <View className="relative">
        <WorkspaceAvatar
          name={displayName}
          avatarUrl={currentWorkspaceAvatarUrl}
          size={36}
        />
        {showUnreadDot ? (
          <View
            accessibilityLabel={t("a11y.workspaceHasUnread")}
            className={cn(
              "absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface-1",
            )}
            style={{ backgroundColor: dotTint }}
          />
        ) : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-body font-semibold text-foreground" numberOfLines={1}>
          {displayName}
        </Text>
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {currentWorkspaceSlug ? `/${currentWorkspaceSlug}` : t("settings.switchWorkspace")}
        </Text>
      </View>
      <Ionicons name="swap-horizontal-outline" size={16} color={chevronTint} />
    </Pressable>
  );
}

function UserCard({
  user,
  chevronTint,
  onPress,
}: {
  user: User | null;
  chevronTint: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const initial = (user?.name ?? user?.email ?? "U").charAt(0).toUpperCase();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t("settings.accountSettings")}
      className="min-h-[56px] flex-row items-center gap-3 px-3.5 py-2.5 active:bg-secondary"
    >
      {user?.avatar_url ? (
        <Image
          source={{ uri: user.avatar_url }}
          className="h-9 w-9 rounded-full"
        />
      ) : (
        <View className="h-9 w-9 rounded-full bg-brand/15 items-center justify-center">
          <Text className="text-body font-semibold text-brand">{initial}</Text>
        </View>
      )}
      <View className="min-w-0 flex-1">
        <Text className="text-body font-medium text-foreground" numberOfLines={1}>
          {user?.name ?? user?.email ?? t("settings.account")}
        </Text>
        {user?.email ? (
          <Text className="text-caption text-muted-foreground" numberOfLines={1}>
            {user.email}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={15} color={chevronTint} />
    </Pressable>
  );
}

function useCurrentWorkspace(slug: string | null): Workspace | undefined {
  const { data: workspaces } = useQuery(workspaceListOptions());
  return workspaces?.find((w) => w.slug === slug);
}
