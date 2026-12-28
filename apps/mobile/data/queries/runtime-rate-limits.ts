/**
 * TanStack Query options & realtime cache invalidation for Runtime Rate Limits
 * (`GET /api/runtimes/rate-limits` and `GET /api/runtimes/:id/rate-limits`,
 * aligned with MUL-9427 / MUL-11840).
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "@/data/api";

export const runtimeRateLimitsKeys = {
  all: (wsId: string | null) => ["runtimes", "rate-limits", wsId] as const,
  workspace: (wsId: string | null) =>
    [...runtimeRateLimitsKeys.all(wsId), "workspace"] as const,
  detail: (wsId: string | null, runtimeId: string) =>
    [...runtimeRateLimitsKeys.all(wsId), "detail", runtimeId] as const,
};

export const workspaceRuntimeRateLimitsOptions = (
  wsId: string | null,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: runtimeRateLimitsKeys.workspace(wsId),
    queryFn: ({ signal }) => api.listRuntimeRateLimits({ signal }),
    enabled: Boolean(wsId) && (opts?.enabled ?? true),
    staleTime: 60_000,
  });

export const runtimeRateLimitsOptions = (
  wsId: string | null,
  runtimeId: string | null | undefined,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: runtimeRateLimitsKeys.detail(wsId, runtimeId ?? ""),
    queryFn: ({ signal }) =>
      api.getRuntimeRateLimits(runtimeId ?? "", { signal }),
    enabled: Boolean(wsId) && Boolean(runtimeId) && (opts?.enabled ?? true),
    staleTime: 60_000,
  });

/**
 * Targeted cache invalidation for `runtime:rate_limits_updated` WS broadcasts:
 * refreshes the workspace batch snapshot and the affected runtime's detail
 * query (or all detail queries when `runtimeId` is omitted).
 */
export function invalidateRuntimeRateLimits(
  qc: QueryClient,
  wsId: string | null,
  runtimeId?: string | null,
): void {
  if (!wsId) return;
  void qc.invalidateQueries({
    queryKey: runtimeRateLimitsKeys.workspace(wsId),
  });
  if (runtimeId) {
    void qc.invalidateQueries({
      queryKey: runtimeRateLimitsKeys.detail(wsId, runtimeId),
    });
  } else {
    void qc.invalidateQueries({
      queryKey: runtimeRateLimitsKeys.all(wsId),
    });
  }
}
