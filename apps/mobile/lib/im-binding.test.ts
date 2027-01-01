import { describe, expect, it } from "vitest";
import type { Workspace } from "@multica/core/types";
import { ApiError } from "@/data/api-error";
import {
  buildImBindNextPath,
  classifyImBindingError,
  IM_BINDING_CHANNELS,
  parseImBindingInput,
  resolveBoundWorkspaceTarget,
} from "./im-binding";

const makeWorkspace = (id: string, slug: string): Workspace => ({
  id,
  name: slug,
  slug,
  description: null,
  context: null,
  settings: {},
  repos: [],
  issue_prefix: "MYS",
  avatar_url: null,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-01T00:00:00Z",
});

describe("im-binding helpers", () => {
  it("parses HTTPS, custom scheme, relative, embedded-text, and bare token inputs across all 5 channels", () => {
    for (const channel of IM_BINDING_CHANNELS) {
      expect(
        parseImBindingInput(`https://mu.zztweb.top/${channel}/bind?token=tok_${channel}`),
      ).toEqual({ ok: true, channel, token: `tok_${channel}` });

      expect(
        parseImBindingInput(`multica://${channel}/bind?token=tok2_${channel}`),
      ).toEqual({ ok: true, channel, token: `tok2_${channel}` });

      expect(
        parseImBindingInput(`/${channel}/bind?token=tok3_${channel}`),
      ).toEqual({ ok: true, channel, token: `tok3_${channel}` });
    }

    expect(
      parseImBindingInput(
        "请点击链接完成绑定：https://mu.zztweb.top/wecom/bind?token=abc_123。",
      ),
    ).toEqual({ ok: true, channel: "wecom", token: "abc_123" });

    expect(parseImBindingInput("raw_token_xyz", "telegram")).toEqual({
      ok: true,
      channel: "telegram",
      token: "raw_token_xyz",
    });

    expect(parseImBindingInput("   ", "lark")).toEqual({
      ok: false,
      error: "empty",
    });
    expect(
      parseImBindingInput("https://mu.zztweb.top/slack/bind"),
    ).toEqual({ ok: false, error: "missing_token" });
    expect(
      parseImBindingInput("https://mu.zztweb.top/discord/bind?token=123"),
    ).toEqual({ ok: false, error: "unknown_channel" });
    expect(parseImBindingInput("raw_token_without_channel")).toEqual({
      ok: false,
      error: "unknown_channel",
    });
  });

  it("classifies 410 / 409 / 403 / network / unknown binding failures", () => {
    expect(classifyImBindingError(new ApiError("token expired", 410))).toBe(
      "expired",
    );
    expect(classifyImBindingError(new ApiError("already bound", 409))).toBe(
      "already_bound",
    );
    expect(classifyImBindingError(new ApiError("forbidden", 403))).toBe(
      "not_member",
    );
    expect(classifyImBindingError(new TypeError("Network request failed"))).toBe(
      "network",
    );
    expect(classifyImBindingError(new Error("Invalid or expired token"))).toBe(
      "expired",
    );
    expect(classifyImBindingError(new Error("account already bound"))).toBe(
      "already_bound",
    );
    expect(classifyImBindingError(new Error("not a workspace member"))).toBe(
      "not_member",
    );
    expect(classifyImBindingError(new Error("unexpected"))).toBe("unknown");
  });

  it("builds safe next paths and resolves target workspace after redemption", () => {
    expect(buildImBindNextPath("dingtalk", "a+b/c")).toBe(
      "/dingtalk/bind?token=a%2Bb%2Fc",
    );

    const ws1 = makeWorkspace("w1", "alpha");
    const ws2 = makeWorkspace("w2", "beta");
    expect(resolveBoundWorkspaceTarget("w2", [ws1, ws2])).toEqual({
      kind: "workspace",
      workspace: ws2,
    });
    expect(resolveBoundWorkspaceTarget("missing", [ws1, ws2])).toEqual({
      kind: "picker",
    });
  });
});
