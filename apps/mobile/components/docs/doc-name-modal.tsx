/**
 * Cross-platform modal for creating a doc/folder or renaming a folder.
 *
 * `Alert.prompt` is iOS-only (throws/unavailable on Android), so this centered
 * card Modal provides consistent text input + optional Workspace/Private
 * visibility choice across Android and iOS.
 */
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DocVisibility } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { MOBILE_PLACEHOLDER_COLOR } from "@/components/ui/input-tokens";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";

export type DocNameModalState =
  | {
      mode: "create-doc";
      folderId: string | null;
      folderTitle?: string | null;
      defaultVisibility: DocVisibility;
      allowVisibilityChoice: boolean;
    }
  | {
      mode: "create-folder";
      parentId: string | null;
      parentTitle?: string | null;
      defaultVisibility: DocVisibility;
      allowVisibilityChoice: boolean;
    }
  | {
      mode: "rename-folder";
      folderId: string;
      initialTitle: string;
    };

export function DocNameModal({
  state,
  pending,
  onClose,
  onSubmit,
}: {
  state: DocNameModalState | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (result: { title: string; visibility: DocVisibility }) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState<DocVisibility>("workspace");

  useEffect(() => {
    if (!state) return;
    if (state.mode === "rename-folder") {
      setTitle(state.initialTitle);
      setVisibility("workspace");
    } else {
      setTitle("");
      setVisibility(state.defaultVisibility);
    }
  }, [state]);

  const trimmed = title.trim();
  const canSubmit = !pending && trimmed.length > 0;

  const heading =
    state?.mode === "create-doc"
      ? state.folderTitle
        ? t("docs.tree.newDocIn", { title: state.folderTitle })
        : t("docs.actions.newDoc")
      : state?.mode === "create-folder"
        ? t("docs.actions.newFolder")
        : t("docs.actions.rename");

  const placeholder =
    state?.mode === "create-doc"
      ? t("docs.editor.titlePlaceholder")
      : t("docs.tree.folderNamePlaceholder");

  const submitLabel =
    state?.mode === "rename-folder"
      ? t("common.save")
      : t("docs.actions.create");

  return (
    <Modal
      transparent
      visible={state !== null}
      animationType={reduceMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        className="flex-1 justify-center bg-black/45 px-5"
        behavior={keyboardBehavior}
      >
        <Pressable
          className="absolute inset-0"
          onPress={onClose}
          accessibilityLabel={t("common.cancel")}
        />
        <View className="rounded-2xl border border-border bg-background p-4 gap-4">
          <Text className="text-title-sm font-semibold text-foreground">
            {heading}
          </Text>

          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={placeholder}
            placeholderTextColor={MOBILE_PLACEHOLDER_COLOR}
            autoFocus
            maxLength={300}
            returnKeyType="done"
            editable={!pending}
            onSubmitEditing={() => {
              if (canSubmit) onSubmit({ title: trimmed, visibility });
            }}
            className="min-h-11 rounded-xl border border-input bg-surface-1 px-3 py-2.5 text-body text-foreground"
          />

          {state &&
          state.mode !== "rename-folder" &&
          state.allowVisibilityChoice ? (
            <View className="gap-2">
              <Text className="text-caption font-medium text-muted-foreground">
                {t("docs.visibility.label")}
              </Text>
              <View className="flex-row gap-2">
                {(["workspace", "private"] as const).map((option) => {
                  const selected = visibility === option;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => setVisibility(option)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      className={
                        selected
                          ? "flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-brand bg-brand/10 px-3 py-2.5"
                          : "flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-1 px-3 py-2.5"
                      }
                    >
                      <Ionicons
                        name={
                          option === "private"
                            ? "lock-closed-outline"
                            : "globe-outline"
                        }
                        size={15}
                        color={selected ? palette.brand : palette.mutedForeground}
                      />
                      <Text
                        className={
                          selected
                            ? "text-label font-semibold text-brand"
                            : "text-label text-muted-foreground"
                        }
                      >
                        {option === "private"
                          ? t("docs.visibility.private")
                          : t("docs.visibility.workspace")}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View className="flex-row justify-end gap-2 pt-1">
            <Button variant="ghost" onPress={onClose} disabled={pending}>
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button
              disabled={!canSubmit}
              onPress={() => onSubmit({ title: trimmed, visibility })}
            >
              <Text>{submitLabel}</Text>
            </Button>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
