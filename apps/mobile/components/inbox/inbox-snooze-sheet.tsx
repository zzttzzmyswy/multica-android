/**
 * Two-stage snooze picker sheet (MUL-11141).
 *
 * Stage 1 (quick):
 *   - Natural-language search input (EN & ZH real-time parsing, prefix error
 *     suppression, disambiguation hints for Sunday "next monday" / "下周一");
 *   - When already snoozed and query is empty: Cancel snooze (`standalone`
 *     reminders → `discard: true`) and Bring back now (`unsnooze`);
 *   - Dynamic filtered 7 presets (`hours_1`, `hours_3`, `today`, `evening`,
 *     `tomorrow`, `next_week`, `next_month`) with local landing time hints;
 *   - Bottom "Custom..." row that swaps smoothly into Stage 2 with zero
 *     modal-dismiss flicker on Android.
 *
 * Stage 2 (custom):
 *   - Reuses `InboxSnoozeTimeBody` (`@react-native-community/datetimepicker`
 *     validated by `inboxSnoozePickedTime`) with a back affordance to Stage 1.
 */
import { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { InboxSnoozeTimeBody } from "@/components/inbox/inbox-snooze-time-sheet";
import { buildSnoozeChoices } from "@/lib/snooze-choices";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export interface InboxSnoozeSheetProps {
  visible: boolean;
  /** True when the target is already snoozed. */
  snoozed?: boolean;
  onClose: () => void;
  onSnooze: (until: Date) => void;
  /** Bring the issue back into the inbox now. */
  onUnsnooze?: () => void;
  /** Clear a standalone reminder (`discard: true`) without moving it to the inbox. */
  onCancel?: () => void;
}

export function InboxSnoozeSheet({
  visible,
  snoozed = false,
  onClose,
  onSnooze,
  onUnsnooze,
  onCancel,
}: InboxSnoozeSheetProps) {
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();
  const palette = useThemePalette();
  const [stage, setStage] = useState<"quick" | "custom">("quick");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!visible) return;
    setStage("quick");
    setQuery("");
    setNow(new Date());
  }, [visible]);

  const choices = useMemo(
    () =>
      buildSnoozeChoices({
        query,
        now,
        locale: intlLocale,
        t,
      }),
    [query, now, intlLocale, t],
  );

  const errorMessage =
    choices.error === "past"
      ? t("inbox.snooze.inputPast")
      : choices.error === "too_far"
        ? t("inbox.snooze.inputTooFar")
        : choices.error
          ? t("inbox.snooze.inputInvalid")
          : null;

  const commitSnooze = (until: Date) => {
    if (until.getTime() <= Date.now()) return;
    onSnooze(until);
    onClose();
  };

  const handleSubmitEditing = () => {
    const first = choices.candidates[0]?.until ?? choices.filteredOptions[0]?.until;
    if (first) commitSnooze(first);
  };

  const title =
    stage === "custom"
      ? t("inbox.snooze.pickerTitle")
      : snoozed
        ? t("inbox.snooze.changeTime")
        : t("inbox.snooze.menuTitle");

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <Pressable className="flex-1 bg-black/40 justify-end" onPress={onClose}>
          <Pressable
            onPress={() => {}}
            className="bg-popover rounded-t-2xl max-h-[82%] pb-4"
          >
            <View className="px-4 py-3 border-b border-border flex-row items-center justify-between">
              <Text className="text-title-sm font-semibold text-foreground">
                {title}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("common.close")}
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={palette.mutedForeground}
                />
              </Pressable>
            </View>

            {stage === "custom" ? (
              <InboxSnoozeTimeBody
                active={visible && stage === "custom"}
                onBack={() => setStage("quick")}
                onPick={commitSnooze}
              />
            ) : (
              <View className="px-3 pt-3">
                {/* Natural-language search input */}
                <View className="flex-row items-center gap-2 rounded-lg border border-border bg-background px-3 min-h-10 py-1.5">
                  <Ionicons
                    name="time-outline"
                    size={16}
                    color={palette.mutedForeground}
                  />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t("inbox.snooze.inputPlaceholder")}
                    placeholderTextColor={palette.mutedForeground}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={handleSubmitEditing}
                    accessibilityLabel={title}
                    className="flex-1 text-body text-foreground py-0"
                  />
                  {query.length > 0 ? (
                    <Pressable
                      onPress={() => setQuery("")}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={t("common.clear")}
                    >
                      <Ionicons
                        name="close-circle"
                        size={16}
                        color={palette.mutedForeground}
                      />
                    </Pressable>
                  ) : null}
                </View>

                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  className="mt-2 max-h-[380px]"
                  contentContainerClassName="pb-2"
                >
                  {/* Parsed natural-language candidate(s) */}
                  {choices.candidates.map((candidate) => (
                    <Pressable
                      key={candidate.id}
                      onPress={() => commitSnooze(candidate.until)}
                      accessibilityRole="button"
                      className="flex-row items-center gap-2.5 rounded-lg bg-brand/10 px-3 py-2.5 mb-1 active:bg-brand/20"
                    >
                      <Ionicons
                        name="alarm-outline"
                        size={16}
                        color={palette.primary}
                      />
                      <View className="flex-1 min-w-0">
                        <Text
                          className="text-body font-medium text-foreground"
                          numberOfLines={1}
                        >
                          {candidate.label}
                        </Text>
                        {candidate.note ? (
                          <Text
                            className="text-caption text-muted-foreground"
                            numberOfLines={1}
                          >
                            {candidate.note}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  ))}

                  {/* Validation feedback (suppressed on valid prefix) */}
                  {errorMessage ? (
                    <Text
                      className={`px-3 py-2 text-caption ${
                        choices.error === "past" || choices.error === "too_far"
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }`}
                    >
                      {errorMessage}
                    </Text>
                  ) : null}

                  {/* Existing-snooze actions when query is empty */}
                  {!choices.hasQuery && (onCancel || onUnsnooze) ? (
                    <View className="mb-1 border-b border-border pb-1">
                      {onCancel ? (
                        <Pressable
                          onPress={() => {
                            onCancel();
                            onClose();
                          }}
                          accessibilityRole="button"
                          className="flex-row items-center gap-2.5 rounded-lg px-3 py-2.5 active:bg-secondary"
                        >
                          <Ionicons
                            name="close-circle-outline"
                            size={17}
                            color={palette.destructive}
                          />
                          <Text className="flex-1 text-body font-medium text-destructive">
                            {t("inbox.snooze.cancel")}
                          </Text>
                        </Pressable>
                      ) : null}
                      {onUnsnooze ? (
                        <Pressable
                          onPress={() => {
                            onUnsnooze();
                            onClose();
                          }}
                          accessibilityRole="button"
                          className="flex-row items-center gap-2.5 rounded-lg px-3 py-2.5 active:bg-secondary"
                        >
                          <Ionicons
                            name="arrow-undo-outline"
                            size={17}
                            color={palette.foreground}
                          />
                          <Text className="flex-1 text-body font-medium text-foreground">
                            {t("inbox.snooze.unsnooze")}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}

                  {choices.candidates.length > 0 &&
                  choices.filteredOptions.length > 0 ? (
                    <View className="my-1 h-px bg-border" />
                  ) : null}

                  {/* Filtered 7 presets */}
                  {choices.filteredOptions.map((option) => (
                    <Pressable
                      key={option.preset}
                      onPress={() => commitSnooze(option.until)}
                      accessibilityRole="button"
                      className="flex-row items-center gap-2.5 rounded-lg px-3 py-2.5 active:bg-secondary"
                    >
                      <Ionicons
                        name="time-outline"
                        size={16}
                        color={palette.mutedForeground}
                      />
                      <Text
                        className="flex-1 text-body text-foreground"
                        numberOfLines={1}
                      >
                        {option.label}
                      </Text>
                      <Text className="text-caption text-muted-foreground tabular-nums">
                        {option.hint}
                      </Text>
                    </Pressable>
                  ))}

                  {/* Stage 2 handoff: Custom date & time */}
                  <View className="mt-1 border-t border-border pt-1">
                    <Pressable
                      onPress={() => setStage("custom")}
                      accessibilityRole="button"
                      className="flex-row items-center gap-2.5 rounded-lg px-3 py-2.5 active:bg-secondary"
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={16}
                        color={palette.mutedForeground}
                      />
                      <Text className="flex-1 text-body text-foreground">
                        {t("inbox.snooze.pickTime")}
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={14}
                        color={palette.mutedForeground}
                      />
                    </Pressable>
                  </View>
                </ScrollView>

                <Text className="px-2 pt-1 text-caption text-muted-foreground">
                  {t("inbox.snooze.hint")}
                </Text>
              </View>
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
