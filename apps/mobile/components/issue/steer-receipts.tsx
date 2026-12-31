/**
 * Steer badge & per-run delivery receipt rows for comments appended to a
 * running agent turn (MUL steer / supplement flow). Mirrors web
 * `packages/views/issues/components/steer-receipts.tsx`.
 *
 * Callers gate mounting on `hasCommentSupplementReceipts(entry)` so ordinary
 * timeline comments mount zero extra hooks or query observers.
 */
import { memo, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { CommentSupplementReceipt, TimelineEntry } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { api } from "@/data/api";
import { issueTasksOptions } from "@/data/queries/issues";
import {
  useCreateComment,
  useRetryTaskSupplement,
} from "@/data/mutations/issues";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { actorNameText } from "@/lib/actor-name-state";
import {
  commentSupplementReceipts,
  formatSteerAgentNames,
  isSupplementInFlight,
  isTerminalTaskStatus,
  resolveSupplementFailure,
} from "@/lib/run-steering";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTimelineShared } from "./timeline-shared-context";

function useReceiptTaskAndName(
  issueId: string,
  receipt: CommentSupplementReceipt,
) {
  const shared = useTimelineShared();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const fallbackLookup = useActorLookup();
  const resolveActorName = shared
    ? shared.actorLookup.resolveActorName
    : fallbackLookup.resolveActorName;

  const { data: task } = useQuery({
    ...issueTasksOptions(wsId, issueId),
    enabled: Boolean(wsId && issueId),
    select: (tasks) => tasks.find((candidate) => candidate.id === receipt.task_id),
  });
  const agentId = receipt.agent_id || task?.agent_id;
  const name = agentId ? actorNameText(resolveActorName("agent", agentId)) : "";
  return { name, agentId, task };
}

/** "Added to Lambda's run": compact badge shown in the comment header. */
export const SteerBadge = memo(function SteerBadge({
  issueId,
  entry,
}: {
  issueId: string;
  entry: TimelineEntry;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackLocale = useIntlLocale();
  const fallbackLookup = useActorLookup();
  const fallbackPalette = useThemePalette();

  const receipts = useMemo(() => commentSupplementReceipts(entry), [entry]);
  if (receipts.length === 0) return null;

  const locale = shared ? shared.intlLocale : fallbackLocale;
  const resolveActorName = shared
    ? shared.actorLookup.resolveActorName
    : fallbackLookup.resolveActorName;
  const palette = shared ? shared.palette : fallbackPalette;

  const allHaveAgentId = receipts.every((r) => Boolean(r.agent_id));
  if (!allHaveAgentId) {
    return (
      <LegacySteerBadge
        issueId={issueId}
        receipt={receipts[0]!}
        color={palette.mutedForeground}
      />
    );
  }

  const names = formatSteerAgentNames(
    locale,
    receipts.map((r) => actorNameText(resolveActorName("agent", r.agent_id!)) || r.agent_id!),
  );
  if (!names) return null;

  return (
    <View className="flex-row items-center gap-1 self-start rounded-full bg-secondary px-2 py-0.5">
      <Ionicons
        name="return-down-forward-outline"
        size={11}
        color={palette.mutedForeground}
      />
      <Text
        numberOfLines={1}
        className="text-micro text-muted-foreground"
      >
        {t("inlineRun.steerBadge", { names })}
      </Text>
    </View>
  );
});

function LegacySteerBadge({
  issueId,
  receipt,
  color,
}: {
  issueId: string;
  receipt: CommentSupplementReceipt;
  color: string;
}) {
  const { t } = useTranslation();
  const { name } = useReceiptTaskAndName(issueId, receipt);
  if (!name) return null;
  return (
    <View className="flex-row items-center gap-1 self-start rounded-full bg-secondary px-2 py-0.5">
      <Ionicons name="return-down-forward-outline" size={11} color={color} />
      <Text numberOfLines={1} className="text-micro text-muted-foreground">
        {t("inlineRun.steerBadge", { names: name })}
      </Text>
    </View>
  );
}

/** One delivery status row per running turn the comment steered. */
export const SteerReceipts = memo(function SteerReceipts({
  issueId,
  entry,
}: {
  issueId: string;
  entry: TimelineEntry;
}) {
  const receipts = useMemo(() => commentSupplementReceipts(entry), [entry]);
  if (receipts.length === 0) return null;

  return (
    <View className="mt-1 gap-1.5">
      {receipts.map((receipt) => (
        <SteerReceiptRow
          key={receipt.task_id}
          issueId={issueId}
          entry={entry}
          receipt={receipt}
        />
      ))}
    </View>
  );
});

function SteerReceiptRow({
  issueId,
  entry,
  receipt,
}: {
  issueId: string;
  entry: TimelineEntry;
  receipt: CommentSupplementReceipt;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackPalette = useThemePalette();
  const palette = shared ? shared.palette : fallbackPalette;
  const { name, agentId, task } = useReceiptTaskAndName(issueId, receipt);

  const retry = useRetryTaskSupplement(issueId);
  const resend = useCreateComment(issueId);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  const terminal = isTerminalTaskStatus(task?.status);
  const inFlight = isSupplementInFlight(receipt);
  const displayName = name || agentId?.slice(0, 8) || "Agent";

  const handleRetry = () => {
    if (retry.isPending) return;
    retry.mutate(
      { taskId: receipt.task_id, commentId: entry.id },
      {
        onError: () => {
          Alert.alert(t("inlineRun.supplementRetryFailed"));
        },
      },
    );
  };

  // Only this receipt's agent missed the message: query trigger preview and
  // suppress every other agent so resending as a new comment only triggers the
  // agent that missed it (matching web `steer-receipts.tsx`).
  const handleResendToAgent = async () => {
    if (resending || resend.isPending) return;
    const content = entry.content ?? "";
    const parentId = entry.parent_id ?? undefined;
    if (!agentId || !content.trim()) {
      Alert.alert(t("inlineRun.steerResendFailed"));
      return;
    }
    setResending(true);
    try {
      const preview = await api.previewCommentTriggers(issueId, content, {
        parentId,
      });
      if (!preview.agents.some((agent) => agent.id === agentId)) {
        throw new Error("recipient unavailable");
      }
      const suppressAgentIds = preview.agents
        .filter((agent) => agent.id !== agentId)
        .map((agent) => agent.id);
      await resend.mutateAsync({
        content,
        parentId,
        suppressAgentIds:
          suppressAgentIds.length > 0 ? suppressAgentIds : undefined,
      });
      setResent(true);
    } catch {
      Alert.alert(t("inlineRun.steerResendFailed"));
    } finally {
      setResending(false);
    }
  };

  if (inFlight && !terminal) {
    return (
      <View className="flex-row items-center gap-1.5">
        <ActivityIndicator size="small" color={palette.mutedForeground} />
        <Text className="text-caption text-muted-foreground">
          {t("inlineRun.steerWaiting", { name: displayName })}
        </Text>
      </View>
    );
  }

  if (receipt.status === "delivered") {
    return (
      <View className="flex-row items-center gap-1.5">
        <Ionicons
          name="checkmark-circle-outline"
          size={14}
          color={palette.success}
        />
        <Text className="text-caption text-muted-foreground">
          {t("inlineRun.steerRead", { name: displayName })}
        </Text>
      </View>
    );
  }

  const { reasonKey, canRetry } = resolveSupplementFailure(receipt, terminal);
  const reason = t(reasonKey);

  return (
    <View className="gap-1.5 rounded-lg border border-destructive/25 bg-destructive/5 px-2.5 py-2">
      <View className="flex-row items-start gap-1.5">
        <Ionicons
          name="alert-circle-outline"
          size={14}
          color={palette.destructive}
          style={{ marginTop: 1 }}
        />
        <Text className="flex-1 text-caption text-destructive">
          {t("inlineRun.steerNotReceived", { name: displayName, reason })}
        </Text>
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        {canRetry ? (
          <Pressable
            onPress={handleRetry}
            disabled={retry.isPending}
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 active:bg-secondary disabled:opacity-50"
          >
            {retry.isPending ? (
              <ActivityIndicator size="small" color={palette.foreground} />
            ) : (
              <Ionicons
                name="refresh-outline"
                size={12}
                color={palette.foreground}
              />
            )}
            <Text className="text-caption font-medium text-foreground">
              {t("inlineRun.supplementRetry")}
            </Text>
          </Pressable>
        ) : null}
        {!resent ? (
          <Pressable
            onPress={() => void handleResendToAgent()}
            disabled={resending || resend.isPending}
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 active:bg-secondary disabled:opacity-50"
          >
            {resending || resend.isPending ? (
              <ActivityIndicator size="small" color={palette.foreground} />
            ) : (
              <Ionicons
                name="return-down-forward-outline"
                size={12}
                color={palette.foreground}
              />
            )}
            <Text className="text-caption font-medium text-foreground">
              {t("inlineRun.steerResend")}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
