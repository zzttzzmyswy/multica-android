import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("expo-localization", () => ({
  getLocales: vi.fn(),
}));

// Iteration-307 usage-range i18n. Same contract as iter306-keys.test.ts: every
// key resolves in BOTH locales and the zh values are real translations, not
// copied English.
//
// The range labels are built by interpolation from the number
// (`t(\`usage.range${r}\`)`), so a missing `usage.range365` would not fail to
// render — it would print the literal string "usage.range365" inside a pill
// the user is invited to tap. That is the failure this file exists to prevent.
async function loadI18n() {
  return await import("./index");
}

describe("usage range i18n", () => {
  let mod: Awaited<ReturnType<typeof loadI18n>>;

  beforeEach(async () => {
    mod = await loadI18n();
    mod.resetI18nForTests();
    mod.setLocale("en");
  });

  const RANGE_KEYS = [
    "usage.range1",
    "usage.range7",
    "usage.range30",
    "usage.range90",
    "usage.range180",
    "usage.range365",
  ] as const;

  it("resolves every range key in both locales", () => {
    for (const locale of ["en", "zh"] as const) {
      mod.setLocale(locale);
      for (const key of RANGE_KEYS) {
        expect(mod.translate(key), `${locale} ${key}`).toBeTruthy();
        expect(mod.translate(key), `${locale} ${key}`).not.toBe(key);
      }
    }
  });

  it("labels the year window 365d / 365天, not a raw key", () => {
    mod.setLocale("en");
    expect(mod.translate("usage.range365")).toBe("365d");
    mod.setLocale("zh");
    expect(mod.translate("usage.range365")).toBe("365天");
  });

  it("keeps the existing five labels unchanged", () => {
    // These are what the screen showed before 365d existed. A refactor that
    // renamed them would silently change every other range on the control.
    const expected: Record<string, { en: string; zh: string }> = {
      "usage.range1": { en: "1d", zh: "1天" },
      "usage.range7": { en: "7d", zh: "7天" },
      "usage.range30": { en: "30d", zh: "30天" },
      "usage.range90": { en: "90d", zh: "90天" },
      "usage.range180": { en: "180d", zh: "180天" },
    };
    for (const [key, values] of Object.entries(expected)) {
      mod.setLocale("en");
      expect(mod.translate(key), `en ${key}`).toBe(values.en);
      mod.setLocale("zh");
      expect(mod.translate(key), `zh ${key}`).toBe(values.zh);
    }
  });

  it("builds the interpolated key the screen actually asks for", () => {
    // The screen does `t(\`usage.range${r}\`)`, so pin that exact shape for
    // every range the control can offer — including the gated one.
    mod.setLocale("zh");
    for (const r of [1, 7, 30, 90, 180, 365]) {
      const label = mod.translate(`usage.range${r}`);
      expect(label, `usage.range${r}`).not.toBe(`usage.range${r}`);
      expect(label).toContain(String(r));
    }
  });
});
