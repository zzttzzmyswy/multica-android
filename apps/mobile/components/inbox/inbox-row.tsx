/**
 * Inbox row content — the visual half, no gesture wrapping. Pulled out of
 * (tabs)/inbox.tsx so swipeable-inbox-row.tsx can wrap it with the gesture
 * recognizer without duplicating layout. Keep this file purely presentational
 * — the swipe and the press behaviour live in the wrapper.
 *
 * Visual structure mirrors web's InboxListItem
 * (packages/views/inbox/components/inbox-list-item.tsx). Per
 * apps/mobile/CLAUDE.md "Visual alignment is baseline":
 *   - Right column stacks vertically: status icon on top row, time on bottom.
 *   - Secondary line uses the type-aware `InboxDetailLabel`, not raw body.
 */
import { memo } from "react";
import { Pressable, View } from "react-native";
import type { InboxItem } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { InboxDetailLabel } from "@/components/inbox/detail-label";
import { IssueAgentActivityIndicator } from "@/components/issue/issue-agent-activity-indicator";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import {
  useStatusCatalogContext,
  type IssueStatusesValue,
} from "@/data/actor-display-context";
import { getInboxDisplayTitle } from "@/lib/inbox-display";
import { useTimeAgo } from "@/lib/time-ago";
import { cn } from "@/lib/utils";

interface Props {
  item: InboxItem;
  onPress: () => void;
  /** Long-press opens the row's action menu (archive / mark-unread). */
  onLongPress?: () => void;
  /**
   * Rendered inside the archived sub-view. Archived rows deliberately render
   * as read — matching web's `showUnread = item.read !== true &&
   * !isArchivedView` (packages/views/inbox/components/inbox-list-item.tsx:69):
   * archiving leaves `read` untouched so unarchiving restores the real state,
   * and the unread count excludes archived items, so an unread dot there
   * would mark something the badge never counts.
   */
  archived?: boolean;
}

export const InboxRow = memo(function InboxRow(props: Props) {
  const sharedStatus = useStatusCatalogContext();
  if (sharedStatus) {
    return <InboxRowView {...props} statusCatalog={sharedStatus} />;
  }
  return <InboxRowStandalone {...props} />;
});

function InboxRowStandalone(props: Props) {
  const statusCatalog = useIssueStatuses();
  return <InboxRowView {...props} statusCatalog={statusCatalog} />;
}

function InboxRowView({
  item,
  onPress,
  onLongPress,
  archived,
  statusCatalog,
}: Props & { statusCatalog: IssueStatusesValue }) {
  const timeAgo = useTimeAgo();
  const isUnread = !archived && !item.read;
  const displayTitle = getInboxDisplayTitle(item);
  const actorType = item.actor_type ?? item.recipient_type;
  const actorId = item.actor_id ?? item.recipient_id;
  const statusEntry = item.issue_status
    ? statusCatalog.entryOf(item.issue_status)
    : undefined;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      className={cn(
        "px-4 py-3.5 active:bg-secondary",
        isUnread ? "bg-brand/5" : "bg-background",
      )}
    >
      <View className="flex-row gap-3">
        <ActorAvatar type={actorType} id={actorId} size={36} showPresence />
        <View className="flex-1 min-w-0">
          {/* Top row: [unread dot + title] (left) | [status icon] (right) */}
          <View className="flex-row items-center gap-2">
            <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
              {isUnread ? (
                <View className="size-1.5 rounded-full bg-brand shrink-0" />
              ) : null}
              <Text
                className={cn(
                  "flex-1 text-body-lg",
                  isUnread
                    ? "font-semibold text-foreground"
                    : "text-foreground",
                )}
                numberOfLines={2}
              >
                {displayTitle}
              </Text>
            </View>
            {item.issue_status ? (
              <StatusIcon
                status={item.issue_status}
                category={statusEntry?.category}
                color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
                size={14}
              />
            ) : null}
          </View>
          {/* Bottom row: [type-aware detail label] (left) |
              [agent activity] [time] (right). Detail label mirrors web
              InboxDetailLabel — same per-type wording (Mentioned / Set status
              to ... / Assigned to ... / etc), not the raw markdown body. */}
          <View className="flex-row items-center gap-2 mt-0.5">
            <View className="flex-1 min-w-0">
              <InboxDetailLabel
                item={item}
                className="text-muted-foreground"
              />
            </View>
            <View className="flex-row items-center gap-1.5 shrink-0">
              {/* Badge only, no drill-down — mirrors web's
                  `hoverCard={false}` inbox variant. "An agent is on this" is
                  worth knowing while triaging; the row already navigates to
                  the issue, where the detail page owns the task list.
                  Guarded on `issue_id` because a notification row may carry
                  none, and an empty id would collect every chat- and
                  autopilot-spawned task in the workspace. */}
              {item.issue_id ? (
                <IssueAgentActivityIndicator issueId={item.issue_id} />
              ) : null}
              <Text
                className="shrink-0 text-caption text-muted-foreground"
              >
                {timeAgo(item.created_at)}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Pressable>
  );
}
