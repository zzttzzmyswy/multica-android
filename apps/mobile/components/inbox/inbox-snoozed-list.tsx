/**
 * The Snoozed list (MUL-9333 / MUL-11141).
 *
 * Each row is an ISSUE keyed by `issue_id` carrying `snoozed_until` and
 * `standalone` (whether the snooze is a standalone reminder created outside
 * the inbox with no real inbox notifications). Long-pressing or tapping the
 * trailing actions button opens the two-stage `InboxSnoozeSheet` where
 * standalone reminders expose both "Cancel snooze" (`discard: true`) and
 * "Bring back now".
 */
import { FlatList, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { SnoozedInboxIssue } from "@multica/core/types";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { StatusIcon } from "@/components/ui/status-icon";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { formatSnoozeTime } from "@/lib/snooze-time";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

interface Props {
  rows: readonly SnoozedInboxIssue[];
  onPressRow: (row: SnoozedInboxIssue) => void;
  onLongPressRow: (row: SnoozedInboxIssue) => void;
}

export function InboxSnoozedList({ rows, onPressRow, onLongPressRow }: Props) {
  const { t } = useTranslation();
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
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();
  const palette = useThemePalette();
  const until = new Date(row.snoozed_until);
  const label = Number.isNaN(until.getTime())
    ? ""
    : t("inbox.snooze.backAt", {
        time: formatSnoozeTime(
          until,
          now,
          intlLocale,
          t("inbox.snooze.tomorrow"),
        ),
      });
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
        <Ionicons
          name="alarm-outline"
          size={16}
          color={palette.mutedForeground}
        />
      </View>
      <View className="flex-1 gap-0.5 min-w-0">
        <View className="flex-row items-center gap-1.5">
          {row.issue_status ? (
            <StatusIcon status={row.issue_status} size={14} />
          ) : null}
          {row.issue_identifier ? (
            <Text className="shrink-0 text-caption text-muted-foreground">
              {row.issue_identifier}
            </Text>
          ) : null}
          <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View className="flex-row items-center gap-2 flex-wrap">
          <Text className="text-caption text-muted-foreground">{label}</Text>
          {row.updates > 0 ? (
            <Text className="text-caption text-muted-foreground">
              {t("inbox.snooze.updates", { count: row.updates })}
            </Text>
          ) : null}
          {row.standalone ? (
            <Text className="text-caption text-muted-foreground">
              {t("inbox.type.issue_snoozed")}
            </Text>
          ) : null}
        </View>
      </View>
      <Pressable
        onPress={onLongPress}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={t("inbox.snooze.changeTime")}
        className="h-8 w-8 items-center justify-center rounded-md active:bg-accent"
      >
        <Ionicons
          name="ellipsis-horizontal"
          size={16}
          color={palette.mutedForeground}
        />
      </Pressable>
    </Pressable>
  );
}
