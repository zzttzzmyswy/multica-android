/**
 * Dedicated full-screen execution transcript route:
 *   `/[workspace]/issue/[id]/run/[taskId]`
 *
 * Subscribes to the server's scoped `task:<taskId>` WebSocket stream via
 * `useRunTranscriptRealtime` for live `task:message` pushes while keeping
 * low-frequency polling as a disconnected fallback. Renders agent metadata,
 * live status, inline `RunCancelButton` for active/deferred runs, diagnostics,
 * and the FlashList-backed `RunTranscript`.
 */
import { ActivityIndicator, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { RunTranscript } from "@/components/issue/run-transcript";
import { RunCancelButton } from "@/components/issue/run-cancel-button";
import { ContextReceiptButton } from "@/components/issue/context-receipt-sheet";
import { issueTasksOptions } from "@/data/queries/issues";
import { runTranscriptMessagesOptions } from "@/data/queries/chat";
import { useRunTranscriptRealtime } from "@/data/realtime/use-run-transcript-realtime";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import { liveLogPollMs } from "@/lib/task-log-live";
import {
  isCancellableRunStatus,
  isRunTranscriptTaskId,
} from "@/lib/run-transcript";
import { runTriggerLabel } from "@/lib/run-trigger-label";

export default function RunTranscriptRoute() {
  const params = useLocalSearchParams<{ id?: string; taskId?: string }>();
  const issueId = typeof params.id === "string" ? params.id : "";
  const taskId = isRunTranscriptTaskId(params.taskId) ? params.taskId : null;
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { resolveActorName } = useActorLookup();
  const { t } = useTranslation();

  const tasksQuery = useQuery(issueTasksOptions(wsId, issueId));
  const task = taskId
    ? tasksQuery.data?.find((candidate) => candidate.id === taskId)
    : undefined;
  const isCancellable = task ? isCancellableRunStatus(task.status) : false;

  const transcriptQuery = useQuery({
    ...runTranscriptMessagesOptions(task?.id),
    refetchInterval: liveLogPollMs(isCancellable),
  });
  useRunTranscriptRealtime(issueId, task?.id, Boolean(task?.id));

  const retry = () => {
    void tasksQuery.refetch();
    if (task) void transcriptQuery.refetch();
  };

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: t("runs.transcript.title"),
          headerBackTitle: t("common.back"),
        }}
      />
      {tasksQuery.isLoading || (task && transcriptQuery.isLoading) ? (
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator />
          <Text className="text-body text-muted-foreground">
            {t("runs.transcript.loading")}
          </Text>
        </View>
      ) : (tasksQuery.error && !tasksQuery.data) ||
        (transcriptQuery.error && !transcriptQuery.data) ? (
        <StateMessage text={t("runs.transcript.loadError")}>
          <Button variant="outline" onPress={retry}>
            <Text>{t("issue.retry")}</Text>
          </Button>
        </StateMessage>
      ) : !taskId || !task ? (
        <StateMessage text={t("runs.transcript.missing")} />
      ) : (
        <RunTranscript
          task={task}
          items={transcriptQuery.data ?? []}
          header={
            <View className="flex-row items-start gap-3 rounded-lg border border-border bg-card px-3 py-3">
              <ActorAvatar type="agent" id={task.agent_id} size={32} showPresence />
              <View className="min-w-0 flex-1 gap-1">
                <ActorNameText
                  state={resolveActorName("agent", task.agent_id)}
                  className="text-body font-semibold text-foreground"
                />
                <Text className="text-caption text-muted-foreground" numberOfLines={2}>
                  {runTriggerLabel(task, t)}
                </Text>
                <View className="flex-row items-center gap-2">
                  <Text className={statusClass(task.status)}>
                    {t(`enum.taskStatus.${task.status}`)}
                  </Text>
                  {isCancellable ? (
                    <View className="flex-row items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5">
                      <View className="size-1.5 rounded-full bg-brand" />
                      <Text className="text-micro font-medium text-brand">
                        {t("runs.liveLog")}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <View className="items-end gap-1.5 shrink-0">
                <ContextReceiptButton wsId={wsId} taskId={task.id} />
                {isCancellable ? (
                  <RunCancelButton taskId={task.id} issueId={issueId} />
                ) : null}
              </View>
            </View>
          }
        />
      )}
    </View>
  );
}

function StateMessage({
  text,
  children,
}: {
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <View className="flex-1 items-center justify-center gap-4 px-8">
      <Text className="text-center text-body text-muted-foreground">{text}</Text>
      {children}
    </View>
  );
}

function statusClass(status: string): string {
  if (status === "failed") return "text-caption text-destructive";
  if (status === "running" || status === "dispatched") {
    return "text-caption text-brand";
  }
  return "text-caption text-muted-foreground";
}
