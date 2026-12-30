import { describe, expect, it } from "vitest";
import {
  AgentAppsResponseSchema,
  AppActivityResponseSchema,
  AppCallUsageSchema,
  AppCatalogResponseSchema,
  AppConnectInitSchema,
  AppRequestListSchema,
  AppRequestSchema,
  AppRulesResponseSchema,
  AppSettingsResponseSchema,
  AppsOverviewSchema,
  ComposioToolkitListSchema,
  IssueAppCallsResponseSchema,
  LarkAuthBeginResponseSchema,
  LarkAuthPollResponseSchema,
  LarkDomainsResponseSchema,
  LarkManualAppResponseSchema,
  LarkRegisterBeginResponseSchema,
  LarkRegisterPollResponseSchema,
  PersonalAppImpactSchema,
  TeamAppImpactSchema,
  WorkspaceFeaturesSchema,
} from "./schemas";

describe("Connected Apps Zod schemas", () => {
  it("parses AppsOverview with valid connections, agent apps, team requests, and safe enum fallbacks", () => {
    const parsed = AppsOverviewSchema.parse({
      catalog_mode: "custom",
      allowed_toolkits: ["github", "feishu"],
      can_manage: true,
      team: [
        {
          id: "conn-1",
          toolkit_slug: "github",
          status: "active",
          connected_by: "user-1",
          connected_at: "2026-12-30T00:00:00Z",
          last_used_at: null,
          actions_blocked: true,
        },
      ],
      personal: [
        {
          id: "conn-2",
          toolkit_slug: "feishu",
          status: "active",
          connected_at: "2026-12-30T01:00:00Z",
          metadata: {
            brand: "feishu",
            app_id: "cli_abc",
            account_name: "Alice",
            granted_domains: ["docs", "im"],
          },
        },
      ],
      agent_apps: [
        {
          agent_id: "agent-1",
          toolkit_slug: "github",
          account_scope: "unknown_scope",
          level: "future_level",
        },
      ],
      team_requests: [
        {
          toolkit_slug: "slack",
          requested_by: ["user-2"],
          asked_by: ["user-2"],
          agent_ids: ["agent-1"],
          last_requested_at: "2026-12-30T02:00:00Z",
        },
      ],
    });

    expect(parsed.catalog_mode).toBe("custom");
    expect(parsed.can_manage).toBe(true);
    expect(parsed.team[0]?.actions_blocked).toBe(true);
    expect(parsed.personal[0]?.metadata?.granted_domains).toEqual([
      "docs",
      "im",
    ]);
    // Unknown enum values fall back to safest defaults
    expect(parsed.agent_apps[0]?.account_scope).toBe("personal");
    expect(parsed.agent_apps[0]?.level).toBe("confirm_writes");
    expect(parsed.team_requests?.[0]?.toolkit_slug).toBe("slack");
  });

  it("degrades malformed AppsOverview optional arrays and unknown catalog_mode safely", () => {
    const parsed = AppsOverviewSchema.parse({
      catalog_mode: "future_mode",
      allowed_toolkits: "not-an-array",
      can_manage: "yes",
      team_requests: "invalid",
    });

    expect(parsed.catalog_mode).toBe("curated");
    expect(parsed.allowed_toolkits).toEqual([]);
    expect(parsed.can_manage).toBe(false);
    expect(parsed.team).toEqual([]);
    expect(parsed.personal).toEqual([]);
    expect(parsed.agent_apps).toEqual([]);
    expect(parsed.team_requests).toEqual([]);
  });

  it("defaults AppRequest.redacted to true when omitted or malformed (fail-closed privacy)", () => {
    const omitted = AppRequestSchema.parse({
      id: "req-1",
      kind: "action",
      status: "pending",
      agent_id: "agent-1",
      approver_user_id: "user-1",
      account_scope: "personal",
      toolkit_slug: "gmail",
      tool_slug: "GMAIL_SEND_EMAIL",
      action_class: "send",
      expires_at: "2026-12-31T00:00:00Z",
      created_at: "2026-12-30T00:00:00Z",
    });
    expect(omitted.redacted).toBe(true);
    expect(omitted.adds_app).toBe(false);
    expect(omitted.issue_id).toBeNull();
    expect(omitted.chat_session_id).toBeNull();

    const malformedRedacted = AppRequestSchema.parse({
      id: "req-2",
      kind: "unknown_kind",
      status: "pending",
      agent_id: "agent-1",
      approver_user_id: "user-1",
      account_scope: "team",
      toolkit_slug: "slack",
      action_class: "unknown_class",
      redacted: "false",
      arguments: "not-a-record",
      expires_at: "2026-12-31T00:00:00Z",
      created_at: "2026-12-30T00:00:00Z",
    });
    expect(malformedRedacted.redacted).toBe(true);
    expect(malformedRedacted.kind).toBe("action");
    expect(malformedRedacted.action_class).toBe("send");
    expect(malformedRedacted.arguments).toBeUndefined();

    const explicitUnredacted = AppRequestSchema.parse({
      id: "req-3",
      kind: "connect",
      status: "pending",
      agent_id: "agent-1",
      approver_user_id: "user-1",
      account_scope: "personal",
      toolkit_slug: "feishu",
      action_class: "read",
      redacted: false,
      adds_app: true,
      can_decide: true,
      arguments: { scopes: ["docx:document:readonly"] },
      expires_at: "2026-12-31T00:00:00Z",
      created_at: "2026-12-30T00:00:00Z",
    });
    expect(explicitUnredacted.redacted).toBe(false);
    expect(explicitUnredacted.adds_app).toBe(true);
    expect(explicitUnredacted.can_decide).toBe(true);
    expect(explicitUnredacted.arguments).toEqual({
      scopes: ["docx:document:readonly"],
    });
  });

  it("parses AppRequestList, IssueAppCalls, AppCatalog, AppRules, AppSettings, AppActivity, and impacts", () => {
    const reqList = AppRequestListSchema.parse({
      requests: [],
      next_before: "2026-12-29T00:00:00Z",
    });
    expect(reqList.next_before).toBe("2026-12-29T00:00:00Z");

    const calls = IssueAppCallsResponseSchema.parse({
      calls: [
        {
          id: "call-1",
          task_id: "task-1",
          agent_id: "agent-1",
          account_scope: "team",
          account_owner_user_id: null,
          toolkit_slug: "gmail",
          tool_slug: "GMAIL_SEND_EMAIL",
          action_class: "send",
          outcome: "ok",
          request_id: null,
          error: null,
          created_at: "2026-12-30T10:00:00Z",
        },
      ],
    });
    expect(calls.calls).toHaveLength(1);
    expect(calls.calls[0]?.tool_slug).toBe("GMAIL_SEND_EMAIL");

    const catalog = AppCatalogResponseSchema.parse({
      catalog_mode: "all",
      apps: [
        {
          slug: "feishu",
          name: "Feishu",
          curated: true,
          provider: "multica_cli",
          connect_method: "oauth",
        },
      ],
    });
    expect(catalog.apps[0]?.provider).toBe("multica_cli");

    expect(
      AppSettingsResponseSchema.parse({
        catalog_mode: "all",
        allowed_toolkits: [],
      }).catalog_mode,
    ).toBe("all");
    expect(
      AppRulesResponseSchema.parse({
        rules: [
          {
            action_class: "write",
            policy: "allow",
            default_policy: "confirm",
            custom: true,
          },
        ],
      }).rules[0]?.policy,
    ).toBe("allow");
    expect(
      AppActivityResponseSchema.parse({
        calls: [
          {
            id: "act-1",
            agent_id: "agent-1",
            tool_slug: "GITHUB_CREATE_ISSUE",
            action_class: "write",
            outcome: "ok",
            created_at: "2026-12-30T10:00:00Z",
          },
        ],
      }).calls[0]?.issue_id,
    ).toBeNull();
    expect(
      TeamAppImpactSchema.parse({
        agents: [{ id: "a1", name: "Bot" }],
        active_tasks: 2,
        active_autopilots: "bad",
        pending_requests: 1,
      }),
    ).toEqual({
      agents: [{ id: "a1", name: "Bot" }],
      active_tasks: 2,
      active_autopilots: 0,
      pending_requests: 1,
    });
    expect(
      PersonalAppImpactSchema.parse({
        agents: [
          {
            id: "a1",
            name: "Bot",
            workspace_id: "w1",
            workspace_name: "Acme",
            running: true,
          },
        ],
      }).agents[0]?.running,
    ).toBe(true);
    expect(AgentAppsResponseSchema.parse({ apps: [] }).apps).toEqual([]);
    expect(
      AppConnectInitSchema.safeParse({ redirect_url: "" }).success,
    ).toBe(false);
    expect(
      ComposioToolkitListSchema.parse([{ slug: "gmail", name: "Gmail" }])[0]
        ?.connectable,
    ).toBe(true);
  });

  it("parses native Lark / Feishu CLI flow responses and rejects missing required tokens", () => {
    const domains = LarkDomainsResponseSchema.parse({
      domains: [{ key: "docs", recommended: true, scopes: ["docx:read"] }],
      existing_app: {
        brand: "lark",
        app_id: "cli_123",
        status: "active",
        account_name: "Bob",
        granted_domains: ["docs"],
      },
    });
    expect(domains.existing_app?.brand).toBe("lark");
    expect(domains.domains[0]?.key).toBe("docs");

    const regBegin = LarkRegisterBeginResponseSchema.parse({
      session_token: "tok-1",
      verification_url: "https://open.feishu.cn/verify",
      user_code: "ABCD-1234",
      expires_in: 300,
      interval: 5,
      brand: "feishu",
    });
    expect(regBegin.user_code).toBe("ABCD-1234");
    expect(
      LarkRegisterBeginResponseSchema.safeParse({
        session_token: "",
        verification_url: "https://open.feishu.cn/verify",
      }).success,
    ).toBe(false);

    expect(
      LarkRegisterPollResponseSchema.parse({
        status: "ready",
        app_id: "cli_999",
        brand: "feishu",
      }).app_id,
    ).toBe("cli_999");

    expect(
      LarkManualAppResponseSchema.parse({
        status: "saved",
        app_id: "cli_manual",
        brand: "lark",
      }).brand,
    ).toBe("lark");

    expect(
      LarkAuthBeginResponseSchema.parse({
        session_token: "auth-tok",
        verification_url: "https://open.feishu.cn/auth",
        app_id: "cli_999",
        expires_in: 300,
        interval: 5,
        brand: "feishu",
      }).app_id,
    ).toBe("cli_999");

    expect(
      LarkAuthPollResponseSchema.parse({
        status: "connected",
        account_name: "Alice",
        granted_domains: ["docs", "im"],
      }).status,
    ).toBe("connected");
  });

  it("parses AppCallUsage (off/observe/enforce) and degrades malformed breakdown safely", () => {
    const enforce = AppCallUsageSchema.parse({
      action: "enforce",
      used: 120,
      limit: 100,
      reset_at: "2027-01-01T00:00:00Z",
      members: [
        { user_id: "u1", calls: 80 },
        { user_id: null, calls: 40 },
      ],
    });
    expect(enforce).toEqual({
      action: "enforce",
      used: 120,
      limit: 100,
      reached: true,
      resetAt: "2027-01-01T00:00:00Z",
      members: [
        { userId: "u1", calls: 80 },
        { userId: null, calls: 40 },
      ],
    });

    const observe = AppCallUsageSchema.parse({
      action: "observe",
      used: 500,
      limit: 100,
      reached: true,
      members: "malformed",
    });
    expect(observe.reached).toBeNull();
    expect(observe.members).toEqual([]);

    const unknownAction = AppCallUsageSchema.parse({
      action: "new_server_mode",
      used: 10,
      limit: 100,
    });
    expect(unknownAction).toEqual({
      action: "off",
      used: null,
      limit: null,
      reached: null,
      resetAt: null,
      members: [],
    });

    const features = WorkspaceFeaturesSchema.parse({
      features: { team_app_accounts: { state: "locked" } },
    });
    expect(features.features.team_app_accounts).toBe("locked");
  });
});
