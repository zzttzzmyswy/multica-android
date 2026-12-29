/**
 * Self-service account deletion error classifier & email normalization helpers.
 *
 * Mirrors `packages/core/account-deletion/errors.ts` (v0.17.4-myswy.1) across
 * all 6 error classifications: `changed`, `blocked`, `email_mismatch`,
 * `invalid_code`, `rate_limited`, and `other`.
 */
import type {
  AccountDeletionBlocker,
  AccountDeletionPreflight,
} from "@multica/core/types";
import { ApiError, apiErrorCode } from "@/data/api-error";
import {
  parseAccountDeletionBlockers,
  parseAccountDeletionChanged,
} from "@/data/schemas";

export type AccountDeletionFailure =
  | { kind: "changed"; preflight: AccountDeletionPreflight | null }
  | { kind: "blocked"; blockers: AccountDeletionBlocker[] }
  | { kind: "email_mismatch" }
  | { kind: "invalid_code" }
  | { kind: "rate_limited"; retryAfterMs: number | null }
  | { kind: "other"; message: string | null };

export function classifyAccountDeletionError(
  err: unknown,
): AccountDeletionFailure {
  if (!(err instanceof ApiError)) return { kind: "other", message: null };
  const code = apiErrorCode(err);

  if (err.status === 409 && code === "account_deletion_changed") {
    return {
      kind: "changed",
      preflight: parseAccountDeletionChanged(err.body),
    };
  }
  if (err.status === 409) {
    const blockers = parseAccountDeletionBlockers(err.body);
    if (blockers) return { kind: "blocked", blockers };
  }
  if (err.status === 400 && code === "email_mismatch") {
    return { kind: "email_mismatch" };
  }
  if (err.status === 400 && code === "invalid_code") {
    return { kind: "invalid_code" };
  }
  if (err.status === 429) {
    return { kind: "rate_limited", retryAfterMs: err.retryAfterMs ?? null };
  }
  return {
    kind: "other",
    message:
      err.status >= 400 && err.status < 500 && err.message ? err.message : null,
  };
}

/** The server compares email addresses trimmed and lower-cased; mirror it. */
export function normalizeAccountDeletionEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function accountDeletionEmailMatches(
  typed: string,
  expected: string | null | undefined,
): boolean {
  if (!expected) return false;
  return (
    normalizeAccountDeletionEmail(typed) ===
    normalizeAccountDeletionEmail(expected)
  );
}
