import { describe, expect, it } from "vitest";
import { TimelineEntriesSchema } from "@multica/core/api/schemas";
import { parseTimelineEntriesFast } from "@/lib/fast-timeline-parse";
import {
  AuthorizeMcpOAuthResponseSchema,
  CommentSchema,
  ListMcpCallLogsResponseSchema,
  ListPrivateProjectsResponseSchema,
  McpOAuthClientInfoSchema,
  McpOAuthGrantListSchema,
  PersonalAccessTokenSchema,
  RedeemDingTalkBindingTokenResponseSchema,
  RedeemLarkBindingTokenResponseSchema,
  RedeemSlackBindingTokenResponseSchema,
  RedeemTelegramBindingTokenResponseSchema,
  RedeemWecomBindingTokenResponseSchema,
  WorkspacePinnedResponseSchema,
  WorkspaceSchema,
} from "./schemas";

describe("iter332 schemas & fast-timeline parity", () => {
  it("parses actor_source and actor_source_label identically in TimelineEntriesSchema and parseTimelineEntriesFast", () => {
    const clean = [
      {
        type: "comment",
        id: "c1",
        actor_type: "member",
        actor_id: "u1",
        created_at: "2027-01-01T00:00:00Z",
        content: "Posted from Cursor",
        actor_source: "mcp",
        actor_source_label: "Cursor",
      },
      {
        type: "comment",
        id: "c2",
        actor_type: "member",
        actor_id: "u2",
        created_at: "2027-01-01T00:01:00Z",
        content: "Normal comment",
      },
    ];
    const zodClean = TimelineEntriesSchema.parse(clean);
    const fastClean = parseTimelineEntriesFast(clean);
    expect(fastClean).toEqual(zodClean);
    expect(fastClean).toBe(clean); // zero-clone fast path on clean payload

    const drifted = [
      {
        type: "comment",
        id: "c3",
        actor_type: "member",
        actor_id: "u1",
        created_at: "2027-01-01T00:02:00Z",
        content: "Drifted source",
        actor_source: 123,
        actor_source_label: { bad: true },
      },
    ];
    const zodDrifted = TimelineEntriesSchema.parse(drifted);
    const fastDrifted = parseTimelineEntriesFast(drifted);
    expect(fastDrifted).toEqual(zodDrifted);
    expect(fastDrifted?.[0]?.actor_source).toBeUndefined();
    expect(fastDrifted?.[0]?.actor_source_label).toBeUndefined();

    const parsedComment = CommentSchema.parse({
      id: "c1",
      actor_source: "mcp",
      actor_source_label: "Claude Code",
    });
    expect(parsedComment.actor_source).toBe("mcp");
    expect(parsedComment.actor_source_label).toBe("Claude Code");
  });

  it("parses MCP OAuth client info, grants, call logs, and scoped PATs leniently", () => {
    const client = McpOAuthClientInfoSchema.parse({
      client_id: "cli_1",
      client_name: "Cursor",
      client_uri: "https://cursor.com",
      redirect_uri: "cursor://callback",
      redirect_host: "cursor://callback",
      locked_workspace_slug: "myswy",
      requested_scopes: ["mcp:read", "mcp:write", "unknown_future_scope"],
    });
    expect(client.requested_scopes).toEqual(["mcp:read", "mcp:write"]);

    expect(
      AuthorizeMcpOAuthResponseSchema.parse({
        redirect_to: "cursor://callback?code=xyz",
      }),
    ).toEqual({ redirect_to: "cursor://callback?code=xyz" });

    const grants = McpOAuthGrantListSchema.parse([
      {
        id: "g1",
        client_id: "cli_1",
        client_name: "Cursor",
        workspace_id: "w1",
        workspace_name: "MYSWY",
        workspace_slug: "myswy",
        scopes: ["mcp:read", "future"],
        last_used_at: null,
        created_at: "2027-01-01T00:00:00Z",
      },
      { bad: "missing id" },
    ]);
    expect(grants).toHaveLength(1);
    expect(grants[0].scopes).toEqual(["mcp:read"]);

    const logs = ListMcpCallLogsResponseSchema.parse({
      logs: [
        {
          id: "l1",
          tool_name: "add_comment",
          action_kind: "write",
          status: "ok",
          duration_ms: 19,
          created_at: "2027-01-01T00:00:00Z",
        },
        { bad: true },
      ],
      clients: ["Cursor", 42],
      has_more: true,
      next_cursor: "cur_2",
      can_view_workspace: true,
    });
    expect(logs.logs).toHaveLength(1);
    expect(logs.clients).toEqual(["Cursor"]);
    expect(logs.can_view_workspace).toBe(true);

    const pat = PersonalAccessTokenSchema.parse({
      id: "t1",
      name: "Cursor · MYSWY",
      token_prefix: "mul_abc",
      scopes: ["mcp:read", "mcp:write"],
      workspace_id: "w1",
      workspace_name: "MYSWY",
    });
    expect(pat.scopes).toEqual(["mcp:read", "mcp:write"]);
    expect(pat.workspace_id).toBe("w1");
  });

  it("parses Workspace pinned_at, PrivateProjectOverview list, and 5 IM redeem responses", () => {
    const ws = WorkspaceSchema.parse({
      id: "w1",
      name: "MYSWY",
      slug: "myswy",
      pinned_at: "2027-01-01T04:00:00Z",
    });
    expect(ws.pinned_at).toBe("2027-01-01T04:00:00Z");
    expect(
      WorkspacePinnedResponseSchema.parse({ pinned_at: "2027-01-01T04:00:00Z" }),
    ).toEqual({ pinned_at: "2027-01-01T04:00:00Z" });
    expect(WorkspacePinnedResponseSchema.parse({ pinned_at: null })).toEqual({
      pinned_at: null,
    });

    const priv = ListPrivateProjectsResponseSchema.parse({
      projects: [
        {
          id: "p1",
          title: "Private Ops",
          icon: "🔒",
          lead_type: "member",
          lead_id: "u1",
          created_at: "2027-01-01T00:00:00Z",
          archived_at: null,
          is_member: false,
          members: [
            {
              user_id: "u1",
              name: "Alice",
              email: "alice@example.com",
              avatar_url: null,
            },
          ],
        },
        { malformed: true },
      ],
      total: 1,
    });
    expect(priv.projects).toHaveLength(1);
    expect(priv.projects[0].members[0].name).toBe("Alice");

    expect(
      RedeemLarkBindingTokenResponseSchema.parse({
        workspace_id: "w1",
        installation_id: "i1",
        lark_open_id: "ou_1",
      }).lark_open_id,
    ).toBe("ou_1");
    expect(
      RedeemSlackBindingTokenResponseSchema.parse({
        workspace_id: "w1",
        installation_id: "i1",
        slack_user_id: "U1",
      }).slack_user_id,
    ).toBe("U1");
    expect(
      RedeemDingTalkBindingTokenResponseSchema.parse({
        workspace_id: "w1",
        installation_id: "i1",
        dingtalk_user_id: "D1",
      }).dingtalk_user_id,
    ).toBe("D1");
    expect(
      RedeemWecomBindingTokenResponseSchema.parse({
        workspace_id: "w1",
        installation_id: "i1",
        wecom_user_id: "W1",
      }).wecom_user_id,
    ).toBe("W1");
    expect(
      RedeemTelegramBindingTokenResponseSchema.parse({
        workspace_id: "w1",
        installation_id: "i1",
        telegram_user_id: "12345",
      }).telegram_user_id,
    ).toBe("12345");
  });
});
