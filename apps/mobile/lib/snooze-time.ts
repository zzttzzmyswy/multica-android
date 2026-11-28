/**
 * When a snooze ends, as short as the distance allows (MUL-9333).
 *
 * Same output as web's `packages/views/inbox/components/inbox-snooze-time.ts`,
 * but built on `Date.prototype.toLocale*String` rather than the
 * `Intl.DateTimeFormat` / `Intl.RelativeTimeFormat` CONSTRUCTORS.
 *
 * That is not a style choice. Hermes ships without the `Intl` constructor
 * surface on this build, so `new Intl.DateTimeFormat(...)` throws
 * `TypeError: Cannot read property 'prototype' of undefined` — and because
 * this runs during render, it takes the whole screen down with it. The rest of
 * the app formats dates through `toLocaleDateString` / `toLocaleTimeString`
 * for exactly this reason (see `lib/format-date.ts`, `lib/chat-thread-display.ts`),
 * and this module follows them.
 *
 * The "tomorrow" word comes from the caller's i18n catalogue rather than
 * `Intl.RelativeTimeFormat`, which is both unavailable and — on the platforms
 * that do have it — inconsistent about where the word sits relative to the
 * time.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatSnoozeTime(
  until: Date,
  now: Date,
  locale: string,
  /** The translated word for "tomorrow", e.g. 明天 / Tomorrow. */
  tomorrow: string,
): string {
  if (Number.isNaN(until.getTime())) return "";
  const time = until.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  // Rounded, not floored: a DST change makes the difference 23 or 25 hours,
  // and both of those are "1 day" to the reader.
  const days = Math.round((startOfDay(until) - startOfDay(now)) / DAY_MS);
  if (days <= 0) return time;
  if (days === 1) return `${tomorrow} ${time}`;
  if (days < 7) {
    const weekday = until.toLocaleDateString(locale, { weekday: "short" });
    return `${weekday} ${time}`;
  }
  return until.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(until.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const }),
  }) + ` ${time}`;
}
