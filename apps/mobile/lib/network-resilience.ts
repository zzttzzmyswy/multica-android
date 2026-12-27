/**
 * Shared network resilience policy for mobile reads (4G cellular / CGNAT /
 * Wi-Fi↔cellular handoffs / background resume).
 *
 * Pure module (zero React Native imports) so every timeout ceiling, retry
 * decision, and in-memory issue cache lookup is pinned in Node vitest.
 */
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { Issue } from "@multica/core/types";

/** Hard ceiling for non-GET writes and fallback ceiling. */
export const FETCH_TIMEOUT_MS = 30_000;

/**
 * Per-attempt timeout ceiling for standard idempotent GET/HEAD reads
 * (issue detail, inbox, projects, docs, chat, lists). Shorter than 30s so a
 * half-open 4G CGNAT socket aborts fast and immediately retries on a fresh
 * connection instead of hanging 30 seconds and failing.
 */
export const STANDARD_GET_TIMEOUT_MS = 15_000;

/**
 * Per-attempt timeout ceiling for heavy payload GET endpoints (full issue
 * timeline, gantt, search, attachments, exports).
 */
export const HEAVY_GET_TIMEOUT_MS = 25_000;

export interface RequestResiliencePolicy {
  timeoutMs: number;
  retries: number;
}

const HEAVY_GET_PATTERNS = [
  /\/timeline(?:[/?#]|$)/,
  /\/gantt(?:[/?#]|$)/,
  /\/search(?:[/?#]|$)/,
  /\/attachments(?:[/?#]|$)/,
  /\/export(?:[/?#]|$)/,
];

/**
 * Per-endpoint transport resilience policy for `ApiClient.fetch`.
 *
 * Every idempotent GET/HEAD request gets 1 automatic transport retry on a fresh
 * socket when an attempt fails with status 0 (timeout or dead-socket drop).
 * Non-idempotent writes (POST/PUT/PATCH/DELETE) never auto-retry.
 */
export function resilientGetPolicy(
  path: string,
  method: string,
): RequestResiliencePolicy {
  const upper = method.toUpperCase();
  if (upper !== "GET" && upper !== "HEAD") {
    return { timeoutMs: FETCH_TIMEOUT_MS, retries: 0 };
  }
  if (HEAVY_GET_PATTERNS.some((pattern) => pattern.test(path))) {
    return { timeoutMs: HEAVY_GET_TIMEOUT_MS, retries: 1 };
  }
  return { timeoutMs: STANDARD_GET_TIMEOUT_MS, retries: 1 };
}

/**
 * True for transient transport / gateway failures worth retrying automatically
 * on mobile networks (timeout, dead socket, 408, 502, 503, 504). Never true
 * for 400 / 401 / 403 / 404 / 409 / 422.
 */
export function isTransientReadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number") {
    return (
      status === 0 ||
      status === 408 ||
      status === 502 ||
      status === 503 ||
      status === 504
    );
  }
  return false;
}

/**
 * True when the server explicitly says this resource does not exist or the
 * viewer lost access (403 / 404 / 410). Unlike transient 4G timeouts, these
 * errors should replace stale cached content with a not-found/forbidden state.
 */
export function isTerminalResourceError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { status?: unknown }).status;
  return status === 403 || status === 404 || status === 410;
}

/** Default TanStack Query retry predicate for mobile read queries. */
export function shouldRetryTransientRead(
  failureCount: number,
  error: unknown,
): boolean {
  return failureCount < 2 && isTransientReadError(error);
}

/** Short capped exponential backoff for mobile read retries. */
export function transientReadRetryDelay(attemptIndex: number): number {
  return Math.min(600 * 2 ** attemptIndex, 2_500);
}

/**
 * Synchronously search already-loaded in-memory TanStack Query caches for an
 * `Issue` matching `issueId` (either UUID or identifier like `MYS-3790`).
 *
 * Used to seed `issue/[id].tsx` on first cold tap from any issue list, project
 * issue list, my-issues, or search result — so the issue renders immediately
 * in 0ms and stays readable even if the background detail refresh hits a 4G
 * timeout.
 */
export function findCachedIssueInQueries(
  qc: Pick<QueryClient, "getQueriesData">,
  wsId: string,
  issueIdOrIdentifier: string,
): Issue | undefined {
  if (!wsId || !issueIdOrIdentifier) return undefined;
  const needle = issueIdOrIdentifier.trim();
  const needleUpper = needle.toUpperCase();
  const matches = (candidate: unknown): candidate is Issue => {
    if (!candidate || typeof candidate !== "object") return false;
    const rec = candidate as Partial<Issue>;
    if (typeof rec.id !== "string" || typeof rec.title !== "string") return false;
    if (rec.workspace_id && rec.workspace_id !== wsId) return false;
    return (
      rec.id === needle ||
      (typeof rec.identifier === "string" &&
        rec.identifier.toUpperCase() === needleUpper)
    );
  };

  const inspectList = (data: unknown): Issue | undefined => {
    if (!data) return undefined;
    if (matches(data)) return data;
    if (Array.isArray(data)) {
      for (const item of data) {
        if (matches(item)) return item;
      }
      return undefined;
    }
    if (typeof data === "object") {
      const maybeInfinite = data as Partial<
        InfiniteData<{ issues?: unknown[]; items?: unknown[] }>
      >;
      if (Array.isArray(maybeInfinite.pages)) {
        for (const page of maybeInfinite.pages) {
          const rows = page?.issues ?? page?.items;
          if (Array.isArray(rows)) {
            for (const row of rows) {
              if (matches(row)) return row;
            }
          }
        }
      }
      const directRows =
        (data as { issues?: unknown[] }).issues ??
        (data as { items?: unknown[] }).items;
      if (Array.isArray(directRows)) {
        for (const row of directRows) {
          if (matches(row)) return row;
        }
      }
    }
    return undefined;
  };

  for (const prefix of [["issues", wsId], ["my-issues", wsId]] as const) {
    const entries = qc.getQueriesData<unknown>({ queryKey: prefix });
    for (const [, data] of entries) {
      const hit = inspectList(data);
      if (hit) return hit;
    }
  }
  return undefined;
}
