/**
 * The snooze choices behind a row's "Snooze" action (MUL-9333).
 *
 * Mobile counterpart of web's `inbox-snooze-menu.tsx`. Web hangs a dropdown
 * off the row; a phone has no hover, so the same list arrives as the app's
 * `ActionSheet` — the surface the inbox already uses for its per-row menu —
 * and the "pick a date and time" branch opens a dedicated sheet.
 *
 * Every DECISION lives in `@multica/core/inbox/snooze`: which presets exist,
 * what each one resolves to, and whether a picked day+time is legal. This
 * module only turns those answers into rows and labels. That split is the
 * point — the arithmetic is where the two clients could quietly diverge.
 */
import { ActionSheet } from "@/lib/action-sheet";
import {
  inboxSnoozeOptions,
  type InboxSnoozeOption,
  type InboxSnoozePreset,
} from "@multica/core/inbox/snooze";
import { formatSnoozeTime } from "@/lib/snooze-time";

/** The preset keys the sheet needs, in the order the core hands them back. */
const PRESET_LABEL_KEYS: Record<InboxSnoozePreset, string> = {
  hours_1: "inbox.snooze.hours1",
  hours_3: "inbox.snooze.hours3",
  days_1: "inbox.snooze.days1",
  days_3: "inbox.snooze.days3",
  weeks_1: "inbox.snooze.weeks1",
};

export interface SnoozeMenuHandlers {
  onSnooze: (until: Date) => void;
  onUnsnooze: () => void;
  /** Opens the date-and-time sheet; the caller owns that sheet's state. */
  onPickTime: () => void;
}

/**
 * Show the snooze choices for one row.
 *
 * `snoozed` adds the two ways back — bring it back now, or move the time —
 * which is what a row that is already out of the list needs instead of a
 * second snooze. Both branches are omitted otherwise, so a live row's sheet
 * offers only forward actions.
 */
export function showSnoozeMenu({
  snoozed,
  handlers,
  t,
  locale,
}: {
  snoozed: boolean;
  handlers: SnoozeMenuHandlers;
  t: (id: string, params?: Record<string, string | number>) => string;
  locale: string;
}): void {
  const now = new Date();
  const options = inboxSnoozeOptions(now);
  const labels = options.map((option) => presetLabel(option, now, locale, t));

  // Order matters: index 0 is Cancel, and the two "ways back" sit between it
  // and the forward presets when the row is already snoozed.
  const entries: { label: string; run: () => void; destructive?: boolean }[] = [];
  if (snoozed) {
    entries.push({ label: t("inbox.snooze.unsnooze"), run: handlers.onUnsnooze });
    entries.push({
      label: t("inbox.snooze.changeTime"),
      run: handlers.onPickTime,
    });
  } else {
    options.forEach((option, i) => {
      entries.push({ label: labels[i]!, run: () => handlers.onSnooze(option.until) });
    });
    entries.push({
      label: t("inbox.snooze.pickTime"),
      run: handlers.onPickTime,
    });
  }

  ActionSheet.showActionSheetWithOptions(
    {
      options: [t("common.cancel"), ...entries.map((e) => e.label)],
      cancelButtonIndex: 0,
      title: t("inbox.snooze.menuTitle"),
    },
    (index) => {
      if (index === 0) return;
      const entry = entries[index - 1];
      if (!entry) return;
      // Deferred by one task: "pick a date and time" opens a SECOND sheet, and
      // it is being requested from inside the first sheet's dismissal
      // callback. Android's JS modal batches the two state updates and copes,
      // but iOS's native `ActionSheetIOS` will drop a sheet presented while
      // another is still dismissing — the user taps the row and nothing
      // appears. Letting the current sheet finish closing first is what makes
      // the same tap work on both platforms.
      setTimeout(entry.run, 0);
    },
  );
}

/** "1 hour" plus the time it lands on, so the row answers both questions. */
function presetLabel(
  option: InboxSnoozeOption,
  now: Date,
  locale: string,
  t: (id: string, params?: Record<string, string | number>) => string,
): string {
  const base = t(PRESET_LABEL_KEYS[option.preset]);
  return `${base} · ${formatSnoozeTime(option.until, now, locale, t("inbox.snooze.tomorrow"))}`;
}
