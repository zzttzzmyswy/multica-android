/**
 * Multica 1.0 Inbox "Waiting" tab list.
 *
 * Renders issues whose agent stopped until a condition, sub-issues, blockers,
 * or scheduled time resumes it. Uses a single `FlashList`, reuses
 * `RefreshErrorBanner` for non-destructive reload failures, and drives zero
 * per-row timers (the single boundary timer lives in `useV1WaitingIssues`).
 */
import { memo, useCallback, useMemo } from "react";
import { Pressable, RefreshControl, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { RefreshErrorBanner } from "@/components/ui/refresh-error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusIcon } from "@/components/ui/status-icon";
import { Text } from "@/components/ui/text";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { useWakeupText } from "@/lib/use-wakeup-text";
import type { V1InboxWaitingEntry } from "@/lib/v1-inbox-sections";
import { formatWaitingReason } from "@/lib/v1-waiting";
import type { WakeupTextDeps } from "@/lib/wakeup-presentation";

function extractWaitingKey(entry: V1InboxWaitingEntry): string {
  return entry.issue_id;
}

function WaitingSeparator() {
  return <View className="h-px bg-border ml-16" />;
}

const CONTENT_STYLE = { paddingBottom: 24 } as const;

export interface InboxWaitingListProps {
  entries: readonly V1InboxWaitingEntry[];
  isLoading: boolean;
  isRefetching: boolean;
  error: unknown;
  failed: boolean;
  onRetry: () => void;
  onPressIssue: (issueId: string) => void;
}

export function InboxWaitingList({
  entries,
  isLoading,
  isRefetching,
  error,
  failed,
  onRetry,
  onPressIssue,
}: InboxWaitingListProps) {
  const { t } = useTranslation();
  const wakeupDeps = useWakeupText(true);
  const now = useMemo(() => (entries ? new Date() : new Date()), [entries]);

  const renderItem = useCallback(
    ({ item }: { item: V1InboxWaitingEntry }) => (
      <WaitingRow
        entry={item}
        wakeupDeps={wakeupDeps}
        now={now}
        onPress={onPressIssue}
      />
    ),
    [wakeupDeps, now, onPressIssue],
  );

  const refreshControl = useMemo(
    () => <RefreshControl refreshing={isRefetching} onRefresh={onRetry} />,
    [isRefetching, onRetry],
  );

  if (isLoading && entries.length === 0) {
    return (
      <View className="px-4 pt-4 gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <View key={i} className="flex-row gap-3">
            <Skeleton className="size-9 rounded-full" />
            <View className="flex-1 gap-2 pt-1">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </View>
          </View>
        ))}
      </View>
    );
  }

  if (failed && entries.length === 0) {
    return (
      <View className="px-4 gap-3 pt-4">
        <Text className="text-body text-destructive">
          {t("inbox.waiting.loadError")}
          {error instanceof Error ? error.message : t("common.unknownError")}
        </Text>
        <Button variant="outline" onPress={onRetry}>
          <Text>{t("workspace.retry")}</Text>
        </Button>
      </View>
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon="hourglass-outline"
        title={t("inbox.waiting.viewEmpty")}
        description={t("inbox.waiting.viewEmptyDescription")}
        className="flex-1"
      />
    );
  }

  return (
    <View className="flex-1">
      {error ? (
        <RefreshErrorBanner retrying={isRefetching} onRetry={onRetry} />
      ) : null}
      <FlashList
        data={entries as V1InboxWaitingEntry[]}
        keyExtractor={extractWaitingKey}
        ItemSeparatorComponent={WaitingSeparator}
        drawDistance={450}
        maxItemsInRecyclePool={16}
        contentContainerStyle={CONTENT_STYLE}
        renderItem={renderItem}
        refreshControl={refreshControl}
      />
    </View>
  );
}

const WaitingRow = memo(function WaitingRow({
  entry,
  wakeupDeps,
  now,
  onPress,
}: {
  entry: V1InboxWaitingEntry;
  wakeupDeps: WakeupTextDeps;
  now: Date;
  onPress: (issueId: string) => void;
}) {
  const palette = useThemePalette();
  const statusCatalog = useIssueStatuses();
  const title =
    entry.issue_title ||
    entry.item?.issue_title ||
    entry.item?.title ||
    entry.issue_identifier ||
    entry.issue_id;
  const identifier =
    entry.issue_identifier ||
    entry.item?.issue_identifier ||
    entry.item?.details?.issue_identifier ||
    "";
  const status = entry.issue_status ?? entry.item?.issue_status ?? null;
  const statusEntry = status ? statusCatalog.entryOf(status) : undefined;
  const reason = formatWaitingReason(entry, wakeupDeps, now);
  const iconName =
    entry.kind === "event" ? "notifications-outline" : "time-outline";

  return (
    <Pressable
      onPress={() => onPress(entry.issue_id)}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={reason}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-secondary"
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
        <Ionicons name={iconName} size={16} color={palette.mutedForeground} />
      </View>
      <View className="flex-1 gap-0.5 min-w-0">
        <View className="flex-row items-center gap-1.5">
          {status ? (
            <StatusIcon
              status={status}
              category={statusEntry?.category}
              color={
                statusEntry?.is_system
                  ? undefined
                  : (statusEntry?.color ?? undefined)
              }
              size={14}
            />
          ) : null}
          {identifier ? (
            <Text className="shrink-0 text-caption text-muted-foreground">
              {identifier}
            </Text>
          ) : null}
          <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
            {title}
          </Text>
        </View>
        <Text
          className="text-caption text-muted-foreground"
          numberOfLines={1}
        >
          {reason}
        </Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={14}
        color={palette.mutedForeground}
      />
    </Pressable>
  );
});
