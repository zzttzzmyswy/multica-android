/**
 * Pure formatting & validation helpers for TOTP secrets, recovery codes,
 * and `otpauth://` URIs.
 *
 * Kept free of React Native / Expo imports so tests run in the Node vitest
 * lane with zero mocks.
 */

export const TOTP_CODE_LENGTH = 6;

/**
 * Format a Base32 TOTP secret into uppercase 4-character groups separated by
 * single spaces for easy manual entry (e.g. `jbswy3dpehpk3pxp` -> `JBSW Y3DP EHPK 3PXP`).
 */
export function formatTotpSecret(secret: string): string {
  const compact = secret.replace(/\s+/g, "").toUpperCase();
  if (!compact) return "";
  return compact.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * Normalize a 6-digit TOTP input (strips whitespace, hyphens, and non-digit
 * paste noise, and caps at 6 digits).
 */
export function normalizeTotpCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, TOTP_CODE_LENGTH);
}

/**
 * Normalize a user-typed or pasted recovery code:
 * - trims surrounding whitespace
 * - uppercases ASCII letters
 * - converts Unicode dashes (en-dash / em-dash / non-breaking hyphen) and
 *   internal whitespace runs into ASCII hyphens `-`
 * - collapses duplicate hyphens and strips leading/trailing hyphens
 */
export function normalizeRecoveryCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\u2010-\u2015\u2212]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Join recovery codes with newlines for one-tap clipboard copy.
 * Blank entries are dropped; preserves each code trimmed.
 */
export function formatRecoveryCodesForCopy(codes: readonly string[]): string {
  return codes
    .map((c) => c.trim())
    .filter((c) => c.length > 0)
    .join("\n");
}

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const ALLOWED_OTPAUTH_TYPES = new Set(["totp", "hotp"]);

/**
 * Strict scheme whitelist for opening authenticator URIs via `Linking.openURL`.
 *
 * Only accepts `otpauth://totp/...` and `otpauth://hotp/...` with no control
 * characters. Rejects `javascript:`, `http:`, `https:`, `intent:`, `file:`,
 * `tel:`, and malformed URIs so a malicious or corrupted response can never
 * trigger arbitrary deep links or script execution.
 */
export function sanitizeOtpAuthUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed)) return null;
  // Require the canonical `otpauth://` prefix before handing to URL parser
  // (avoids scheme-relative or whitespace-padded edge cases across engines).
  if (!/^otpauth:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "otpauth:") return null;
  const otpType = parsed.hostname.toLowerCase();
  if (!ALLOWED_OTPAUTH_TYPES.has(otpType)) return null;
  // Must have a non-empty label path (e.g. `/Multica:user@example.com`).
  const label = parsed.pathname.replace(/^\/+/, "");
  if (!label) return null;
  return trimmed;
}

export function isSafeOtpAuthUrl(raw: string | null | undefined): boolean {
  return sanitizeOtpAuthUrl(raw) !== null;
}
