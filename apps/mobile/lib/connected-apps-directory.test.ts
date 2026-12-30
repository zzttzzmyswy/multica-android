import { describe, expect, it } from "vitest";
import type { AppCatalogEntry, AppsOverview } from "@multica/core/types";
import {
  accountAction,
  appAccountStatus,
  buildAppDirectory,
  matchesAppSearch,
  viewerTeamAsk,
} from "./connected-apps";

function makeOverview(partial: Partial<AppsOverview> = {}): AppsOverview {
  return {
    catalog_mode: "all",
    allowed_toolkits: [],
    can_manage: false,
    team: [],
    personal: [],
    agent_apps: [],
    team_requests: [],
    ...partial,
  };
}

const CATALOG: AppCatalogEntry[] = [
  { slug: "github", name: "GitHub", category: "Developer Tools", curated: true },
  { slug: "slack", name: "Slack", category: "Collaboration", curated: true },
  { slug: "linear", name: "Linear", category: "Productivity", curated: true },
  { slug: "notion", name: "Notion", category: "Documents", curated: true },
  { slug: "figma", name: "Figma", category: "Design", curated: true },
  { slug: "stripe", name: "Stripe", category: "Finance", curated: true },
  { slug: "jira", name: "Jira", category: "Productivity", curated: true },
  { slug: "hubspot", name: "HubSpot", category: "CRM", curated: false },
];

describe("buildAppDirectory & matchesAppSearch", () => {
  it("groups inUse, attention, all, and popular with deduplication and needsAttention-first sorting", () => {
    const overview = makeOverview({
      can_manage: true,
      team: [
        {
          id: "c1",
          toolkit_slug: "github",
          status: "active",
          connected_at: "2026-12-30T00:00:00Z",
          last_used_at: null,
        },
        {
          id: "c2",
          toolkit_slug: "revoked_app",
          status: "revoked",
          connected_at: "2026-12-30T00:00:00Z",
          last_used_at: null,
        },
      ],
      personal: [
        {
          id: "c3",
          toolkit_slug: "zeta_custom",
          status: "expired",
          connected_at: "2026-12-30T00:00:00Z",
          last_used_at: null,
        },
      ],
      agent_apps: [
        {
          agent_id: "a1",
          toolkit_slug: "github",
          account_scope: "team",
          level: "write",
        },
        {
          agent_id: "a1",
          toolkit_slug: "github",
          account_scope: "team",
          level: "write",
        },
        {
          agent_id: "a2",
          toolkit_slug: "linear",
          account_scope: "personal",
          level: "write",
        },
      ],
      team_requests: [
        {
          toolkit_slug: "slack",
          requested_by: ["member-1"],
          asked_by: ["member-1"],
          agent_ids: ["a1"],
          last_requested_at: "2026-12-30T00:00:00Z",
        },
      ],
    });

    const dir = buildAppDirectory({
      overview,
      catalog: CATALOG,
      viewerId: "admin-1",
    });

    // inUse: linear (needsAttention) & zeta_custom (needsAttention) come BEFORE github (connected)
    expect(dir.inUse.map((a) => a.slug)).toEqual([
      "linear",
      "zeta_custom",
      "github",
    ]);
    // deduplicates agentIds
    expect(dir.inUse.find((a) => a.slug === "github")?.agentIds).toEqual([
      "a1",
    ]);
    // revoked connections are ignored
    expect(dir.all.some((a) => a.slug === "revoked_app")).toBe(false);

    // attention includes blocked personal (linear), expired personal (zeta_custom), and admin team request (slack)
    expect(dir.attention.map((a) => a.slug)).toEqual([
      "linear",
      "slack",
      "zeta_custom",
    ]);

    // all puts catalog entries in catalog order, followed by non-catalog active/expired apps sorted by name
    expect(dir.all.map((a) => a.slug)).toEqual([
      ...CATALOG.map((c) => c.slug),
      "zeta_custom",
    ]);

    // popular excludes inUse (github, linear) and requested (slack) and non-curated (hubspot)
    expect(dir.popular.map((a) => a.slug)).toEqual([
      "notion",
      "figma",
      "stripe",
      "jira",
    ]);
  });

  it("matches apps by name, slug, or category case-insensitively", () => {
    const dir = buildAppDirectory({
      overview: makeOverview(),
      catalog: CATALOG,
      viewerId: "u1",
    });
    const github = dir.all.find((a) => a.slug === "github")!;
    expect(matchesAppSearch(github, "")).toBe(true);
    expect(matchesAppSearch(github, "  GIT ")).toBe(true);
    expect(matchesAppSearch(github, "developer")).toBe(true);
    expect(matchesAppSearch(github, "finance")).toBe(false);
  });
});

describe("appAccountStatus, viewerTeamAsk & accountAction role/permission matrix", () => {
  it("derives status priority: active -> connected, expired -> needs_reconnecting, team request -> requested, else not_connected", () => {
    const overview = makeOverview({
      team: [
        {
          id: "t1",
          toolkit_slug: "github",
          status: "active",
          connected_at: "",
          last_used_at: null,
        },
        {
          id: "t2",
          toolkit_slug: "jira",
          status: "expired",
          connected_at: "",
          last_used_at: null,
        },
      ],
      personal: [
        {
          id: "p1",
          toolkit_slug: "feishu",
          status: "revoked",
          connected_at: "",
          last_used_at: null,
        },
      ],
      team_requests: [
        {
          toolkit_slug: "slack",
          requested_by: ["u1", "u2"],
          asked_by: ["u1"],
          agent_ids: [],
          last_requested_at: "",
        },
      ],
    });

    expect(appAccountStatus(overview, "team", "github")).toBe("connected");
    expect(appAccountStatus(overview, "team", "jira")).toBe(
      "needs_reconnecting",
    );
    expect(appAccountStatus(overview, "team", "slack")).toBe("requested");
    expect(appAccountStatus(overview, "personal", "slack")).toBe(
      "not_connected",
    );
    expect(appAccountStatus(overview, "personal", "feishu")).toBe(
      "not_connected",
    );

    // viewerTeamAsk distinguishes asked vs waiting vs null
    expect(viewerTeamAsk(overview, "slack", "u1")).toBe("asked");
    expect(viewerTeamAsk(overview, "slack", "u2")).toBe("waiting");
    expect(viewerTeamAsk(overview, "slack", "u3")).toBeNull();
    expect(viewerTeamAsk(overview, "slack", null)).toBeNull();
  });

  it("evaluates full accountAction matrix across personal/team, admin/member, upgrade, and ask states", () => {
    // Connected never needs action
    expect(
      accountAction({
        scope: "team",
        status: "connected",
        canManage: true,
        needsUpgrade: false,
        viewerAsk: null,
      }),
    ).toBeNull();

    // Personal scope ignores canManage & needsUpgrade
    expect(
      accountAction({
        scope: "personal",
        status: "not_connected",
        canManage: false,
        needsUpgrade: true,
        viewerAsk: null,
      }),
    ).toBe("connect");
    expect(
      accountAction({
        scope: "personal",
        status: "needs_reconnecting",
        canManage: false,
        needsUpgrade: true,
        viewerAsk: null,
      }),
    ).toBe("reconnect");

    // Admin on team scope
    expect(
      accountAction({
        scope: "team",
        status: "needs_reconnecting",
        canManage: true,
        needsUpgrade: true,
        viewerAsk: null,
      }),
    ).toBe("reconnect");
    expect(
      accountAction({
        scope: "team",
        status: "not_connected",
        canManage: true,
        needsUpgrade: true,
        viewerAsk: null,
      }),
    ).toBe("upgrade");
    expect(
      accountAction({
        scope: "team",
        status: "requested",
        canManage: true,
        needsUpgrade: false,
        viewerAsk: null,
      }),
    ).toBe("connect");

    // Non-admin member on team scope
    expect(
      accountAction({
        scope: "team",
        status: "requested",
        canManage: false,
        needsUpgrade: false,
        viewerAsk: "asked",
      }),
    ).toBe("withdraw");
    expect(
      accountAction({
        scope: "team",
        status: "requested",
        canManage: false,
        needsUpgrade: false,
        viewerAsk: "waiting",
      }),
    ).toBeNull();
    expect(
      accountAction({
        scope: "team",
        status: "not_connected",
        canManage: false,
        needsUpgrade: false,
        viewerAsk: null,
      }),
    ).toBe("ask_admin");
  });
});
