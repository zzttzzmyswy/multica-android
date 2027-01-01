/**
 * Pure domain helpers for Multica MCP OAuth 2.1, static token fallback,
 * audit call logs, and comment MCP source attribution (v0.17.4-myswy.2).
 *
 * Kept React-free so every formatting, filter, validation, and redirect rule
 * is pinned directly in the Node vitest lane.
 */
import type {
  ListMcpCallLogsParams,
  McpCallLog,
  McpOAuthGrant,
  MemberRole,
  PersonalAccessToken,
  PersonalAccessTokenScope,
  TimelineEntry,
} from "@multica/core/types";

export type McpSettingsView = "connect" | "logs";
export type McpClientTab = "json" | "claude" | "codex" | "cursor" | "cli";
export type McpAccess = "rw" | "ro";
export type McpLogFilter = "all" | "write" | "failed";
export type McpLogScope = "me" | "workspace";

export const MCP_CLIENT_TABS: readonly McpClientTab[] = [
  "json",
  "claude",
  "codex",
  "cursor",
  "cli",
];

export const MCP_ACCESS_OPTIONS: readonly McpAccess[] = ["rw", "ro"];
export const MCP_LOG_FILTERS: readonly McpLogFilter[] = [
  "all",
  "write",
  "failed",
];
export const MCP_LOG_SCOPES: readonly McpLogScope[] = ["me", "workspace"];
export const MCP_LOG_ALL_CLIENTS = "__all__";
export const MCP_LOG_PAGE_SIZE = 50;

export interface UnifiedMcpConnection {
  id: string;
  kind: "oauth" | "pat";
  name: string;
  scopes?: PersonalAccessTokenScope[];
  workspaceId?: string | null;
  workspaceName?: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface McpOAuthAuthorizeParams {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string;
  scope: string;
  resource: string;
}

export type McpOAuthParamError =
  | "missing_params"
  | "unsupported_response_type"
  | "pkce_required";

export interface McpLogTargetLink {
  label: string;
  isComment: boolean;
  commentId?: string;
  route: string | null;
}

export const KNOWN_MCP_TOOL_NAMES = new Set<string>([
  "list_workspaces",
  "search",
  "get_project_context",
  "list_issues",
  "get_issue",
  "list_docs",
  "get_doc",
  "list_agents_and_squads",
  "list_members",
  "create_issue",
  "update_issue",
  "add_comment",
  "create_doc",
  "edit_doc",
  "resources/read",
  "resources/list",
]);

/** Build the workspace-scoped (or account-level) Streamable HTTP MCP endpoint URL. */
export function buildMcpEndpointUrl(
  apiBaseUrl: string,
  workspaceSlug?: string | null,
): string {
  const base = apiBaseUrl.trim().replace(/\/+$/, "") || "https://api.multica.ai";
  const slug = workspaceSlug?.trim();
  if (slug) {
    return `${base}/w/${encodeURIComponent(slug)}/mcp`;
  }
  return `${base}/mcp`;
}

/** OAuth 2.1 client configuration snippet (no static Bearer secret). */
export function buildMcpOAuthSnippet(
  client: McpClientTab,
  mcpUrl: string,
  workspaceSlug?: string | null,
): string {
  const slug = workspaceSlug?.trim();
  switch (client) {
    case "json":
    case "cursor":
      return JSON.stringify(
        {
          mcpServers: {
            multica: {
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      );
    case "claude":
      return `claude mcp add --transport http multica ${mcpUrl}`;
    case "codex":
      return ["[mcp_servers.multica]", `url = "${mcpUrl}"`].join("\n");
    case "cli":
      return slug ? `multica mcp --workspace ${slug}` : "multica mcp";
  }
}

/** Static Bearer token snippet for headless / script environments. */
export function buildMcpStaticTokenSnippet(
  client: McpClientTab,
  mcpUrl: string,
  token: string,
  workspaceSlug?: string | null,
): string {
  const slug = workspaceSlug?.trim();
  switch (client) {
    case "json":
    case "cursor":
      return JSON.stringify(
        {
          mcpServers: {
            multica: {
              url: mcpUrl,
              headers: {
                Authorization: `Bearer ${token}`,
              },
            },
          },
        },
        null,
        2,
      );
    case "claude":
      return `claude mcp add --transport http multica ${mcpUrl} --header "Authorization: Bearer ${token}"`;
    case "codex":
      return [
        "[mcp_servers.multica]",
        `url = "${mcpUrl}"`,
        `http_headers = { Authorization = "Bearer ${token}" }`,
      ].join("\n");
    case "cli":
      return slug ? `multica mcp --workspace ${slug}` : "multica mcp";
  }
}

export function scopesForMcpAccess(access: McpAccess): PersonalAccessTokenScope[] {
  return access === "ro" ? ["mcp:read"] : ["mcp:read", "mcp:write"];
}

export function accessFromMcpScopes(
  scopes?: readonly PersonalAccessTokenScope[],
): McpAccess {
  return scopes?.includes("mcp:write") ? "rw" : "ro";
}

/**
 * True for static tokens scoped strictly to MCP (`mcp:read` / `mcp:write`),
 * mirroring web `tokens-tab.tsx:isMcpOnlyToken`.
 */
export function isMcpOnlyToken(
  token: Pick<PersonalAccessToken, "scopes">,
): boolean {
  const scopes = token.scopes;
  return Array.isArray(scopes) && scopes.length > 0 && !scopes.includes("full");
}

export function mcpClientInitials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._·-]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const compact = name.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "");
  return (compact.slice(0, 2) || "MC").toUpperCase();
}

function sortableTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Merge OAuth 2.1 grants and MCP-only static tokens into one list ordered by
 * most recent activity (`lastUsedAt ?? createdAt` descending).
 */
export function toUnifiedMcpConnections(
  grants: readonly McpOAuthGrant[],
  pats: readonly PersonalAccessToken[],
): UnifiedMcpConnection[] {
  const items: UnifiedMcpConnection[] = [
    ...grants.map((g) => ({
      id: g.id,
      kind: "oauth" as const,
      name: g.client_name,
      scopes: g.scopes,
      workspaceId: g.workspace_id,
      workspaceName: g.workspace_name,
      lastUsedAt: g.last_used_at,
      createdAt: g.created_at,
    })),
    ...pats.filter(isMcpOnlyToken).map((p) => ({
      id: p.id,
      kind: "pat" as const,
      name: p.name,
      scopes: p.scopes,
      workspaceId: p.workspace_id,
      workspaceName: p.workspace_name,
      lastUsedAt: p.last_used_at,
      createdAt: p.created_at,
    })),
  ];

  return items.sort((a, b) => {
    const diff =
      sortableTimestampMs(b.lastUsedAt ?? b.createdAt) -
      sortableTimestampMs(a.lastUsedAt ?? a.createdAt);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

/** Build `GET /api/mcp/logs` query parameters mirroring web `MulticaMcpLogs`. */
export function buildMcpCallLogsParams(input: {
  scope: McpLogScope;
  filter: McpLogFilter;
  client: string;
  focusedCommentId?: string | null;
  before?: string;
  limit?: number;
}): ListMcpCallLogsParams {
  const params: ListMcpCallLogsParams = {
    limit: input.limit ?? MCP_LOG_PAGE_SIZE,
  };
  if (input.scope === "workspace") {
    params.scope = "workspace";
  }
  const focused = input.focusedCommentId?.trim();
  if (focused) {
    params.comment_id = focused;
  } else {
    if (input.filter === "write") params.action = "write";
    if (input.filter === "failed") params.status = "failed";
    if (input.client && input.client !== MCP_LOG_ALL_CLIENTS) {
      params.client = input.client;
    }
  }
  if (input.before) {
    params.before = input.before;
    params.include_clients = false;
  }
  return params;
}

/** Map an MCP log entry's target metadata to a label and an in-app Expo Router path. */
export function resolveMcpLogTarget(
  log: McpCallLog,
  workspaceSlug: string | null | undefined,
): McpLogTargetLink | null {
  const slug = workspaceSlug?.trim() || null;

  if (log.target_type === "comment") {
    const issueLabel =
      log.issue_identifier || (log.issue_id ? log.issue_id.slice(0, 8) : "");
    if (!issueLabel && !log.target_id) return null;
    const issueKey = log.issue_id || log.issue_identifier || null;
    const route =
      slug && issueKey
        ? log.target_id
          ? `/${slug}/issue/${encodeURIComponent(issueKey)}?commentId=${encodeURIComponent(log.target_id)}`
          : `/${slug}/issue/${encodeURIComponent(issueKey)}`
        : null;
    return {
      label: issueLabel,
      isComment: true,
      commentId: log.target_id || undefined,
      route,
    };
  }

  if (log.target_type === "issue") {
    const issueLabel =
      log.issue_identifier || (log.issue_id ? log.issue_id.slice(0, 8) : "");
    if (!issueLabel) return null;
    const issueKey = log.issue_id || log.issue_identifier || null;
    return {
      label: issueLabel,
      isComment: false,
      route:
        slug && issueKey
          ? `/${slug}/issue/${encodeURIComponent(issueKey)}`
          : null,
    };
  }

  if (log.target_type === "doc" && log.target_id) {
    return {
      label: log.summary || log.target_id.slice(0, 8),
      isComment: false,
      route: slug
        ? `/${slug}/more/docs/${encodeURIComponent(log.target_id)}`
        : null,
    };
  }

  if (log.target_type === "project" && log.target_id) {
    return {
      label: log.summary || log.target_id.slice(0, 8),
      isComment: false,
      route: slug
        ? `/${slug}/project/${encodeURIComponent(log.target_id)}`
        : null,
    };
  }

  if (log.target_type === "resource" && log.target_id) {
    return {
      label: log.target_id,
      isComment: false,
      route: null,
    };
  }

  return null;
}

/** Validate incoming OAuth 2.1 authorization request parameters (PKCE S256 required). */
export function validateMcpOAuthParams(
  params: McpOAuthAuthorizeParams,
): McpOAuthParamError | null {
  if (!params.clientId.trim() || !params.redirectUri.trim()) {
    return "missing_params";
  }
  if (params.responseType.trim() && params.responseType.trim() !== "code") {
    return "unsupported_response_type";
  }
  if (
    !params.codeChallenge.trim() ||
    params.codeChallengeMethod.trim() !== "S256"
  ) {
    return "pkce_required";
  }
  return null;
}

export function initialMcpOAuthAccess(
  requestedScopes: readonly PersonalAccessTokenScope[],
): McpAccess {
  const onlyRead =
    requestedScopes.length > 0 && !requestedScopes.includes("mcp:write");
  return onlyRead ? "ro" : "rw";
}

const UNSAFE_REDIRECT_SCHEMES = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
]);

/**
 * Guard external OAuth callback URLs before handing them to `Linking.openURL`.
 * Allows `http:`, `https:`, and native client custom schemes (e.g. `cursor:`)
 * while rejecting script/data/file URIs and malformed URLs.
 */
export function isSafeOAuthRedirectUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (UNSAFE_REDIRECT_SCHEMES.has(proto)) return false;
    return /^[a-z][a-z0-9+.-]*:$/.test(proto);
  } catch {
    return false;
  }
}

/** Construct the RFC 6749 `access_denied` callback URL when the user cancels consent. */
export function buildMcpOAuthDenyRedirectUrl(
  redirectUri: string,
  state?: string,
): string | null {
  if (!isSafeOAuthRedirectUrl(redirectUri)) return null;
  try {
    const url = new URL(redirectUri.trim());
    url.searchParams.set("error", "access_denied");
    url.searchParams.set(
      "error_description",
      "The user denied the authorization request",
    );
    if (state?.trim()) {
      url.searchParams.set("state", state.trim());
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Preserve OAuth query parameters across `/login?next=...` round-trips. */
export function buildMcpOAuthNextPath(params: McpOAuthAuthorizeParams): string {
  const qs = new URLSearchParams();
  if (params.clientId) qs.set("client_id", params.clientId);
  if (params.redirectUri) qs.set("redirect_uri", params.redirectUri);
  if (params.responseType) qs.set("response_type", params.responseType);
  if (params.codeChallenge) qs.set("code_challenge", params.codeChallenge);
  if (params.codeChallengeMethod) {
    qs.set("code_challenge_method", params.codeChallengeMethod);
  }
  if (params.state) qs.set("state", params.state);
  if (params.scope) qs.set("scope", params.scope);
  if (params.resource) qs.set("resource", params.resource);
  const query = qs.toString();
  return query ? `/oauth/authorize?${query}` : "/oauth/authorize";
}

/**
 * Only the comment's own non-guest author can drill through from a comment's
 * MCP badge into `Settings -> Multica MCP -> Logs` filtered by `comment_id`.
 */
export function canOpenMcpCommentLog(input: {
  entry: Pick<TimelineEntry, "actor_type" | "actor_id" | "actor_source">;
  currentUserId?: string | null;
  memberRole?: MemberRole | null;
  workspaceSlug?: string | null;
}): boolean {
  if (input.entry.actor_source !== "mcp") return false;
  if (input.entry.actor_type !== "member") return false;
  if (!input.currentUserId || input.entry.actor_id !== input.currentUserId) {
    return false;
  }
  if (input.memberRole === "guest") return false;
  return Boolean(input.workspaceSlug?.trim());
}

export function buildMcpCommentLogRoute(
  workspaceSlug: string,
  commentId: string,
): string {
  return `/${encodeURIComponent(workspaceSlug)}/more/settings/multica-mcp?view=logs&comment=${encodeURIComponent(commentId)}`;
}
