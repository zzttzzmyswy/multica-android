import { describe, expect, it } from "vitest";
import { buildSnoozeChoices } from "@/lib/snooze-choices";

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min, 0, 0);

const fakeT = (id: string, params?: Record<string, string | number>) => {
  if (id === "inbox.snooze.tomorrow") return "明天";
  if (id === "inbox.snooze.pickerSubmit") return `延后到 ${params?.time ?? ""}`;
  return id;
};

describe("buildSnoozeChoices", () => {
  it("suppresses error on in-progress natural prefixes and surfaces typed errors on invalid input", () => {
    const now = at(2026, 12, 28, 10, 0);
    expect(
      buildSnoozeChoices({ query: "mond", now, locale: "zh-CN", t: fakeT }).error,
    ).toBeUndefined();
    expect(
      buildSnoozeChoices({ query: "12月", now, locale: "zh-CN", t: fakeT }).error,
    ).toBeUndefined();
    expect(
      buildSnoozeChoices({ query: "yesterday", now, locale: "zh-CN", t: fakeT })
        .error,
    ).toBe("past");
    expect(
      buildSnoozeChoices({ query: "2030-01-01", now, locale: "zh-CN", t: fakeT })
        .error,
    ).toBe("too_far");
    expect(
      buildSnoozeChoices({ query: "notatime", now, locale: "zh-CN", t: fakeT })
        .error,
    ).toBe("unrecognized");
  });

  it("shows disambiguation notes on Sunday for 下周一 and filters presets by keyword", () => {
    const sun = at(2026, 12, 27, 10, 0);
    const res = buildSnoozeChoices({
      query: "下周一",
      now: sun,
      locale: "zh-CN",
      t: fakeT,
    });
    expect(res.candidates).toHaveLength(2);
    expect(res.candidates[0]?.note).toBe(
      "inbox.snooze.disambiguateTomorrowMonday",
    );
    expect(res.candidates[1]?.note).toBe(
      "inbox.snooze.disambiguateFollowingMonday",
    );

    const kw = buildSnoozeChoices({
      query: "下个月",
      now: sun,
      locale: "zh-CN",
      t: fakeT,
    });
    expect(kw.candidates).toHaveLength(1);
    expect(kw.error).toBeUndefined();
  });
});
