/**
 * The Snoozed list (MUL-9333) — the third inbox view.
 *
 * Port of web's `snoozed-inbox-list.tsx`. Each row is an ISSUE, not a
 * notification: snoozing quiets a whole issue, so the list is keyed by
 * `issue_id` and every row carries the time it comes back.
 *
 * `SnoozedInboxIssue` deliberately does not reuse `InboxItem`: an entry names
 * the newest notification's id (`item_id`, what the endpoints take) and may
 * carry the issue's own title/status. Older servers omit those, which is why
 * every optional field has a fallback and why the row degrades to the
 * identifier rather than rendering an empty title.
 */
import { FlatList, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { SnoozedInboxIssue } from "@multica/core/types";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { StatusIcon } from "@/components/ui/status-icon";
import { useTranslation } from "@/lib/i18n/react";
import { formatSnoozeTime } from "@/lib/snooze-time";

interface Props {
  rows: readonly SnoozedInboxIssue[];
  onPressRow: (row: SnoozedInboxIssue) => void;
  onLongPressRow: (row: SnoozedInboxIssue) => void;
}

export function InboxSnoozedList({ rows, onPressRow, onLongPressRow }: Props) {
  const { t } = useTranslation();
  // One "now" for the whole list so every row measures its distance from the
  // same instant; recomputing per row would let two rows straddling a minute
  // disagree about what day it is.
  const now = new Date();

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="alarm-outline"
        title={t("inbox.snooze.viewEmpty")}
        description={t("inbox.snooze.viewEmptyDescription")}
        className="flex-1"
      />
    );
  }

  return (
    <FlatList
      data={rows as SnoozedInboxIssue[]}
      keyExtractor={(row) => row.issue_id}
      ItemSeparatorComponent={SnoozedSeparator}
      initialNumToRender={12}
      windowSize={9}
      maxToRenderPerBatch={10}
      updateCellsBatchingPeriod={40}
      contentContainerClassName="pb-6"
      renderItem={({ item }) => (
        <SnoozedRow
          row={item}
          now={now}
          onPress={() => onPressRow(item)}
          onLongPress={() => onLongPressRow(item)}
        />
      )}
    />
  );
}

function SnoozedSeparator() {
  return <View className="h-px bg-border ml-16" />;
}

function SnoozedRow({
  row,
  now,
  onPress,
  onLongPress,
}: {
  row: SnoozedInboxIssue;
  now: Date;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { t, locale } = useTranslation();
  const until = new Date(row.snoozed_until);
  const label = Number.isNaN(until.getTime())
    ? ""
    : t("inbox.snooze.backAt", { time: formatSnoozeTime(until, now, locale, t("inbox.snooze.tomorrow")) });
  // Older servers send neither, and the identifier is still enough to
  // recognise the issue.
  const title = row.issue_title || row.issue_identifier || row.issue_id;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={title}
      accessibilityHint={label}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-secondary"
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
        <Ionicons name="alarm-outline" size={16} className="text-muted-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          {row.issue_status ? (
            <StatusIcon status={row.issue_status} size={14} />
          ) : null}
          <Text className="shrink-0 text-caption text-muted-foreground">
            {row.issue_identifier ?? ""}
          </Text>
          <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View className="flex-row items-center gap-2">
          <Text className="text-caption text-muted-foreground">{label}</Text>
          {row.updates > 0 ? (
            <Text className="text-caption text-muted-foreground">
              {t("inbox.snooze.updates", { count: row.updates })}
            </Text>
          ) : null}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={14} className="text-muted-foreground" />
    </Pressable>
  );
}
