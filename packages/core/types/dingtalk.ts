/** A DingTalk robot installation bound to one default Multica agent.
 *
 * Wire shape mirrors `DingTalkInstallationResponse` in
 * `server/internal/handler/dingtalk.go`. New fields the backend adds in the
 * future MUST default to optional so older desktop builds keep parsing the
 * response — see CLAUDE.md → API Compatibility.
 *
 * NOTE: this row used to also carry the mutable "group routing" idea (one
 * installation serving many groups, each reassigned to a different agent).
 * Upstream retired that in MUL-6426 — the `group_routes` endpoints are gone and
 * an inbound group message always targets `agent_id`. Groups are now a
 * read-only inventory (`DingTalkGroup` below) with a "forget" action. */
export interface DingTalkInstallation {
  id: string;
  workspace_id: string;
  agent_id: string;
  installer_user_id: string;
  status: "active" | "revoked" | string;
  installed_at: string;
  created_at: string;
  updated_at: string;
  /** False only when an admin is looking at an orphaned installation whose
   * Agent no longer exists. Optional for older backends. */
  agent_available?: boolean;
  /** DingTalk staff ids linked by the CURRENTLY authenticated Multica user for
   * this bot. Member-scoped, so the member-visible installation endpoint never
   * discloses other members' DingTalk identities. */
  bound_dingtalk_user_ids?: string[];
}

export interface ListDingTalkInstallationsResponse {
  installations: DingTalkInstallation[];
  /** Whether the deployment has the at-rest secret key configured. When false
   * the connect entry points are hidden and the panel renders an "ask the
   * operator to enable DingTalk" state. */
  configured: boolean;
  /** Whether the install path is available (true whenever DingTalk is
   * configured, i.e. the at-rest key is set — a bring-your-own-app install
   * needs no hosted credentials). Kept as a separate flag for forward/backward
   * compat; optional so an older desktop build that predates it treats it as
   * off. */
  install_supported?: boolean;
  /** Retired by MUL-6426 together with the `group_routes` endpoints. Kept here
   * only so a client pointed at an older backend can still parse the listing;
   * nothing should branch on it — group discovery has its own gate,
   * `group_discovery_supported` on `ListDingTalkGroupsResponse`. */
  group_routing_supported?: boolean;
}

/** @deprecated Retired upstream in MUL-6426 — the `group_routes` endpoints no
 * longer exist (`GET`/`PATCH /api/workspaces/{id}/dingtalk/group-routes` both
 * 404 on the deployed `v0.13.0-myswy.1` server). An inbound group message
 * always targets the installation's own `agent_id` now, and observed groups are
 * the read-only `DingTalkGroup` inventory below plus a "forget" action.
 *
 * Kept only because the Web/Desktop settings panel on this branch still
 * references it; nothing new should. Mobile does NOT use these — it renders
 * `DingTalkGroup` instead. */
export interface DingTalkGroupRoute {
  id: string;
  workspace_id: string;
  installation_id: string;
  conversation_id: string;
  conversation_title: string;
  agent_id: string;
  discovered_at: string;
  updated_at: string;
}

/** @deprecated See `DingTalkGroupRoute`. */
export interface ListDingTalkGroupRoutesResponse {
  routes: DingTalkGroupRoute[];
}

/** @deprecated See `DingTalkGroupRoute`. */
export interface UpdateDingTalkGroupRouteRequest {
  agent_id: string;
}

/** One connected Multica bot observed in one DingTalk group.
 *
 * `bot_name` is the readable DingTalk display name; it is empty on older
 * backends, on transient lookup failures, and until the app is granted
 * `qyapi_chat_manage` — `bot_identity_issue` says which. */
export interface DingTalkGroupBot {
  installation_id: string;
  agent_id: string;
  bot_name: string;
  /** Machine-readable reason the readable identity is unavailable. */
  bot_identity_issue: string;
  /** Latest accepted @mention from this group, RFC 3339. Optional for
   * compatibility with older backends; empty when no durable message remains. */
  last_active_at?: string;
  /** Number of deduplicated group messages accepted for this bot. */
  mention_count?: number;
}

/** A DingTalk group observed after a validated @bot callback. Read-only: the
 * group's target agent is the installation's own `agent_id`, and the only
 * mutation is "forget" (remove the observation, keep the messages). */
export interface DingTalkGroup {
  conversation_id: string;
  conversation_title: string;
  bots: DingTalkGroupBot[];
}

export interface ListDingTalkGroupsResponse {
  groups: DingTalkGroup[];
  /** False when an installed client is connected to a backend that predates
   * group discovery, or when the server could not answer. Clients use it to
   * avoid polling an endpoint the server does not have. */
  group_discovery_supported: boolean;
  /** Historical observations outside the 90-day active window, keyed by bot
   * installation. Additive for compatibility with older servers. */
  inactive_group_counts?: Record<string, number>;
  /** App-wide bot identity keyed by installation, available even when every
   * group for that bot is outside the active window. */
  bot_identities?: Record<string, DingTalkGroupBot>;
  /** Offset for the next inactive page. Absent when the page is complete. */
  next_offset?: number;
}

export interface ListDingTalkGroupsParams {
  /** `"inactive"` pages observations older than the 90-day active window. When
   * set, `installationId` is REQUIRED by the server. */
  activity?: "inactive";
  installationId?: string;
  offset?: number;
  limit?: number;
}

/** Request body for a bring-your-own-app (BYO) install: the AppKey and
 * AppSecret the admin pastes from the DingTalk Stream-mode robot they created.
 * The backend validates both before persisting, then returns the created
 * DingTalkInstallation. */
export interface RegisterDingTalkBYORequest {
  client_id: string;
  client_secret: string;
}

/** Post-redemption echo: the DingTalk user id the token carried is now bound to
 * the logged-in Multica user in this workspace/installation. */
export interface RedeemDingTalkBindingTokenResponse {
  workspace_id: string;
  installation_id: string;
  dingtalk_user_id: string;
}
