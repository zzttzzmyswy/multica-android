/**
 * Agent run status row inside a doc discussion thread.
 *
 * Mirrors `packages/views/docs/components/doc-thread-runs.tsx` (`DocThreadRun`):
 * shows running/queued/deferred spinner or failed alert with agent avatar,
 * resolved name, and stop button when `canCancel` is true.
 */
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DocTaskRun } from "@multica/core/types";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { Text } from "@/components/ui/text";
import { useCancelDocTaskRun } from "@/data/mutations/docs";
import { useActorLookup } from "@/data/use-actor-name";
import { isActiveDocRun } from "@/lib/docs/comments";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function DocThreadRunRow({
  docId,
  run,
}: {
  docId: string;
  run: DocTaskRun;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const cancelRun = useCancelDocTaskRun(docId);

  const active = isActiveDocRun(run);
  const stopping = cancelRun.isPending || cancelRun.isSuccess;

  const statusText =
    run.status === "deferred"
      ? t("docs.comments.runWaitingRetry")
      : run.status === "queued"
        ? t("docs.comments.runQueued")
        : run.status === "running" ||
            run.status === "dispatched" ||
            run.status === "waiting_local_directory"
          ? t("docs.comments.runRunning")
          : t("docs.comments.runFailed");

  const onStop = () => {
    Alert.alert(
      t("docs.comments.stopRunTitle"),
      t("docs.comments.stopRunMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("docs.comments.stopRunConfirm"),
          style: "destructive",
          onPress: () => cancelRun.mutate(run.id),
        },
      ],
    );
  };

  return (
    <View className="mt-2 rounded-lg border border-border/70 bg-surface-1 px-2.5 py-2 gap-1">
      <View className="flex-row items-center gap-2">
        <ActorAvatar type="agent" id={run.agentId} size={18} />
        <ActorNameText
          state={resolveActorName("agent", run.agentId)}
          className="text-caption font-medium text-foreground"
        />
        <View className="flex-row items-center gap-1 min-w-0 flex-1">
          {active ? (
            <ActivityIndicator size="small" color={palette.brand} />
          ) : (
            <Ionicons
              name="alert-circle"
              size={14}
              color={palette.destructive}
            />
          )}
          <Text
            className={
              active
                ? "text-caption text-muted-foreground shrink"
                : "text-caption text-destructive shrink"
            }
            numberOfLines={1}
          >
            {statusText}
          </Text>
        </View>
        {active && run.canCancel ? (
          <Pressable
            onPress={onStop}
            disabled={stopping}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("docs.comments.stopRunConfirm")}
            className="rounded-md border border-border px-2 py-0.5 active:bg-secondary"
          >
            <Text className="text-micro font-medium text-muted-foreground">
              {stopping
                ? t("docs.comments.runStopping")
                : t("docs.comments.stopRunConfirm")}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {!active && run.error?.trim() ? (
        <Text
          className="text-micro text-muted-foreground pl-6"
          numberOfLines={3}
        >
          {run.error.trim()}
        </Text>
      ) : null}
    </View>
  );
}
