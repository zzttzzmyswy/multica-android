/**
 * Non-destructive inline banner shown when a background refresh times out or
 * fails while cached content is already on screen (issue detail, project
 * detail, workspace doc). Keeps the loaded content readable instead of wiping
 * the screen with a full-page error.
 */
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "./text";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function RefreshErrorBanner({
  message,
  onRetry,
  retrying = false,
}: {
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <View className="mx-4 mt-2 mb-1 flex-row items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
      <Text className="flex-1 text-caption text-destructive" numberOfLines={2}>
        {message ?? t("common.refreshFailedBanner")}
      </Text>
      <Pressable
        onPress={onRetry}
        disabled={retrying}
        hitSlop={8}
        className="min-w-[52px] items-center justify-center rounded-md border border-border bg-background px-2.5 py-1 active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t("common.retry")}
      >
        {retrying ? (
          <ActivityIndicator size="small" color={palette.foreground} />
        ) : (
          <Text className="text-caption font-medium text-foreground">
            {t("common.retry")}
          </Text>
        )}
      </Pressable>
    </View>
  );
}
