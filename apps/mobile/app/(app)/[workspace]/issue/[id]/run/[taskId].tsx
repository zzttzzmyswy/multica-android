/**
 * Dedicated full-screen execution transcript route:
 *   `/[workspace]/issue/[id]/run/[taskId]`
 *
 * Subscribes to the server's scoped `task:<taskId>` WebSocket stream via
 * `useRunTranscriptRealtime` for live `task:message` pushes while keeping
 * low-frequency polling as a disconnected fallback. Renders agent metadata,
 * live status, queued-agent switch button, per-run token usage breakdown,
 * admin-gated transcript purge with double confirmation, inline
 * `RunCancelButton` for active/deferred runs, diagnostics, and the
 * FlashList-backed `RunTranscript`.
 */
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { RunTranscript } from "@/components/issue/run-transcript";
import { RunCancelButton } from "@/components/issue/run-cancel-button";
import { ContextReceiptButton } from "@/components/issue/context-receipt-sheet";
import { SwitchQueuedAgentButton } from "@/components/issue/switch-queued-agent-sheet";
import { issueTasksOptions, taskUsageOptions } from "@/data/queries/issues";
import { runTranscriptMessagesOptions } from "@/data/queries/chat";
import { usePurgeTaskTranscript } from "@/data/mutations/issues";
import { useRunTranscriptRealtime } from "@/data/realtime/use-run-transcript-realtime";
import { useActorLookup } from "@/data/use-actor-name";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { actorNameText } from "@/lib/actor-name-state";
import { useTranslation } from "@/lib/i18n/react";
import { useTimeAgo } from "@/lib/time-ago";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { liveLogPollMs } from "@/lib/task-log-live";
import {
  isCancellableRunStatus,
  isRunTranscriptTaskId,
} from "@/lib/run-transcript";
import { runTriggerLabel } from "@/lib/run-trigger-label";
import { formatTokens } from "@/lib/usage-format";
import { formatUsd } from "@/lib/task-usage";
import { useCustomPricingStore } from "@/lib/custom-pricing-store";
import {
  buildUsageDetailRows,
  transcriptUsageSummary,
} from "@/lib/run-transcript-details";
import { canPurgeTaskTranscript } from "@/lib/queued-agent-switch";

export default function RunTranscriptRoute() {
  const params = useLocalSearchParams<{ id?: string; taskId?: string }>();
  const issueId = typeof params.id === "string" ? params.id : "";
  const taskId = isRunTranscriptTaskId(params.taskId) ? params.taskId : null;
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id);
  const { role } = useCurrentMemberRole();
  const { resolveActorName } = useActorLookup();
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const palette = useThemePalette();

  const [usageExpanded, setUsageExpanded] = useState(false);
  const [localPurge, setLocalPurge] = useState<{
    taskId: string;
    at: string;
    by: string;
  } | null>(null);

  const tasksQuery = useQuery(issueTasksOptions(wsId, issueId));
  const task = taskId
    ? tasksQuery.data?.find((candidate) => candidate.id === taskId)
    : undefined;
  const isCancellable = task ? isCancellableRunStatus(task.status) : false;

  const purge = task?.transcript_purged_at
    ? { at: task.transcript_purged_at, by: task.transcript_purged_by ?? "" }
    : localPurge && task && localPurge.taskId === task.id
      ? localPurge
      : null;

  const transcriptQuery = useQuery({
    ...runTranscriptMessagesOptions(task?.id),
    enabled: Boolean(task?.id) && !purge,
    refetchInterval: purge ? false : liveLogPollMs(isCancellable),
  });
  useRunTranscriptRealtime(issueId, task?.id, Boolean(task?.id) && !purge);

  const usageQuery = useQuery({
    ...taskUsageOptions(wsId, task?.id),
    enabled: Boolean(wsId && task?.id && task.usage === undefined),
  });

  const pricings = useCustomPricingStore((s) => s.pricings);
  const usage = useMemo(
    () => transcriptUsageSummary(task?.usage ?? usageQuery.data),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pricings` re-prices imperatively
    [task?.usage, usageQuery.data, pricings],
  );
  const usageRows = useMemo(
    () => (usage ? buildUsageDetailRows(usage, formatTokens, formatUsd) : null),
    [usage],
  );
  const cacheHitPercent = useMemo(() => {
    if (!usage) return null;
    const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
    if (prompt <= 0 || usage.cacheRead <= 0) return null;
    return `${Math.round((usage.cacheRead / prompt) * 100)}%`;
  }, [usage]);

  const purgeMutation = usePurgeTaskTranscript(issueId);
  const canPurge = canPurgeTaskTranscript({
    task,
    role,
    isLive: isCancellable,
    locallyPurged: Boolean(purge),
  });

  const confirmPurge = () => {
    if (!task || purgeMutation.isPending) return;
    Alert.alert(
      t("runs.transcript.purgeConfirmTitle"),
      t("runs.transcript.purgeConfirmBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("runs.transcript.purgeConfirmAction"),
          style: "destructive",
          onPress: () => {
            purgeMutation.mutate(task.id, {
              onSuccess: (res) => {
                setLocalPurge({
                  taskId: task.id,
                  at: res.transcript_purged_at ?? new Date().toISOString(),
                  by: res.transcript_purged_by || (userId ?? ""),
                });
                Alert.alert(t("runs.transcript.purgeDone"));
              },
              onError: () => {
                Alert.alert(t("runs.transcript.purgeFailed"));
              },
            });
          },
        },
      ],
    );
  };

  const retry = () => {
    void tasksQuery.refetch();
    if (task && !purge) void transcriptQuery.refetch();
  };

  const purgedByName = purge?.by
    ? actorNameText(resolveActorName("member", purge.by))
    : "";

  const purgedBanner = purge ? (
    <View className="flex-row items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3">
      <Ionicons
        name="trash-outline"
        size={16}
        color={palette.mutedForeground}
        style={{ marginTop: 1 }}
      />
      <Text className="flex-1 text-caption text-muted-foreground">
        {purgedByName
          ? t("runs.transcript.purgedBy", {
              name: purgedByName,
              time: timeAgo(purge.at),
            })
          : t("runs.transcript.purgedNoName", { time: timeAgo(purge.at) })}
      </Text>
    </View>
  ) : null;

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: t("runs.transcript.title"),
          headerBackTitle: t("common.back"),
        }}
      />
      {tasksQuery.isLoading || (task && !purge && transcriptQuery.isLoading) ? (
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator />
          <Text className="text-body text-muted-foreground">
            {t("runs.transcript.loading")}
          </Text>
        </View>
      ) : (tasksQuery.error && !tasksQuery.data) ||
        (!purge && transcriptQuery.error && !transcriptQuery.data) ? (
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
          purgedBanner={purgedBanner}
          header={
            <View className="gap-2.5">
              <View className="flex-row items-start gap-3 rounded-lg border border-border bg-card px-3 py-3">
                <ActorAvatar
                  type="agent"
                  id={task.agent_id}
                  size={32}
                  showPresence
                />
                <View className="min-w-0 flex-1 gap-1">
                  <ActorNameText
                    state={resolveActorName("agent", task.agent_id)}
                    className="text-body font-semibold text-foreground"
                  />
                  <Text
                    className="text-caption text-muted-foreground"
                    numberOfLines={2}
                  >
                    {runTriggerLabel(task, t)}
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-2">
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
                  <SwitchQueuedAgentButton task={task} issueId={issueId} />
                  {isCancellable ? (
                    <RunCancelButton taskId={task.id} issueId={issueId} />
                  ) : null}
                  {canPurge ? (
                    <Pressable
                      onPress={confirmPurge}
                      disabled={purgeMutation.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={t("runs.transcript.purgeLog")}
                      className="flex-row items-center gap-1 rounded-md border border-destructive/30 px-2 py-1 active:bg-destructive/10 disabled:opacity-50"
                    >
                      {purgeMutation.isPending ? (
                        <ActivityIndicator
                          size="small"
                          color={palette.destructive}
                        />
                      ) : (
                        <Ionicons
                          name="trash-outline"
                          size={12}
                          color={palette.destructive}
                        />
                      )}
                      <Text className="text-caption font-medium text-destructive">
                        {t("runs.transcript.purgeLog")}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {usage && usageRows ? (
                <View className="rounded-lg border border-border bg-card overflow-hidden">
                  <Pressable
                    onPress={() => setUsageExpanded((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: usageExpanded }}
                    className="flex-row items-center gap-2 px-3 py-2.5 active:bg-secondary"
                  >
                    <Ionicons
                      name="cash-outline"
                      size={14}
                      color={palette.mutedForeground}
                    />
                    <Text className="text-caption font-medium text-foreground tabular-nums">
                      {formatTokens(usage.tokens)}
                    </Text>
                    <Text className="text-caption text-muted-foreground">·</Text>
                    <Text className="text-caption text-muted-foreground tabular-nums">
                      {formatUsd(usage.cost)}
                    </Text>
                    {cacheHitPercent ? (
                      <View className="rounded-full bg-secondary px-1.5 py-0.5">
                        <Text className="text-micro text-muted-foreground tabular-nums">
                          {t("runs.transcript.cacheHit", {
                            percent: cacheHitPercent,
                          })}
                        </Text>
                      </View>
                    ) : null}
                    <View className="flex-1" />
                    {usage.models.length > 0 ? (
                      <Text
                        numberOfLines={1}
                        className="max-w-[120px] text-micro text-muted-foreground"
                      >
                        {usage.models.join(", ")}
                      </Text>
                    ) : null}
                    <Ionicons
                      name={usageExpanded ? "chevron-up" : "chevron-down"}
                      size={14}
                      color={palette.mutedForeground}
                    />
                  </Pressable>
                  {usageExpanded ? (
                    <View className="border-t border-border px-3 py-2 gap-1.5">
                      {usageRows.map((row) => (
                        <View
                          key={row.labelKey}
                          className="flex-row items-center justify-between gap-2"
                        >
                          <Text className="text-caption text-muted-foreground">
                            {t(row.labelKey)}
                          </Text>
                          <Text className="text-caption font-medium text-foreground tabular-nums">
                            {row.value}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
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
