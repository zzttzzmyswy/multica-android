/**
 * Unified cancel button for any cancellable agent task (`queued`, `deferred`,
 * `dispatched`, `waiting_local_directory`, `running`).
 *
 * Shared across `RunRow`, `RunTranscriptDialog`, and the full-screen
 * `issue/[id]/run/[taskId]` route so confirmation protection, double-tap
 * prevention, offline-pause copy, and failure feedback never drift.
 */
import { useRef } from "react";
import { Alert, Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useCancelTask } from "@/data/mutations/issues";
import { deriveCancelButtonState } from "@/lib/run-transcript";
import { useTranslation } from "@/lib/i18n/react";

export function RunCancelButton({
  taskId,
  issueId,
}: {
  taskId: string;
  issueId: string;
}) {
  const mutation = useCancelTask(issueId);
  const { t } = useTranslation();
  // Native alert callbacks can fire before React commits the pending state.
  const submitted = useRef(false);

  const viewState = deriveCancelButtonState({
    isPending: mutation.isPending,
    isSuccess: mutation.isSuccess,
    isPaused: mutation.isPaused,
    isError: mutation.isError,
  });

  const confirm = () => {
    if (submitted.current || viewState.disabled) return;
    submitted.current = true;
    mutation.mutate(taskId, {
      onError: () => {
        submitted.current = false;
      },
    });
  };

  const onPress = () => {
    if (submitted.current || viewState.disabled) return;
    Alert.alert(t("runs.cancelTaskTitle"), t("runs.cancelTaskMessage"), [
      { text: t("runs.keepRunning"), style: "cancel" },
      {
        text: t("runs.cancelTask"),
        style: "destructive",
        onPress: confirm,
      },
    ]);
  };

  const label = t(viewState.labelKey);

  return (
    <View className="items-end gap-1 shrink">
      <Pressable
        onPress={onPress}
        disabled={viewState.disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{
          disabled: viewState.disabled,
          busy: mutation.isPending,
        }}
        className="px-3 py-1.5 rounded-md bg-secondary active:opacity-70"
      >
        <Text className="text-caption font-medium text-foreground">
          {label}
        </Text>
      </Pressable>
      {viewState.showError ? (
        <Text
          accessibilityRole="alert"
          className="text-caption text-destructive"
        >
          {t("runs.cancelFailed")}
        </Text>
      ) : null}
    </View>
  );
}
