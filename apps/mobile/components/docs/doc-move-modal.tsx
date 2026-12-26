/**
 * Destination picker modal for moving a doc or folder across folders and
 * visibility scopes (Workspace ↔ Private).
 *
 * Mirrors `packages/views/docs/components/move-dialog.tsx` from web
 * (`v0.17.4-myswy.1`), using FlashList for smooth scrolling over deep trees.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DocFolder, DocVisibility } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  flattenMoveDestinations,
  type MoveDestinationOption,
} from "@/lib/docs/tree";
import { useTranslation } from "@/lib/i18n/react";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";

export interface DocMoveTarget {
  kind: "doc" | "folder";
  id: string;
  title: string;
  currentFolderId: string | null;
  visibility: DocVisibility;
  canReclaim: boolean;
}

export function DocMoveModal({
  target,
  folders,
  pending,
  onClose,
  onConfirm,
}: {
  target: DocMoveTarget | null;
  folders: readonly DocFolder[];
  pending: boolean;
  onClose: () => void;
  onConfirm: (destination: {
    folderId: string | null;
    visibility?: DocVisibility;
  }) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();

  const [selected, setSelected] = useState<{
    folderId: string | null;
    visibility: DocVisibility;
  } | null>(null);

  useEffect(() => {
    if (!target) {
      setSelected(null);
      return;
    }
    setSelected({
      folderId: target.currentFolderId,
      visibility: target.visibility,
    });
  }, [target]);

  const options = useMemo(() => {
    if (!target) return [];
    return flattenMoveDestinations({
      folders,
      target: {
        kind: target.kind,
        id: target.id,
        visibility: target.visibility,
      },
      canReclaim: target.canReclaim,
    });
  }, [folders, target]);

  const isSame =
    !!target &&
    !!selected &&
    selected.folderId === target.currentFolderId &&
    selected.visibility === target.visibility;

  const isPublish =
    !!target &&
    !!selected &&
    target.visibility === "private" &&
    selected.visibility === "workspace";
  const isMakePrivate =
    !!target &&
    !!selected &&
    target.visibility !== "private" &&
    selected.visibility === "private";

  const confirmLabel = isPublish
    ? t("docs.move.confirmPublish")
    : isMakePrivate
      ? t("docs.move.confirmPrivate")
      : t("docs.move.confirm");

  const renderItem = useCallback(
    ({ item }: { item: MoveDestinationOption }) => {
      const isCurrent =
        !!target &&
        item.folderId === target.currentFolderId &&
        item.visibility === target.visibility;
      const isSelected =
        !!selected &&
        item.folderId === selected.folderId &&
        item.visibility === selected.visibility;

      const label =
        item.title !== null
          ? item.title
          : item.visibility === "private"
            ? t("docs.move.privateRoot")
            : t("docs.move.workspaceRoot");

      return (
        <Pressable
          disabled={item.disabled}
          onPress={() =>
            setSelected({
              folderId: item.folderId,
              visibility: item.visibility,
            })
          }
          accessibilityRole="radio"
          accessibilityState={{
            selected: isSelected,
            disabled: item.disabled,
          }}
          className={
            isSelected
              ? "flex-row items-center gap-2.5 rounded-xl bg-brand/10 px-3 py-3"
              : "flex-row items-center gap-2.5 rounded-xl px-3 py-3 active:bg-secondary"
          }
          style={{
            paddingLeft: 12 + Math.min(item.depth, 6) * 16,
            opacity: item.disabled ? 0.4 : 1,
          }}
        >
          <Ionicons
            name={
              item.folderId === null
                ? item.visibility === "private"
                  ? "lock-closed-outline"
                  : "book-outline"
                : "folder-outline"
            }
            size={16}
            color={isSelected ? palette.brand : palette.mutedForeground}
          />
          <Text
            className={
              isSelected
                ? "min-w-0 flex-1 text-body font-semibold text-brand"
                : "min-w-0 flex-1 text-body text-foreground"
            }
            numberOfLines={1}
          >
            {label}
          </Text>
          {isCurrent ? (
            <Text className="text-micro text-muted-foreground">
              {t("docs.move.current")}
            </Text>
          ) : null}
          {isSelected ? (
            <Ionicons name="checkmark" size={16} color={palette.brand} />
          ) : null}
        </Pressable>
      );
    },
    [palette.brand, palette.mutedForeground, selected, t, target],
  );

  return (
    <Modal
      transparent
      visible={target !== null}
      animationType={reduceMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/45">
        <Pressable
          className="flex-1"
          onPress={onClose}
          accessibilityLabel={t("common.cancel")}
        />
        <View
          className="rounded-t-2xl border-t border-border bg-background px-4 pt-4 pb-6 gap-3"
          style={{ maxHeight: "75%" }}
        >
          <View className="flex-row items-center justify-between gap-2">
            <Text
              className="min-w-0 flex-1 text-title-sm font-semibold text-foreground"
              numberOfLines={1}
            >
              {target
                ? t("docs.move.title", {
                    title: target.title || t("docs.untitled"),
                  })
                : ""}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityLabel={t("common.cancel")}
            >
              <Ionicons name="close" size={20} color={palette.mutedForeground} />
            </Pressable>
          </View>

          <View style={{ height: 320 }}>
            <FlashList
              data={options}
              keyExtractor={(item) => item.key}
              renderItem={renderItem}
              extraData={selected}
            />
          </View>

          {isPublish || isMakePrivate ? (
            <View className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5">
              <Text className="text-caption text-foreground">
                {isPublish
                  ? t("docs.move.hintPublish")
                  : t("docs.move.hintPrivate")}
              </Text>
            </View>
          ) : null}

          <View className="flex-row justify-end gap-2">
            <Button variant="ghost" onPress={onClose} disabled={pending}>
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button
              disabled={pending || !selected || isSame}
              onPress={() => {
                if (!selected || !target) return;
                const visChanged = selected.visibility !== target.visibility;
                onConfirm({
                  folderId: selected.folderId,
                  ...(visChanged ? { visibility: selected.visibility } : {}),
                });
              }}
            >
              <Text>{confirmLabel}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
