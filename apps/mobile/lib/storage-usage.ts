/**
 * Attachment storage usage & cleanup helpers (iteration 330).
 *
 * Mirrors `web/main:packages/core/billing/storage-limit.ts` and
 * `storage-cleanup.ts`:
 *   - `storageLimitReachedFromError`: structural 403 `storage_limit_reached`
 *     parser for attachment upload rejections.
 *   - `formatStorageBytes`: decimal SI formatting (1 GB = 10^9 B).
 *   - `storageUsageProgress`: 0–100 percentage for progress bars.
 *   - `resolveStorageRow`: reconciles storage usage read with entitlement limit.
 *   - `runStorageCleanupLoop`: iterates `POST /storage-cleanup` while
 *     `hasMore` is true (bounded by `MAX_CLEANUP_REQUESTS = 200`).
 *
 * PURE — no React, Hermes-compatible.
 */
import type {
  StorageCleanupResult,
  StorageUsage,
  WorkspaceEntitlementLimit,
} from "@multica/core/types";

export const STORAGE_LIMIT_REACHED_CODE = "storage_limit_reached";

/** The ages storage cleanup offers, in days. */
export const STORAGE_CLEANUP_AGE_OPTIONS = [7, 30, 90, 180] as const;
export type StorageCleanupAge = (typeof STORAGE_CLEANUP_AGE_OPTIONS)[number];

/** Upper bound on batch cleanup requests per gesture. */
export const MAX_CLEANUP_REQUESTS = 200;

/** What a refused upload reports: the workspace's bytes and its limit. */
export interface StorageLimitReached {
  requestedBytes?: number;
  usedBytes: number | null;
  limitBytes: number | null;
}

/**
 * Extract structured storage-limit facts from a refused upload error, or
 * `null` when the error is anything else. Read structurally rather than via
 * `instanceof ApiError` so errors crossing module boundaries still parse.
 */
export function storageLimitReachedFromError(
  error: unknown,
): StorageLimitReached | null {
  if (typeof error !== "object" || error === null) return null;
  const { status, body } = error as { status?: unknown; body?: unknown };
  if (status !== 403) return null;
  if (typeof body !== "object" || body === null) return null;
  const value = body as {
    code?: unknown;
    used_bytes?: unknown;
    limit_bytes?: unknown;
    requested_bytes?: unknown;
  };
  if (value.code !== STORAGE_LIMIT_REACHED_CODE) return null;
  const bytes = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
  const requested = bytes(value.requested_bytes);
  return {
    usedBytes: bytes(value.used_bytes),
    limitBytes: bytes(value.limit_bytes),
    ...(requested !== null && Number.isSafeInteger(requested)
      ? { requestedBytes: requested }
      : {}),
  };
}

const STORAGE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/**
 * Storage in decimal units, as plans are sold: 1 GB is 10^9 bytes. Whole
 * numbers drop the decimal ("1 GB"); others keep one ("23.4 GB").
 */
export function formatStorageBytes(
  bytes: number,
  locale?: string,
  precision = 1,
): string {
  let value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  let unit = 0;
  while (value >= 1000 && unit < STORAGE_UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  const scale = 10 ** precision;
  let rounded = Math.round(value * scale) / scale;
  // 999.99 MB rounds to 1000 MB; show it as 1 GB instead.
  if (rounded >= 1000 && unit < STORAGE_UNITS.length - 1) {
    rounded /= 1000;
    unit++;
  }
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(locale, {
      maximumFractionDigits: precision,
    }).format(rounded);
  } catch {
    formatted = String(rounded);
  }
  return `${formatted} ${STORAGE_UNITS[unit]}`;
}

/** The share of the limit in use, 0–100, for a progress bar. */
export function storageUsageProgress(
  usedBytes: number,
  limitBytes: number,
): number {
  if (limitBytes <= 0) return 100;
  return Math.min(100, Math.max(0, (usedBytes / limitBytes) * 100));
}

/** The Billing row for attachment storage. */
export type StorageRow =
  | { kind: "metered"; usedBytes: number; limitBytes: number; reached: boolean }
  | { kind: "unavailable"; limitBytes: number | null };

/**
 * Derive what Billing renders for attachment storage, or `null` when no limit
 * applies. Mirrors `web/main:packages/core/billing/storage-limit.ts:resolveStorageRow`.
 */
export function resolveStorageRow(
  usage: StorageUsage | undefined,
  usageFailed: boolean,
  entitlementLimit: WorkspaceEntitlementLimit | null | undefined,
): StorageRow | null {
  const planLimit =
    entitlementLimit?.mode === "limited" ? entitlementLimit.limit : null;
  if (usageFailed || !usage) {
    return usageFailed && planLimit !== null
      ? { kind: "unavailable", limitBytes: planLimit }
      : null;
  }
  if (usage.action === "off" || usage.limitBytes === null) return null;
  const limitBytes = planLimit ?? usage.limitBytes;
  if (usage.usedBytes === null) {
    return { kind: "unavailable", limitBytes };
  }
  const reached =
    usage.action === "enforce" &&
    (planLimit !== null
      ? usage.usedBytes >= limitBytes
      : usage.reached === true);
  return {
    kind: "metered",
    usedBytes: usage.usedBytes,
    limitBytes,
    reached,
  };
}

/**
 * Execute batched storage cleanup requests until `hasMore === false`,
 * `deletedCount === 0`, or `maxRequests` is reached.
 */
export async function runStorageCleanupLoop(
  runOnce: () => Promise<StorageCleanupResult>,
  maxRequests = MAX_CLEANUP_REQUESTS,
): Promise<StorageCleanupResult> {
  const total: StorageCleanupResult = {
    deletedCount: 0,
    freedBytes: 0,
    hasMore: false,
    remainingCount: 0,
  };
  for (let i = 0; i < maxRequests; i++) {
    const result = await runOnce();
    total.deletedCount += result.deletedCount;
    total.freedBytes += result.freedBytes;
    total.hasMore = result.hasMore;
    total.remainingCount = result.remainingCount;
    if (!result.hasMore || result.deletedCount === 0) break;
  }
  return total;
}

/**
 * Format a localized human-readable message when an upload fails with
 * `403 storage_limit_reached`, or return `null` for any other error.
 */
export function formatStorageLimitErrorMessage(
  error: unknown,
  t: (key: string, params?: Record<string, string | number>) => string,
  locale?: string,
): string | null {
  const reached = storageLimitReachedFromError(error);
  if (!reached) return null;
  if (reached.usedBytes !== null && reached.limitBytes !== null) {
    return t("storage.limitReachedUsage", {
      used: formatStorageBytes(reached.usedBytes, locale),
      limit: formatStorageBytes(reached.limitBytes, locale),
    });
  }
  if (reached.limitBytes !== null) {
    return t("storage.limitReachedLimit", {
      limit: formatStorageBytes(reached.limitBytes, locale),
    });
  }
  return t("storage.limitReachedGeneric");
}
