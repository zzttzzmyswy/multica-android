import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "./i18n/locales/en.json";
import zh from "./i18n/locales/zh.json";
import {
  HIDDEN_TAB_ROUTES,
  HUB_QUICK_ENTRIES,
  HUB_SECTIONS,
  MAX_ERGONOMIC_BOTTOM_TABS,
  PRIMARY_TABS,
  allHubNavigationPaths,
  shouldShowHubAttentionDot,
} from "./mobile-nav-architecture";

const APP_ROOT = path.resolve(__dirname, "..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("Multica 1.0 ergonomic bottom-tab architecture", () => {
  it("caps primary bottom tabs at 5 and orders them Inbox → Chat → Issues → Projects → Workspace Hub", () => {
    expect(PRIMARY_TABS.length).toBeLessThanOrEqual(MAX_ERGONOMIC_BOTTOM_TABS);
    expect(PRIMARY_TABS.map((t) => t.name)).toEqual([
      "inbox",
      "chat",
      "my-issues",
      "projects",
      "more",
    ]);
    // Keeps legacy Pinned route registered off-bar so deep links survive.
    expect(HIDDEN_TAB_ROUTES).toContain("pins");
  });

  it("promotes Docs, Autopilots, Pinned, and All Issues into the 2×2 Hub Quick Grid", () => {
    expect(HUB_QUICK_ENTRIES.map((e) => e.path)).toEqual([
      "/more/docs",
      "/more/autopilots",
      "/more/pins",
      "/more/issues",
    ]);
  });

  it("organizes secondary surfaces into 3 semantic sections with zero duplicate paths and complete route coverage", () => {
    expect(HUB_SECTIONS.map((s) => s.id)).toEqual([
      "collaboration",
      "workspace",
      "system",
    ]);
    const paths = allHubNavigationPaths();
    expect(new Set(paths).size).toBe(paths.length);
    for (const required of [
      "/more/docs",
      "/more/autopilots",
      "/more/pins",
      "/more/issues",
      "/more/agents",
      "/more/squads",
      "/more/members",
      "/more/skills",
      "/more/mcp-servers",
      "/more/all-views",
      "/more/labels",
      "/more/properties",
      "/more/runtimes",
      "/more/usage",
      "/more/downloads",
      "/more/settings",
      "/more/about",
    ]) {
      expect(paths, `missing route ${required}`).toContain(required);
    }
  });

  it("ships non-empty English and Chinese translations for every tab, quick tile, and section", () => {
    const enMap = en as Record<string, string>;
    const zhMap = zh as Record<string, string>;
    const keys: string[] = [
      ...PRIMARY_TABS.map((t) => t.labelKey),
      ...HUB_QUICK_ENTRIES.flatMap((e) =>
        e.descKey ? [e.labelKey, e.descKey] : [e.labelKey],
      ),
      ...HUB_SECTIONS.flatMap((s) => [
        s.titleKey,
        ...s.items.map((item) => item.labelKey),
      ]),
      "hub.pinnedViewAll",
      "hub.runtimeOffline",
    ];
    for (const key of keys) {
      expect(enMap[key]?.trim().length, `en missing ${key}`).toBeGreaterThan(0);
      expect(zhMap[key]?.trim().length, `zh missing ${key}`).toBeGreaterThan(0);
    }
  });

  it("computes Workspace Hub attention dot from update, unread, download, and offline runtime signals", () => {
    expect(
      shouldShowHubAttentionDot({
        hasUpdate: false,
        otherWorkspaceUnread: false,
        activeDownloads: 0,
        offlineRuntimeCount: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowHubAttentionDot({
        hasUpdate: true,
        otherWorkspaceUnread: false,
        activeDownloads: 0,
      }),
    ).toBe(true);
    expect(
      shouldShowHubAttentionDot({
        hasUpdate: false,
        otherWorkspaceUnread: true,
        activeDownloads: 0,
      }),
    ).toBe(true);
    expect(
      shouldShowHubAttentionDot({
        hasUpdate: false,
        otherWorkspaceUnread: false,
        activeDownloads: 2,
      }),
    ).toBe(true);
    expect(
      shouldShowHubAttentionDot({
        hasUpdate: false,
        otherWorkspaceUnread: false,
        activeDownloads: 0,
        offlineRuntimeCount: 1,
      }),
    ).toBe(true);
  });

  it("wires the 5-tab layout, hidden pins route, and full-screen Workspace Hub screen", () => {
    const tabsLayout = code("app/(app)/[workspace]/(tabs)/_layout.tsx");
    expect(tabsLayout).toContain("PRIMARY_TABS.map(");
    expect(tabsLayout).toContain("shouldShowHubAttentionDot(");
    expect(tabsLayout).toMatch(/name="pins"[\s\S]{0,120}href:\s*null/);
    expect(tabsLayout).not.toContain("MoreTabDropdownAnchor");

    const moreTab = code("app/(app)/[workspace]/(tabs)/more.tsx");
    expect(moreTab).toContain("<Header ");
    expect(moreTab).toContain("<HeaderActions />");
    expect(moreTab).toContain("<WorkspaceHubBody />");

    const hub = code("components/nav/workspace-hub-screen.tsx");
    expect(hub).toContain("HUB_QUICK_ENTRIES");
    expect(hub).toContain("HUB_SECTIONS");
    expect(hub).toContain("PinnedQuickChip");
  });
});
