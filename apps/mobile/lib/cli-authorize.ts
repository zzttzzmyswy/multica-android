/**
 * Pure validation & formatting helpers for the CLI remote login authorization
 * flow (`/cli/authorize`, MUL-11130).
 *
 * Mirrors web `packages/views/auth/cli-remote-authorize-page.tsx`:
 *   - PKCE S256 challenge is an unpadded base64url SHA-256 digest: exactly 43
 *     URL-safe characters (`^[A-Za-z0-9_-]{43}$`).
 *   - Server returns `410 Gone` once a login through this link has succeeded.
 *   - Builds a safe in-app `next` path for `/login?next=/cli/authorize?...`
 *     when opened while signed out.
 */
import { ApiError } from "@/data/api-error";

/** Unpadded base64url SHA-256 digest length (32 bytes → 43 chars). */
export const CLI_S256_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

/** HTTP status returned once a CLI remote login link has already been used. */
export const CLI_LOGIN_LINK_USED_STATUS = 410;

export function isValidCliCodeChallenge(value: string): boolean {
  return CLI_S256_CHALLENGE_RE.test(value.trim());
}

/**
 * Build the in-app return path preserved across `/login?next=...`.
 * Keeps the raw query parameter so even an invalid challenge lands back on
 * `/cli/authorize` and shows the explicit invalid-link notice after login.
 */
export function buildCliAuthorizeNextPath(codeChallenge: string): string {
  const trimmed = codeChallenge.trim();
  if (!trimmed) return "/cli/authorize";
  const qs = new URLSearchParams({ code_challenge: trimmed }).toString();
  return `/cli/authorize?${qs}`;
}

/** True when the server rejected the link with `410 Gone` (already consumed). */
export function isCliLoginLinkUsedError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === CLI_LOGIN_LINK_USED_STATUS;
  }
  if (err && typeof err === "object" && "status" in err) {
    return (err as { status?: unknown }).status === CLI_LOGIN_LINK_USED_STATUS;
  }
  return false;
}

/** Minutes rounded to at least 1, matching web `cli-remote-authorize-page.tsx`. */
export function formatCliCodeExpiryMinutes(expiresInSeconds: number): number {
  if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) return 1;
  return Math.max(1, Math.round(expiresInSeconds / 60));
}

/** Format remaining seconds as `m:ss` (clamped at `0:00`). */
export function formatCliCountdown(remainingSeconds: number): string {
  const clamped = Number.isFinite(remainingSeconds)
    ? Math.max(0, Math.floor(remainingSeconds))
    : 0;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
