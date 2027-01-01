/**
 * Multica MCP OAuth grants & audit call log queries (v0.17.4-myswy.2).
 *
 * - Grants are account-level (`GET /api/oauth/mcp/grants`) — same cache scope
 *   as `tokenListOptions()`.
 * - Call logs are workspace-scoped (`GET /api/mcp/logs`) and cursor-paginated
 *   with `before`, keyed on `(wsId, scope, filter, client, focusedCommentId)`.
 */
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";
import {
  buildMcpCallLogsParams,
  MCP_LOG_ALL_CLIENTS,
  type McpLogFilter,
  type McpLogScope,
} from "@/lib/multica-mcp";

export interface McpCallLogsQueryFilter {
  scope: McpLogScope;
  filter: McpLogFilter;
  client: string;
  focusedCommentId?: string | null;
}

export const multicaMcpKeys = {
  all: () => ["multicaMcp"] as const,
  grants: () => [...multicaMcpKeys.all(), "grants"] as const,
  logsAll: (wsId: string | null) =>
    [...multicaMcpKeys.all(), "logs", wsId] as const,
  logs: (wsId: string | null, filters: McpCallLogsQueryFilter) =>
    [
      ...multicaMcpKeys.logsAll(wsId),
      filters.scope,
      filters.focusedCommentId ? `comment:${filters.focusedCommentId}` : filters.filter,
      filters.focusedCommentId ? MCP_LOG_ALL_CLIENTS : filters.client,
    ] as const,
};

export const mcpOAuthGrantsOptions = () =>
  queryOptions({
    queryKey: multicaMcpKeys.grants(),
    queryFn: ({ signal }) => api.listMcpOAuthGrants({ signal }),
  });

export const mcpCallLogsInfiniteOptions = (
  wsId: string | null,
  filters: McpCallLogsQueryFilter,
  opts?: { enabled?: boolean },
) =>
  infiniteQueryOptions({
    queryKey: multicaMcpKeys.logs(wsId, filters),
    queryFn: ({ pageParam, signal }) =>
      api.listMcpCallLogs(
        buildMcpCallLogsParams({
          scope: filters.scope,
          filter: filters.filter,
          client: filters.client,
          focusedCommentId: filters.focusedCommentId,
          before: pageParam,
        }),
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.has_more && last.next_cursor ? last.next_cursor : undefined,
    enabled: !!wsId && (opts?.enabled ?? true),
  });
