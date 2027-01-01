import { describe, expect, it } from "vitest";
import type {
  McpCallLog,
  McpOAuthGrant,
  PersonalAccessToken,
} from "@multica/core/types";
import {
  accessFromMcpScopes,
  buildMcpCallLogsParams,
  buildMcpCommentLogRoute,
  buildMcpEndpointUrl,
  buildMcpOAuthDenyRedirectUrl,
  buildMcpOAuthNextPath,
  buildMcpOAuthSnippet,
  buildMcpStaticTokenSnippet,
  canOpenMcpCommentLog,
  initialMcpOAuthAccess,
  isMcpOnlyToken,
  isSafeOAuthRedirectUrl,
  MCP_LOG_ALL_CLIENTS,
  mcpClientInitials,
  resolveMcpLogTarget,
  scopesForMcpAccess,
  toUnifiedMcpConnections,
  validateMcpOAuthParams,
} from "./multica-mcp";

describe("multica-mcp helpers", () => {
  it("builds workspace-scoped and account-level MCP endpoint URLs", () => {
    expect(buildMcpEndpointUrl("https://mu.zztweb.top/", "myswy-works")).toBe(
      "https://mu.zztweb.top/w/myswy-works/mcp",
    );
    expect(buildMcpEndpointUrl("https://mu.zztweb.top///", null)).toBe(
      "https://mu.zztweb.top/mcp",
    );
    expect(buildMcpEndpointUrl("", "team space")).toBe(
      "https://api.multica.ai/w/team%20space/mcp",
    );
  });

  it("builds OAuth 2.1 and static Bearer snippets for all client tabs", () => {
    const url = "https://mu.zztweb.top/w/demo/mcp";
    expect(JSON.parse(buildMcpOAuthSnippet("json", url, "demo"))).toEqual({
      mcpServers: { multica: { url } },
    });
    expect(buildMcpOAuthSnippet("claude", url, "demo")).toBe(
      `claude mcp add --transport http multica ${url}`,
    );
    expect(buildMcpOAuthSnippet("codex", url, "demo")).toBe(
      `[mcp_servers.multica]\nurl = "${url}"`,
    );
    expect(buildMcpOAuthSnippet("cli", url, "demo")).toBe(
      "multica mcp --workspace demo",
    );
    expect(buildMcpOAuthSnippet("cli", url, null)).toBe("multica mcp");

    expect(
      JSON.parse(buildMcpStaticTokenSnippet("cursor", url, "pat_123", "demo")),
    ).toEqual({
      mcpServers: {
        multica: {
          url,
          headers: { Authorization: "Bearer pat_123" },
        },
      },
    });
    expect(buildMcpStaticTokenSnippet("claude", url, "pat_123", "demo")).toBe(
      `claude mcp add --transport http multica ${url} --header "Authorization: Bearer pat_123"`,
    );
    expect(buildMcpStaticTokenSnippet("codex", url, "pat_123", "demo")).toContain(
      'http_headers = { Authorization = "Bearer pat_123" }',
    );
  });

  it("maps access levels, MCP-only tokens, and unified connection sorting", () => {
    expect(scopesForMcpAccess("ro")).toEqual(["mcp:read"]);
    expect(scopesForMcpAccess("rw")).toEqual(["mcp:read", "mcp:write"]);
    expect(accessFromMcpScopes(["mcp:read"])).toBe("ro");
    expect(accessFromMcpScopes(["mcp:read", "mcp:write"])).toBe("rw");

    expect(isMcpOnlyToken({ scopes: ["mcp:read"] })).toBe(true);
    expect(isMcpOnlyToken({ scopes: ["full"] })).toBe(false);
    expect(isMcpOnlyToken({ scopes: undefined })).toBe(false);

    expect(mcpClientInitials("Claude Code")).toBe("CC");
    expect(mcpClientInitials("Cursor")).toBe("CU");
    expect(mcpClientInitials("")).toBe("MC");

    const grants: McpOAuthGrant[] = [
      {
        id: "g1",
        client_id: "c1",
        client_name: "Claude Code",
        workspace_id: "w1",
        workspace_name: "Demo",
        workspace_slug: "demo",
        scopes: ["mcp:read", "mcp:write"],
        last_used_at: "2027-01-01T08:00:00Z",
        created_at: "2027-01-01T01:00:00Z",
      },
    ];
    const pats: PersonalAccessToken[] = [
      {
        id: "p-full",
        name: "General CLI",
        token_prefix: "mul_1",
        scopes: ["full"],
        expires_at: null,
        last_used_at: "2027-01-01T10:00:00Z",
        created_at: "2027-01-01T01:00:00Z",
      },
      {
        id: "p-mcp",
        name: "Script MCP",
        token_prefix: "mul_2",
        scopes: ["mcp:read"],
        workspace_id: "w1",
        workspace_name: "Demo",
        expires_at: null,
        last_used_at: "2027-01-01T09:00:00Z",
        created_at: "2027-01-01T02:00:00Z",
      },
    ];

    const unified = toUnifiedMcpConnections(grants, pats);
    expect(unified.map((u) => `${u.kind}:${u.id}`)).toEqual([
      "pat:p-mcp",
      "oauth:g1",
    ]);
  });

  it("constructs MCP call log query params with filter, cursor, and comment focus", () => {
    expect(
      buildMcpCallLogsParams({
        scope: "workspace",
        filter: "write",
        client: "Cursor",
        before: "cur_1",
      }),
    ).toEqual({
      limit: 50,
      scope: "workspace",
      action: "write",
      client: "Cursor",
      before: "cur_1",
      include_clients: false,
    });

    expect(
      buildMcpCallLogsParams({
        scope: "me",
        filter: "failed",
        client: MCP_LOG_ALL_CLIENTS,
      }),
    ).toEqual({
      limit: 50,
      status: "failed",
    });

    // Comment focus supersedes action/status/client filters (matches web).
    expect(
      buildMcpCallLogsParams({
        scope: "me",
        filter: "write",
        client: "Cursor",
        focusedCommentId: "cmt-123",
      }),
    ).toEqual({
      limit: 50,
      comment_id: "cmt-123",
    });
  });

  it("resolves MCP call log target links for comment, issue, doc, project, and resource", () => {
    const baseLog: McpCallLog = {
      id: "l1",
      user_id: "u1",
      auth_type: "oauth",
      token_name: "Cursor",
      token_prefix: "",
      client_name: "Cursor",
      tool_name: "add_comment",
      action_kind: "write",
      status: "ok",
      duration_ms: 42,
      created_at: "2027-01-01T00:00:00Z",
    };

    expect(
      resolveMcpLogTarget(
        {
          ...baseLog,
          target_type: "comment",
          target_id: "c-99",
          issue_id: "iss-1",
          issue_identifier: "MYS-42",
        },
        "myswy",
      ),
    ).toEqual({
      label: "MYS-42",
      isComment: true,
      commentId: "c-99",
      route: "/myswy/issue/iss-1?commentId=c-99",
    });

    expect(
      resolveMcpLogTarget(
        {
          ...baseLog,
          target_type: "doc",
          target_id: "doc-1",
          summary: "Runbook",
        },
        "myswy",
      ),
    ).toEqual({
      label: "Runbook",
      isComment: false,
      route: "/myswy/more/docs/doc-1",
    });

    expect(
      resolveMcpLogTarget(
        {
          ...baseLog,
          target_type: "project",
          target_id: "prj-1",
          summary: "Android",
        },
        "myswy",
      ),
    ).toEqual({
      label: "Android",
      isComment: false,
      route: "/myswy/project/prj-1",
    });

    expect(
      resolveMcpLogTarget(
        {
          ...baseLog,
          target_type: "resource",
          target_id: "multica://workspace/demo",
        },
        "myswy",
      ),
    ).toEqual({
      label: "multica://workspace/demo",
      isComment: false,
      route: null,
    });
  });

  it("validates OAuth 2.1 PKCE parameters and redirect URLs", () => {
    const valid = {
      clientId: "cli_1",
      redirectUri: "http://127.0.0.1:4321/callback",
      responseType: "code",
      codeChallenge: "abc123",
      codeChallengeMethod: "S256",
      state: "st_9",
      scope: "mcp:read mcp:write",
      resource: "https://mu.zztweb.top/w/demo/mcp",
    };
    expect(validateMcpOAuthParams(valid)).toBeNull();
    expect(validateMcpOAuthParams({ ...valid, clientId: "" })).toBe(
      "missing_params",
    );
    expect(validateMcpOAuthParams({ ...valid, responseType: "token" })).toBe(
      "unsupported_response_type",
    );
    expect(
      validateMcpOAuthParams({ ...valid, codeChallengeMethod: "plain" }),
    ).toBe("pkce_required");

    expect(initialMcpOAuthAccess(["mcp:read"])).toBe("ro");
    expect(initialMcpOAuthAccess(["mcp:read", "mcp:write"])).toBe("rw");
    expect(initialMcpOAuthAccess([])).toBe("rw");

    expect(isSafeOAuthRedirectUrl("https://client.example/cb")).toBe(true);
    expect(isSafeOAuthRedirectUrl("cursor://callback?code=1")).toBe(true);
    expect(isSafeOAuthRedirectUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeOAuthRedirectUrl("data:text/html,hi")).toBe(false);
    expect(isSafeOAuthRedirectUrl("file:///etc/passwd")).toBe(false);

    const denyUrl = buildMcpOAuthDenyRedirectUrl(valid.redirectUri, "st_9");
    expect(denyUrl).toContain("error=access_denied");
    expect(denyUrl).toContain("state=st_9");

    const nextPath = buildMcpOAuthNextPath(valid);
    expect(nextPath.startsWith("/oauth/authorize?")).toBe(true);
    expect(nextPath).toContain("client_id=cli_1");
    expect(nextPath).toContain("code_challenge_method=S256");
  });

  it("gates CommentMcpBadge log drill-through to the comment's non-guest author", () => {
    const mcpEntry = {
      actor_type: "member",
      actor_id: "u1",
      actor_source: "mcp",
    };
    expect(
      canOpenMcpCommentLog({
        entry: mcpEntry,
        currentUserId: "u1",
        memberRole: "member",
        workspaceSlug: "myswy",
      }),
    ).toBe(true);
    expect(
      canOpenMcpCommentLog({
        entry: mcpEntry,
        currentUserId: "u1",
        memberRole: "guest",
        workspaceSlug: "myswy",
      }),
    ).toBe(false);
    expect(
      canOpenMcpCommentLog({
        entry: mcpEntry,
        currentUserId: "u2",
        memberRole: "owner",
        workspaceSlug: "myswy",
      }),
    ).toBe(false);
    expect(
      canOpenMcpCommentLog({
        entry: { ...mcpEntry, actor_source: null },
        currentUserId: "u1",
        memberRole: "owner",
        workspaceSlug: "myswy",
      }),
    ).toBe(false);
    expect(buildMcpCommentLogRoute("myswy", "cmt 1")).toBe(
      "/myswy/more/settings/multica-mcp?view=logs&comment=cmt%201",
    );
  });
});
