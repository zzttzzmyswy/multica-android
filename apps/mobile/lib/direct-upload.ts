/**
 * Pure protocol helpers for presigned direct attachment upload
 * (`POST /api/attachments/presign-upload` → `PUT` object storage →
 * `POST /api/attachments/{id}/complete-upload`).
 *
 * Mirrors `packages/core/api/client.ts` (v0.17.4-myswy.1):
 *   - Fallback to legacy multipart `/api/upload-file` happens ONLY when presign
 *     explicitly declines capability (`404`, `405`, or `501` carrying
 *     `code === "attachment_presign_unsupported"`), or when a virtual URI cannot
 *     report a non-negative byte size before any bytes leave the device.
 *     Auth failures (`401`/`403`), server faults (`5xx`), or PUT / completion
 *     failures never fall back blindly (the bytes may already be staged).
 *   - PUT strictly isolates credentials: starts from presign headers only,
 *     strips `Content-Length`, `Host`, and any auth/workspace headers
 *     case-insensitively, and never attaches API tokens or cookies.
 *   - Signed `upload_url` is treated as a short-lived capability secret: schema
 *     validation reports only zod `path`/`code` issues and never interpolates
 *     `upload_url` into error messages or logs.
 */
import { z } from "zod";
import { ApiError } from "@/data/api-error";

export const ATTACHMENT_PRESIGN_UNSUPPORTED_CODE = "attachment_presign_unsupported";

export const COMPLETE_UPLOAD_ATTEMPTS = 3;
export const COMPLETE_UPLOAD_RETRY_MS = 300;

export const AttachmentPresignUploadSchema = z.object({
  attachment_id: z.string().min(1),
  // Absolute URL: the presigned URL targets the object store's origin, never
  // relative to the API server.
  upload_url: z.string().url(),
  method: z.string().min(1),
  headers: z.record(z.string(), z.string()),
  expires_in: z.number().optional(),
}).loose();

export type AttachmentPresignUpload = z.infer<typeof AttachmentPresignUploadSchema>;

export class DirectUploadUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "DirectUploadUnavailableError";
  }
}

/**
 * Whether a failed presign means "this server has no direct upload capability"
 * rather than "the direct upload failed".
 */
export function directUploadFallsBack(status: number, body: unknown): boolean {
  if (status === 404 || status === 405) return true;
  if (status !== 501) return false;
  const code = (body as { code?: unknown } | null | undefined)?.code;
  return code === ATTACHMENT_PRESIGN_UNSUPPORTED_CODE;
}

const STRIPPED_PUT_HEADERS = new Set([
  "content-length",
  "host",
  "authorization",
  "cookie",
  "x-workspace-slug",
]);

/**
 * Filters headers from a presign response for the direct object-store PUT.
 * Drops `Content-Length` and `Host` (set by the HTTP stack) as well as any
 * credential/workspace headers so API identity can never reach the bucket.
 */
export function filterPresignPutHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (STRIPPED_PUT_HEADERS.has(name.toLowerCase())) continue;
    filtered[name] = value;
  }
  return filtered;
}

export interface PresignValidationIssue {
  path: readonly PropertyKey[];
  code: string;
}

export type PresignValidationResult =
  | { ok: true; data: AttachmentPresignUpload }
  | { ok: false; message: string; issues: PresignValidationIssue[] };

/**
 * Strictly validates a presign response without leaking `upload_url` in issues
 * or messages.
 */
export function validatePresignUploadResponse(
  raw: unknown,
): PresignValidationResult {
  const parsed = AttachmentPresignUploadSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Malformed presigned upload response from the server",
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path,
        code: issue.code,
      })),
    };
  }
  const presign = parsed.data;
  if (presign.method.toUpperCase() !== "PUT") {
    return {
      ok: false,
      message: `Presigned upload asked for an unsupported method: ${presign.method}`,
      issues: [],
    };
  }
  return { ok: true, data: presign };
}

/**
 * Resolves a non-negative integer byte size for presign requests. Prefers the
 * picker-reported `assetSize`, then an optional local-file probe. Returns
 * `null` when size cannot be determined (e.g. opaque virtual URI) so callers
 * can fall back to multipart before any bytes are read.
 */
export function resolveUploadSizeBytes(
  assetSize: number | undefined,
  probeLocalSize?: () => number | null | undefined,
): number | null {
  if (typeof assetSize === "number" && Number.isFinite(assetSize) && assetSize >= 0) {
    return Math.trunc(assetSize);
  }
  if (probeLocalSize) {
    try {
      const probed = probeLocalSize();
      if (typeof probed === "number" && Number.isFinite(probed) && probed >= 0) {
        return Math.trunc(probed);
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof Error && err.name === "AbortError") ||
    (typeof DOMException !== "undefined" &&
      err instanceof DOMException &&
      err.name === "AbortError")
  );
}

export function createAbortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

/** Sleeps unless the signal aborts first, in which case it rejects immediately. */
export function delayAbortable(
  ms: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(createAbortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Whether a failed `complete-upload` call may be retried in place.
 * Transport errors (non-ApiError or ApiError with status 0) and 5xx are
 * retried because completion is idempotent; 4xx fails immediately.
 */
export function isCompleteUploadRetryable(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status === 0 || err.status >= 500;
}
