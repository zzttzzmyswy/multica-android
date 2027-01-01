import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Workspace } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { WorkspaceAvatar } from "@/components/workspace/workspace-avatar";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { workspaceChoiceIdentity } from "@/lib/workspace-choice-identity";
import { isWorkspacePinned } from "@/lib/workspace-pin-sort";
import { cn } from "@/lib/utils";

/** Presentation only: each host owns the switch route, confirmation, and pin mutation. */
export function WorkspaceChoiceRow({
  workspace,
  active,
  hasUnread = false,
  onPress,
  onTogglePin,
  pinPending = false,
}: {
  workspace: Workspace;
  active: boolean;
  hasUnread?: boolean;
  onPress: () => void;
  onTogglePin?: () => void;
  pinPending?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const unread = !active && hasUnread;
  const pinned = isWorkspacePinned(workspace);
  const identity = workspaceChoiceIdentity(workspace);

  return (
    <View
      className={cn(
        "min-h-14 flex-row items-center",
        active && "bg-brand/10",
      )}
    >
      <Pressable
        onPress={onPress}
        disabled={active}
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled: active }}
        accessibilityLabel={
          active
            ? t("a11y.currentWorkspace", { name: identity })
            : unread
              ? t("a11y.switchToUnread", { name: identity })
              : t("a11y.switchTo", { name: identity })
        }
        className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3 px-3 py-3 active:bg-secondary"
      >
        <WorkspaceAvatar
          name={workspace.name}
          avatarUrl={workspace.avatar_url}
          size={36}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text
              className="shrink text-title-sm font-semibold text-foreground"
              numberOfLines={2}
            >
              {workspace.name}
            </Text>
            {pinned ? (
              <View className="shrink-0 flex-row items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5">
                <Ionicons
                  name="pin"
                  size={10}
                  color={theme.mutedForeground}
                />
                <Text className="text-micro text-muted-foreground">
                  {t("workspacePin.pinnedBadge")}
                </Text>
              </View>
            ) : null}
          </View>
          <Text className="text-caption text-muted-foreground" numberOfLines={1}>
            /{workspace.slug}
          </Text>
        </View>
        {active ? (
          <View className="size-7 shrink-0 items-center justify-center rounded-full bg-background">
            <Ionicons name="checkmark" size={17} color={theme.foreground} />
          </View>
        ) : (
          <View className="shrink-0 flex-row items-center gap-2">
            {unread ? (
              <View
                className="size-2 rounded-full bg-brand"
                testID="workspace-unread-dot"
              />
            ) : null}
            <Ionicons
              name="chevron-forward"
              size={16}
              color={theme.mutedForeground}
            />
          </View>
        )}
      </Pressable>
      {onTogglePin ? (
        <Pressable
          onPress={onTogglePin}
          disabled={pinPending}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ selected: pinned, busy: pinPending }}
          accessibilityLabel={
            pinned ? t("workspacePin.unpin") : t("workspacePin.pin")
          }
          className="min-h-12 min-w-11 shrink-0 items-center justify-center pr-2 active:opacity-60"
        >
          <Ionicons
            name={pinned ? "pin" : "pin-outline"}
            size={18}
            color={pinned ? theme.brand : theme.mutedForeground}
          />
        </Pressable>
      ) : null}
    </View>
  );
}
