import { describe, expect, it } from "vitest";
import type { DingTalkGroup, DingTalkGroupBot } from "../types";
import {
  DINGTALK_CHAT_MANAGE_ISSUE,
  botForInstallation,
  classifyGroupForgetError,
  dingTalkBotIdentity,
  inactiveGroupCount,
  isUntitledGroup,
  mentionCountKey,
  MENTION_KEY_ONE,
  MENTION_KEY_OTHER,
  needsChatManagePermission,
  selectObservedGroups,
  shouldShowGroupInventory,
} from "./groups";

const bot = (over: Partial<DingTalkGroupBot> = {}): DingTalkGroupBot => ({
  installation_id: "inst-1",
  agent_id: "agent-1",
  bot_name: "Bot",
  bot_identity_issue: "",
  ...over,
});

const group = (over: Partial<DingTalkGroup> = {}): DingTalkGroup => ({
  conversation_id: "cid-1",
  conversation_title: "Team",
  bots: [bot()],
  ...over,
});

/**
 * The group inventory rules. These are the decisions web
 * (`dingtalk-bot-groups.tsx`) and the phone must make identically — and, in the
 * forget case, must NOT make identically to each other by accident.
 */
describe("botForInstallation", () => {
  it("picks the bot belonging to the requested installation", () => {
    const g = group({
      bots: [
        bot({ installation_id: "inst-a", bot_name: "A" }),
        bot({ installation_id: "inst-b", bot_name: "B" }),
      ],
    });
    expect(botForInstallation(g, "inst-b")?.bot_name).toBe("B");
  });

  it("returns null when the installation never saw this group", () => {
    // A group is shared: another workspace member's bot can be in it. Rendering
    // that bot's counters under this installation's name would invent activity.
    expect(botForInstallation(group(), "inst-other")).toBeNull();
  });

  it("tolerates a malformed row with no bots array", () => {
    const broken = { conversation_id: "cid-1", conversation_title: "" } as DingTalkGroup;
    expect(botForInstallation(broken, "inst-1")).toBeNull();
  });
});

describe("selectObservedGroups", () => {
  it("keeps only groups this installation observed", () => {
    const groups = [
      group({ conversation_id: "mine", bots: [bot()] }),
      group({
        conversation_id: "theirs",
        bots: [bot({ installation_id: "inst-2" })],
      }),
    ];
    expect(selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id)).toEqual([
      "mine",
    ]);
  });

  it("sorts a group with an activity time ahead of one without", () => {
    // "Seen working" outranks "has a row": the inventory exists to answer
    // "where is this bot actually being used".
    //
    // The IDs and titles are chosen so they would sort the OPPOSITE way on
    // their own — otherwise this passes for the wrong reason and a removed
    // activity rule goes unnoticed.
    const groups = [
      group({
        conversation_id: "aaa-never",
        conversation_title: "AAA",
        bots: [bot({ last_active_at: undefined })],
      }),
      group({
        conversation_id: "zzz-active",
        conversation_title: "ZZZ",
        bots: [bot({ last_active_at: "2026-11-01T00:00:00Z" })],
      }),
    ];
    expect(selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id)).toEqual([
      "zzz-active",
      "aaa-never",
    ]);
  });

  it("does not treat an unparseable activity time as activity", () => {
    // `Date.parse("")` and `Date.parse("nonsense")` are NaN. A comparator that
    // subtracts them yields NaN, which makes `sort` return a garbage order —
    // the row would land wherever it happened to be.
    const groups = [
      group({
        conversation_id: "aaa-bogus",
        conversation_title: "AAA",
        bots: [bot({ last_active_at: "not-a-date" })],
      }),
      group({
        conversation_id: "zzz-active",
        conversation_title: "ZZZ",
        bots: [bot({ last_active_at: "2026-11-01T00:00:00Z" })],
      }),
    ];
    expect(selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id)).toEqual([
      "zzz-active",
      "aaa-bogus",
    ]);
  });

  it("sorts active groups most-recent-first", () => {
    // IDs sort the opposite way from the timestamps, so an implementation that
    // fell through to the id tiebreak would fail here instead of silently
    // ignoring recency.
    const groups = [
      group({ conversation_id: "aaa-older", bots: [bot({ last_active_at: "2026-10-01T00:00:00Z" })] }),
      group({ conversation_id: "zzz-newer", bots: [bot({ last_active_at: "2026-11-30T00:00:00Z" })] }),
    ];
    expect(selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id)).toEqual([
      "zzz-newer",
      "aaa-older",
    ]);
  });

  it("breaks activity ties by title, empty titles last, then by conversation id", () => {
    // Empty-title handling is asserted in BOTH directions, and the empty
    // group's id sorts FIRST. Without that, "empty last" and "empty first"
    // produce the same array whenever the empty group's id happens to sort
    // last, and a flipped comparator would pass unnoticed.
    const same = "2026-11-01T00:00:00Z";
    const groups = [
      group({ conversation_id: "aaa", conversation_title: "", bots: [bot({ last_active_at: same })] }),
      group({ conversation_id: "zzz", conversation_title: "Zeta", bots: [bot({ last_active_at: same })] }),
      group({ conversation_id: "b", conversation_title: "Beta", bots: [bot({ last_active_at: same })] }),
      group({ conversation_id: "a2", conversation_title: "Alpha", bots: [bot({ last_active_at: same })] }),
      group({ conversation_id: "a1", conversation_title: "Alpha", bots: [bot({ last_active_at: same })] }),
    ];
    // The order must be TOTAL: two groups can share a title, and a list whose
    // order wobbles between renders reads as "the list changed".
    expect(
      selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id),
    ).toEqual(["a1", "a2", "b", "zzz", "aaa"]);
  });

  it("puts an empty title last even when only two groups share a timestamp", () => {
    // The minimal two-element case: an untitled group whose id sorts FIRST must
    // still render second. This is the assertion that fails the moment "empty
    // last" is flipped.
    const same = "2026-11-01T00:00:00Z";
    const groups = [
      group({ conversation_id: "aaa", conversation_title: "", bots: [bot({ last_active_at: same })] }),
      group({ conversation_id: "zzz", conversation_title: "Named", bots: [bot({ last_active_at: same })] }),
    ];
    expect(
      selectObservedGroups(groups, "inst-1").map((o) => o.group.conversation_id),
    ).toEqual(["zzz", "aaa"]);
  });

  it("returns nothing for an unknown installation instead of every group", () => {
    // The dangerous failure: returning the unfiltered list would show one bot's
    // groups under another bot's card.
    expect(selectObservedGroups([group()], "inst-missing")).toEqual([]);
    expect(selectObservedGroups([group()], "")).toEqual([]);
    expect(selectObservedGroups(undefined, "inst-1")).toEqual([]);
  });
});

describe("isUntitledGroup", () => {
  it("treats empty and whitespace-only titles as untitled", () => {
    expect(isUntitledGroup({ conversation_title: "" })).toBe(true);
    // DingTalk sometimes sends spaces for a title the app cannot read. Web
    // tests `!title`, which would render an invisible, unidentifiable row.
    expect(isUntitledGroup({ conversation_title: "   " })).toBe(true);
  });

  it("keeps a real title", () => {
    expect(isUntitledGroup({ conversation_title: "研发群" })).toBe(false);
  });
});

describe("dingTalkBotIdentity", () => {
  it("prefers the installation-keyed map over group rows", () => {
    // The map survives even when every group fell outside the active window,
    // which is exactly when the name is most needed.
    const identity = dingTalkBotIdentity(
      {
        groups: [group({ bots: [bot({ bot_name: "FromGroup" })] })],
        bot_identities: { "inst-1": bot({ bot_name: "FromMap" }) },
      },
      "inst-1",
    );
    expect(identity?.bot_name).toBe("FromMap");
  });

  it("falls back to a group row when the map is absent (older server)", () => {
    const identity = dingTalkBotIdentity(
      { groups: [group({ bots: [bot({ bot_name: "FromGroup" })] })] },
      "inst-1",
    );
    expect(identity?.bot_name).toBe("FromGroup");
  });

  it("prefers a group row that actually carries a name", () => {
    const identity = dingTalkBotIdentity(
      {
        groups: [
          group({ conversation_id: "a", bots: [bot({ bot_name: "  " })] }),
          group({ conversation_id: "b", bots: [bot({ bot_name: "Named" })] }),
        ],
      },
      "inst-1",
    );
    expect(identity?.bot_name).toBe("Named");
  });

  it("surfaces a permission issue recorded on ANY row, not just the chosen one", () => {
    // The map says "no issue"; one group's row recorded the failure. Printing
    // "all good" here hides the one actionable hint the user has.
    const identity = dingTalkBotIdentity(
      {
        groups: [
          group({ conversation_id: "a", bots: [bot({ bot_identity_issue: "" })] }),
          group({
            conversation_id: "b",
            bots: [bot({ bot_identity_issue: DINGTALK_CHAT_MANAGE_ISSUE })],
          }),
        ],
        bot_identities: { "inst-1": bot({ bot_identity_issue: "" }) },
      },
      "inst-1",
    );
    expect(identity?.bot_identity_issue).toBe(DINGTALK_CHAT_MANAGE_ISSUE);
    expect(needsChatManagePermission(identity)).toBe(true);
  });

  it("returns null when nothing describes the installation", () => {
    expect(dingTalkBotIdentity({ groups: [] }, "inst-1")).toBeNull();
    expect(dingTalkBotIdentity(null, "inst-1")).toBeNull();
    expect(dingTalkBotIdentity({ groups: [group()] }, "")).toBeNull();
  });
});

describe("inactiveGroupCount", () => {
  it("reads the per-installation count", () => {
    expect(inactiveGroupCount({ inactive_group_counts: { "inst-1": 7 } }, "inst-1")).toBe(7);
  });

  it("reads an omitted field as zero rather than unknown", () => {
    // An older server has no inactive bucket to page through, so a toggle that
    // opened onto an endpoint error would be worse than no toggle.
    expect(inactiveGroupCount({}, "inst-1")).toBe(0);
    expect(inactiveGroupCount({ inactive_group_counts: {} }, "inst-1")).toBe(0);
    expect(inactiveGroupCount(null, "inst-1")).toBe(0);
  });

  it("coerces nonsense to zero", () => {
    expect(inactiveGroupCount({ inactive_group_counts: { "inst-1": -3 } }, "inst-1")).toBe(0);
    expect(inactiveGroupCount({ inactive_group_counts: { "inst-1": 2.9 } }, "inst-1")).toBe(2);
    expect(
      inactiveGroupCount(
        { inactive_group_counts: { "inst-1": Number.NaN } },
        "inst-1",
      ),
    ).toBe(0);
  });
});

describe("shouldShowGroupInventory", () => {
  it("requires an exact true for the capability gate", () => {
    // A backend that predates discovery omits the field AND 404s the endpoint.
    // Truthiness would treat `undefined` as "yes" and poll a missing route.
    expect(
      shouldShowGroupInventory({ isPending: false, isError: false, discoverySupported: true }),
    ).toBe(true);
    for (const value of [undefined, false] as const) {
      expect(
        shouldShowGroupInventory({ isPending: false, isError: false, discoverySupported: value }),
      ).toBe(false);
    }
  });

  it("still renders while the read is in flight or failed", () => {
    // A read that has not answered is not evidence the feature is missing —
    // tucking the block away here would make a slow server look like "no groups
    // ever", and a failure would have nowhere to show its retry.
    expect(
      shouldShowGroupInventory({ isPending: true, isError: false, discoverySupported: undefined }),
    ).toBe(true);
    expect(
      shouldShowGroupInventory({ isPending: false, isError: true, discoverySupported: undefined }),
    ).toBe(true);
    expect(
      shouldShowGroupInventory({ isPending: true, isError: true, discoverySupported: false }),
    ).toBe(true);
  });
});

describe("mentionCountKey", () => {
  it("picks the singular message for exactly one mention", () => {
    // The mobile i18n layer has NO plural engine — `translate()` is a flat
    // lookup, so the CALLER must choose. Measured on device before this: a
    // group with one mention rendered "1 mentions".
    expect(mentionCountKey(1)).toBe(MENTION_KEY_ONE);
  });

  it("picks the plural message for zero and for many", () => {
    expect(mentionCountKey(0)).toBe(MENTION_KEY_OTHER);
    expect(mentionCountKey(2)).toBe(MENTION_KEY_OTHER);
    expect(mentionCountKey(42)).toBe(MENTION_KEY_OTHER);
  });

  it("treats a missing counter as zero, like web does", () => {
    // Web prints `bot.mention_count ?? 0`. If `undefined` reached the
    // interpolation instead, the row would read "undefined mentions".
    expect(mentionCountKey(undefined)).toBe(MENTION_KEY_OTHER);
    expect(mentionCountKey(null)).toBe(MENTION_KEY_OTHER);
    expect(mentionCountKey(Number.NaN)).toBe(MENTION_KEY_OTHER);
  });
});

describe("classifyGroupForgetError", () => {
  it("tells a permission failure apart from a retryable one", () => {
    // Only "failed" is worth a retry. The router limits forget to owner/admin,
    // so a plain member's 403 will never succeed no matter how often it is
    // tried — telling them "try again" is a lie.
    expect(classifyGroupForgetError(Object.assign(new Error("x"), { status: 403 }))).toBe(
      "forbidden",
    );
    expect(classifyGroupForgetError(Object.assign(new Error("x"), { status: 404 }))).toBe("gone");
    expect(classifyGroupForgetError(Object.assign(new Error("x"), { status: 500 }))).toBe(
      "failed",
    );
  });

  it("maps anything unrecognizable to a plain failure", () => {
    expect(classifyGroupForgetError(new Error("boom"))).toBe("failed");
    expect(classifyGroupForgetError("nope")).toBe("failed");
    expect(classifyGroupForgetError(null)).toBe("failed");
    expect(classifyGroupForgetError(Object.assign(new Error("x"), { status: 0 }))).toBe("failed");
  });
});
