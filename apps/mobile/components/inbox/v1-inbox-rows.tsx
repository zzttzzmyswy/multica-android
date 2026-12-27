/**
 * Presentational row components for the Multica 1.0 Inbox single-FlashList
 * layout: section headers (Needs me / Updates / Working), Needs me caught-up
 * card, Workspace others collapsible subgroup header, and compact / standard
 * Working rows.
 */
import { memo } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { InboxItem } from "@multica/core/types";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { Text } from "@/components/ui/text";
import { IssueAgentActivityIndicator } from "@/components/issue/issue-agent-activity-indicator";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { getInboxDisplayTitle } from "@/lib/inbox-display";
import { useTimeAgo } from "@/lib/time-ago";
import type {
  V1InboxWorkingEntry,
  V1InboxWorkingScope,
} from "@/lib/v1-inbox-sections";
import { cn } from "@/lib/utils";

export const V1SectionHeader = memo(function V1SectionHeader({
  section,
  count,
  collapsed,
  scope,
  onToggleCollapse,
  onOpenSettings,
}: {
  section: "needs_me" | "updates" | "working";
  count: number;
  collapsed?: boolean;
  scope?: V1InboxWorkingScope;
  onToggleCollapse?: () => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const title =
    section === "needs_me"
      ? t("inbox.v1.needsMeTitle")
      : section === "updates"
        ? t("inbox.v1.updatesTitle")
        : t("inbox.v1.workingTitle");

  if (section === "working") {
    return (
      <View className="flex-row items-center justify-between px-4 pt-3 pb-1.5 bg-background border-t border-border/60">
        <Pressable
          onPress={onToggleCollapse}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={
            collapsed
              ? t("inbox.v1.workingExpandAria")
              : t("inbox.v1.workingCollapseAria")
          }
          className="flex-row items-center gap-1.5 flex-1 active:opacity-70"
        >
          <Ionicons
            name={collapsed ? "chevron-forward" : "chevron-down"}
            size={14}
            color={palette.mutedForeground}
          />
          <Text className="text-caption font-semibold text-muted-foreground uppercase tracking-wider">
            {title}
          </Text>
          <Text className="text-caption text-muted-foreground tabular-nums">
            {count}
          </Text>
          {scope === "workspace" ? (
            <View className="rounded-full bg-secondary px-1.5 py-0.5 ml-1">
              <Text className="text-micro font-medium text-muted-foreground">
                {t("inbox.v1.workingScopeAllBadge")}
              </Text>
            </View>
          ) : null}
        </Pressable>
        {onOpenSettings ? (
          <Pressable
            onPress={onOpenSettings}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t("inbox.v1.workingDisplaySettings")}
            className="h-7 w-7 items-center justify-center rounded-md active:bg-secondary"
          >
            <Ionicons
              name="options-outline"
              size={15}
              color={palette.mutedForeground}
            />
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View
      className={cn(
        "flex-row items-center gap-1.5 px-4 pt-3 pb-1.5 bg-background",
        section === "updates" ? "border-t border-border/60" : undefined,
      )}
    >
      <Text className="text-caption font-semibold text-muted-foreground uppercase tracking-wider">
        {title}
      </Text>
      <Text className="text-caption text-muted-foreground tabular-nums">
        {count}
      </Text>
    </View>
  );
});

export const V1NeedsMeCaughtUpCard = memo(function V1NeedsMeCaughtUpCard() {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <View className="mx-4 my-2 flex-row items-center gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-3">
      <View className="h-8 w-8 items-center justify-center rounded-full bg-brand/10">
        <Ionicons
          name="checkmark-circle-outline"
          size={18}
          color={palette.primary}
        />
      </View>
      <View className="flex-1 min-w-0">
        <Text className="text-label font-medium text-foreground">
          {t("inbox.v1.needsMeCaughtUp")}
        </Text>
        <Text className="text-caption text-muted-foreground mt-0.5">
          {t("inbox.v1.needsMeCaughtUpHint")}
        </Text>
      </View>
    </View>
  );
});

export const V1WorkingSubgroupHeader = memo(function V1WorkingSubgroupHeader({
  count,
  collapsed,
  onToggle,
}: {
  count: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={8}
      accessibilityRole="button"
      className="flex-row items-center gap-1.5 px-4 pt-2 pb-1 active:opacity-70"
    >
      <Ionicons
        name={collapsed ? "chevron-forward" : "chevron-down"}
        size={13}
        color={palette.mutedForeground}
      />
      <Text className="text-caption font-medium text-muted-foreground">
        {t("inbox.v1.workingWorkspaceOthers")}
      </Text>
      <Text className="text-caption text-muted-foreground tabular-nums">
        {count}
      </Text>
    </Pressable>
  );
});

export const V1WorkingRow = memo(function V1WorkingRow({
  entry,
  compact,
  onPressIssue,
  onPressInboxItem,
  onLongPressInboxItem,
}: {
  entry: V1InboxWorkingEntry;
  compact: boolean;
  onPressIssue: (issueId: string) => void;
  onPressInboxItem: (item: InboxItem) => void;
  onLongPressInboxItem: (item: InboxItem) => void;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const statusCatalog = useIssueStatuses();
  const isInbox = entry.kind === "inbox";
  const showUnread = isInbox && entry.item.read !== true;
  const title = isInbox
    ? getInboxDisplayTitle(entry.item)
    : (entry.issueTitle || entry.issueIdentifier || entry.issueId);
  const identifier = isInbox
    ? (entry.issueIdentifier ??
      entry.item.issue_identifier ??
      entry.item.details?.issue_identifier ??
      "")
    : (entry.issueIdentifier ?? "");
  const status = entry.status ?? "running";
  const isQueued = status === "queued";
  const createdAt = isInbox
    ? (entry.taskCreatedAt ?? entry.item.created_at)
    : entry.createdAt;
  const actorType = entry.agentId
    ? ("agent" as const)
    : isInbox
      ? (entry.item.actor_type ?? entry.item.recipient_type)
      : null;
  const actorId = entry.agentId
    ? entry.agentId
    : isInbox
      ? (entry.item.actor_id ?? entry.item.recipient_id)
      : null;
  const issueStatus = entry.issueStatus ?? (isInbox ? entry.item.issue_status : null);
  const statusEntry = issueStatus
    ? statusCatalog.entryOf(issueStatus)
    : undefined;

  const handlePress = () => {
    if (isInbox) onPressInboxItem(entry.item);
    else onPressIssue(entry.issueId);
  };
  const handleLongPress = isInbox
    ? () => onLongPressInboxItem(entry.item)
    : undefined;

  if (compact) {
    return (
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        accessibilityRole="button"
        accessibilityLabel={title}
        className="flex-row items-center gap-2.5 px-4 py-2 active:bg-secondary"
      >
        {actorType && actorId ? (
          <View className={isQueued ? "opacity-60" : undefined}>
            <ActorAvatar type={actorType} id={actorId} size={22} showPresence />
          </View>
        ) : (
          <View className="h-[22px] w-[22px] rounded-full bg-muted" />
        )}
        {showUnread ? (
          <View className="size-1.5 rounded-full bg-brand shrink-0" />
        ) : null}
        <Text
          className={cn(
            "flex-1 text-label",
            showUnread
              ? "font-semibold text-foreground"
              : isQueued
                ? "text-muted-foreground"
                : "text-foreground",
          )}
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text className="shrink-0 text-caption text-muted-foreground tabular-nums">
          {isQueued
            ? t("inbox.v1.workingQueued")
            : createdAt
              ? timeAgo(createdAt)
              : ""}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      onLongPress={handleLongPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-secondary"
    >
      {actorType && actorId ? (
        <View className={isQueued ? "opacity-60" : undefined}>
          <ActorAvatar type={actorType} id={actorId} size={32} showPresence />
        </View>
      ) : (
        <View className="h-8 w-8 items-center justify-center rounded-full bg-muted">
          {issueStatus ? (
            <StatusIcon
              status={issueStatus}
              category={statusEntry?.category}
              color={
                statusEntry?.is_system
                  ? undefined
                  : (statusEntry?.color ?? undefined)
              }
              size={14}
            />
          ) : null}
        </View>
      )}
      <View className="flex-1 min-w-0 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          {showUnread ? (
            <View className="size-1.5 rounded-full bg-brand shrink-0" />
          ) : null}
          <Text
            className={cn(
              "flex-1 text-body",
              showUnread
                ? "font-semibold text-foreground"
                : "text-foreground",
            )}
            numberOfLines={1}
          >
            {title}
          </Text>
          {issueStatus ? (
            <StatusIcon
              status={issueStatus}
              category={statusEntry?.category}
              color={
                statusEntry?.is_system
                  ? undefined
                  : (statusEntry?.color ?? undefined)
              }
              size={14}
            />
          ) : null}
        </View>
        <View className="flex-row items-center justify-between gap-2">
          <Text
            className="text-caption text-muted-foreground shrink-0"
            numberOfLines={1}
          >
            {identifier}
          </Text>
          <View className="flex-row items-center gap-1.5 shrink-0">
            <IssueAgentActivityIndicator issueId={entry.issueId} />
            <Text className="text-caption text-muted-foreground tabular-nums">
              {isQueued
                ? t("inbox.v1.workingQueued")
                : createdAt
                  ? timeAgo(createdAt)
                  : ""}
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
});
