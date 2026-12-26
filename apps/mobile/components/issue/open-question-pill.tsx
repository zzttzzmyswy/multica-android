/**
 * Compact floating jump capsule shown above the issue comment composer when
 * one or more open Agent Question Cards lie outside the current viewport
 * (MUL-11773).
 */
import { memo } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import type { OpenQuestionDirection } from "@/lib/offscreen-open-question";

export const OpenQuestionJumpPill = memo(function OpenQuestionJumpPill({
  direction,
  count,
  askerName,
  onPress,
}: {
  direction: OpenQuestionDirection;
  count: number;
  askerName: string;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();

  const label =
    count === 1 && askerName
      ? t("comment.question.dockSingle", { name: askerName })
      : t(
          count === 1
            ? "comment.question.dockCount_one"
            : "comment.question.dockCount_other",
          { count },
        );

  return (
    <View className="px-4 pb-2 pt-1 items-center">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${label} · ${t("comment.question.dockAction")}`}
        className="flex-row items-center gap-2 rounded-full border border-brand/40 bg-surface-1 px-3.5 py-2 active:opacity-80"
        style={{
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.14,
          shadowRadius: 6,
          elevation: 3,
        }}
      >
        <Ionicons
          name={direction === "above" ? "arrow-up" : "arrow-down"}
          size={14}
          color={palette.brand}
        />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          className="max-w-[230px] text-caption font-medium text-foreground"
        >
          {label}
        </Text>
        <Text className="text-caption font-semibold text-brand">
          {t("comment.question.dockAction")}
        </Text>
      </Pressable>
    </View>
  );
});
