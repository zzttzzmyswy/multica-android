import { describe, expect, it } from "vitest";
import { ApiError } from "@/data/api-error";
import {
  classifyTwoFactorError,
  formatTwoFactorFailureMessage,
  isTwoFactorProofFailure,
  retryAfterCooldownSeconds,
  twoFactorChallengeFromError,
} from "./two-factor-errors";

function apiErr(status: number, body: unknown, retryAfterMs?: number | null) {
  const message =
    body &&
    typeof body === "object" &&
    typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : "";
  return new ApiError(message, status, body, retryAfterMs);
}

describe("twoFactorChallengeFromError", () => {
  it("extracts challenge only from 403 two_factor_required responses", () => {
    expect(
      twoFactorChallengeFromError(
        apiErr(403, {
          code: "two_factor_required",
          challenge: "ch-1",
          methods: ["totp", "recovery_code"],
          expires_in: 600,
        }),
      ),
    ).toEqual({
      challenge: "ch-1",
      methods: ["totp", "recovery_code"],
      expiresIn: 600,
    });

    expect(
      twoFactorChallengeFromError(
        apiErr(500, { code: "two_factor_required", challenge: "ch-1" }),
      ),
    ).toBeNull();
    expect(
      twoFactorChallengeFromError(apiErr(403, { code: "forbidden" })),
    ).toBeNull();
    expect(twoFactorChallengeFromError(new Error("offline"))).toBeNull();
  });
});

describe("classifyTwoFactorError — all 13 structured error classes + other", () => {
  it.each([
    ["invalid_code", 400, { kind: "invalid_code" }],
    ["passkey_failed", 400, { kind: "passkey_failed" }],
    ["two_factor_challenge_expired", 400, { kind: "challenge_expired" }],
    ["two_factor_setup_expired", 400, { kind: "setup_expired" }],
    ["two_factor_already_enabled", 409, { kind: "already_enabled" }],
    ["two_factor_not_enabled", 409, { kind: "not_enabled" }],
    ["two_factor_last_method", 409, { kind: "last_method" }],
    ["passkeys_not_available", 403, { kind: "passkeys_unavailable" }],
    ["passkey_limit_reached", 409, { kind: "passkey_limit" }],
    ["passkey_already_registered", 409, { kind: "passkey_exists" }],
    ["passkey_not_registered", 409, { kind: "passkey_missing" }],
  ])("classifies %s (%d)", (code, status, expected) => {
    expect(classifyTwoFactorError(apiErr(status, { code, error: "nope" }))).toEqual(
      expected,
    );
  });

  it("classifies 429 rate_limited with and without Retry-After", () => {
    expect(
      classifyTwoFactorError(apiErr(429, { code: "two_factor_locked" }, 90_000)),
    ).toEqual({ kind: "rate_limited", retryAfterMs: 90_000 });
    expect(classifyTwoFactorError(apiErr(429, { error: "wait" }))).toEqual({
      kind: "rate_limited",
      retryAfterMs: null,
    });
  });

  it("classifies 404 without a recognized code as not_found", () => {
    expect(
      classifyTwoFactorError(apiErr(404, { error: "passkey not found" })),
    ).toEqual({ kind: "not_found" });
    expect(
      classifyTwoFactorError(apiErr(404, { code: "passkey_failed" })),
    ).toEqual({ kind: "passkey_failed" });
  });

  it("preserves 4xx message on unknown codes and hides 5xx / status 0 / non-ApiError", () => {
    expect(
      classifyTwoFactorError(
        apiErr(403, { error: "session required", code: "future_code" }),
      ),
    ).toEqual({ kind: "other", message: "session required" });
    expect(
      classifyTwoFactorError(apiErr(500, { code: "invalid_code", error: "db crash" })),
    ).toEqual({ kind: "other", message: null });
    expect(
      classifyTwoFactorError(apiErr(0, { code: "invalid_code", error: "timeout" })),
    ).toEqual({ kind: "other", message: null });
    expect(classifyTwoFactorError(new Error("boom"))).toEqual({
      kind: "other",
      message: null,
    });
  });

  it("distinguishes proof failures from stale-status failures", () => {
    expect(isTwoFactorProofFailure({ kind: "invalid_code" })).toBe(true);
    expect(isTwoFactorProofFailure({ kind: "passkey_failed" })).toBe(true);
    expect(
      isTwoFactorProofFailure({ kind: "rate_limited", retryAfterMs: null }),
    ).toBe(true);
    expect(isTwoFactorProofFailure({ kind: "already_enabled" })).toBe(false);
    expect(isTwoFactorProofFailure({ kind: "not_enabled" })).toBe(false);
    expect(isTwoFactorProofFailure({ kind: "last_method" })).toBe(false);
    expect(isTwoFactorProofFailure({ kind: "not_found" })).toBe(false);
  });

  it("computes retryAfterCooldownSeconds and maps failure messages", () => {
    expect(retryAfterCooldownSeconds(61_200, 60)).toBe(62);
    expect(retryAfterCooldownSeconds(200, 60)).toBe(1);
    expect(retryAfterCooldownSeconds(null, 60)).toBe(60);
    expect(retryAfterCooldownSeconds(0, 60)).toBe(60);

    const mockT = (id: string, params?: Record<string, string | number>) =>
      params ? `${id}:${JSON.stringify(params)}` : id;

    expect(
      formatTwoFactorFailureMessage(
        { kind: "already_enabled" },
        mockT,
        "en-US",
        { alreadyEnabledMeansTotpAdded: true },
      ),
    ).toBe("twoFactor.error.totpAlreadyAdded");
    expect(
      formatTwoFactorFailureMessage(
        { kind: "rate_limited", retryAfterMs: 120_000 },
        mockT,
        "en-US",
        { now: Date.UTC(2026, 11, 30, 12, 0, 0) },
      ),
    ).toContain("twoFactor.error.lockedUntil:");
    expect(
      formatTwoFactorFailureMessage(
        { kind: "other", message: null },
        mockT,
        "en-US",
        { context: "login" },
      ),
    ).toBe("twoFactor.error.loginFailed");
  });
});
