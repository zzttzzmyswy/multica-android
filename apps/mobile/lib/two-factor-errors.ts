/**
 * Two-step verification error classifier & challenge parser.
 *
 * Mirrors `packages/core/two-factor/errors.ts` (v0.17.4-myswy.1) one-for-one
 * so mobile screens branch on the exact same 13 structured error classes plus
 * `other`.
 */
import type { TwoFactorChallenge } from "@multica/core/types";
import { ApiError, apiErrorCode } from "@/data/api-error";
import { parseTwoFactorRequired } from "@/data/schemas";

/**
 * Extract the 2FA challenge carried by a 403 `two_factor_required` rejection
 * from `POST /auth/verify-code`. Returns null for every other failure.
 */
export function twoFactorChallengeFromError(
  err: unknown,
): TwoFactorChallenge | null {
  if (!(err instanceof ApiError) || err.status !== 403) return null;
  return parseTwoFactorRequired(err.body);
}

/**
 * Structured two-step verification failure variants (13 classified cases + `other`).
 */
export type TwoFactorFailure =
  | { kind: "invalid_code" }
  | { kind: "passkey_failed" }
  | { kind: "challenge_expired" }
  | { kind: "setup_expired" }
  | { kind: "rate_limited"; retryAfterMs: number | null }
  | { kind: "already_enabled" }
  | { kind: "not_enabled" }
  | { kind: "last_method" }
  | { kind: "passkeys_unavailable" }
  | { kind: "passkey_limit" }
  | { kind: "passkey_exists" }
  | { kind: "passkey_missing" }
  | { kind: "not_found" }
  | { kind: "other"; message: string | null };

export function classifyTwoFactorError(err: unknown): TwoFactorFailure {
  if (!(err instanceof ApiError)) return { kind: "other", message: null };
  if (err.status === 429) {
    return { kind: "rate_limited", retryAfterMs: err.retryAfterMs ?? null };
  }
  // Machine-readable error codes only apply to 4xx client errors; a 5xx or
  // status-0 transport failure must never be mistaken for a wrong code.
  if (err.status < 400 || err.status >= 500) {
    return { kind: "other", message: null };
  }
  switch (apiErrorCode(err)) {
    case "invalid_code":
      return { kind: "invalid_code" };
    case "passkey_failed":
      return { kind: "passkey_failed" };
    case "two_factor_challenge_expired":
      return { kind: "challenge_expired" };
    case "two_factor_setup_expired":
      return { kind: "setup_expired" };
    case "two_factor_already_enabled":
      return { kind: "already_enabled" };
    case "two_factor_not_enabled":
      return { kind: "not_enabled" };
    case "two_factor_last_method":
      return { kind: "last_method" };
    case "passkeys_not_available":
      return { kind: "passkeys_unavailable" };
    case "passkey_limit_reached":
      return { kind: "passkey_limit" };
    case "passkey_already_registered":
      return { kind: "passkey_exists" };
    case "passkey_not_registered":
      return { kind: "passkey_missing" };
    default:
      if (err.status === 404) return { kind: "not_found" };
      return { kind: "other", message: err.message || null };
  }
}

/**
 * Whether the failure only indicates the submitted proof was rejected. Any
 * other failure means the status displayed on screen may be stale and should
 * be re-fetched.
 */
export function isTwoFactorProofFailure(failure: TwoFactorFailure): boolean {
  return (
    failure.kind === "invalid_code" ||
    failure.kind === "passkey_failed" ||
    failure.kind === "rate_limited"
  );
}

/** Format the cooldown end time for rate-limited messages. */
export function formatRetryAfterClock(
  retryAfterMs: number,
  intlLocale: string,
  now = Date.now(),
): string {
  return new Intl.DateTimeFormat(intlLocale, { timeStyle: "short" }).format(
    new Date(now + Math.max(0, retryAfterMs)),
  );
}

/** Convert `retryAfterMs` to whole countdown seconds (at least 1 when positive). */
export function retryAfterCooldownSeconds(
  retryAfterMs: number | null | undefined,
  fallbackSeconds: number,
): number {
  if (retryAfterMs == null || !Number.isFinite(retryAfterMs) || retryAfterMs <= 0) {
    return fallbackSeconds;
  }
  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}

export type TwoFactorTranslator = (
  id: string,
  params?: Record<string, string | number>,
) => string;

/**
 * Map any `TwoFactorFailure` to localized copy for either the sign-in flow or
 * the account security settings screens.
 */
export function formatTwoFactorFailureMessage(
  failure: TwoFactorFailure,
  t: TwoFactorTranslator,
  intlLocale: string,
  opts?: { context?: "login" | "settings"; alreadyEnabledMeansTotpAdded?: boolean; now?: number },
): string {
  const context = opts?.context ?? "settings";
  switch (failure.kind) {
    case "invalid_code":
      return t("twoFactor.error.invalidCode");
    case "passkey_failed":
      return t("twoFactor.error.passkeyFailed");
    case "challenge_expired":
      return t("twoFactor.error.challengeExpired");
    case "setup_expired":
      return t("twoFactor.error.setupExpired");
    case "rate_limited":
      if (failure.retryAfterMs != null && failure.retryAfterMs > 0) {
        return t("twoFactor.error.lockedUntil", {
          time: formatRetryAfterClock(failure.retryAfterMs, intlLocale, opts?.now),
        });
      }
      return t("twoFactor.error.locked");
    case "already_enabled":
      return opts?.alreadyEnabledMeansTotpAdded
        ? t("twoFactor.error.totpAlreadyAdded")
        : t("twoFactor.error.alreadyEnabled");
    case "not_enabled":
      return t("twoFactor.error.notEnabled");
    case "last_method":
      return t("twoFactor.error.lastMethod");
    case "passkeys_unavailable":
      return t("twoFactor.error.passkeysUnavailable");
    case "passkey_limit":
      return t("twoFactor.error.passkeyLimit");
    case "passkey_exists":
      return t("twoFactor.error.passkeyExists");
    case "passkey_missing":
      return t("twoFactor.error.passkeyMissing");
    case "not_found":
      return t("twoFactor.error.notFound");
    case "other":
      return (
        failure.message ??
        (context === "login"
          ? t("twoFactor.error.loginFailed")
          : t("twoFactor.error.settingsFailed"))
      );
  }
}
