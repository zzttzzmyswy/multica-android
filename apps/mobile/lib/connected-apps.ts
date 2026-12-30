/**
 * Pure domain logic for Connected Apps (v0.17.4-myswy.1 parity):
 *   - Account status, action & viewer ask derivation (`appAccountStatus`,
 *     `accountAction`, `viewerTeamAsk`, `agentAppsForViewer`)
 *   - Directory grouping & search (`buildAppDirectory`, `matchesAppSearch`,
 *     `groupAppsByCategory`)
 *   - Agent app mutations helpers (`agentAppsWith`, `scopeForNewApp`)
 *   - Issue app calls presentation (`toolLabel`, `groupIssueAppCallsByTask`,
 *     `groupIssueAppCallsByApp`)
 *   - Monthly app call quota derivation (`resolveAppCallRow`)
 *   - Composio availability & paid-feature lock detection (`isComposioAvailableState`,
 *     `isFeatureLockedError`)
 *
 * Dependency-free (no React Native or Expo imports) so the Node vitest lane
 * exercises every branch directly.
 */
import {
  canAssignAgentToIssue,
  type PermissionContext,
} from "@multica/core/permissions";
import type {
  Agent,
  AgentApp,
  AppAccountScope,
  AppActionClass,
  AppCallMemberUsage,
  AppCallUsage,
  AppCatalogEntry,
  AppConnection,
  AppTeamRequest,
  AppsOverview,
  IssueAppCall,
  LarkDomainPreset,
  UpdateAgentAppsRequest,
  WorkspaceFeatureState,
} from "@multica/core/types";
import { ApiError, apiErrorCode } from "@/data/api-error";

// ── Account status & actions ─────────────────────────────────────────────────

export type AppAccountStatus =
  | "connected"
  | "not_connected"
  | "needs_reconnecting"
  | "requested";

export type AppAccountAction =
  | "connect"
  | "reconnect"
  | "upgrade"
  | "ask_admin"
  | "withdraw";

export type ViewerTeamAsk = "asked" | "waiting" | null;

export const APP_ACTION_CLASSES: readonly AppActionClass[] = [
  "read",
  "write",
  "send",
  "delete",
  "share",
] as const;

export const DEFAULT_LARK_DOMAINS: readonly LarkDomainPreset[] = [
  { key: "docs", recommended: true, scopes: [] },
  { key: "drive", recommended: true, scopes: [] },
  { key: "calendar", recommended: true, scopes: [] },
  { key: "im", recommended: true, scopes: [] },
  { key: "base", recommended: true, scopes: [] },
  { key: "sheets", recommended: true, scopes: [] },
  { key: "task", recommended: true, scopes: [] },
  { key: "wiki", recommended: true, scopes: [] },
  { key: "contact", recommended: true, scopes: [] },
  { key: "mail", recommended: false, scopes: [] },
  { key: "approval", recommended: false, scopes: [] },
  { key: "minutes", recommended: false, scopes: [] },
  { key: "okr", recommended: false, scopes: [] },
] as const;

export function isLarkCliApp(slug: string, provider?: string): boolean {
  return provider === "multica_cli" || slug.trim().toLowerCase() === "feishu";
}

export function accountFor(
  overview: AppsOverview | undefined,
  scope: AppAccountScope,
  slug: string,
): AppConnection | undefined {
  const rows = scope === "team" ? overview?.team : overview?.personal;
  return rows?.find((c) => c.toolkit_slug === slug && c.status !== "revoked");
}

export function teamRequestFor(
  overview: AppsOverview | undefined,
  slug: string,
): AppTeamRequest | undefined {
  if (accountFor(overview, "team", slug)?.status === "active") return undefined;
  return overview?.team_requests?.find(
    (r) => r.toolkit_slug === slug && r.requested_by.length > 0,
  );
}

export function appAccountStatus(
  overview: AppsOverview | undefined,
  scope: AppAccountScope,
  slug: string,
): AppAccountStatus {
  const account = accountFor(overview, scope, slug);
  if (account?.status === "active") return "connected";
  if (account?.status === "expired") return "needs_reconnecting";
  if (scope === "team" && teamRequestFor(overview, slug)) return "requested";
  return "not_connected";
}

export function needsAttention(status: AppAccountStatus): boolean {
  return status !== "connected";
}

export function accountAction({
  scope,
  status,
  canManage,
  needsUpgrade,
  viewerAsk,
}: {
  scope: AppAccountScope;
  status: AppAccountStatus;
  canManage: boolean;
  needsUpgrade: boolean;
  viewerAsk: ViewerTeamAsk;
}): AppAccountAction | null {
  if (status === "connected") return null;
  if (scope === "personal") {
    return status === "needs_reconnecting" ? "reconnect" : "connect";
  }
  if (canManage) {
    if (status === "needs_reconnecting") return "reconnect";
    return needsUpgrade ? "upgrade" : "connect";
  }
  if (viewerAsk === "asked") return "withdraw";
  if (viewerAsk === "waiting") return null;
  return "ask_admin";
}

export function viewerTeamAsk(
  overview: AppsOverview | undefined,
  slug: string,
  viewerId: string | null | undefined,
): ViewerTeamAsk {
  const request = teamRequestFor(overview, slug);
  if (!viewerId || !request) return null;
  if ((request.asked_by ?? request.requested_by).includes(viewerId)) {
    return "asked";
  }
  return request.requested_by.includes(viewerId) ? "waiting" : null;
}

export function agentAppsForViewer(
  agentApps: AgentApp[],
  agents: Agent[],
  viewer: PermissionContext,
): AgentApp[] {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  return agentApps.filter((app) => {
    const agent = byId.get(app.agent_id);
    if (!agent || agent.archived_at) return false;
    return (
      app.account_scope === "team" ||
      canAssignAgentToIssue(agent, viewer).allowed
    );
  });
}

// ── Directory & search ───────────────────────────────────────────────────────

export type AppCardAction =
  | { kind: "connect"; scope: AppAccountScope; reconnect: boolean }
  | { kind: "ask_admin" }
  | { kind: "withdraw" }
  | { kind: "set_up" };

export interface DirectoryApp {
  slug: string;
  name: string;
  entry?: AppCatalogEntry;
  scopes: AppAccountScope[];
  status: AppAccountStatus | null;
  statusScope: AppAccountScope | null;
  agentIds: string[];
  request?: AppTeamRequest;
  inUse: boolean;
  needsAttention: boolean;
  action: AppCardAction | null;
}

export interface AppDirectory {
  inUse: DirectoryApp[];
  attention: DirectoryApp[];
  all: DirectoryApp[];
  popular: DirectoryApp[];
}

const SEVERITY: Record<AppAccountStatus, number> = {
  needs_reconnecting: 3,
  not_connected: 2,
  requested: 1,
  connected: 0,
};

const POPULAR_LIMIT = 6;

export function buildAppDirectory({
  overview,
  catalog,
  viewerId,
}: {
  overview: AppsOverview;
  catalog: AppCatalogEntry[];
  viewerId: string | null;
}): AppDirectory {
  const entries = new Map(catalog.map((entry) => [entry.slug, entry]));
  const slugs = new Set<string>(catalog.map((entry) => entry.slug));
  for (const c of [...overview.team, ...overview.personal]) {
    if (c.status !== "revoked") slugs.add(c.toolkit_slug);
  }
  for (const a of overview.agent_apps) slugs.add(a.toolkit_slug);
  for (const r of overview.team_requests ?? []) {
    if (r.requested_by.length > 0) slugs.add(r.toolkit_slug);
  }

  const apps = new Map(
    [...slugs].map((slug) => [
      slug,
      describeApp(slug, entries.get(slug), overview, viewerId),
    ]),
  );
  const described = [...apps.values()];
  const byName = (a: DirectoryApp, b: DirectoryApp) =>
    a.name.localeCompare(b.name);
  const inCatalog = catalog.map((entry) => apps.get(entry.slug)!);
  return {
    inUse: described
      .filter((app) => app.inUse)
      .sort(
        (a, b) =>
          Number(b.needsAttention) - Number(a.needsAttention) || byName(a, b),
      ),
    attention: described.filter((app) => app.needsAttention).sort(byName),
    all: inCatalog.concat(
      described.filter((app) => !entries.has(app.slug)).sort(byName),
    ),
    popular: inCatalog
      .filter((app) => app.entry?.curated && !app.inUse && !app.request)
      .slice(0, POPULAR_LIMIT),
  };
}

function describeApp(
  slug: string,
  entry: AppCatalogEntry | undefined,
  overview: AppsOverview,
  viewerId: string | null,
): DirectoryApp {
  const uses = overview.agent_apps.filter((a) => a.toolkit_slug === slug);
  const usedScopes = new Set(uses.map((a) => a.account_scope));
  const request = teamRequestFor(overview, slug);
  const hasTeam = !!accountFor(overview, "team", slug);
  const hasPersonal = !!accountFor(overview, "personal", slug);
  const scopes: AppAccountScope[] = [];
  if (hasTeam || usedScopes.has("team") || (request && !hasTeam)) {
    scopes.push("team");
  }
  if (hasPersonal || usedScopes.has("personal")) {
    scopes.push("personal");
  }

  let status: AppAccountStatus | null = null;
  let statusScope: AppAccountScope | null = null;
  for (const scope of scopes) {
    const next = appAccountStatus(overview, scope, slug);
    if (status === null || SEVERITY[next] > SEVERITY[status]) {
      status = next;
      statusScope = scope;
    }
  }

  const blocked = (scope: AppAccountScope) =>
    usedScopes.has(scope) &&
    appAccountStatus(overview, scope, slug) !== "connected";
  const needsAttentionFlag =
    blocked("team") ||
    blocked("personal") ||
    appAccountStatus(overview, "team", slug) === "needs_reconnecting" ||
    appAccountStatus(overview, "personal", slug) === "needs_reconnecting" ||
    (overview.can_manage && !!request && !hasTeam);

  return {
    slug,
    name: entry?.name || slug,
    entry,
    scopes,
    status,
    statusScope,
    agentIds: [...new Set(uses.map((a) => a.agent_id))],
    request: hasTeam ? undefined : request,
    inUse: hasTeam || hasPersonal || uses.length > 0,
    needsAttention: needsAttentionFlag,
    action: cardAction(slug, status, statusScope, overview, viewerId),
  };
}

function cardAction(
  slug: string,
  status: AppAccountStatus | null,
  scope: AppAccountScope | null,
  overview: AppsOverview,
  viewerId: string | null,
): AppCardAction | null {
  if (status === null || scope === null) return { kind: "set_up" };
  const action = accountAction({
    scope,
    status,
    canManage: overview.can_manage,
    needsUpgrade: false,
    viewerAsk: scope === "team" ? viewerTeamAsk(overview, slug, viewerId) : null,
  });
  switch (action) {
    case "connect":
    case "upgrade":
      return { kind: "connect", scope, reconnect: false };
    case "reconnect":
      return { kind: "connect", scope, reconnect: true };
    case "ask_admin":
      return { kind: "ask_admin" };
    case "withdraw":
      return { kind: "withdraw" };
    case null:
      return null;
  }
}

export function matchesAppSearch(app: DirectoryApp, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    app.name.toLowerCase().includes(q) ||
    app.slug.toLowerCase().includes(q) ||
    (app.entry?.category ?? "").toLowerCase().includes(q)
  );
}

// ── Categories ───────────────────────────────────────────────────────────────

const CURATED_CATEGORIES = [
  "ai_ml",
  "developer_tools",
  "data_analytics",
  "productivity",
  "collaboration",
  "marketing_social",
  "documents",
  "sales_support",
  "crm",
  "finance",
  "workflow_automation",
  "design",
  "ecommerce",
  "advertising",
  "scheduling",
  "entertainment",
  "hr_recruiting",
  "education",
  "other",
] as const;

const LONG_TAIL_CATEGORIES = [
  "model_context_protocol",
  "marketing_automation",
  "email",
  "security_identity_tools",
  "forms_surveys",
  "databases",
  "web_scraping_browser",
  "email_newsletters",
  "business_intelligence",
  "ai_web_scraping",
  "ai_agents",
  "web_search_research",
  "ai_sales_tools",
  "ai_content_generation",
  "payment_processing",
  "server_monitoring",
  "video_audio",
  "signatures",
  "phone_sms",
  "audio_speech",
  "ai_chatbots",
  "ai_document_extraction",
  "url_shortener",
  "people_contact_data",
  "notifications",
  "event_management",
  "places_weather",
  "market_data",
  "it_operations",
  "internet_of_things",
  "spreadsheets",
  "fundraising",
  "website_builders",
  "reviews",
  "company_data",
  "ai_meeting_assistants",
  "bookmark_managers",
  "social_creator_data",
  "seo_ai_visibility",
  "legal_public_records",
  "ai_safety",
] as const;

export const APP_CATEGORIES = [
  ...CURATED_CATEGORIES,
  ...LONG_TAIL_CATEGORIES,
] as const;

export type KnownAppCategory = (typeof APP_CATEGORIES)[number];

const CURATED_SET = new Set<KnownAppCategory>(CURATED_CATEGORIES);

const CATEGORY_ALIASES: Record<string, KnownAppCategory> = {
  ai_machine_learning: "ai_ml",
  ai: "ai_ml",
  machine_learning: "ai_ml",
  artificial_intelligence: "ai_ml",
  ai_models: "ai_ml",
  developer_tools_devops: "developer_tools",
  devops: "developer_tools",
  analytics: "data_analytics",
  productivity_project_management: "productivity",
  project_management: "productivity",
  product_management: "productivity",
  task_management: "productivity",
  time_tracking_software: "productivity",
  notes: "productivity",
  collaboration_communication: "collaboration",
  communication: "collaboration",
  team_collaboration: "collaboration",
  team_chat: "collaboration",
  video_conferencing: "collaboration",
  marketing_social_media: "marketing_social",
  marketing: "marketing_social",
  social_media: "marketing_social",
  social_media_marketing: "marketing_social",
  social_media_accounts: "marketing_social",
  document_file_management: "documents",
  file_management: "documents",
  file_management_storage: "documents",
  content_files: "documents",
  documents_ocr: "documents",
  sales_customer_support: "sales_support",
  customer_support: "sales_support",
  sales: "sales_support",
  sales_crm: "crm",
  contact_management: "crm",
  finance_accounting: "finance",
  accounting: "finance",
  taxes: "finance",
  proposal_invoice_management: "finance",
  automation: "workflow_automation",
  design_creative_tools: "design",
  images_design: "design",
  e_commerce: "ecommerce",
  commerce: "ecommerce",
  advertising_marketing: "advertising",
  ads_conversion: "advertising",
  scheduling_booking: "scheduling",
  calendar: "scheduling",
  entertainment_media: "entertainment",
  lifestyle_entertainment: "entertainment",
  news_lifestyle: "entertainment",
  gaming: "entertainment",
  recruiting: "hr_recruiting",
  human_resources: "hr_recruiting",
  hr_talent_recruitment: "hr_recruiting",
  education_lms: "education",
  online_courses: "education",
  drip_emails: "marketing_automation",
  transactional_email: "email",
  security_compliance: "security_identity_tools",
  cybersecurity: "security_identity_tools",
  call_tracking: "phone_sms",
  transcription: "audio_speech",
  ai_assistants: "ai_chatbots",
  media_generation: "ai_content_generation",
  webinars: "event_management",
  website_app_building: "website_builders",
  app_builder: "website_builders",
  ai_safety_compliance_detection: "ai_safety",
};

const MIN_LISTED_CATEGORY = 3;

export function normalizeCategory(value: string): string {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== "and")
    .join("_");
}

const UPPERCASE_WORDS = new Set([
  "3d", "ai", "api", "apis", "ats", "b2b", "bi", "ci", "cms", "crm", "erp", "gis", "hr",
  "hris", "iot", "it", "kyc", "llm", "lms", "mcp", "ml", "nlp", "ocr", "pdf", "rpa",
  "saas", "sdk", "seo", "sms", "sql", "ui", "ux", "voip", "vpn",
]);
const LOWERCASE_WORDS = new Set([
  "a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "via", "with",
]);

export function formatCategoryName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      if (word !== word.toLowerCase()) return word;
      if (index > 0 && LOWERCASE_WORDS.has(word)) return word;
      const cased = word
        .split(/([-/])/)
        .map((part) => (UPPERCASE_WORDS.has(part) ? part.toUpperCase() : part))
        .join("");
      return cased.charAt(0).toUpperCase() + cased.slice(1);
    })
    .join(" ");
}

export function knownCategory(
  entry: AppCatalogEntry | undefined,
): KnownAppCategory | null {
  for (const raw of [entry?.category_id, entry?.category]) {
    if (!raw) continue;
    const key = normalizeCategory(raw);
    const known =
      CATEGORY_ALIASES[key] ??
      APP_CATEGORIES.find((category) => category === key);
    if (known) return known;
  }
  return null;
}

export interface AppCategoryGroup {
  key: string;
  known: KnownAppCategory | null;
  name: string;
  slugs: string[];
}

export function groupAppsByCategory(
  apps: { slug: string; entry?: AppCatalogEntry }[],
): { groups: AppCategoryGroup[]; categoryOf: Map<string, string> } {
  const byKey = new Map<string, AppCategoryGroup>();
  const add = (
    key: string,
    known: KnownAppCategory | null,
    name: string,
    slug: string,
  ) => {
    const group = byKey.get(key) ?? { key, known, name, slugs: [] };
    group.slugs.push(slug);
    byKey.set(key, group);
  };
  for (const app of apps) {
    const known = knownCategory(app.entry);
    const name = app.entry?.category?.trim() ?? "";
    if (known) add(known, known, "", app.slug);
    else if (name) add(`name:${normalizeCategory(name)}`, null, name, app.slug);
    else add("other", "other", "", app.slug);
  }
  for (const group of [...byKey.values()]) {
    if (
      (group.known && CURATED_SET.has(group.known)) ||
      group.slugs.length >= MIN_LISTED_CATEGORY
    ) {
      continue;
    }
    byKey.delete(group.key);
    for (const slug of group.slugs) add("other", "other", "", slug);
  }
  const groups = [...byKey.values()].sort(
    (a, b) =>
      Number(a.key === "other") - Number(b.key === "other") ||
      b.slugs.length - a.slugs.length ||
      a.key.localeCompare(b.key),
  );
  const categoryOf = new Map<string, string>();
  for (const group of groups) {
    for (const slug of group.slugs) categoryOf.set(slug, group.key);
  }
  return { groups, categoryOf };
}

// ── Agent app helpers ────────────────────────────────────────────────────────

export function agentAppsWith(
  overview: AppsOverview,
  agentId: string,
  slug: string,
  scope: AppAccountScope | null,
): UpdateAgentAppsRequest {
  const current = overview.agent_apps.filter((a) => a.agent_id === agentId);
  const existing = current.find((a) => a.toolkit_slug === slug);
  const others = current.filter((a) => a.toolkit_slug !== slug);
  const apps = others.map((a) => ({
    toolkit_slug: a.toolkit_slug,
    account_scope: a.account_scope,
    level: a.level,
  }));
  if (scope) {
    apps.push({
      toolkit_slug: slug,
      account_scope: scope,
      level: existing?.level ?? "write",
    });
  }
  return { apps };
}

export function scopeForNewApp(
  overview: AppsOverview | undefined,
  slug: string,
  recommended: AppAccountScope | undefined,
  canAddTeam: boolean,
): AppAccountScope {
  if (!overview?.can_manage || !canAddTeam) return "personal";
  if (appAccountStatus(overview, "team", slug) !== "connected") return "personal";
  if (recommended === "team") return "team";
  return appAccountStatus(overview, "personal", slug) === "connected"
    ? "personal"
    : "team";
}

// ── Issue App Calls formatting & grouping ────────────────────────────────────

/** `GMAIL_SEND_EMAIL` of `gmail` reads as "Send email". */
export function toolLabel(toolkitSlug: string, toolSlug: string): string {
  const prefix = `${toolkitSlug.toUpperCase().replace(/-/g, "_")}_`;
  const bare = toolSlug.toUpperCase().startsWith(prefix)
    ? toolSlug.slice(prefix.length)
    : toolSlug;
  const words = bare.toLowerCase().replace(/_+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : toolSlug;
}

export interface TaskAppCallChipGroup {
  key: string;
  toolkit: string;
  tool: string;
  /** Calls ordered newest-first; `calls[0]` is the latest call. */
  calls: IssueAppCall[];
  latest: IssueAppCall;
}

/**
 * Group an issue's app calls for one task into per-tool chips.
 * Calls arrive newest-first from the API, so `calls[0]` is the latest outcome
 * for each tool, and groups are returned in chronological first-seen order
 * (matching web's `[...byTool.values()].reverse()`).
 */
export function groupIssueAppCallsByTask(
  calls: IssueAppCall[],
  taskId: string,
): TaskAppCallChipGroup[] {
  const byTool = new Map<string, TaskAppCallChipGroup>();
  for (const call of calls) {
    if (call.task_id !== taskId) continue;
    const key = `${call.toolkit_slug}:${call.tool_slug}`;
    const existing = byTool.get(key);
    if (existing) {
      existing.calls.push(call);
    } else {
      byTool.set(key, {
        key,
        toolkit: call.toolkit_slug,
        tool: call.tool_slug,
        calls: [call],
        latest: call,
      });
    }
  }
  return [...byTool.values()].reverse();
}

export interface IssueAppCallSummaryGroup {
  key: string;
  toolkit: string;
  scope: AppAccountScope;
  calls: IssueAppCall[];
  tools: Map<string, number>;
  notable: { outcome: string; count: number }[];
}

export const NOTABLE_APP_CALL_OUTCOMES = [
  "pending",
  "blocked",
  "rejected",
  "error",
  "rate_limited",
  "quota_exceeded",
] as const;

export function groupIssueAppCallsByApp(
  calls: IssueAppCall[],
): IssueAppCallSummaryGroup[] {
  const byApp = new Map<string, IssueAppCallSummaryGroup>();
  for (const call of calls) {
    const key = `${call.account_scope}:${call.toolkit_slug}`;
    let group = byApp.get(key);
    if (!group) {
      group = {
        key,
        toolkit: call.toolkit_slug,
        scope: call.account_scope,
        calls: [],
        tools: new Map(),
        notable: [],
      };
      byApp.set(key, group);
    }
    group.calls.push(call);
    group.tools.set(call.tool_slug, (group.tools.get(call.tool_slug) ?? 0) + 1);
  }
  for (const group of byApp.values()) {
    group.notable = NOTABLE_APP_CALL_OUTCOMES.flatMap((outcome) => {
      const count = group.calls.filter((c) => c.outcome === outcome).length;
      return count > 0 ? [{ outcome, count }] : [];
    });
  }
  return [...byApp.values()];
}

// ── Monthly app call quota (MUL-10047) ───────────────────────────────────────

export type AppCallRow =
  | {
      kind: "metered";
      used: number;
      limit: number;
      reached: boolean;
      resetAt: string | null;
      members: AppCallMemberUsage[];
    }
  | { kind: "unavailable"; limit: number | null };

/**
 * What Billing shows for app calls, or null when no limit applies.
 * The entitlement snapshot limit takes priority over the usage endpoint's
 * cached policy limit when present.
 */
export function resolveAppCallRow(
  usage: AppCallUsage | undefined,
  usageFailed: boolean,
  entitlementLimit: { mode: string; limit: number | null } | null | undefined,
): AppCallRow | null {
  const planLimit =
    entitlementLimit?.mode === "limited" ? entitlementLimit.limit : null;
  if (usageFailed || !usage) {
    return usageFailed && planLimit !== null
      ? { kind: "unavailable", limit: planLimit }
      : null;
  }
  if (usage.action === "off" || usage.used === null || usage.limit === null) {
    return null;
  }
  const limit = planLimit ?? usage.limit;
  return {
    kind: "metered",
    used: usage.used,
    limit,
    reached: usage.action === "enforce" && usage.used >= limit,
    resetAt: usage.resetAt,
    members: usage.members,
  };
}

// ── Feature availability & paid-feature locks ────────────────────────────────

export const FEATURE_LOCKED_CODE = "feature_locked";

export type PaidFeatureAccessState = "available" | "read_only" | "unavailable";

export function resolvePaidFeatureAccess(
  state: WorkspaceFeatureState,
  hasExistingConfig: boolean,
): PaidFeatureAccessState {
  if (state === "available") return "available";
  return hasExistingConfig ? "read_only" : "unavailable";
}

export function isFeatureLockedError(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  return apiErrorCode(error) === FEATURE_LOCKED_CODE;
}

/**
 * Pure gating rule matching web's `useComposioAvailable`:
 * Only hides Connected Apps when `composio_mcp_apps` is disabled OR the server
 * explicitly returned `composio_not_configured` / HTTP 503. Transient network
 * errors or pending loads never hide the surface.
 */
export function isComposioAvailableState(
  enabled: boolean,
  error: unknown,
): boolean {
  if (!enabled) return false;
  if (apiErrorCode(error) === "composio_not_configured") return false;
  if (error instanceof ApiError && error.status === 503) return false;
  return true;
}

export function countAppsAttentionBadge(
  overview: AppsOverview | undefined,
  viewerId: string | null,
): number {
  if (!overview) return 0;
  const dir = buildAppDirectory({ overview, catalog: [], viewerId });
  return dir.attention.length;
}
