import { describe, expect, it } from "vitest";
import {
  BeginWecomInstallResponseSchema,
  ListTelegramInstallationsResponseSchema,
  ListWeixinInstallationsResponseSchema,
  TelegramInstallationSchema,
  WecomInstallStatusResponseSchema,
  WeixinLoginSchema,
  isWeixinLoginPending,
  isWeixinVerificationRequired,
} from "@/data/schemas";
import { channelRowState } from "./integration-channel";
import {
  ALL_MESSAGING_CHANNELS,
  OWNER_OR_ADMIN_CHANNELS,
  WECOM_SCAN_ERROR_REASONS,
  canManageChannel,
  classifyWeixinLoginStatus,
  telegramBotTokenError,
  wecomPollIntervalMs,
  wecomScanBeginHttpErrorReason,
  wecomScanErrorKey,
  wecomScanPollHttpErrorReason,
  weixinConflictFromError,
  weixinShouldPoll,
} from "./im-channel-flows";

describe("6-channel permission matrix (OWNER_OR_ADMIN_CHANNELS parity)", () => {
  it("matches web OWNER_OR_ADMIN_CHANNELS exactly", () => {
    expect(ALL_MESSAGING_CHANNELS).toEqual([
      "lark",
      "slack",
      "dingtalk",
      "wecom",
      "weixin",
      "telegram",
    ]);
    expect(Array.from(OWNER_OR_ADMIN_CHANNELS).sort()).toEqual([
      "dingtalk",
      "lark",
      "slack",
      "weixin",
    ]);
  });

  it("allows workspace admins everywhere, agent owners on lark/slack/dingtalk/weixin only", () => {
    for (const ch of ALL_MESSAGING_CHANNELS) {
      expect(
        canManageChannel(ch, { isWorkspaceAdmin: true, isAgentOwner: false }),
      ).toBe(true);
      expect(
        canManageChannel(ch, { isWorkspaceAdmin: false, isAgentOwner: false }),
      ).toBe(false);
    }

    expect(
      canManageChannel("lark", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(true);
    expect(
      canManageChannel("slack", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(true);
    expect(
      canManageChannel("dingtalk", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(true);
    expect(
      canManageChannel("weixin", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(true);
    expect(
      canManageChannel("wecom", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(false);
    expect(
      canManageChannel("telegram", { isWorkspaceAdmin: false, isAgentOwner: true }),
    ).toBe(false);
  });
});

describe("Weixin schemas & state machine", () => {
  it("parses installations and login payloads including dynamic need_verifycode statuses", () => {
    const list = ListWeixinInstallationsResponseSchema.parse({
      configured: true,
      install_supported: true,
      installations: [
        {
          id: "wx-1",
          workspace_id: "ws-1",
          agent_id: "ag-1",
          bot_id: "bot-wx",
          user_id: "wxid_123",
          status: "active",
        },
      ],
    });
    expect(list.installations).toHaveLength(1);
    expect(list.installations[0]?.user_id).toBe("wxid_123");

    const verifyLogin = WeixinLoginSchema.parse({
      id: "login-1",
      status: "scaned_need_verifycode",
      qr_code_url: "https://ilinkai.weixin.qq.com/qr/1",
      expires_at: "2026-12-31T12:00:00Z",
    });
    expect(isWeixinVerificationRequired(verifyLogin.status)).toBe(true);
    expect(isWeixinLoginPending(verifyLogin.status)).toBe(true);
    expect(weixinShouldPoll(verifyLogin.status)).toBe(false);
    expect(classifyWeixinLoginStatus(verifyLogin.status)).toBe("verify_code");

    // confirmed without installation_id fails refinement
    expect(
      WeixinLoginSchema.safeParse({ id: "login-2", status: "confirmed" }).success,
    ).toBe(false);
    expect(
      WeixinLoginSchema.safeParse({
        id: "login-2",
        status: "confirmed",
        installation_id: "inst-1",
      }).success,
    ).toBe(true);
  });

  it("extracts 409 weixin_already_connected conflict metadata", () => {
    expect(
      weixinConflictFromError({
        status: 409,
        body: {
          code: "weixin_already_connected",
          agent_id: "ag-9",
          agent_name: "Ops Bot",
        },
      }),
    ).toEqual({
      code: "weixin_already_connected",
      agentId: "ag-9",
      agentName: "Ops Bot",
    });

    expect(
      weixinConflictFromError({
        status: 409,
        body: { code: "other" },
      }),
    ).toBeNull();
  });

  it("polls only while wait / scaned / scaned_but_redirect", () => {
    expect(weixinShouldPoll("wait")).toBe(true);
    expect(weixinShouldPoll("scaned")).toBe(true);
    expect(weixinShouldPoll("scaned_but_redirect")).toBe(true);
    expect(weixinShouldPoll("need_verifycode")).toBe(false);
    expect(weixinShouldPoll("confirmed")).toBe(false);
    expect(weixinShouldPoll("expired")).toBe(false);
    expect(weixinShouldPoll("verify_code_blocked")).toBe(false);
    expect(weixinShouldPoll("binded_redirect")).toBe(false);
  });
});

describe("WeCom QR scan schemas & state machine", () => {
  it("maps all 10 terminal scan error reasons to distinct localized i18n keys", () => {
    const keys = new Set(WECOM_SCAN_ERROR_REASONS.map((r) => wecomScanErrorKey(r)));
    expect(WECOM_SCAN_ERROR_REASONS).toHaveLength(10);
    expect(keys.size).toBe(10);
    expect(wecomScanErrorKey("unknown_future_code")).toBe(
      "agents.integrations.wecomScanErrorInternal",
    );
  });

  it("maps begin and poll HTTP errors and clamps poll interval", () => {
    expect(wecomScanBeginHttpErrorReason(409)).toBe("already_connected");
    expect(wecomScanBeginHttpErrorReason(429)).toBe("rate_limited");
    expect(wecomScanBeginHttpErrorReason(503)).toBe("integration_unconfigured");
    expect(wecomScanPollHttpErrorReason(404)).toBe("session_lost");
    expect(wecomScanPollHttpErrorReason(401)).toBe("session_lost");
    expect(wecomScanPollHttpErrorReason(403)).toBe("session_lost");
    expect(wecomScanPollHttpErrorReason(502)).toBeNull();

    expect(wecomPollIntervalMs(0.2)).toBe(1000);
    expect(wecomPollIntervalMs(3)).toBe(3000);
    expect(wecomPollIntervalMs(undefined)).toBe(2000);
  });

  it("parses begin and status payloads", () => {
    expect(
      BeginWecomInstallResponseSchema.parse({
        session_id: "sess-1",
        status: "creating",
        poll_interval_seconds: 1,
      }),
    ).toEqual({
      session_id: "sess-1",
      status: "creating",
      poll_interval_seconds: 1,
    });

    expect(
      WecomInstallStatusResponseSchema.parse({
        status: "pending",
        qr_code_url: "https://open.work.weixin.qq.com/qr/1",
        expires_in_seconds: 240,
        poll_interval_seconds: 2,
      }),
    ).toMatchObject({
      status: "pending",
      qr_code_url: "https://open.work.weixin.qq.com/qr/1",
      expires_in_seconds: 240,
      poll_interval_seconds: 2,
    });
  });
});

describe("Telegram schemas, token validation & channelRowState", () => {
  it("parses Telegram installations and formats @bot_username in channelRowState", () => {
    const parsed = ListTelegramInstallationsResponseSchema.parse({
      configured: true,
      install_supported: true,
      installations: [
        TelegramInstallationSchema.parse({
          id: "tg-1",
          agent_id: "ag-1",
          bot_id: "123456",
          bot_username: "multica_demo_bot",
          status: "active",
        }),
      ],
    });
    const row = channelRowState(parsed, false);
    expect(row.kind).toBe("connected");
    expect(row.botLabels).toEqual(["@multica_demo_bot"]);
  });

  it("validates BotFather token format", () => {
    expect(telegramBotTokenError("")).toBe("agents.integrations.byoRequired");
    expect(telegramBotTokenError("   ")).toBe("agents.integrations.byoRequired");
    expect(telegramBotTokenError("not-a-token")).toBe(
      "agents.integrations.telegramTokenFormat",
    );
    expect(telegramBotTokenError("123456789:ABCdef_XYZ")).toBeNull();
  });
});
