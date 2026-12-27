/**
 * "Pick a date and time" for a snooze (MUL-9333).
 *
 * Web renders a calendar and a `TimeInput` inside its dropdown. A phone has
 * neither, and — as with the wakeup form — Android's
 * `@react-native-community/datetimepicker` never renders inline: it opens a
 * modal dialog the moment it mounts (`src/datetimepicker.android.js`). So the
 * two fields open imperatively on tap and the sheet shows the chosen values,
 * which keeps the submit button reachable on both platforms.
 *
 * The LEGALITY of the chosen moment is not decided here. `inboxSnoozePickedTime`
 * owns that rule (must be in the future, within the server's 366-day limit)
 * and returns null when the pair cannot be snoozed to; this sheet only renders
 * that answer. Duplicating the check would give the two clients two chances to
 * disagree about the year boundary.
 */
import { useEffect, useState } from "react";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { Platform, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  INBOX_SNOOZE_MORNING,
  inboxSnoozePickedTime,
} from "@multica/core/inbox/snooze";
import { useTranslation } from "@/lib/i18n/react";
import { formatSnoozeTime } from "@/lib/snooze-time";

/** Tomorrow morning: the time a "pick a time" user most often means. */
function defaultPickedDay(now: Date): Date {
  const day = new Date(now);
  day.setDate(day.getDate() + 1);
  return day;
}

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function InboxSnoozeTimeBody({
  active,
  onPick,
  onBack,
}: {
  active: boolean;
  onPick: (until: Date) => void;
  onBack?: () => void;
}) {
  const { t, locale } = useTranslation();
  // Re-read on every open so a sheet left mounted across midnight starts from
  // the right tomorrow rather than yesterday's.
  const [now, setNow] = useState(() => new Date());
  const [day, setDay] = useState<Date>(() => defaultPickedDay(new Date()));
  const [time, setTime] = useState<string>(INBOX_SNOOZE_MORNING);

  useEffect(() => {
    if (!active) return;
    const fresh = new Date();
    setNow(fresh);
    setDay(defaultPickedDay(fresh));
    setTime(INBOX_SNOOZE_MORNING);
  }, [active]);

  // The core decides whether this pair can be snoozed to. A null here is the
  // whole reason the submit button is allowed to be disabled.
  const until = inboxSnoozePickedTime(day, time, now);

  const openDayPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: day,
        mode: "date",
        onChange: (_event, picked) => {
          if (picked) setDay(picked);
        },
      });
      return;
    }
    // iOS keeps an inline picker in the sheet instead (see the render below).
  };

  const openTimePicker = () => {
    if (Platform.OS === "android") {
      const [h, m] = time.split(":").map(Number);
      const seed = new Date(day);
      seed.setHours(h ?? 9, m ?? 0, 0, 0);
      DateTimePickerAndroid.open({
        value: seed,
        mode: "time",
        onChange: (_event, picked) => {
          if (picked) setTime(hhmm(picked));
        },
      });
      return;
    }
  };

  return (
    <View className="px-4 pb-3 pt-1">
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={8}
          className="mb-1 flex-row items-center gap-1 self-start py-1 active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <Ionicons
            name="chevron-back"
            size={16}
            className="text-muted-foreground"
          />
          <Text className="text-caption font-medium text-muted-foreground">
            {t("common.back")}
          </Text>
        </Pressable>
      ) : null}
      <Row
        icon="calendar-outline"
        label={formatSnoozeTime(day, now, locale, t("inbox.snooze.tomorrow"))}
        onPress={openDayPicker}
      />
      <Row
        icon="time-outline"
        label={t("inbox.snooze.pickerTime") + " · " + time}
        onPress={openTimePicker}
      />
      {Platform.OS === "ios" && (
        <DateTimePicker
          value={day}
          mode="datetime"
          display="inline"
          onChange={(_event, picked) => {
            if (!picked) return;
            setDay(picked);
            setTime(hhmm(picked));
          }}
        />
      )}
      <Text className="mt-2 text-caption text-muted-foreground">
        {t("inbox.snooze.hint")}
      </Text>
      {until === null && (
        <Text className="mt-1 text-caption text-destructive">
          {t("inbox.snooze.customInvalid")}
        </Text>
      )}
      <Button
        className="mt-3"
        disabled={until === null}
        onPress={() => {
          if (until) onPick(until);
        }}
      >
        <Text>
          {t("inbox.snooze.pickerSubmit", {
            time: until
              ? formatSnoozeTime(until, now, locale, t("inbox.snooze.tomorrow"))
              : time,
          })}
        </Text>
      </Button>
    </View>
  );
}

export function InboxSnoozeTimeSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (until: Date) => void;
}) {
  const { t } = useTranslation();
  return (
    <PickerSheet
      title={t("inbox.snooze.pickerTitle")}
      visible={visible}
      onClose={onClose}
    >
      <InboxSnoozeTimeBody active={visible} onPick={onPick} />
    </PickerSheet>
  );
}

function Row({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-lg px-2 py-3 active:bg-secondary"
    >
      <Ionicons name={icon} size={18} className="text-muted-foreground" />
      <Text className="flex-1 text-body text-foreground">{label}</Text>
      <Ionicons name="chevron-forward" size={14} className="text-muted-foreground" />
    </Pressable>
  );
}
