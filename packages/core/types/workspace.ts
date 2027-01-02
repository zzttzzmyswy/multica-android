/**
 * A guest (MUL-9420) sees only the projects in its `project_ids`, cannot edit
 * issue properties or run agents, and takes no seat. Present on the live
 * deployment: `GET /api/config` reports `workspace_guests: true`.
 */
export type MemberRole = "owner" | "admin" | "member" | "guest";

export interface WorkspaceRepo {
  url: string;
  description?: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  context: string | null;
  settings: Record<string, unknown>;
  repos: WorkspaceRepo[];
  issue_prefix: string;
  avatar_url: string | null;
  feature_flags?: Record<string, boolean>;
  created_at: string;
  updated_at: string;
  pinned_at?: string | null;
}

/**
 * One MCP server in the workspace's library.
 *
 * This is the WHOLE read shape: the stored configuration is write-only, so
 * urls, commands, headers, and env never leave the server for any role. UI
 * that needs to change an entry sends a replacement rather than editing what
 * it read back.
 *
 * `enabled` is only present on an AGENT's assignment list, where it is the
 * per-agent toggle; the workspace library listing has no binding to report.
 */
export interface WorkspaceMcpServer {
  id: string;
  workspace_id: string;
  name: string;
  transport: string;
  enabled?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Member {
  id: string;
  workspace_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  onboarded_at: string | null;
  /**
   * JSONB payload from the server. Typed as `unknown` here so this module
   * stays independent of the questionnaire shape — the onboarding views
   * cast into `Partial<QuestionnaireAnswers>` when reading. Server always
   * returns an object (defaults to `{}`), never null.
   */
  onboarding_questionnaire: Record<string, unknown>;
  /**
   * Legacy column from the removed starter-content dialog. The column is
   * still written to (always 'imported' for new accounts after the
   * mark-onboarded paths run) so older desktop builds — which still render
   * the dialog on NULL — don't show it to anyone created on a newer server.
   * Kept as `string | null` for forward compatibility.
   */
  starter_content_state: string | null;
  /** Preferred UI language. null means "follow client/system". */
  language: string | null;
  /**
   * Free-form self-description (role, stack, preferences). Injected into
   * the agent brief so coding agents have cheap, durable context about
   * who is requesting the work. Server always returns a string —
   * NOT NULL DEFAULT '' at the column level, empty when unset.
   */
  profile_description: string;
  /** Pinned IANA tz; null means "use browser-detected tz at render time". */
  timezone: string | null;
  /** Linked personal GitHub login used for PR attribution (MUL-10855). */
  github_login?: string | null;
  /** GitHub noreply commit email derived from linked GitHub user id + login. */
  github_noreply_email?: string | null;
  /** Explicit Git co-author display name override. */
  git_name?: string | null;
  /** Explicit Git co-author email override (never falls back to login email). */
  git_email?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemberWithUser {
  id: string;
  workspace_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
  name: string;
  email: string;
  avatar_url: string | null;
  /** The projects a guest can access. Absent for every other role. */
  project_ids?: string[];
}

export interface Invitation {
  id: string;
  workspace_id: string;
  inviter_id: string;
  invitee_email: string;
  invitee_user_id: string | null;
  role: MemberRole;
  status: "pending" | "accepted" | "declined" | "expired";
  created_at: string;
  updated_at: string;
  expires_at: string;
  inviter_name?: string;
  inviter_email?: string;
  workspace_name?: string;
  /** The projects a guest invitation grants. */
  project_ids?: string[];
}

/**
 * One workspace share link — a code anyone holding it can redeem to join.
 *
 * `expires_at` and `max_uses` are `| null` rather than optional: the server
 * sends both keys as `omitempty` pointers, and the UI must tell "no limit"
 * apart from "zero of something". `max_uses: null` renders as ∞, not 0.
 *
 * `role` is a plain string, NOT `MemberRole`. The server accepts and stores a
 * growing set of roles (`guest` already exists behind a flag) and returns
 * whatever the row holds; narrowing here would either crash the row or, worse,
 * silently relabel an admin link as a member one. Callers that need to
 * preselect a role in their own picker narrow it themselves (see
 * `shareLinkRoleOption`).
 */
export interface ShareLink {
  id: string;
  workspace_id: string;
  code: string;
  created_by: string;
  role: string;
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  is_active: boolean;
  created_at: string;
  creator_name?: string;
  creator_email?: string;
}

/**
 * The public, pre-join preview of a share link.
 *
 * Deliberately narrow: the endpoint is unauthenticated, so it exposes only
 * what a stranger needs to decide whether to join — the workspace's name and
 * slug, who invited them, and the role the link grants. No workspace id, no
 * code echo, no email.
 */
export interface ShareLinkInfo {
  workspace_name: string;
  workspace_slug: string;
  creator_name?: string;
  role: string;
}

/** What `POST /api/share-links/join` answers on success. */
export interface JoinShareLinkResult {
  member: MemberWithUser;
  workspace_id: string;
  workspace_slug: string;
}

/** The body `POST /api/workspaces/{id}/share-links` accepts. */
export interface CreateShareLinkRequest {
  role?: string;
  /**
   * Hours from now — NOT days. Web's default is 168 (7 days); sending 7
   * would mint a link that dies tomorrow. Omit for a link that never expires.
   */
  expires_in?: number;
  /** Redeem cap. Omit for unlimited; the server rejects 0 and negatives. */
  max_uses?: number;
}
