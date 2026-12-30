/**
 * Single Source of Truth for Mobile's Multica 1.0 ergonomic bottom-tab and
 * Workspace Hub navigation architecture.
 *
 * Mirrors Web's Multica 1.0 single-sidebar hierarchy (`packages/views/layout/
 * v1-sidebar.tsx`, commits de4b551f18 & 6ce79f0f84) while respecting mobile
 * thumb-zone ergonomics (Apple HIG & Material 3: <= 5 primary bottom tabs):
 *
 *   1. Primary 5-tab bar (high-frequency daily workflow, ~78–82dp per target):
 *        Inbox → Chat → Issues → Projects → Workspace Hub
 *      - Chat moves from cramped slot #5 to #2 right beside Inbox (matching
 *        Web 1.0's "Inbox, Chat, Docs and Automation lead the sidebar").
 *      - Pinned no longer consumes a dedicated bottom tab (which squeezed the
 *        bar into 6 narrow ~65dp cells); it becomes a first-class quick card
 *        + inline preview strip at the top of the Workspace Hub, while keeping
 *        the `/(tabs)/pins` route registered (`href: null`) for deep-link
 *        compatibility.
 *
 *   2. Workspace Hub (`(tabs)/more.tsx`) replaces the cramped 15-item flat
 *      floating popover (`MoreTabDropdownAnchor`) with a full-screen,
 *      thumb-friendly grouped navigation hub:
 *        - Identity & Workspace switcher card (with cross-workspace unread dot)
 *        - 2×2 Quick Grid: Docs, Autopilots, Pinned (with count), All Issues
 *        - Inline Pinned Quick Strip (only when user has pins)
 *        - 3 semantic sections mirroring Web 1.0's sidebar & bottom toolbar:
 *            a) Agents & Team (Agents, Squads, Members, Skills, MCP Servers)
 *            b) Views & Config (All Views, Labels, Properties)
 *            c) Runtimes & App (Runtimes, Usage, Downloads, Settings, About)
 */

export type PrimaryTabRouteName =
  | "inbox"
  | "chat"
  | "my-issues"
  | "projects"
  | "more";

export type HiddenTabRouteName = "pins";

export interface PrimaryTabSpec {
  readonly name: PrimaryTabRouteName;
  readonly labelKey: string;
  readonly iconActive: string;
  readonly iconInactive: string;
  readonly hideOnKeyboard?: boolean;
}

/**
 * Maximum ergonomic bottom-tab count for portrait phones (360–430dp width).
 * Exceeding 5 drops hit targets below ~72dp and crowds CJK/Latin tab labels.
 */
export const MAX_ERGONOMIC_BOTTOM_TABS = 5;

/**
 * Primary bottom tabs in left-to-right thumb-zone order, aligned with
 * Web Multica 1.0's sidebar priority: Inbox → Chat → Issues → Projects → Hub.
 */
export const PRIMARY_TABS: readonly PrimaryTabSpec[] = [
  {
    name: "inbox",
    labelKey: "nav.inbox",
    iconActive: "file-tray",
    iconInactive: "file-tray-outline",
  },
  {
    name: "chat",
    labelKey: "nav.chat",
    iconActive: "chatbubble",
    iconInactive: "chatbubble-outline",
    hideOnKeyboard: true,
  },
  {
    name: "my-issues",
    labelKey: "nav.issues",
    iconActive: "checkbox",
    iconInactive: "checkbox-outline",
  },
  {
    name: "projects",
    labelKey: "nav.projects",
    iconActive: "layers",
    iconInactive: "layers-outline",
  },
  {
    name: "more",
    labelKey: "nav.workspaceHub",
    iconActive: "grid",
    iconInactive: "grid-outline",
  },
] as const;

/**
 * Legacy tab route files kept hidden (`href: null`) so deep links and back
 * stacks referencing `/${slug}/pins` continue resolving without cluttering
 * the 5-tab bottom bar.
 */
export const HIDDEN_TAB_ROUTES: readonly HiddenTabRouteName[] = ["pins"] as const;

export type HubBadgeKind =
  | "pins"
  | "runtimeOffline"
  | "downloads"
  | "update"
  | "appsAttention";

export interface HubNavEntry {
  readonly id: string;
  readonly labelKey: string;
  readonly descKey?: string;
  readonly icon: string;
  /** Workspace-relative path; final href is `/${slug}${path}`. */
  readonly path: string;
  readonly badgeKind?: HubBadgeKind;
}

export interface HubNavSection {
  readonly id: "collaboration" | "workspace" | "system";
  readonly titleKey: string;
  readonly items: readonly HubNavEntry[];
}

/**
 * 2×2 Quick Grid at the top of the Workspace Hub — promotes Web 1.0's
 * secondary daily destinations (Docs, Autopilots, Pinned, All Issues) into
 * large thumb-friendly cards directly reachable on entering Tab 5.
 */
export const HUB_QUICK_ENTRIES: readonly HubNavEntry[] = [
  {
    id: "docs",
    labelKey: "nav.docs",
    descKey: "hub.quickDesc.docs",
    icon: "document-text-outline",
    path: "/more/docs",
  },
  {
    id: "autopilots",
    labelKey: "nav.autopilots",
    descKey: "hub.quickDesc.autopilots",
    icon: "flash-outline",
    path: "/more/autopilots",
  },
  {
    id: "pins",
    labelKey: "nav.pinned",
    descKey: "hub.quickDesc.pins",
    icon: "pin-outline",
    path: "/more/pins",
    badgeKind: "pins",
  },
  {
    id: "issues",
    labelKey: "nav.allIssues",
    descKey: "hub.quickDesc.allIssues",
    icon: "list-outline",
    path: "/more/issues",
  },
] as const;

/**
 * Grouped workspace directory mirroring Web 1.0's bottom toolbar and
 * consolidated settings hierarchy (zero overlap with `HUB_QUICK_ENTRIES`).
 */
export const HUB_SECTIONS: readonly HubNavSection[] = [
  {
    id: "collaboration",
    titleKey: "hub.section.agentsAndTeam",
    items: [
      {
        id: "agents",
        labelKey: "nav.agents",
        icon: "hardware-chip-outline",
        path: "/more/agents",
      },
      {
        id: "squads",
        labelKey: "nav.squads",
        icon: "people-circle-outline",
        path: "/more/squads",
      },
      {
        id: "members",
        labelKey: "nav.members",
        icon: "people-outline",
        path: "/more/members",
      },
      {
        id: "skills",
        labelKey: "nav.skills",
        icon: "extension-puzzle-outline",
        path: "/more/skills",
      },
      {
        id: "mcp-servers",
        labelKey: "nav.mcpServers",
        icon: "cube-outline",
        path: "/more/mcp-servers",
      },
      {
        id: "apps",
        labelKey: "nav.apps",
        icon: "apps-outline",
        path: "/more/apps",
        badgeKind: "appsAttention",
      },
    ],
  },
  {
    id: "workspace",
    titleKey: "hub.section.viewsAndConfig",
    items: [
      {
        id: "all-views",
        labelKey: "nav.allViews",
        icon: "albums-outline",
        path: "/more/all-views",
      },
      {
        id: "labels",
        labelKey: "nav.labels",
        icon: "pricetags-outline",
        path: "/more/labels",
      },
      {
        id: "properties",
        labelKey: "nav.properties",
        icon: "options-outline",
        path: "/more/properties",
      },
    ],
  },
  {
    id: "system",
    titleKey: "hub.section.infraAndApp",
    items: [
      {
        id: "runtimes",
        labelKey: "nav.runtimes",
        icon: "server-outline",
        path: "/more/runtimes",
        badgeKind: "runtimeOffline",
      },
      {
        id: "usage",
        labelKey: "nav.usage",
        icon: "bar-chart-outline",
        path: "/more/usage",
      },
      {
        id: "downloads",
        labelKey: "nav.downloads",
        icon: "download-outline",
        path: "/more/downloads",
        badgeKind: "downloads",
      },
      {
        id: "settings",
        labelKey: "screen.settings",
        icon: "settings-outline",
        path: "/more/settings",
      },
      {
        id: "about",
        labelKey: "nav.about",
        icon: "information-circle-outline",
        path: "/more/about",
        badgeKind: "update",
      },
    ],
  },
] as const;

export interface HubAttentionSignals {
  hasUpdate: boolean;
  otherWorkspaceUnread: boolean;
  activeDownloads: number;
  offlineRuntimeCount?: number;
}

/**
 * Whether the 5th bottom tab (`Workspace Hub`) should display an ambient
 * attention dot so important signals housed inside the hub (app update,
 * cross-workspace unread, active downloads, or offline runtimes) are never
 * invisible from the other 4 tabs.
 */
export function shouldShowHubAttentionDot(signals: HubAttentionSignals): boolean {
  return (
    signals.hasUpdate ||
    signals.otherWorkspaceUnread ||
    signals.activeDownloads > 0 ||
    (signals.offlineRuntimeCount ?? 0) > 0
  );
}

/** Every destination path surfaced across the quick grid and grouped sections. */
export function allHubNavigationPaths(): string[] {
  const paths: string[] = [];
  for (const entry of HUB_QUICK_ENTRIES) paths.push(entry.path);
  for (const section of HUB_SECTIONS) {
    for (const item of section.items) paths.push(item.path);
  }
  return paths;
}
