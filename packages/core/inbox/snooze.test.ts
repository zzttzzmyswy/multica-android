import { describe, expect, it } from "vitest";
import {
  INBOX_SNOOZE_MAX_DAYS,
  inboxRowTime,
  inboxSnoozeOptions,
  inboxSnoozePickedTime,
  inboxSnoozeReturnedAt,
  isInboxItemSnoozed,
  isInboxRowListed,
} from "./snooze";

/** A local-time date, so the tests do not depend on the runner's zone. */
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min, 0, 0);

describe("inboxSnoozeOptions", () => {
  it("offers the five presets soonest first", () => {
    const options = inboxSnoozeOptions(at(2026, 6, 15, 14));
    expect(options.map((o) => o.preset)).toEqual([
      "hours_1",
      "hours_3",
      "days_1",
      "days_3",
      "weeks_1",
    ]);
  });

  it("adds hours as they are during the day", () => {
    const now = at(2026, 6, 15, 14, 30);
    const options = inboxSnoozeOptions(now);
    expect(options[0]!.until).toEqual(at(2026, 6, 15, 15, 30));
    expect(options[1]!.until).toEqual(at(2026, 6, 15, 17, 30));
  });

  it("keeps the clock time for day presets during the day", () => {
    const now = at(2026, 6, 15, 14, 30);
    const options = inboxSnoozeOptions(now);
    expect(options[2]!.until).toEqual(at(2026, 6, 16, 14, 30));
    expect(options[3]!.until).toEqual(at(2026, 6, 18, 14, 30));
    expect(options[4]!.until).toEqual(at(2026, 6, 22, 14, 30));
  });

  it("lands day presets at 09:00 when snoozed at night", () => {
    const options = inboxSnoozeOptions(at(2026, 6, 15, 23, 10));
    expect(options[2]!.until.getHours()).toBe(9);
    expect(options[2]!.until.getMinutes()).toBe(0);
    expect(options[2]!.until.getDate()).toBe(16);
    expect(options[3]!.until.getHours()).toBe(9);
    expect(options[4]!.until.getHours()).toBe(9);
  });

  it("treats the small hours as night too", () => {
    const options = inboxSnoozeOptions(at(2026, 6, 15, 3, 0));
    expect(options[2]!.until.getHours()).toBe(9);
  });

  it("does NOT apply the night rule to hour presets", () => {
    // 22:30 + 1h is 23:30, which is what was asked for. Moving it to 09:00
    // would silently turn a one-hour snooze into ten and a half.
    const options = inboxSnoozeOptions(at(2026, 6, 15, 22, 30));
    expect(options[0]!.until).toEqual(at(2026, 6, 15, 23, 30));
    expect(options[1]!.until).toEqual(at(2026, 6, 16, 1, 30));
  });

  it("counts day presets in calendar days across a DST boundary", () => {
    // Late March in most northern zones has a DST change; whatever the runner's
    // zone does, the calendar day must advance by exactly one.
    const now = at(2026, 3, 28, 14, 0);
    const day = inboxSnoozeOptions(now)[2]!.until;
    expect(day.getDate()).toBe(29);
    expect(day.getHours()).toBe(14);
  });

  it("never offers a time in the past", () => {
    const now = at(2026, 6, 15, 14, 30);
    for (const option of inboxSnoozeOptions(now)) {
      expect(option.until.getTime()).toBeGreaterThan(now.getTime());
    }
  });
});

describe("inboxSnoozePickedTime", () => {
  const now = at(2026, 6, 15, 14, 0);

  it("combines a day and a time", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "16:45", now)).toEqual(at(2026, 6, 20, 16, 45));
  });

  it("rejects a time that is not in the future", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 15), "13:59", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 15), "14:00", now)).toBeNull();
  });

  it("accepts a time just past now on the same day", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 15), "14:01", now)).toEqual(at(2026, 6, 15, 14, 1));
  });

  it("rejects a day past the server's limit", () => {
    const tooFar = new Date(now.getTime() + (INBOX_SNOOZE_MAX_DAYS + 1) * 24 * 60 * 60 * 1000);
    expect(inboxSnoozePickedTime(tooFar, "09:00", now)).toBeNull();
  });

  it("accepts the limit itself", () => {
    const day = at(2027, 6, 15);
    const picked = inboxSnoozePickedTime(day, "09:00", now);
    expect(picked).not.toBeNull();
  });

  it("returns null for a malformed time rather than guessing", () => {
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "noon", now)).toBeNull();
    expect(inboxSnoozePickedTime(at(2026, 6, 20), "12:xx", now)).toBeNull();
  });
});

describe("isInboxItemSnoozed", () => {
  const now = at(2026, 6, 15, 14, 0).getTime();

  it("is false without a snooze", () => {
    expect(isInboxItemSnoozed({ snoozed_until: null }, now)).toBe(false);
    expect(isInboxItemSnoozed({}, now)).toBe(false);
  });

  it("is true while the time is still ahead", () => {
    expect(isInboxItemSnoozed({ snoozed_until: at(2026, 6, 15, 15, 0).toISOString() }, now)).toBe(true);
  });

  it("is false once the time has passed", () => {
    expect(isInboxItemSnoozed({ snoozed_until: at(2026, 6, 15, 13, 0).toISOString() }, now)).toBe(false);
  });

  it("is false at the exact moment it comes back", () => {
    expect(isInboxItemSnoozed({ snoozed_until: new Date(now).toISOString() }, now)).toBe(false);
  });

  it("treats an unparsable time as not snoozed, never as 1970", () => {
    // Reading NaN as epoch 0 would make a garbage value look like a snooze
    // that ended decades ago — i.e. visible — which is the safe direction, but
    // it must be an explicit decision, not a coincidence of comparison.
    expect(isInboxItemSnoozed({ snoozed_until: "not-a-date" }, now)).toBe(false);
  });
});

describe("inboxSnoozeReturnedAt", () => {
  const now = at(2026, 6, 15, 14, 0).getTime();

  it("is null for a row still snoozed", () => {
    const item = {
      snoozed_until: at(2026, 6, 15, 15, 0).toISOString(),
      created_at: at(2026, 6, 15, 9, 0).toISOString(),
    };
    expect(inboxSnoozeReturnedAt(item, now)).toBeNull();
  });

  it("is the snooze end once it has passed and is newer than the row", () => {
    const item = {
      snoozed_until: at(2026, 6, 15, 13, 0).toISOString(),
      created_at: at(2026, 6, 14, 9, 0).toISOString(),
    };
    expect(inboxSnoozeReturnedAt(item, now)).toBe(at(2026, 6, 15, 13, 0).getTime());
  });

  it("is null when the row was written after the snooze ran out", () => {
    // A notification that arrived after the snooze ended is newer than the
    // snooze, and reads as itself.
    const item = {
      snoozed_until: at(2026, 6, 15, 10, 0).toISOString(),
      created_at: at(2026, 6, 15, 11, 0).toISOString(),
    };
    expect(inboxSnoozeReturnedAt(item, now)).toBeNull();
  });

  it("is null when the row was never snoozed", () => {
    expect(inboxSnoozeReturnedAt({ created_at: at(2026, 6, 15, 9, 0).toISOString() }, now)).toBeNull();
  });
});

describe("inboxRowTime", () => {
  const now = at(2026, 6, 15, 14, 0).getTime();

  it("uses the arrival time for an ordinary row", () => {
    expect(inboxRowTime({ created_at: at(2026, 6, 15, 9, 0).toISOString() }, now)).toBe(
      at(2026, 6, 15, 9, 0).getTime(),
    );
  });

  it("uses the return time so a returning issue sorts on top", () => {
    const item = {
      snoozed_until: at(2026, 6, 15, 13, 0).toISOString(),
      created_at: at(2026, 6, 10, 9, 0).toISOString(),
    };
    expect(inboxRowTime(item, now)).toBe(at(2026, 6, 15, 13, 0).getTime());
  });
});

describe("isInboxRowListed", () => {
  const now = at(2026, 6, 15, 14, 0).getTime();

  it("lists an ordinary row", () => {
    expect(isInboxRowListed({ archived: false }, now)).toBe(true);
  });

  it("hides an archived row", () => {
    expect(isInboxRowListed({ archived: true }, now)).toBe(false);
  });

  it("hides a row whose snooze is still ahead", () => {
    expect(
      isInboxRowListed({ archived: false, snoozed_until: at(2026, 6, 15, 15, 0).toISOString() }, now),
    ).toBe(false);
  });

  it("brings the row back once the snooze has run out", () => {
    expect(
      isInboxRowListed({ archived: false, snoozed_until: at(2026, 6, 15, 13, 0).toISOString() }, now),
    ).toBe(true);
  });
});
