// @vitest-environment node
/**
 * DingTalk observed-group inventory wiring (iteration 306).
 *
 * ## What this lane can and cannot assert
 *
 * Mobile's vitest lane is Node-only (see `vitest.config.ts`) — there is no
 * renderer, so nothing here mounts the component. What it CAN pin is the part a
 * later edit silently shrinks without any type error:
 *
 *   * the cache keys (which subtree each scope writes, and that a workspace
 *     switch cannot cross-invalidate);
 *   * that the two scopes are NOT the same key, because they return
 *     differently-filtered rows for the same installation;
 *   * that the API layer degrades the right statuses to "no groups" and lets
 *     every other failure through;
 *   * that forgetting a group invalidates the inventory and only the inventory.
 *
 * ## Why the 404/403 degradation is worth its own tests
 *
 * The group endpoints are additive: a backend that predates them 404s, and the
 * first admin-only version of the workspace endpoint answered 403 to members.
 * Both mean "this client cannot use this inventory", which is the same answer
 * as "no groups". The tempting implementation — catch everything — would also
 * swallow a 500, and a server outage would render as "this bot is in no groups",
 * which is a false statement about the user's data rather than a missing
 * feature. That distinction is what these tests hold.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// `data/api.ts` reads its base URL at module scope and throws without this.
// `vi.hoisted` rather than a plain assignment: ESM imports are hoisted above
// top-level statements, so a bare `process.env.X = ...` here would run AFTER
// `./queries/integrations` (and through it `data/api`) had been evaluated.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));
vi.mock("expo-file-system/legacy", () => ({ createDownloadResumable: vi.fn() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import {
  dingtalkKeys,
  dingtalkGroupInventoryOptions,
  dingtalkInactiveInventoryOptions,
} from "@/data/queries/integrations";

let api: typeof import("@/data/api").api;
let ApiError: typeof import("@/data/api").ApiError;

beforeAll(async () => {
  ({ api, ApiError } = await import("@/data/api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

const fetchSpy = () =>
  vi.spyOn(api as unknown as { fetch: () => Promise<unknown> }, "fetch");

const GROUPS_BODY = {
  groups: [
    {
      conversation_id: "cid-1",
      conversation_title: "研发群",
      bots: [
        {
          installation_id: "inst-1",
          agent_id: "agent-1",
          bot_name: "Multica",
          bot_identity_issue: "",
          last_active_at: "2026-11-30T00:00:00Z",
          mention_count: 4,
        },
      ],
    },
  ],
  group_discovery_supported: true,
  inactive_group_counts: { "inst-1": 3 },
  bot_identities: {
    "inst-1": {
      installation_id: "inst-1",
      agent_id: "agent-1",
      bot_name: "Multica",
      bot_identity_issue: "",
    },
  },
};

describe("dingtalk group cache keys", () => {
  it("nests both scopes under the workspace's dingtalk namespace", () => {
    // Nesting under `all(wsId)` is what makes the existing channel
    // bind/disconnect invalidation reach the inventory: revoking a bot drops
    // its groups with it.
    for (const key of [
      dingtalkKeys.groups("ws-1"),
      dingtalkKeys.agentGroups("ws-1", "agent-1"),
      dingtalkKeys.inactiveGroups("ws-1", "inst-1"),
      dingtalkKeys.agentInactiveGroups("ws-1", "agent-1", "inst-1"),
    ]) {
      expect(key.slice(0, 2)).toEqual(dingtalkKeys.all("ws-1"));
    }
  });

  it("keeps the agent scope out of the workspace scope's subtree", () => {
    // They answer the same question with DIFFERENT filtering: the workspace
    // endpoint drops bots a member cannot open. Sharing a key would let one
    // surface's refetch overwrite the other's answer, and the user would see a
    // filtered list presented as complete (or vice versa).
    const workspace = dingtalkKeys.groups("ws-1");
    const agent = dingtalkKeys.agentGroups("ws-1", "agent-1");
    expect(agent.slice(0, workspace.length)).toEqual(workspace);
    expect(agent.length).toBeGreaterThan(workspace.length);
    expect(agent).not.toEqual(workspace);
  });

  it("is workspace- and agent-scoped, so a switch cannot cross-invalidate", () => {
    expect(dingtalkKeys.agentGroups("ws-1", "a")).not.toEqual(
      dingtalkKeys.agentGroups("ws-2", "a"),
    );
    expect(dingtalkKeys.agentGroups("ws-1", "a")).not.toEqual(
      dingtalkKeys.agentGroups("ws-1", "b"),
    );
  });

  it("keys the inactive tail per installation", () => {
    // The server requires installation_id for `activity=inactive`, so two bots'
    // pages can never be the same cache entry.
    expect(dingtalkKeys.inactiveGroups("ws-1", "i1")).not.toEqual(
      dingtalkKeys.inactiveGroups("ws-1", "i2"),
    );
  });
});

describe("dingtalkGroupInventoryOptions", () => {
  it("reads the agent endpoint in the agent scope", () => {
    const opts = dingtalkGroupInventoryOptions("ws-1", {
      kind: "agent",
      agentId: "agent-1",
    });
    expect(opts.queryKey).toEqual(dingtalkKeys.agentGroups("ws-1", "agent-1"));
    expect(opts.enabled).toBe(true);
  });

  it("reads the workspace endpoint in the workspace scope", () => {
    const opts = dingtalkGroupInventoryOptions("ws-1", { kind: "workspace" });
    expect(opts.queryKey).toEqual(dingtalkKeys.groups("ws-1"));
  });

  it("stays disabled without a workspace", () => {
    expect(
      dingtalkGroupInventoryOptions(null, { kind: "workspace" }).enabled,
    ).toBe(false);
    expect(
      dingtalkGroupInventoryOptions(null, { kind: "agent", agentId: "a" })
        .enabled,
    ).toBe(false);
  });

  it("requires an installation id for the inactive tail", () => {
    expect(
      dingtalkInactiveInventoryOptions("ws-1", { kind: "workspace" }, null)
        .enabled,
    ).toBe(false);
    expect(
      dingtalkInactiveInventoryOptions("ws-1", { kind: "workspace" }, "inst-1")
        .enabled,
    ).toBe(true);
  });

  it("polls only while discovery is supported and the read succeeded", () => {
    // A backend that predates discovery omits the flag AND 404s the route, so
    // polling it is a request that can never succeed. A failed cycle must also
    // stop rather than hammer a broken server every 5s.
    const opts = dingtalkGroupInventoryOptions("ws-1", { kind: "workspace" });
    const interval = opts.refetchInterval as (q: unknown) => number | false;

    expect(interval({ state: { status: "success", data: GROUPS_BODY } })).toBe(5000);
    expect(
      interval({
        state: {
          status: "success",
          data: { ...GROUPS_BODY, group_discovery_supported: false },
        },
      }),
    ).toBe(false);
    expect(interval({ state: { status: "error" } })).toBe(false);
    expect(
      interval({
        state: {
          status: "success",
          data: { groups: [], group_discovery_supported: undefined },
        },
      }),
    ).toBe(false);
  });
});

describe("api.listDingTalkGroups", () => {
  it("GETs the workspace route and parses the body", async () => {
    const spy = fetchSpy().mockResolvedValue(GROUPS_BODY);
    const res = await api.listDingTalkGroups("ws-1");
    expect(spy).toHaveBeenCalledWith("/api/workspaces/ws-1/dingtalk/groups");
    expect(res.groups).toHaveLength(1);
    expect(res.group_discovery_supported).toBe(true);
    expect(res.bot_identities?.["inst-1"]?.bot_name).toBe("Multica");
    expect(res.inactive_group_counts?.["inst-1"]).toBe(3);
  });

  it("forwards only the documented params", async () => {
    const spy = fetchSpy().mockResolvedValue(GROUPS_BODY);
    await api.listDingTalkGroups("ws-1", {
      activity: "inactive",
      installationId: "inst-1",
      offset: 20,
      limit: 20,
    });
    expect(spy).toHaveBeenCalledWith(
      "/api/workspaces/ws-1/dingtalk/groups?activity=inactive&installation_id=inst-1&offset=20&limit=20",
    );
  });

  it("degrades a 404 (older backend) to an empty inventory", async () => {
    fetchSpy().mockRejectedValue(new ApiError("404 page not found", 404));
    const res = await api.listDingTalkGroups("ws-1");
    expect(res.groups).toEqual([]);
    // Crucially NOT `true`: the caller must not start polling a route the
    // server does not have.
    expect(res.group_discovery_supported).toBe(false);
  });

  it("degrades a 403 (members on the first admin-only version) to empty", async () => {
    fetchSpy().mockRejectedValue(new ApiError("forbidden", 403));
    const res = await api.listDingTalkGroups("ws-1");
    expect(res.groups).toEqual([]);
  });

  it("does NOT swallow a server error", async () => {
    // A 500 means "we could not ask", which must not render as "this bot is in
    // no groups" — that is a false claim about the user's data.
    fetchSpy().mockRejectedValue(new ApiError("boom", 500));
    await expect(api.listDingTalkGroups("ws-1")).rejects.toThrow("boom");
  });
});

describe("api.listAgentDingTalkGroups", () => {
  it("GETs the agent route", async () => {
    const spy = fetchSpy().mockResolvedValue(GROUPS_BODY);
    await api.listAgentDingTalkGroups("agent-1");
    expect(spy).toHaveBeenCalledWith("/api/agents/agent-1/dingtalk/groups");
  });

  it("degrades only a 404, keeping a 403 visible", async () => {
    // This endpoint is gated by the Agent's view permission, so a 403 is a REAL
    // authorization answer — hiding it would show a member an empty inventory
    // for an Agent they simply cannot read.
    fetchSpy().mockRejectedValueOnce(new ApiError("nope", 404));
    await expect(api.listAgentDingTalkGroups("agent-1")).resolves.toMatchObject({
      groups: [],
    });

    fetchSpy().mockRejectedValueOnce(new ApiError("forbidden", 403));
    await expect(api.listAgentDingTalkGroups("agent-1")).rejects.toThrow("forbidden");
  });
});

describe("api.forgetDingTalkGroup", () => {
  it("DELETEs the encoded conversation route", async () => {
    const spy = fetchSpy().mockResolvedValue(undefined);
    await api.forgetDingTalkGroup("ws-1", "inst-1", "cid/with slash");
    expect(spy).toHaveBeenCalledWith(
      "/api/workspaces/ws-1/dingtalk/installations/inst-1/groups/cid%2Fwith%20slash",
      { method: "DELETE" },
    );
  });

  it("surfaces a 403 rather than reporting success", async () => {
    fetchSpy().mockRejectedValue(new ApiError("forbidden", 403));
    await expect(api.forgetDingTalkGroup("ws-1", "inst-1", "cid-1")).rejects.toThrow(
      "forbidden",
    );
  });
});

describe("forget invalidation", () => {
  const MUTATIONS = "data/mutations/channels.ts";
  const MOBILE_ROOT = join(__dirname, "..");

  function readCode(rel: string): string {
    return readFileSync(join(MOBILE_ROOT, rel), "utf8")
      .split("\n")
      .filter((line) => {
        const trimmed = line.trim();
        return (
          !trimmed.startsWith("//") &&
          !trimmed.startsWith("*") &&
          !trimmed.startsWith("/*")
        );
      })
      .join("\n");
  }

  it("invalidates exactly the groups subtree for the workspace", () => {
    // Both the workspace inventory and the per-agent one live under
    // `groups(wsId)`, so this single key refreshes whichever surface is
    // mounted. `installations` is deliberately excluded: forgetting an
    // observation changes no binding.
    const groups = dingtalkKeys.groups("ws-1");
    expect(groups).toEqual(["dingtalk", "ws-1", "groups"]);
    expect(dingtalkKeys.agentGroups("ws-1", "a").slice(0, groups.length)).toEqual(groups);
  });

  it("keeps the mutation pointed at the groups subtree, not `all`", () => {
    // Source-level guard: `dingtalkKeys.all(wsId)` would also refetch the
    // installation list and re-render every channel card after a single row
    // removal. This pins the narrower choice.
    const code = readCode(MUTATIONS);
    const forgetFn = code.slice(code.indexOf("useForgetDingTalkGroup"));
    expect(forgetFn).toContain("dingtalkKeys.groups(wsId)");
    expect(forgetFn).not.toContain("dingtalkKeys.installations");
  });
});
