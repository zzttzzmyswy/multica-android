/**
 * Dependency-free API error primitives (`ApiError`, `apiErrorCode`,
 * `parseRetryAfterMs`).
 *
 * Kept separate from `data/api.ts` so pure `lib/` modules (such as
 * `two-factor-errors.ts` and `account-deletion-errors.ts`) can inspect
 * `ApiError` instances without pulling in `expo-file-system` or
 * `expo-secure-store` into Node-only vitest suites. Re-exported from
 * `data/api.ts` so every existing import path stays identical.
 */

/**
 * Parse an HTTP `Retry-After` header value (delta-seconds or HTTP-date) into
 * milliseconds from `now`. Returns `null` when absent, empty, negative,
 * non-integer numeric, or unparseable. An HTTP-date in the past clamps to `0`.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  now = Date.now(),
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  }
  // An HTTP-date names a weekday and month (RFC 9110); reject bare numbers
  // like "-5" or "1.5" that Date.parse might otherwise interpret loosely.
  if (!/[a-z]/i.test(trimmed)) return null;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export class ApiError extends Error {
  readonly status: number;
  readonly body?: unknown;
  /** Parsed `Retry-After` duration in ms when sent by the server (e.g. 429). */
  readonly retryAfterMs?: number | null;

  constructor(
    message: string,
    status: number,
    body?: unknown,
    retryAfterMs?: number | null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs;
  }
}

/** Extract the server's structured `code` field from an `ApiError`, if present. */
export function apiErrorCode(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const body = error.body;
  if (!body || typeof body !== "object") return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && code.length > 0 ? code : undefined;
}

/**
 * Thrown by `api.importSkillArchive` when the user chose `on_conflict: "skip"`
 * and the server returned `{ status: "skipped" }` (HTTP 200) instead of a
 * created/updated skill. Extends `Error` so callers expecting a thrown result
 * handle it uniformly, while UI surfaces can distinguish a deliberate skip
 * from an unexpected failure.
 */
export class SkillImportSkippedError extends Error {
  readonly existingSkill?: { id: string; name: string; created_by?: string | null };

  constructor(
    message: string,
    existingSkill?: { id: string; name: string; created_by?: string | null },
  ) {
    super(message);
    this.name = "SkillImportSkippedError";
    this.existingSkill = existingSkill;
  }
}

/**
 * Remap a structured skill-import error response (`{ reason, error }`) onto
 * `ApiError.message` so the dialog shows the server's actionable reason
 * instead of a generic HTTP status message. Mirrors `remapSkillImportError`
 * in `packages/core/api/client.ts:954`.
 */
export function remapSkillImportError(err: unknown): unknown {
  if (!(err instanceof ApiError) || !err.body || typeof err.body !== "object") {
    return err;
  }
  const body = err.body as { reason?: unknown; error?: unknown };
  const reason =
    typeof body.reason === "string" && body.reason ? body.reason : "";
  const error =
    typeof body.error === "string" && body.error ? body.error : "";
  const message = reason || error;
  if (!message || message === err.message) return err;
  return new ApiError(message, err.status, err.body, err.retryAfterMs);
}
