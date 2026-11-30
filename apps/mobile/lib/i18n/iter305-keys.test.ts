import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("expo-localization", () => ({
  getLocales: vi.fn(),
}));

// Iteration-305 share-link i18n. Same contract as members-keys.test.ts and
// invite-keys.test.ts: every key resolves in BOTH locales, and the zh values
// are real translations rather than copied English.
//
// The `{{max}}` case is the one worth spelling out: the uses line renders
// "3 / ∞" when the server sent no cap, and `∞` is passed IN as the interpolated
// value — so the zh string must keep the placeholder, not hard-code a number.
async function loadI18n() {
  return await import("./index");
}

describe("share-link i18n", () => {
  let mod: Awaited<ReturnType<typeof loadI18n>>;

  beforeEach(async () => {
    mod = await loadI18n();
    mod.resetI18nForTests();
    mod.setLocale("en");
  });

  const ZH_SPOT: Record<string, string> = {
    "members.tabMembers": "成员",
    "members.tabLinks": "链接",
    "members.shareLinksTitle": "分享链接",
    "members.shareLinksEmpty": "还没有分享链接。",
    "members.shareLinksDescription":
      "拿到链接的人都可以以所选角色加入，直到链接过期或被撤销。",
    "members.shareLinkUses": "已用 {{used}} / {{max}} 次",
    "members.shareLinkExpires": "过期：{{date}}",
    "members.shareLinkNeverExpires": "永久有效",
    "members.shareLinkExpired": "已过期",
    "members.shareLinkCopy": "复制链接",
    "members.shareLinkCopied": "链接已复制",
    "members.shareLinkCopyFailed": "复制链接失败",
    "members.shareLinkRevoke": "撤销链接",
    "members.shareLinkRevokeTitle": "撤销这条分享链接？",
    "members.shareLinkRevoked": "分享链接已撤销",
    "members.shareLinkRevokeFailed": "撤销分享链接失败",
    "members.shareLinkCreateTitle": "创建分享链接",
    "members.shareLinkCreate": "生成",
    "members.shareLinkCreating": "生成中...",
    "members.shareLinkCreatedToast": "分享链接已创建",
    "members.shareLinkCreateFailed": "创建分享链接失败",
    "members.shareLinkRoleLabel": "角色",
    "members.shareLinkExpiryLabel": "有效期",
    "members.shareLinkExpiry24h": "24 小时",
    "members.shareLinkExpiry7d": "7 天",
    "members.shareLinkExpiry30d": "30 天",
    "members.shareLinkExpiryNever": "永久有效",
    "members.shareLinkLoadFailed": "加载分享链接失败",
    "invite.shareLinkCodeMissing": "没有找到邀请码，请使用有效的分享链接。",
    "invite.shareLinkInvalid": "这个邀请链接无效或已过期。",
    "invite.shareLinkErrorTitle": "出错了",
    "invite.shareLinkTitle": "你被邀请加入 {{workspace}}",
    "invite.shareLinkInvitedBy": "邀请人：{{name}}",
    "invite.shareLinkJoinAs": "加入后的角色",
    "invite.shareLinkLoginRequired": "需要先登录才能加入这个工作区。",
    "invite.shareLinkJoin": "加入工作区",
    "invite.shareLinkJoining": "加入中...",
    "invite.shareLinkLoginToJoin": "登录后加入",
    "invite.shareLinkJoinedTitle": "已加入",
    "invite.shareLinkJoinedRedirecting": "正在进入工作区...",
    "invite.shareLinkJoinFailed": "加入工作区失败，链接可能已过期。",
    "invite.shareLinkSeatsFull":
      "已购买的成员席位都已用完。请联系工作区管理员增加席位后再试。",
    "invite.shareLinkSeatsUnavailable": "暂时无法核验成员席位，请稍后重试。",
    "invite.shareLinkFullTitle": "{{workspace}} 的成员已满",
    "invite.shareLinkRetry": "重试",
    "invite.shareLinkGoHome": "返回首页",
    "invite.shareLinkRoleAdmin": "管理员",
    "invite.shareLinkRoleMember": "成员",
  };

  it("resolves every share-link key in both locales", () => {
    for (const key of Object.keys(ZH_SPOT)) {
      expect(mod.translate(key), key).toBeTruthy();
      expect(mod.translate(key), key).not.toBe(key);
    }
    mod.setLocale("zh");
    for (const key of Object.keys(ZH_SPOT)) {
      expect(mod.translate(key), key).toBeTruthy();
      expect(mod.translate(key), key).not.toBe(key);
    }
  });

  it("has real zh translations (spot values)", () => {
    mod.setLocale("zh");
    for (const [key, value] of Object.entries(ZH_SPOT)) {
      expect(mod.translate(key), key).toBe(value);
    }
  });

  it("interpolates the unlimited marker into the uses line", () => {
    // `max` is the ∞ symbol when the server sent no cap. The zh and en strings
    // must both carry the placeholder, or the line renders a literal "{{max}}".
    mod.setLocale("zh");
    expect(mod.translate("members.shareLinkUses", { used: 3, max: "∞" })).toBe(
      "已用 3 / ∞ 次",
    );
    mod.setLocale("en");
    expect(mod.translate("members.shareLinkUses", { used: 3, max: "∞" })).toBe(
      "3 / ∞ uses",
    );
  });

  it("interpolates the workspace name into the invite heading", () => {
    mod.setLocale("zh");
    expect(mod.translate("invite.shareLinkTitle", { workspace: "MYSWY" })).toBe(
      "你被邀请加入 MYSWY",
    );
  });
});
