/**
 * MoreTabDropdownAnchor — the popover that opens when the More tab is
 * tapped. Mounted as a sibling to the Tabs view, NOT as the tab button
 * itself: that way the real More tab button stays a standard React
 * Navigation `PlatformPressable` (icon + "More" label, full visual
 * parity with Inbox / My Issues / Chat).
 *
 * The wrapper View is absolute-positioned over the More tab's screen
 * rect (right 25%, bottom = safe-area, height = tab bar). It uses
 * `pointerEvents="box-none"` so taps pass through to the real tab
 * button underneath; we open the dropdown imperatively from the tab's
 * `listeners.tabPress` via the exposed `TriggerRef.open()`. The
 * @rn-primitives Trigger measures its own layout inside `open()`, so
 * the popover anchors to this invisible Pressable's rect — i.e.
 * directly above the More tab.
 *
 * Why ref-controlled instead of `asChild` on the tab button: a previous
 * attempt wrapped a custom tabBarButton in `<DropdownMenu.Root>` +
 * Trigger asChild. RN's BottomTabItem wraps the returned button in
 * `<View style={{flex:1}}>` and expects a single Pressable child. Our
 * Root introduced an extra wrapping `View` with no flex:1, collapsing
 * the More cell and stripping the label. The Option B pattern here
 * leaves the real tab button entirely alone.
 *
 * Visual conventions inside the popover (apps/mobile/CLAUDE.md):
 *   - All glyphs are Ionicons rendered via @expo/vector-icons (they ship
 *     their font in the APK), sharing the visual language of the tab bar.
 *   - All colours route through THEME tokens (foreground /
 *     mutedForeground / secondary), so dark mode is automatic.
 *   - Workspace is collapsed to a single `<WorkspaceCard>` row (icon +
 *     current workspace name + chevron). Tapping it dismisses the popover
 *     and pushes `/${slug}/switch-workspace`, a formSheet that lists every
 *     workspace and triggers an iOS `Alert.alert` confirm before switching.
 *     Earlier shape (every workspace inlined here) made the popover long
 *     and offered no friction against accidental taps.
 */
import { useEffect, useMemo } from "react";
import { Image, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, usePathname } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TriggerRef } from "@rn-primitives/dropdown-menu";
import type { User, Workspace } from "@multica/core/types";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Text } from "@/components/ui/text";
import { WorkspaceAvatar } from "@/components/workspace/workspace-avatar";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { inboxUnreadSummaryOptions } from "@/data/queries/inbox";
import { useAuthStore } from "@/data/auth-store";
import { useUpdateStore } from "@/data/update-store";
import { useActiveDownloadCount, useDownloadsStore } from "@/data/downloads-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import { workspaceUnreadBadge } from "@/lib/workspace-unread-badge";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

// iOS bottom tab bar default height (above safe-area). React Navigation
// doesn't expose this as a layout constant, but the value is stable
// across Expo Router 55 / RN Screens 4 — see BottomTabBar.tsx in
// @react-navigation/bottom-tabs (`styles.tab` has no explicit height;
// the container settles at 49 from the inner padding + icon size).
const TAB_BAR_HEIGHT = 49;

interface NavItem {
  labelKey: string;
  /** Ionicons glyph name, rendered via @expo/vector-icons (cross-platform). */
  icon: React.ComponentProps<typeof Ionicons>["name"];
  /** Path under /:slug/ — final href is `/${slug}${path}`. */
  path: string;
}

// Features promoted to first-class bottom tabs (Projects / Pinned / Issues
// via my-issues) are NOT duplicated here. Only the Issues browse page stays
// under "More" — it's a different surface than the "My Issues" tab (all
// workspace issues vs. the user's own, status-grouped). Autopilots is a
// dedicated push screen mirroring web's Autopilots page. Properties is an
// owner/admin-only management surface (see canManageProperties below).
const NAV_ITEMS: NavItem[] = [
  { labelKey: "nav.issues", icon: "list", path: "/more/issues" },
  // The directory of every view the user can open, across workspace / my /
  // project scopes. Web reaches it from the sidebar's views panel
  // (`All views`); the phone has no sidebar, so it lives here beside the
  // Issue surfaces it opens.
  { labelKey: "nav.allViews", icon: "layers-outline", path: "/more/all-views" },
  { labelKey: "nav.docs", icon: "document-text-outline", path: "/more/docs" },
  {
    labelKey: "nav.autopilots",
    icon: "flash",
    path: "/more/autopilots",
  },
  { labelKey: "nav.agents", icon: "hardware-chip", path: "/more/agents" },
  { labelKey: "nav.members", icon: "people", path: "/more/members" },
  { labelKey: "nav.squads", icon: "people-circle", path: "/more/squads" },
  { labelKey: "nav.labels", icon: "pricetags", path: "/more/labels" },
  {
    labelKey: "nav.properties",
    icon: "options-outline",
    path: "/more/properties",
  },
  { labelKey: "nav.skills", icon: "extension-puzzle", path: "/more/skills" },
  { labelKey: "nav.mcpServers", icon: "server", path: "/more/mcp-servers" },
  { labelKey: "nav.runtimes", icon: "server", path: "/more/runtimes" },
  { labelKey: "nav.usage", icon: "bar-chart", path: "/more/usage" },
  {
    labelKey: "nav.downloads",
    icon: "download-outline",
    path: "/more/downloads",
  },
  // App lifecycle: About page also hosts the manual update check. A red dot
  // is painted next to this row while a newer APK exists (see below).
  { labelKey: "nav.about", icon: "information-circle", path: "/more/about" },
];

export function MoreTabDropdownAnchor({
  triggerRef,
}: {
  triggerRef: React.RefObject<TriggerRef | null>;
}) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  // The anchor sits above the safe-area tab bar. Leave room for the popover
  // offset and its own padding and keep every action reachable by scrolling.
  const menuHeight = Math.max(
    0,
    Math.min(528, height - insets.top - insets.bottom - TAB_BAR_HEIGHT - 24),
  );
  const menuWidth = Math.min(312, width - insets.left - insets.right - 24);
  const slug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const user = useAuthStore((s) => s.user);
  const pathname = usePathname();
  const t2 = useThemePalette();
  const { t } = useTranslation();
  const currentWorkspace = useCurrentWorkspace(slug);
  // Cross-workspace unread: does any workspace OTHER than this one have unread
  // inbox items? Account-level query — one cache entry shared with the
  // switch-workspace sheet, not refetched per workspace. Gated on the active
  // workspace because the endpoint resolves through the workspace-member
  // middleware (same gate as web's sidebar). Backs the aggregate dot on the
  // collapsed WorkspaceCard, mirroring web's sidebar avatar dot
  // (packages/views/layout/app-sidebar.tsx:606).
  const { data: unreadSummary = [] } = useQuery({
    ...inboxUnreadSummaryOptions(),
    enabled: !!wsId,
  });
  const otherWorkspaceUnread = workspaceUnreadBadge(unreadSummary, wsId)
    .showAggregateDot;
  // True while a newer APK exists — paints the dot on the About row.
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  // In-flight downloads — the Downloads row carries a count badge while > 0.
  const activeDownloads = useActiveDownloadCount();

  // Restore the persisted download history once so the badge counts real
  // in-flight rows (persisted `downloading` rows downgrade to failed).
  useEffect(() => {
    void useDownloadsStore.getState().hydrate();
  }, []);

  const navItems = NAV_ITEMS;

  const isActive = (path: string) => {
    if (!slug) return false;
    const target = `/${slug}${path}`;
    return pathname === target || pathname.startsWith(target + "/");
  };

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        right: 0,
        bottom: insets.bottom,
        width: "25%",
        height: TAB_BAR_HEIGHT,
      }}
    >
      <DropdownMenu>
        <DropdownMenuTrigger ref={triggerRef} asChild>
          {/* Invisible, non-tappable: the real tab button below catches
              all touches; we open this trigger imperatively via ref.
              The Pressable just provides a measurable rect for the
              popover to anchor against. */}
          <Pressable
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width: "100%", height: "100%" }}
          />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          side="top"
          align="end"
          sideOffset={6}
          className="rounded-2xl p-2"
          style={{ width: menuWidth }}
        >
          <ScrollView style={{ maxHeight: menuHeight }} keyboardShouldPersistTaps="handled">
            <View className="gap-0.5 rounded-xl bg-surface-1 p-1">
              <UserCard
                user={user}
                onPress={() => slug && router.push(`/${slug}/more/settings`)}
                chevronTint={t2.mutedForeground}
              />

              <WorkspaceCard
                currentWorkspaceName={currentWorkspace?.name}
                currentWorkspaceAvatarUrl={currentWorkspace?.avatar_url}
                showUnreadDot={otherWorkspaceUnread}
                dotTint={t2.brand}
                onPress={() =>
                  slug && router.push(`/${slug}/switch-workspace`)
                }
                chevronTint={t2.mutedForeground}
              />
            </View>
            <DropdownMenuSeparator className="mx-0 my-2 bg-border/60" />
            <DropdownMenuLabel className="px-2.5 font-semibold">{t("nav.more")}</DropdownMenuLabel>
            {navItems.map((item) => {
              const active = isActive(item.path);
              return (
                <DropdownMenuItem
                  key={item.path}
                  onPress={() => slug && router.push(`/${slug}${item.path}`)}
                  accessibilityLabel={t(item.labelKey)}
                  accessibilityState={{ selected: active }}
                  className={cn(
                    "min-h-12 gap-3 rounded-xl px-2.5",
                    active && "bg-brand/10",
                  )}
                >
                  <Ionicons
                    name={item.icon}
                    color={active ? t2.foreground : t2.mutedForeground}
                    size={18}
                  />
                  <Text className={cn("min-w-0 flex-1 text-body text-foreground", active && "font-semibold")}>
                    {t(item.labelKey)}
                  </Text>
                  {hasUpdate && item.path === "/more/about" ? (
                    <View
                      className="ml-auto size-2 rounded-full bg-destructive"
                      accessibilityLabel={t("update.hasNew")}
                    />
                  ) : null}
                  {activeDownloads > 0 && item.path === "/more/downloads" ? (
                    <View
                      className="ml-auto min-w-[18px] h-[18px] rounded-full bg-primary items-center justify-center px-1"
                      accessibilityLabel={t("downloads.tab.active")}
                    >
                      <Text className="text-micro font-semibold text-primary-foreground">
                        {activeDownloads}
                      </Text>
                    </View>
                  ) : null}
                </DropdownMenuItem>
              );
            })}
          </ScrollView>
        </DropdownMenuContent>
      </DropdownMenu>
    </View>
  );
}

/**
 * iOS-list-row identity card. Right-side `chevron.right` is the standard
 * disclosure indicator (UITableViewCellAccessoryDisclosureIndicator);
 * this row navigates into settings, so the chevron is idiomatic even
 * though menu items elsewhere in the popover don't use it.
 */
function UserCard({
  user,
  onPress,
  chevronTint,
}: {
  user: User | null;
  onPress: () => void;
  chevronTint: string;
}) {
  const initial = (user?.name ?? user?.email ?? "U").charAt(0).toUpperCase();
  const { t } = useTranslation();
  return (
    <DropdownMenuItem
      onPress={onPress}
      className="min-h-12 gap-3 rounded-lg"
      accessibilityLabel={t("settings.accountSettings")}
    >
      {user?.avatar_url ? (
        <Image
          source={{ uri: user.avatar_url }}
          className="size-8 rounded-full bg-muted"
        />
      ) : (
        <View className="size-8 rounded-full bg-muted items-center justify-center">
          <Text className="text-caption font-medium text-muted-foreground">
            {initial}
          </Text>
        </View>
      )}
      <View className="flex-1 min-w-0">
        <Text
          className="text-body font-medium text-foreground"
          numberOfLines={1}
        >
          {user?.name ?? "—"}
        </Text>
        {user?.email ? (
          <Text
            className="text-caption text-muted-foreground"
            numberOfLines={1}
          >
            {user.email}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" color={chevronTint} size={12} />
    </DropdownMenuItem>
  );
}

/**
 * Collapsed single-row entry that shows the current workspace name and
 * pushes the switch-workspace formSheet on tap. Same shape as `UserCard`
 * above — `chevron.right` disclosure indicator signals "tap to descend".
 * Auto-closes the popover because `DropdownMenuItem.onPress` dismisses
 * the menu before our handler runs.
 *
 * When the workspaces query hasn't resolved yet, we still render the row
 * using the slug-derived name from the store so the popover doesn't
 * jump-resize on first open; the row remains tappable because the
 * switch-workspace sheet has its own loading state.
 *
 * Single-workspace users: handled in `MoreTabDropdownAnchor` by passing
 * `disabled` — the row renders with no chevron and no press effect.
 */
function WorkspaceCard({
  currentWorkspaceName,
  currentWorkspaceAvatarUrl,
  showUnreadDot,
  dotTint,
  onPress,
  chevronTint,
}: {
  currentWorkspaceName: string | undefined;
  currentWorkspaceAvatarUrl: string | null | undefined;
  showUnreadDot: boolean;
  dotTint: string;
  onPress: () => void;
  chevronTint: string;
}) {
  const { data } = useQuery(workspaceListOptions());
  const canSwitch = (data?.length ?? 0) > 1;
  const { t } = useTranslation();

  return (
    <DropdownMenuItem
      onPress={onPress}
      disabled={!canSwitch}
      className="min-h-12 gap-3 rounded-lg"
      accessibilityLabel={
        canSwitch
          ? showUnreadDot
            ? t("a11y.workspaceHasUnread")
            : t("settings.switchWorkspace")
          : currentWorkspaceName ?? t("settings.workspace")
      }
    >
      <View>
        <WorkspaceAvatar
          name={currentWorkspaceName ?? "Workspace"}
          avatarUrl={currentWorkspaceAvatarUrl}
          size={32}
        />
        {/* Aggregate signal: "somewhere else has unread". The sheet's per-row
            dot says WHICH workspace; this only says that one does. Placed on
            the avatar the way web's sidebar does it. */}
        {showUnreadDot ? (
          <View
            className="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-background"
            style={{ backgroundColor: dotTint }}
            testID="workspace-unread-dot-aggregate"
          />
        ) : null}
      </View>
      <View className="flex-1 min-w-0">
        <Text
          className="text-body font-medium text-foreground"
          numberOfLines={1}
        >
          {currentWorkspaceName ?? "Workspace"}
        </Text>
      </View>
      {canSwitch ? (
        <Ionicons name="chevron-forward" color={chevronTint} size={12} />
      ) : null}
    </DropdownMenuItem>
  );
}

function useCurrentWorkspace(slug: string | null): Workspace | undefined {
  const { data } = useQuery(workspaceListOptions());
  return useMemo(
    () => (slug ? data?.find((w) => w.slug === slug) : undefined),
    [data, slug],
  );
}
