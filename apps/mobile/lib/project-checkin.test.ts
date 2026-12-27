import { describe, expect, it, vi } from "vitest";
import type { CheckinQuietHours, ProjectCheckinStatus } from "@multica/core/types";

vi.mock("@/data/api", () => {
  class MockApiError extends Error {
    readonly status: number;
    readonly body?: unknown;
    constructor(message: string, status: number, body?: unknown) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError: MockApiError,
    apiErrorCode(error: unknown): string | undefined {
      if (!(error instanceof MockApiError)) return undefined;
      const body = error.body;
      if (!body || typeof body !== "object") return undefined;
      const code = (body as { code?: unknown }).code;
      return typeof code === "string" ? code : undefined;
    },
    api: {
      getProjectCheckin: vi.fn(),
    },
  };
});

import { ApiError } from "@/data/api";
import { projectCheckinOptions } from "@/data/queries/projects";
import {
  AUTOMATION_QUIET_HOURS_KEY,
  CHECKIN_DAILY,
  CHECKIN_DEFAULT_INTERVAL,
  CHECKIN_INSTRUCTIONS_MAX,
  checkinErrorCodeToKey,
  checkinErrorTone,
  checkinIntervalOf,
  clockInTimeZone,
  formatCheckinClock,
  isCheckinInstructionsUnsaved,
  isProjectCheckinClosed,
  isValidClockHHMM,
  normalizeCheckinInstructions,
  parseWorkspaceQuietHours,
  resolveEffectiveQuietHours,
} from "./project-checkin";

describe("project-checkin error mapping", () => {
  it("maps structured server codes to distinct i18n keys and tones", () => {
    const busy = new ApiError("busy", 409, { code: "chat_busy" });
    const offline = new ApiError("offline", 503, { code: "lead_offline" });
    const unavailable = new ApiError("unavail", 409, {
      code: "checkin_unavailable",
    });
    const forbidden = new ApiError("forbid", 403, {
      code: "checkin_forbidden",
    });
    const unknown = new Error("network down");

    expect(checkinErrorCodeToKey(busy)).toBe("project.checkin.errorBusy");
    expect(checkinErrorTone(busy)).toBe("muted");

    expect(checkinErrorCodeToKey(offline)).toBe("project.checkin.errorOffline");
    expect(checkinErrorTone(offline)).toBe("warning");

    expect(checkinErrorCodeToKey(unavailable)).toBe(
      "project.checkin.errorUnavailable",
    );
    expect(checkinErrorCodeToKey(forbidden)).toBe(
      "project.checkin.errorNoPermission",
    );
    expect(checkinErrorCodeToKey(unknown)).toBe("project.checkin.errorFailed");
    expect(checkinErrorTone(unknown)).toBe("destructive");
  });
});

describe("project-checkin intervals, closed state, and quiet hours", () => {
  it("normalizes supported intervals and falls back to 4 hours", () => {
    expect(checkinIntervalOf({ checkin_interval_seconds: 1800 })).toBe(1800);
    expect(checkinIntervalOf({ checkin_interval_seconds: 3600 })).toBe(3600);
    expect(checkinIntervalOf({ checkin_interval_seconds: 14400 })).toBe(14400);
    expect(checkinIntervalOf({ checkin_interval_seconds: 86400 })).toBe(
      CHECKIN_DAILY,
    );
    expect(checkinIntervalOf({ checkin_interval_seconds: 999 })).toBe(
      CHECKIN_DEFAULT_INTERVAL,
    );
    expect(checkinIntervalOf({})).toBe(CHECKIN_DEFAULT_INTERVAL);
  });

  it("identifies archived, completed, and cancelled projects as closed for check-ins", () => {
    expect(
      isProjectCheckinClosed({ status: "in_progress", archived_at: null }),
    ).toBe(false);
    expect(
      isProjectCheckinClosed({
        status: "in_progress",
        archived_at: "2026-12-20T00:00:00Z",
      }),
    ).toBe(true);
    expect(
      isProjectCheckinClosed({ status: "completed", archived_at: null }),
    ).toBe(true);
    expect(
      isProjectCheckinClosed({ status: "cancelled", archived_at: null }),
    ).toBe(true);
  });

  it("parses workspace quiet hours and resolves explicit overrides over workspace defaults", () => {
    const wsDefault: CheckinQuietHours = {
      enabled: true,
      start: "22:00",
      end: "08:00",
      timezone: "Asia/Shanghai",
    };
    const explicitOff: CheckinQuietHours = {
      enabled: false,
      start: "22:00",
      end: "08:00",
      timezone: "Asia/Shanghai",
    };

    expect(
      parseWorkspaceQuietHours({ [AUTOMATION_QUIET_HOURS_KEY]: wsDefault }),
    ).toEqual(wsDefault);
    expect(
      parseWorkspaceQuietHours({
        [AUTOMATION_QUIET_HOURS_KEY]: { ...wsDefault, start: "22:00", end: "22:00" },
      }),
    ).toBeNull();

    // Null override inherits enabled workspace default
    expect(resolveEffectiveQuietHours(null, wsDefault)).toEqual({
      hours: wsDefault,
      inherited: true,
    });
    // Explicit enabled:false override opts out of workspace default
    expect(resolveEffectiveQuietHours(explicitOff, wsDefault)).toEqual({
      hours: explicitOff,
      inherited: false,
    });
  });
});

describe("project-checkin instructions normalization and time helpers", () => {
  it("normalizes blank or default-equal instructions to empty string (restoring default)", () => {
    const def = "Review project issues and report blockers.";
    expect(normalizeCheckinInstructions("   ", def)).toBe("");
    expect(normalizeCheckinInstructions(`  ${def}  `, def)).toBe("");
    expect(normalizeCheckinInstructions("  Focus on P0 bugs  ", def)).toBe(
      "Focus on P0 bugs",
    );
    expect(
      normalizeCheckinInstructions("x".repeat(CHECKIN_INSTRUCTIONS_MAX + 50), def)
        .length,
    ).toBe(CHECKIN_INSTRUCTIONS_MAX);
  });

  it("detects unsaved instruction changes accurately", () => {
    const saved = {
      instructions: "Custom note",
      default_instructions: "Default note",
    };
    expect(isCheckinInstructionsUnsaved(undefined, saved)).toBe(false);
    expect(isCheckinInstructionsUnsaved("  Custom note ", saved)).toBe(false);
    expect(isCheckinInstructionsUnsaved("Default note", saved)).toBe(true);
    expect(isCheckinInstructionsUnsaved("Edited note", saved)).toBe(true);
  });

  it("validates 24-hour HH:MM strings and formats clocks in a timezone", () => {
    expect(isValidClockHHMM("09:05")).toBe(true);
    expect(isValidClockHHMM("23:59")).toBe(true);
    expect(isValidClockHHMM("24:00")).toBe(false);
    expect(isValidClockHHMM("9:05")).toBe(false);

    expect(clockInTimeZone("2026-12-27T02:30:00Z", "Asia/Shanghai")).toBe(
      "10:30",
    );
    expect(
      formatCheckinClock(
        "2026-12-27T02:30:00Z",
        "en-US",
        "UTC",
        Date.parse("2026-12-27T01:00:00Z"),
      ),
    ).toContain("02:30");
  });
});

describe("projectCheckinOptions smart polling contract", () => {
  const intervalOfState = (
    data: ProjectCheckinStatus | undefined,
    error: unknown = null,
  ) => {
    const opts = projectCheckinOptions("ws-1", "proj-1", "sess-1", {
      enabled: true,
    });
    const fn = opts.refetchInterval as (query: {
      state: { data: ProjectCheckinStatus | undefined; error: unknown };
    }) => number | false;
    return fn({ state: { data, error } });
  };

  it("disables polling when closed/disabled or errored", () => {
    expect(
      projectCheckinOptions("ws-1", "proj-1", "sess-1", { enabled: false })
        .enabled,
    ).toBe(false);
    expect(projectCheckinOptions("ws-1", "proj-1", "").enabled).toBe(false);
    expect(
      intervalOfState(
        { status: "running", manual: false, overdue: false },
        new Error("403"),
      ),
    ).toBe(false);
  });

  it("polls at 1.5s while running, 15s while overdue, and waits until next_at / quiet_boundary", () => {
    expect(
      intervalOfState({ status: "running", manual: false, overdue: false }),
    ).toBe(1500);
    expect(
      intervalOfState({ status: "idle", manual: false, overdue: true }),
    ).toBe(15_000);
    expect(
      intervalOfState({ status: "idle", manual: false, overdue: false }),
    ).toBe(false);

    const futureDue = new Date(Date.now() + 60_000).toISOString();
    const futureQuiet = new Date(Date.now() + 20_000).toISOString();
    const ms = intervalOfState({
      status: "idle",
      manual: false,
      overdue: false,
      next_at: futureDue,
      quiet_boundary: futureQuiet,
    });
    expect(typeof ms).toBe("number");
    expect(ms as number).toBeGreaterThan(15_000);
    expect(ms as number).toBeLessThanOrEqual(21_000);
  });
});
