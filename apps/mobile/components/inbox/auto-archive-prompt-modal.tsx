/**
 * One-time Inbox auto-archive prompt modal (`auto_archive_prompt === true`).
 *
 * Mirrors `packages/views/inbox/components/auto-archive-prompt-dialog.tsx`:
 *   - Opens once when the user opens a notification from the Inbox and
 *     `data?.auto_archive_prompt === true`;
 *   - Defaults to `"handled"` (Recommended), with `"completed"` and `"never"`
 *     choices;
 *   - Confirming submits the selected preset's 9 auto-archive flags;
 *     closing/cancelling submits `{}` to keep existing settings and dismiss
 *     the cross-workspace prompt permanently.
 */
import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { NotificationPreferences } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { notificationPreferenceOptions } from "@/data/queries/notification-preferences";
import { useResolveAutoArchivePrompt } from "@/data/mutations/notification-preferences";
import {
  AUTO_ARCHIVE_PRESETS,
  AUTO_ARCHIVE_PRESET_ORDER,
  autoArchivePreferences,
  type AutoArchivePreset,
} from "@/lib/auto-archive-presets";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const PRESET_LABEL_KEYS: Record<AutoArchivePreset, string> = {
  handled: "notif.leaving.presetHandled",
  completed: "notif.leaving.presetCompleted",
  never: "notif.leaving.presetNever",
};

const PROMPT_OPTION_DESC_KEYS: Record<AutoArchivePreset, string> = {
  handled: "inbox.autoArchivePrompt.optionHandled",
  completed: "inbox.autoArchivePrompt.optionCompleted",
  never: "inbox.autoArchivePrompt.optionNever",
};

export function AutoArchivePromptModal({
  wsId,
  active,
}: {
  wsId: string | null;
  active: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { data } = useQuery(notificationPreferenceOptions(wsId));
  const resolve = useResolveAutoArchivePrompt();
  const [choice, setChoice] = useState<AutoArchivePreset>("handled");
  const [answered, setAnswered] = useState(false);

  const open = active && !answered && data?.auto_archive_prompt === true;

  const answer = (preferences: NotificationPreferences) => {
    setAnswered(true);
    resolve.mutate(preferences, {
      onError: (err) => {
        Alert.alert(
          t("notif.saveFailed"),
          err instanceof Error && err.message ? err.message : undefined,
        );
      },
    });
  };

  if (!open) return null;

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={() => answer({})}
    >
      <Pressable
        className="flex-1 bg-black/50 justify-center px-5"
        onPress={() => answer({})}
      >
        <Pressable
          onPress={() => {}}
          className="rounded-2xl border border-border bg-popover overflow-hidden max-h-[85%]"
        >
          <View className="flex-row items-start justify-between gap-3 px-5 pt-5 pb-2">
            <View className="flex-1 gap-1.5">
              <Text className="text-title-sm font-semibold text-foreground">
                {t("inbox.autoArchivePrompt.title")}
              </Text>
              <Text className="text-caption text-muted-foreground leading-4">
                {t("inbox.autoArchivePrompt.description")}
              </Text>
            </View>
            <Pressable
              onPress={() => answer({})}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
            >
              <Ionicons name="close" size={20} color={palette.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView className="px-5 py-2" contentContainerClassName="gap-2.5">
            {AUTO_ARCHIVE_PRESET_ORDER.map((preset) => {
              const selected = choice === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setChoice(preset)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  className={cn(
                    "rounded-xl border px-3.5 py-3 gap-1 active:opacity-80",
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card",
                  )}
                >
                  <View className="flex-row items-center gap-2">
                    <View
                      className={cn(
                        "size-4 rounded-full border items-center justify-center shrink-0",
                        selected ? "border-primary" : "border-muted-foreground/50",
                      )}
                    >
                      {selected ? (
                        <View className="size-2 rounded-full bg-primary" />
                      ) : null}
                    </View>
                    <Text className="text-body font-medium text-foreground">
                      {t(PRESET_LABEL_KEYS[preset])}
                    </Text>
                    {preset === "handled" ? (
                      <View className="rounded-full bg-secondary px-2 py-0.5">
                        <Text className="text-micro font-medium text-muted-foreground">
                          {t("notif.leaving.recommended")}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="pl-6 text-caption text-muted-foreground leading-4">
                    {t(PROMPT_OPTION_DESC_KEYS[preset])}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View className="border-t border-border px-5 py-3.5 flex-row items-center justify-between gap-3">
            <Text className="flex-1 text-micro text-muted-foreground">
              {t("inbox.autoArchivePrompt.hint")}
            </Text>
            <Button
              size="sm"
              onPress={() =>
                answer(autoArchivePreferences(AUTO_ARCHIVE_PRESETS[choice]))
              }
            >
              <Text>{t("inbox.autoArchivePrompt.confirm")}</Text>
            </Button>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
