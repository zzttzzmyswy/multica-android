/**
 * Date formatting for snooze (MUL-9333 / iteration 300).
 *
 * The crash these cases were written for: the first version used
 * `new Intl.DateTimeFormat(...)` and `new Intl.RelativeTimeFormat(...)`, which
 * Hermes does NOT provide on this build. It throws
 *
 *     TypeError: Cannot read property 'prototype' of undefined
 *
 * *during render*, so opening the Inbox took the whole app down. No unit test
 * caught it because Node HAS `Intl` — the two environments disagree, and only
 * the device could see it. The guard below reads the source and fails if the
 * constructors come back.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatSnoozeTime } from "./snooze-time";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min, 0, 0);

describe("formatSnoozeTime", () => {
  const now = at(2026, 6, 15, 14, 0);
  const tomorrowWord = "Tomorrow";

  it("shows only the time for later today", () => {
    const out = formatSnoozeTime(at(2026, 6, 15, 17, 30), now, "en-US", tomorrowWord);
    expect(out).toMatch(/5:30|17:30/);
    expect(out).not.toContain(tomorrowWord);
  });

  it("says tomorrow for the next day", () => {
    const out = formatSnoozeTime(at(2026, 6, 16, 9, 0), now, "en-US", tomorrowWord);
    expect(out.startsWith(tomorrowWord)).toBe(true);
    expect(out).toMatch(/9:00/);
  });

  it("names the weekday within the week", () => {
    // 2026-06-15 is a Monday, so +3 days is Thursday.
    const out = formatSnoozeTime(at(2026, 6, 18, 9, 0), now, "en-US", tomorrowWord);
    expect(out.toLowerCase()).toContain("thu");
    expect(out).not.toContain(tomorrowWord);
  });

  it("shows a date beyond the week", () => {
    const out = formatSnoozeTime(at(2026, 7, 20, 9, 0), now, "en-US", tomorrowWord);
    expect(out).toMatch(/Jul/);
    expect(out).toMatch(/20/);
  });

  it("adds the year when it differs", () => {
    const out = formatSnoozeTime(at(2027, 7, 20, 9, 0), now, "en-US", tomorrowWord);
    expect(out).toMatch(/2027/);
  });

  it("omits the year within the same year", () => {
    const out = formatSnoozeTime(at(2026, 7, 20, 9, 0), now, "en-US", tomorrowWord);
    expect(out).not.toMatch(/2026/);
  });

  it("localises through the given locale", () => {
    const zh = formatSnoozeTime(at(2026, 7, 20, 9, 0), now, "zh-CN", "明天");
    expect(zh).toMatch(/7月/);
  });

  it("returns empty for an unparsable time rather than throwing", () => {
    // A bad snoozed_until must not crash the row that renders it.
    expect(formatSnoozeTime(new Date("nope"), now, "en-US", tomorrowWord)).toBe("");
  });
});

describe("Hermes-safe date formatting", () => {
  it("does not construct Intl formatters", () => {
    // Reading the SOURCE, because Node provides `Intl` and the device does
    // not — a behavioural test here would pass while the app crashes.
    //
    // Comments are stripped first: this module's own doc comment names the
    // constructors it must not use, and matching that would fail the guard on
    // correct code (it did, on the first run of this test).
    const src = readFileSync(path.join(__dirname, "snooze-time.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(/new\s+Intl\./);
    // The supported path, which the rest of the app uses.
    expect(src).toContain("toLocaleTimeString");
    expect(src).toContain("toLocaleDateString");
  });
});
