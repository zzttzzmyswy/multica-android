import { describe, expect, it } from "vitest";
import {
  INBOX_SNOOZE_MAX_DAYS,
  inboxRowTime,
  inboxSnoozeLimit,
  inboxSnoozeOptions,
  inboxSnoozePickedTime,
  inboxSnoozeReturnedAt,
  isInboxItemSnoozed,
  isInboxRowListed,
  parseInboxSnoozeCandidates,
  parseInboxSnoozeTime,
} from "./snooze";

/** A local-time date, so the tests do not depend on the runner's zone. */
const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min, 0, 0);

describe("inboxSnoozeOptions (7 presets)", () => {
  it("offers all 7 presets early in the morning sorted soonest first", () => {
    // Monday 2026-06-15 07:00 → today 09:00 is still ahead, distinct from +1h (08:00) & +3h (10:00)
    const options = inboxSnoozeOptions(at(2026, 6, 15, 7, 0));
    expect(options.map((o) => o.preset)).toEqual([
      "hours_1",
      "today",
      "hours_3",
      "evening",
      "tomorrow",
      "next_week",
      "next_month",
    ]);
    expect(options[0]!.until).toEqual(at(2026, 6, 15, 8, 0));
    expect(options[1]!.until).toEqual(at(2026, 6, 15, 9, 0));
    expect(options[2]!.until).toEqual(at(2026, 6, 15, 10, 0));
    expect(options[3]!.until).toEqual(at(2026, 6, 15, 18, 0));
    expect(options[4]!.until).toEqual(at(2026, 6, 16, 9, 0));
    expect(options[5]!.until).toEqual(at(2026, 6, 22, 9, 0));
    expect(options[6]!.until).toEqual(at(2026, 7, 15, 9, 0));
  });

  it("drops past presets (today 09:00) in the afternoon and deduplicates matching minutes", () => {
    // At 15:00, hours_3 (18:00) and evening (18:00) land on the same minute → deduped!
    const options = inboxSnoozeOptions(at(2026, 6, 15, 15, 0));
    const presets = options.map((o) => o.preset);
    expect(presets).not.toContain("today");
    expect(presets).toContain("hours_3");
    expect(presets).not.toContain("evening");
    expect(presets).toEqual([
      "hours_1",
      "hours_3",
      "tomorrow",
      "next_week",
      "next_month",
    ]);
  });

  it("skips tomorrow Monday for next_week on Sunday", () => {
    // 2026-06-14 is Sunday: tomorrow = Mon Jun 15, next_week = Mon Jun 22
    const options = inboxSnoozeOptions(at(2026, 6, 14, 10, 0));
    const tomorrow = options.find((o) => o.preset === "tomorrow")!;
    const nextWeek = options.find((o) => o.preset === "next_week")!;
    expect(tomorrow.until).toEqual(at(2026, 6, 15, 9, 0));
    expect(nextWeek.until).toEqual(at(2026, 6, 22, 9, 0));
  });

  it("clamps next_month to the last day of shorter months", () => {
    // Jan 31 → Feb 28 (non-leap year 2026)
    const options = inboxSnoozeOptions(at(2026, 1, 31, 10, 0));
    const nextMonth = options.find((o) => o.preset === "next_month")!;
    expect(nextMonth.until).toEqual(at(2026, 2, 28, 9, 0));
  });

  it("always returns strictly ascending future times", () => {
    const now = at(2026, 6, 15, 22, 30);
    const options = inboxSnoozeOptions(now);
    for (let i = 0; i < options.length; i++) {
      expect(options[i]!.until.getTime()).toBeGreaterThan(now.getTime());
      if (i > 0) {
        expect(options[i]!.until.getTime()).toBeGreaterThan(
          options[i - 1]!.until.getTime(),
        );
      }
    }
  });
});

describe("inboxSnoozePickedTime", () => {
  const now = at(2026, 6, 15, 14, 0);

  it("combines a day and a valid HH:MM time", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "16:45", now)).toEqual(
      at(2026, 6, 20, 16, 45),
    );
  });

  it("rejects non-HH:MM and out-of-range wall times", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "9:00", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "25:00", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "12:60", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "noon", now)).toBeNull();
  });

  it("rejects past times and times past the 366-day limit", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 15), "14:00", now)).toBeNull();
    const limit = inboxSnoozeLimit(now);
    const pastLimit = new Date(limit.getTime() + 24 * 60 * 60 * 1000);
    expect(inboxSnoozePickedTime(pastLimit, "09:00", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2027, 6, 15), "09:00", now)).not.toBeNull();
  });
});

describe("parseInboxSnoozeCandidates / parseInboxSnoozeTime", () => {
  const now = at(2026, 6, 14, 10, 0); // Sunday

  it("parses EN & ZH natural times and enforces 366-day limit", () => {
    expect(parseInboxSnoozeTime("in 2h", now)).toEqual(at(2026, 6, 14, 12, 0));
    expect(parseInboxSnoozeTime("1小时后", now)).toEqual(at(2026, 6, 14, 11, 0));
    expect(parseInboxSnoozeCandidates("2 years", now)).toEqual({
      candidates: [],
      error: "too_far",
    });
  });

  it("returns dual candidates on Sunday for next monday / 下周一", () => {
    const res = parseInboxSnoozeCandidates("下周一", now);
    expect(res.candidates).toHaveLength(2);
    expect(res.candidates[0]).toEqual({
      date: at(2026, 6, 15, 9, 0),
      disambiguation: "tomorrow_monday",
    });
    expect(res.candidates[1]).toEqual({
      date: at(2026, 6, 22, 9, 0),
      disambiguation: "following_monday",
    });
  });
});

describe("snooze listing & return helpers", () => {
  const now = at(2026, 6, 15, 14, 0).getTime();

  it("tracks isInboxItemSnoozed, inboxSnoozeReturnedAt, inboxRowTime, isInboxRowListed", () => {
    const future = at(2026, 6, 15, 15, 0).toISOString();
    const past = at(2026, 6, 15, 13, 0).toISOString();
    const created = at(2026, 6, 14, 9, 0).toISOString();

    expect(isInboxItemSnoozed({ snoozed_until: future }, now)).toBe(true);
    expect(isInboxItemSnoozed({ snoozed_until: past }, now)).toBe(false);
    expect(isInboxItemSnoozed({ snoozed_until: "invalid" }, now)).toBe(false);
    expect(inboxSnoozeReturnedAt({ snoozed_until: past, created_at: created }, now)).toBe(
      at(2026, 6, 15, 13, 0).getTime(),
    );
    expect(inboxRowTime({ snoozed_until: past, created_at: created }, now)).toBe(
      at(2026, 6, 15, 13, 0).getTime(),
    );
    expect(isInboxRowListed({ archived: false, snoozed_until: future }, now)).toBe(false);
    expect(isInboxRowListed({ archived: false, snoozed_until: past }, now)).toBe(true);
    expect(INBOX_SNOOZE_MAX_DAYS).toBe(366);
  });
});
