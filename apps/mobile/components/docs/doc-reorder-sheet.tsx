/**
 * Sibling batch-reorder modal for Workspace Docs manual sort mode
 * (`POST /api/docs/reorder`). Allows rapid multi-step Up/Down reordering
 * of sibling folders or docs within the same parent & visibility scope.
 */
import { Modal, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";
import {
  computeReorderedIds,
  type ReorderKind,
  type ReorderableSibling,
} from "@/lib/docs/reorder";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function DocReorderSheet({
  visible,
  kind,
  siblings,
  saving,
  onReorder,
  onClose,
}: {
  visible: boolean;
  kind: ReorderKind;
  siblings: readonly ReorderableSibling[];
  saving: boolean;
  onReorder: (orderedIds: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const insets = useSafeAreaInsets();

  const move = (fromIndex: number, toIndex: number) => {
    if (saving) return;
    const next = computeReorderedIds(siblings, fromIndex, toIndex);
    if (next) onReorder(next);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
          <View className="min-w-0 flex-1 pr-2">
            <Text className="text-title-sm font-semibold text-foreground">
              {kind === "folder"
                ? t("docs.reorder.titleFolders")
                : t("docs.reorder.titleDocs")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("docs.reorder.subtitle")}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t("a11y.close")}
            hitSlop={8}
            className="rounded-md p-1 active:bg-secondary"
          >
            <Ionicons name="close" size={20} color={palette.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 py-3 gap-2"
        >
          {siblings.map((item, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === siblings.length - 1;
            const label = item.title || t("docs.untitled");
            return (
              <View
                key={item.id}
                className="flex-row items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5"
              >
                <Ionicons
                  name={
                    kind === "folder"
                      ? "folder-outline"
                      : item.visibility === "private"
                        ? "lock-closed-outline"
                        : "document-text-outline"
                  }
                  size={17}
                  color={palette.mutedForeground}
                />
                <Text
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-body text-foreground"
                >
                  {label}
                </Text>
                <View className="flex-row items-center gap-1">
                  <Pressable
                    onPress={() => move(idx, idx - 1)}
                    disabled={isFirst || saving}
                    accessibilityRole="button"
                    accessibilityLabel={t("docs.actions.moveUp")}
                    hitSlop={6}
                    className="rounded-md border border-border p-1.5 active:bg-secondary disabled:opacity-30"
                  >
                    <Ionicons
                      name="arrow-up"
                      size={15}
                      color={palette.foreground}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => move(idx, idx + 1)}
                    disabled={isLast || saving}
                    accessibilityRole="button"
                    accessibilityLabel={t("docs.actions.moveDown")}
                    hitSlop={6}
                    className="rounded-md border border-border p-1.5 active:bg-secondary disabled:opacity-30"
                  >
                    <Ionicons
                      name="arrow-down"
                      size={15}
                      color={palette.foreground}
                    />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}
