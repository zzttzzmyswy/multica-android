/**
 * Mobile InboxDetailLabel — type-aware second-line for inbox rows.
 *
 * Mirrors packages/views/inbox/components/inbox-detail-label.tsx exactly:
 * for each InboxItemType the user sees the same label they would see on
 * web/desktop. This is a Behavioral parity concern — if web shows "Set
 * status to ✓ Done", mobile must show "Set status to ✓ Done" (rendered
 * with mobile primitives, not the literal HTML).
 *
 * Web is i18n-driven (useT). Mobile v1 is English-only; when mobile ships
 * i18n, mirror the namespace structure.
 */
import { memo, useCallback } from "react";
import { View } from "react-native";
import type {
  InboxItem,
  InboxItemType,
  IssuePriority,
  IssueStatus,
} from "@multica/core/types";
import { ISSUE_DATE_SHORT, formatIssueDate } from "@/lib/format-date";
import { Text } from "@/components/ui/text";
import { StatusIcon } from "@/components/ui/status-icon";
import { PriorityIcon } from "@/components/ui/priority-icon";
import { useActorLookup } from "@/data/use-actor-name";
import {
  useActorLookupContext,
  useStatusCatalogContext,
  type ActorLookupValue,
  type IssueStatusesValue,
} from "@/data/actor-display-context";
import { isIssueStatusCategory } from "@/lib/issue-status-catalog";
import { actorNameText } from "@/lib/actor-name-state";
import { cn } from "@/lib/utils";
import { issuePriorityLabel } from "@/lib/issue-status";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";

export function typeLabel(
  t: (id: string) => string,
  type: InboxItemType,
): string {
  return t(`inbox.type.${type}`);
}

// due_date is a calendar day — format timezone-safely (no offset day shift)
// and in the active app locale.
function shortDate(dateStr: string, locale: string): string {
  return formatIssueDate(dateStr, ISSUE_DATE_SHORT, locale);
}

function singleLine(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export const InboxDetailLabel = memo(function InboxDetailLabel(props: {
  item: InboxItem;
  className?: string;
}) {
  const sharedLookup = useActorLookupContext();
  const sharedStatus = useStatusCatalogContext();
  if (sharedLookup && sharedStatus) {
    return (
      <InboxDetailLabelView
        {...props}
        resolveActorName={sharedLookup.resolveActorName}
        statusCatalog={sharedStatus}
      />
    );
  }
  return <InboxDetailLabelStandalone {...props} />;
});

function InboxDetailLabelStandalone(props: {
  item: InboxItem;
  className?: string;
}) {
  const { resolveActorName } = useActorLookup();
  const statusCatalog = useIssueStatuses();
  return (
    <InboxDetailLabelView
      {...props}
      resolveActorName={resolveActorName}
      statusCatalog={statusCatalog}
    />
  );
}

function InboxDetailLabelView({
  item,
  className,
  resolveActorName,
  statusCatalog,
}: {
  item: InboxItem;
  className?: string;
  resolveActorName: ActorLookupValue["resolveActorName"];
  statusCatalog: IssueStatusesValue;
}) {
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();
  const statusLabel = useCallback(
    (statusKey: string): string => {
      if (isIssueStatusCategory(statusKey)) {
        return t(`enum.status.${statusKey}`);
      }
      return statusCatalog.entryOf(statusKey)?.name ?? statusKey;
    },
    [t, statusCatalog],
  );
  const details = item.details ?? {};

  // Cases with inline icons → Row layout.
  if (item.type === "status_changed" && details.to) {
    const status = details.to as IssueStatus;
    const statusEntry = statusCatalog.entryOf(status);
    return (
      <View className={cn("flex-row items-center gap-1", className)}>
        <Text className="text-caption text-muted-foreground">{t("inbox.setStatusTo")}</Text>
        <StatusIcon
          status={status}
          category={statusEntry?.category}
          color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
          size={12}
        />
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {statusLabel(status)}
        </Text>
      </View>
    );
  }

  if (item.type === "priority_changed" && details.to) {
    const priority = details.to as IssuePriority;
    return (
      <View className={cn("flex-row items-center gap-1", className)}>
        <Text className="text-caption text-muted-foreground">{t("inbox.setPriorityTo")}</Text>
        <PriorityIcon priority={priority} size={12} />
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {issuePriorityLabel(priority)}
        </Text>
      </View>
    );
  }

  // Single-string cases.
  const text = (() => {
    switch (item.type) {
      case "issue_assigned":
      case "assignee_changed": {
        if (!details.new_assignee_id) return typeLabel(t, item.type);
        // A name nested inside a SENTENCE ("Assigned to {{name}}") cannot take
        // a skeleton: a load mark mid-sentence tears the sentence apart, and
        // the template would read "Assigned to" with nothing after it. So the
        // whole clause is withheld and the row falls back to the item-type
        // label — 「Assigned」 — which is true on its own and is exactly what
        // the unassigned branch below already shows for the same event with no
        // actor. Chosen over inventing an anonymous phrasing ("Assigned to
        // someone") because that would assert a count of one actor the client
        // has not verified.
        const name = actorNameText(
          resolveActorName(
            (details.new_assignee_type ?? "member") as "member" | "agent",
            details.new_assignee_id,
          ),
        );
        return name ? t("inbox.assignedTo", { name }) : typeLabel(t, item.type);
      }
      case "unassigned":
        return t("inbox.removedAssignee");
      case "start_date_changed":
        return details.to
          ? t("inbox.setStartDate", { date: shortDate(details.to, intlLocale) })
          : t("inbox.removedStartDate");
      case "due_date_changed":
        return details.to
          ? t("inbox.setDueDate", { date: shortDate(details.to, intlLocale) })
          : t("inbox.removedDueDate");
      case "new_comment":
      case "doc_comment":
        return singleLine(item.body) || typeLabel(t, item.type);
      case "reaction_added":
        return details.emoji
          ? t("inbox.reacted", { emoji: details.emoji })
          : typeLabel(t, item.type);
      case "quick_create_done":
        return details.identifier
          ? t("inbox.createdWithAgent", { identifier: details.identifier })
          : typeLabel(t, item.type);
      case "quick_create_failed": {
        const detail = singleLine(details.error) || singleLine(item.body);
        return detail ? t("inbox.failedPrefix", { detail }) : typeLabel(t, item.type);
      }
      // Mirrors packages/views/inbox/components/inbox-detail-label.tsx: the
      // unconfirmed outcome deliberately drops the "Failed:" prefix, because
      // the issue may actually have been created.
      case "quick_create_unconfirmed": {
        const detail = singleLine(details.error) || singleLine(item.body);
        return detail || typeLabel(t, item.type);
      }
      case "children_done":
        return details.stage
          ? t("inbox.childrenDoneStage", { stage: details.stage })
          : typeLabel(t, item.type);
      case "agent_question":
      case "question_follow_up":
      case "issue_snoozed":
      case "issue_created":
      case "doc_mentioned":
      case "blockers_done":
      case "project_owner_joined":
      case "app_action_requested":
      case "app_action_reminder":
      case "app_connect_requested":
      case "app_action_result":
      case "app_tool_calls_quota_exceeded":
        return typeLabel(t, item.type);
      default:
        return typeLabel(t, item.type) || item.type;
    }
  })();

  return (
    <Text
      className={cn("text-caption text-muted-foreground", className)}
      numberOfLines={1}
    >
      {text}
    </Text>
  );
}
