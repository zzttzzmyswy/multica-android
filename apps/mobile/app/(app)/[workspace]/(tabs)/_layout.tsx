/**
 * Ergonomic 5-tab bottom bar aligned with Web's Multica 1.0 single-sidebar
 * hierarchy (`packages/views/layout/v1-sidebar.tsx`):
 *
 *   Inbox → Chat → Issues → Projects → Workspace Hub
 *
 * Why 5 tabs instead of the legacy 6-tab + floating-popover bar:
 *   - 5 tabs keeps each touch target ~78–82dp wide on portrait phones
 *     (matching Apple HIG & Material 3 ergonomic ceilings), eliminating the
 *     cramped ~65dp hit targets of the old 6-tab bar.
 *   - Chat moves right next to Inbox with its unread badge (matching Web 1.0's
 *     "Inbox, Chat, Docs and Automation lead the sidebar").
 *   - Pinned moves into the 2×2 Quick Grid + inline preview strip of the
 *     Workspace Hub tab (while keeping `(tabs)/pins` registered with
 *     `href: null` so existing deep links keep resolving).
 *   - Tab 5 (`more`) is now a real full-screen grouped Workspace Hub instead
 *     of a cramped 15-item ungrouped floating popover, and surfaces an ambient
 *     attention dot whenever an app update, cross-workspace unread, active
 *     download, or offline runtime needs a look.
 */
import { type ComponentProps, useCallback, useMemo } from "react";
import { Tabs } from "expo-router";
import { useIsFocused } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { Platform, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceStore } from "@/data/workspace-store";
import { inboxUnreadSummaryOptions } from "@/data/queries/inbox";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { useUpdateStore } from "@/data/update-store";
import { useActiveDownloadCount } from "@/data/downloads-store";
import { THEME } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n/react";
import {
  useInboxUnreadCount,
  useChatUnreadMessageCount,
} from "@/lib/unread-counts";
import { workspaceUnreadBadge } from "@/lib/workspace-unread-badge";
import {
  PRIMARY_TABS,
  shouldShowHubAttentionDot,
  type PrimaryTabSpec,
} from "@/lib/mobile-nav-architecture";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { scaledByChoice } from "@/lib/type-appearance";
import { useFontScale } from "@/data/stores/type-appearance-store";

// Only override backgroundColor — @react-navigation/elements Badge internally
// sets borderRadius = size/2, height = size, minWidth = size, so a single
// character renders as a perfect circle.
const BADGE_STYLE = {
  backgroundColor: THEME.light.brand,
};

type IoniconName = ComponentProps<typeof Ionicons>["name"];

function TabGlyph({
  name,
  color,
  size,
  focused,
  showAttentionDot = false,
  dotColor,
}: {
  name: IoniconName;
  color: string;
  size: number;
  focused: boolean;
  showAttentionDot?: boolean;
  dotColor?: string;
}) {
  if (Platform.OS !== "android") {
    return (
      <View className="relative items-center justify-center" pointerEvents="none">
        <Ionicons name={name} color={color} size={size} />
        {showAttentionDot ? (
          <View
            className="absolute -top-0.5 -right-1 size-2 rounded-full"
            style={{ backgroundColor: dotColor ?? THEME.light.destructive }}
          />
        ) : null}
      </View>
    );
  }
  return (
    <View
      className="relative h-7 w-12 items-center justify-center"
      pointerEvents="none"
    >
      {focused ? (
        <View className="absolute inset-0 rounded-full bg-brand/[0.14]" />
      ) : null}
      <Ionicons name={name} color={color} size={22} />
      {showAttentionDot ? (
        <View
          className="absolute top-0.5 right-2 size-2 rounded-full border border-surface-1"
          style={{ backgroundColor: dotColor ?? THEME.light.destructive }}
        />
      ) : null}
    </View>
  );
}

function formatCountBadge(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? "99+" : String(count);
}

export default function TabsLayout() {
  const palette = useThemePalette();
  const fontScale = useFontScale();
  const { t: translate } = useTranslation();

  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const isFocused = useIsFocused();
  const inboxUnread = useInboxUnreadCount(wsId, isFocused);
  const chatUnread = useChatUnreadMessageCount(wsId, isFocused);

  const { data: unreadSummary = [] } = useQuery({
    ...inboxUnreadSummaryOptions(),
    enabled: !!wsId && isFocused,
  });
  const otherWorkspaceUnread = workspaceUnreadBadge(unreadSummary, wsId)
    .showAggregateDot;

  const { data: runtimes = [] } = useQuery({
    ...runtimeListOptions(wsId),
    enabled: !!wsId && isFocused,
  });
  const offlineRuntimeCount = useMemo(
    () => runtimes.filter((r) => r.status === "offline").length,
    [runtimes],
  );
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  const activeDownloads = useActiveDownloadCount();

  const inboxBadge = formatCountBadge(inboxUnread);
  const chatBadge = formatCountBadge(chatUnread);
  const hubAttentionDot = shouldShowHubAttentionDot({
    hasUpdate,
    otherWorkspaceUnread,
    activeDownloads,
    offlineRuntimeCount,
  });

  const onTabPressFeedback = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
  }, []);

  const badgeForTab = (tab: PrimaryTabSpec): string | undefined => {
    if (tab.name === "inbox") return inboxBadge;
    if (tab.name === "chat") return chatBadge;
    return undefined;
  };

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: palette.foreground,
          tabBarInactiveTintColor: palette.mutedForeground,
          tabBarStyle: {
            backgroundColor:
              Platform.OS === "android" ? palette.surface1 : palette.background,
            borderTopColor: palette.border,
            borderTopWidth: StyleSheet.hairlineWidth,
            paddingTop: Platform.OS === "android" ? 4 : 2,
          },
          tabBarLabelStyle: {
            fontSize: scaledByChoice(11, fontScale),
            fontWeight: "500",
          },
        }}
      >
        {PRIMARY_TABS.map((tab) => {
          const badge = badgeForTab(tab);
          const isHub = tab.name === "more";
          return (
            <Tabs.Screen
              key={tab.name}
              name={tab.name}
              options={{
                title: translate(tab.labelKey),
                ...(tab.hideOnKeyboard ? { tabBarHideOnKeyboard: true } : {}),
                ...(badge
                  ? { tabBarBadge: badge, tabBarBadgeStyle: BADGE_STYLE }
                  : {}),
                tabBarIcon: ({ color, size, focused }) => (
                  <TabGlyph
                    focused={focused}
                    name={
                      (focused ? tab.iconActive : tab.iconInactive) as IoniconName
                    }
                    color={color}
                    size={size}
                    showAttentionDot={isHub && hubAttentionDot}
                    dotColor={
                      hasUpdate ? palette.destructive : palette.brand
                    }
                  />
                ),
              }}
              listeners={{ tabPress: onTabPressFeedback }}
            />
          );
        })}

        {/* Legacy Pinned route stays navigable for deep links (`/${slug}/pins`)
            while Pinned lives as a Quick Card + inline strip inside the Hub. */}
        <Tabs.Screen
          name="pins"
          options={{
            href: null,
            title: translate("nav.pinned"),
          }}
        />
      </Tabs>
    </View>
  );
}
