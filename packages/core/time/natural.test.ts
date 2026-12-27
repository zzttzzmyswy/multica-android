import { describe, expect, it } from "vitest";
import {
  isNaturalTimePrefix,
  parseNaturalDateOnly,
  parseNaturalDateTime,
} from "./natural";

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min, 0, 0);

describe("parseNaturalDateTime", () => {
  // Wednesday 2026-12-30 10:00
  const wed = at(2026, 12, 30, 10, 0);

  it("parses Chinese natural expressions", () => {
    expect(parseNaturalDateTime("1小时后", wed).candidates[0]?.date).toEqual(
      at(2026, 12, 30, 11, 0),
    );
    expect(parseNaturalDateTime("半小时后", wed).candidates[0]?.date).toEqual(
      at(2026, 12, 30, 10, 30),
    );
    expect(parseNaturalDateTime("明早9点", wed).candidates[0]?.date).toEqual(
      at(2026, 12, 31, 9, 0),
    );
    expect(parseNaturalDateTime("周五下午3点", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 1, 15, 0),
    );
    expect(parseNaturalDateTime("下周一", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 4, 9, 0),
    );
    expect(parseNaturalDateTime("2天后", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 1, 10, 0),
    );
    expect(parseNaturalDateTime("1月5日 下午2点半", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 5, 14, 30),
    );
  });

  it("parses English natural expressions & ISO dates", () => {
    expect(parseNaturalDateTime("monday", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 4, 9, 0),
    );
    expect(parseNaturalDateTime("in 2h", wed).candidates[0]?.date).toEqual(
      at(2026, 12, 30, 12, 0),
    );
    expect(parseNaturalDateTime("in an hour", wed).candidates[0]?.date).toEqual(
      at(2026, 12, 30, 11, 0),
    );
    expect(parseNaturalDateTime("fri 3pm", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 1, 15, 0),
    );
    expect(
      parseNaturalDateTime("2027-01-05 14:00", wed).candidates[0]?.date,
    ).toEqual(at(2027, 1, 5, 14, 0));
    expect(parseNaturalDateTime("jan 5 9:30am", wed).candidates[0]?.date).toEqual(
      at(2027, 1, 5, 9, 30),
    );
  });

  it("offers two disambiguated candidates on Sunday for next monday / 下周一", () => {
    const sun = at(2026, 12, 27, 14, 0);
    const en = parseNaturalDateTime("next monday", sun);
    expect(en.candidates).toEqual([
      { date: at(2026, 12, 28, 9, 0), disambiguation: "tomorrow_monday" },
      { date: at(2027, 1, 4, 9, 0), disambiguation: "following_monday" },
    ]);
    const zh = parseNaturalDateTime("下周一", sun);
    expect(zh.candidates).toEqual([
      { date: at(2026, 12, 28, 9, 0), disambiguation: "tomorrow_monday" },
      { date: at(2027, 1, 4, 9, 0), disambiguation: "following_monday" },
    ]);
  });

  it("snaps late-night day+ durations to 09:00", () => {
    const late = at(2026, 12, 30, 23, 15);
    expect(parseNaturalDateTime("2 days", late).candidates[0]?.date).toEqual(
      at(2027, 1, 1, 9, 0),
    );
  });

  it("returns typed past / too_far / unrecognized errors and rejects partial noise", () => {
    expect(parseNaturalDateTime("yesterday", wed)).toEqual({
      candidates: [],
      error: "past",
    });
    expect(parseNaturalDateTime("2天前", wed)).toEqual({
      candidates: [],
      error: "past",
    });
    expect(parseNaturalDateTime("last friday", wed)).toEqual({
      candidates: [],
      error: "past",
    });
    expect(parseNaturalDateTime("2020-01-01", wed)).toEqual({
      candidates: [],
      error: "past",
    });
    expect(
      parseNaturalDateTime("2029-01-01", wed, { maxDays: 366 }),
    ).toEqual({
      candidates: [],
      error: "too_far",
    });
    expect(parseNaturalDateTime("hello monday", wed)).toEqual({
      candidates: [],
      error: "unrecognized",
    });
    expect(parseNaturalDateTime("25:00", wed)).toEqual({
      candidates: [],
      error: "unrecognized",
    });
    expect(parseNaturalDateTime("42", wed)).toEqual({
      candidates: [],
      error: "unrecognized",
    });
  });

  it("detects in-progress natural time prefixes", () => {
    expect(isNaturalTimePrefix("mond")).toBe(true);
    expect(isNaturalTimePrefix("next ")).toBe(true);
    expect(isNaturalTimePrefix("in 2")).toBe(true);
    expect(isNaturalTimePrefix("12月")).toBe(true);
    expect(isNaturalTimePrefix("2027-")).toBe(true);
    expect(isNaturalTimePrefix("下周")).toBe(true);
    expect(isNaturalTimePrefix("zzzzz")).toBe(false);
  });

  it("supports parseNaturalDateOnly", () => {
    const res = parseNaturalDateOnly("2027-01-05", wed);
    expect(res.candidates[0]?.dateOnly).toBe("2027-01-05");
  });
});
