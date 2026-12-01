import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("expo-localization", () => ({
  getLocales: vi.fn(),
}));

// Iteration-306 DingTalk observed-group i18n. Same contract as
// iter305-keys.test.ts: every key resolves in BOTH locales, and the zh values
// are real translations rather than copied English.
//
// The plural case is the one worth spelling out. Web ships
// `group_mentions_one` / `group_mentions_other`, but THIS i18n layer has no
// plural engine — `translate()` is a flat dictionary lookup plus `{{}}`
// substitution, so a `_one`/`_other` pair would render as raw key ids. The test
// below pins the single-message replacement, so a later "port web's keys
// verbatim" edit fails here instead of shipping `agents.integrations.…_other`
// onto the screen.
async function loadI18n() {
  return await import("./index");
}

describe("DingTalk observed-group i18n", () => {
  let mod: Awaited<ReturnType<typeof loadI18n>>;

  beforeEach(async () => {
    mod = await loadI18n();
    mod.resetI18nForTests();
    mod.setLocale("en");
  });

  const ZH_SPOT: Record<string, string> = {
    "agents.integrations.dingtalkGroupsTitle": "近期钉群",
    "agents.integrations.dingtalkGroupsDescription":
      "工作区成员关联钉钉账号并在群内 @ 该机器人后，群会显示在这里。默认展示最近 90 天活跃的群。",
    "agents.integrations.dingtalkGroupsLoading": "正在加载钉群…",
    "agents.integrations.dingtalkGroupsEmpty": "还没有群聊记录。",
    "agents.integrations.dingtalkGroupsNoRecent": "最近 90 天没有活跃群。",
    "agents.integrations.dingtalkGroupsError": "无法加载钉群。",
    "agents.integrations.dingtalkGroupsRetry": "重试",
    "agents.integrations.dingtalkGroupsInactive": "长期未活跃（{{count}}）",
    "agents.integrations.dingtalkGroupsLoadMore": "加载更多",
    "agents.integrations.dingtalkGroupUntitled": "未命名钉群",
    "agents.integrations.dingtalkGroupLastActive": "最近活跃 {{time}}",
    "agents.integrations.dingtalkGroupMentions_one": "被 @ {{count}} 次",
    "agents.integrations.dingtalkGroupMentions_other": "被 @ {{count}} 次",
    "agents.integrations.dingtalkGroupConversationIdLabel": "钉群会话 ID",
    "agents.integrations.dingtalkBotIdentityUnavailable": "身份暂不可用",
    "agents.integrations.dingtalkBotPermissionHintPrefix":
      "请在钉钉开放平台为此机器人的应用开通",
    "agents.integrations.dingtalkBotPermissionHintSuffix":
      "权限，然后在任一已添加该机器人的钉群中重新 @ 它。",
    "agents.integrations.dingtalkGroupForget": "忘记",
    "agents.integrations.dingtalkGroupForgetTitle": "忘记这个群？",
    "agents.integrations.dingtalkGroupForgetDesc":
      "该群会从 Multica 的群列表中移除，对话和消息记录不会删除。以后再次 @ 机器人时，群会重新出现。",
    "agents.integrations.dingtalkGroupForgetConfirm": "忘记群",
    "agents.integrations.dingtalkGroupForgetCancel": "取消",
    "agents.integrations.dingtalkGroupForgetSuccess": "已从群列表移除",
    "agents.integrations.dingtalkGroupForgetFailed": "无法移除该群",
    "agents.integrations.dingtalkGroupForgetForbidden":
      "只有工作区所有者或管理员可以移除群。",
    "agents.integrations.dingtalkGroupForgetGone": "该群已不在列表中，已为你刷新。",
  };

  it("resolves every group key in both locales", () => {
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

  it("carries BOTH mention messages, since the caller picks between them", () => {
    // Measured on device before this: a group with one mention rendered
    // "1 mentions". `translate()` has no plural resolver, so
    // `core/dingtalk/groups.ts mentionCountKey` selects the key and the locale
    // only has to define both. A missing suffix would surface as a raw id.
    for (const locale of ["en", "zh"] as const) {
      mod.setLocale(locale);
      for (const key of [
        "agents.integrations.dingtalkGroupMentions_one",
        "agents.integrations.dingtalkGroupMentions_other",
      ]) {
        expect(mod.translate(key), `${locale} ${key}`).not.toBe(key);
      }
    }

    mod.setLocale("en");
    expect(
      mod.translate("agents.integrations.dingtalkGroupMentions_one", { count: 1 }),
    ).toBe("1 mention");
    expect(
      mod.translate("agents.integrations.dingtalkGroupMentions_other", { count: 3 }),
    ).toBe("3 mentions");
  });

  it("interpolates the counters", () => {
    mod.setLocale("zh");
    expect(
      mod.translate("agents.integrations.dingtalkGroupsInactive", { count: 7 }),
    ).toBe("长期未活跃（7）");
    expect(
      mod.translate("agents.integrations.dingtalkGroupMentions_other", { count: 4 }),
    ).toBe("被 @ 4 次");
    expect(
      mod.translate("agents.integrations.dingtalkGroupLastActive", {
        time: "3 小时前",
      }),
    ).toBe("最近活跃 3 小时前");

    mod.setLocale("en");
    expect(
      mod.translate("agents.integrations.dingtalkGroupsInactive", { count: 7 }),
    ).toBe("Long inactive (7)");
    expect(
      mod.translate("agents.integrations.dingtalkGroupMentions_other", { count: 4 }),
    ).toBe("4 mentions");
  });
});
