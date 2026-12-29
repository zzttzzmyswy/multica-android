/**
 * Right-side actions for the Chat tab header. Two buttons:
 *   - ⋯ (session menu): only when an active session exists.
 *   - + (new chat): always shown.
 *
 * Both are RNR `<Button variant="ghost" size="icon">` via IconButton, so
 * touch feedback / sizing / dark-mode tinting are all consistent with the
 * rest of the header toolbar.
 */
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { IconButton } from "@/components/ui/icon-button";
import { Text } from "@/components/ui/text";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

interface Props {
  showMore: boolean;
  onMorePress: () => void;
  onNewPress: () => void;
  showFind?: boolean;
  onFindPress?: () => void;
  wakeupCount?: number;
  activeWakeupCount?: number;
  onWakeupsPress?: () => void;
}

export function ChatSessionActions({
  showMore,
  onMorePress,
  onNewPress,
  showFind = false,
  onFindPress,
  wakeupCount = 0,
  activeWakeupCount = 0,
  onWakeupsPress,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <>
      {wakeupCount > 0 && onWakeupsPress ? (
        <Pressable
          onPress={onWakeupsPress}
          accessibilityRole="button"
          accessibilityLabel={t("chat.wakeup.panelTitle")}
          className="h-10 min-w-10 flex-row items-center justify-center gap-1 rounded-xl px-1.5 active:bg-secondary"
        >
          <Ionicons
            name="alarm-outline"
            size={20}
            color={
              activeWakeupCount > 0 ? palette.brand : palette.mutedForeground
            }
          />
          {activeWakeupCount > 0 ? (
            <View className="min-w-4 items-center justify-center rounded-full bg-brand/15 px-1">
              <Text className="text-micro font-semibold text-brand tabular-nums">
                {activeWakeupCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}
      {showFind && onFindPress ? (
        <IconButton
          name="search-outline"
          onPress={onFindPress}
          accessibilityLabel={t("chat.find.open")}
        />
      ) : null}
      {showMore ? (
        <IconButton
          name="ellipsis-horizontal"
          onPress={onMorePress}
          accessibilityLabel={t("a11y.sessionActions")}
        />
      ) : null}
      <IconButton
        name="add"
        iconSize={24}
        onPress={onNewPress}
        accessibilityLabel={t("a11y.newChat")}
      />
    </>
  );
}
