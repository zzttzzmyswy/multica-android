import type { ChatMessage } from "./chat";

export type ProjectStatus = "planned" | "in_progress" | "paused" | "completed" | "cancelled";

export type ProjectPriority = "urgent" | "high" | "medium" | "low" | "none";

/**
 * Who may see a project and everything under it (MUL-8472).
 *
 *  - `workspace` — every workspace member
 *  - `private`   — the project's member rows, plus workspace owners/admins
 *
 * An issue's visibility is its project's: there is no per-issue switch.
 */
export type ProjectVisibility = "workspace" | "private";

/**
 * A project's progress by issue count (`GET /api/projects/{id}` carries it, and
 * `GET /api/projects/{id}/progress` returns it alongside the breakdown).
 *
 * `scope` is the number of issues that COUNT toward progress: cancelled issues
 * are excluded and reported separately in `cancelled`. That is why
 * `completed / scope` is not the same ratio as `done_count / issue_count` —
 * the latter's numerator and denominator both include cancelled issues.
 */
export interface ProjectProgress {
  unit: "issues";
  scope: number;
  completed: number;
  started: number;
  unstarted: number;
  cancelled: number;
  /** completed / scope, rounded down; 0 when scope is 0. */
  percent: number;
}

/** One assignee's slice of a project's issues. `assignee_type` is null for the
 *  unassigned bucket, which is a real row rather than a gap. */
export interface ProjectProgressAssignee {
  assignee_type: "member" | "agent" | "squad" | null;
  assignee_id: string | null;
  scope: number;
  completed: number;
  started: number;
}

/** Issues carrying one label; an issue with several labels counts under each.
 *  `label_id: null` is the "no label" bucket — dropping it makes the label
 *  breakdown's totals disagree with `scope`. */
export interface ProjectProgressLabel {
  label_id: string | null;
  scope: number;
  completed: number;
  started: number;
}

/** One weekly sample; `date` is a calendar day ("YYYY-MM-DD"), the last one is
 *  the day the request was served. */
export interface ProjectProgressPoint {
  date: string;
  scope: number;
  started: number;
  completed: number;
}

export interface ProjectProgressForecast {
  completion_date: string;
  weekly_velocity: number;
}

/** `GET /api/projects/{id}/progress` — the summary plus everything the
 *  progress panel draws. */
export interface ProjectProgressDetail {
  progress: ProjectProgress;
  by_assignee: ProjectProgressAssignee[];
  by_label: ProjectProgressLabel[];
  history: ProjectProgressPoint[];
  forecast: ProjectProgressForecast | null;
}

/**
 * One activity on an issue in the project, carrying the issue it happened on.
 *
 * Deliberately NOT a `TimelineEntry`: the project feed has no comments, and it
 * must name its issue so a row can link out. `action` / `details` are the same
 * vocabulary as the issue timeline, so `formatActivity` renders both.
 */
export interface ProjectActivityEntry {
  id: string;
  issue_id: string;
  issue_identifier: string;
  issue_title: string;
  issue_status: string;
  actor_type: string;
  actor_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

/** One page of `GET /api/projects/{id}/activity`. */
export interface ProjectActivityPage {
  entries: ProjectActivityEntry[];
  /** Reads the next older page; null on the last one. */
  next_cursor: string | null;
}

/** Quiet-hours window for proactive project check-ins (MUL-11612). */
export interface CheckinQuietHours {
  enabled: boolean;
  /** HH:MM, 24-hour. */
  start: string;
  /** HH:MM, 24-hour. */
  end: string;
  timezone: string;
}

/** Local wall-clock time of a Daily check-in. */
export interface CheckinDailyTime {
  /** HH:MM, 24-hour. */
  time: string;
  timezone: string;
}

export type ProjectCheckinRunStatus =
  | "idle"
  | "running"
  | "silent"
  | "reported"
  | "failed"
  | "timeout"
  | "offline"
  | "cancelled"
  | "unknown";

/** Owner-only check-in status payload (`GET /api/projects/{id}/checkin` & `POST .../checkin/run`). */
export interface ProjectCheckinStatus {
  /** The owner's own check-in instructions; empty while the default applies. */
  instructions?: string;
  /** What runs without custom instructions. Absent from servers that cannot change them. */
  default_instructions?: string;
  quiet?: boolean;
  quiet_boundary?: string;
  status: ProjectCheckinRunStatus;
  manual: boolean;
  failure_reason?: string;
  at?: string;
  message_id?: string;
  brief?: string;
  next_at?: string;
  overdue: boolean;
}

/** Response from `POST /api/projects/{id}/chat/compact` (MUL-11913). */
export interface CompactProjectChatResponse {
  compacted: boolean;
  already_compact: boolean;
  summary_updated: boolean;
  notice_message?: ChatMessage | null;
}

/** One row from `GET /api/chat/project-activity` — unread Lead Agent reply state per project. */
export interface ProjectChatActivity {
  project_id: string;
  title: string;
  session_id: string;
  message_id: string | null;
  failed: boolean;
  unread_failure: boolean;
  archived: boolean;
}

export interface Project {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  icon: string | null;
  status: ProjectStatus;
  priority: ProjectPriority;
  lead_type: "member" | "agent" | null;
  lead_id: string | null;
  // Calendar days ("YYYY-MM-DD"), no time-of-day or timezone — same contract as
  // issue.start_date / issue.due_date.
  start_date: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  issue_count: number;
  done_count: number;
  resource_count: number;
  /**
   * The workflow this project uses; null for the workspace Default workflow.
   * Optional because older servers do not send it — the deployed server does
   * (`GET /api/projects` carries it), which is what lets mobile resolve a
   * project's workflow at all. (MUL-7420)
   */
  workflow_id?: string | null;
  /**
   * Who may see this project (MUL-8472). The deployed server always sends it
   * (`project.go` `ProjectResponse.Visibility`); optional here because an
   * older response shape omits it. Read it through `resolveProjectVisibility`,
   * which folds "absent" to `workspace` — never to `private`.
   */
  visibility?: ProjectVisibility;
  /**
   * Set while the project is archived: hidden from default lists and pickers
   * and closed to new issues, otherwise intact. **Orthogonal to `status`** — a
   * `completed` project may be archived or still live, and a `planned` one can
   * be archived too. Read it through `isProjectArchived`; never infer it from
   * `status`. Optional because older servers do not send it, and an absent
   * field means "not archived" (there is no third state: archiving is exactly
   * what writes this column). (MUL-8861)
   */
  archived_at?: string | null;
  archived_by_type?: "member" | "agent" | null;
  archived_by_id?: string | null;
  /**
   * The project's progress summary. Optional because older servers omit it —
   * read it through `getProjectProgress` (`projects/progress.ts`), which
   * falls back to `issue_count` / `done_count` when the field is absent.
   *
   * Do NOT derive the percentage locally when this IS present: `scope`
   * excludes cancelled issues while `issue_count` includes them, so a local
   * division reports a different number than the browser shows for the same
   * project.
   */
  progress?: ProjectProgress;
  /** Project Workbench V0 (MUL-11612): Lead Agent + canonical 1:1 chat + Overview OCC + proactive check-in. */
  lead_agent_id?: string | null;
  chat_session_id?: string | null;
  chat_session_owner_id?: string | null;
  description_revision?: number;
  checkin_quiet_hours?: CheckinQuietHours | null;
  checkin_enabled?: boolean;
  checkin_interval_seconds?: number;
  /** Unset for a Daily check-in that still counts 24 hours from the last one. */
  checkin_daily_time?: CheckinDailyTime | null;
  checkin_paused_reason?: string | null;
  checkin_last_checked_at?: string | null;
  checkin_last_outcome?: string | null;
  checkin_last_note?: string | null;
  checkin_next_at?: string | null;
}

/**
 * `POST /api/projects/{id}/archive` returns the archived project plus the
 * autopilots the archive paused, so the caller can say what stopped rather
 * than only that the project went away.
 */
export interface ArchiveProjectResponse extends Project {
  paused_autopilot_ids: string[];
}

/**
 * A project subscription — "watch every issue in this project" (iteration 303).
 *
 * The shape of all three endpoints (`GET` / `PUT` / `DELETE
 * /api/projects/{id}/subscription`). All three answer the **resulting** state
 * rather than "ok", so a caller can render the new direction without a
 * follow-up read. `PUT` and `DELETE` are idempotent setters, not a toggle:
 * sending the same verb twice is harmless, which is what makes it safe to
 * express the DESIRED state instead of "the opposite of what I last read".
 *
 * Subscriptions belong to MEMBERS. The server rejects an agent actor with 403
 * (`project_subscriber.go` `loadProjectForSubscription`: "an agent already
 * hears about its issues through assignment and mentions"). This client cannot
 * currently act as an agent — its only credential is the `POST
 * /auth/verify-code` JWT, and the middleware strips the `X-Agent-ID` /
 * `X-Task-ID` pair from every non-`mat_` token — but the endpoints are still
 * agent-hostile, so the API layer must never assume success.
 */
export interface ProjectSubscription {
  subscribed: boolean;
}

export interface CreateProjectRequest {
  title: string;
  description?: string;
  icon?: string;
  status?: ProjectStatus;
  priority?: ProjectPriority;
  lead_type?: "member" | "agent";
  lead_id?: string;
  start_date?: string;
  due_date?: string;
  // Resources to attach in the same transaction as the project. Server returns
  // 4xx (and rolls back) if any one is invalid or duplicate.
  resources?: CreateProjectResourceRequest[];
  // "private" creates a private project (MUL-8472); member_ids seeds its
  // member list and the creator is always added. Omit for "workspace", which
  // is what the server defaults to.
  visibility?: ProjectVisibility;
  member_ids?: string[];
  lead_agent_id?: string | null;
  trigger_lead_kickoff?: boolean;
  checkin_quiet_hours?: CheckinQuietHours;
  checkin_enabled?: boolean;
  checkin_interval_seconds?: number;
}

export interface UpdateProjectRequest {
  title?: string;
  description?: string | null;
  icon?: string | null;
  status?: ProjectStatus;
  priority?: ProjectPriority;
  lead_type?: "member" | "agent" | null;
  lead_id?: string | null;
  // Omit the key to leave the date untouched; send null (or "") to clear it.
  start_date?: string | null;
  due_date?: string | null;
  // Switching visibility (MUL-8472). `member_ids` is the complete desired
  // member list when moving to "private" — the server replaces the rows in
  // that direction. Sending `member_ids` without `visibility` is meaningless
  // and the server ignores it; add/remove a single member uses the dedicated
  // `/members` endpoints instead (see data/mutations/project-access.ts).
  visibility?: ProjectVisibility;
  member_ids?: string[];
  lead_agent_id?: string | null;
  expected_description_revision?: number;
  trigger_lead_kickoff?: boolean;
  checkin_quiet_hours?: CheckinQuietHours | null;
  checkin_enabled?: boolean;
  checkin_interval_seconds?: number;
  checkin_daily_time?: CheckinDailyTime;
  /** null restores the default instructions. */
  checkin_instructions?: string | null;
}

export interface ListProjectsResponse {
  projects: Project[];
  total: number;
}

/**
 * A project's member row (MUL-8472). Distinct from `MemberWithUser` — this is
 * membership OF a project, not of the workspace, and the server adds
 * `workspace_role` so the UI can label owners/admins without a second lookup.
 */
export interface ProjectMember {
  project_id: string;
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  added_by: string | null;
  created_at: string;
  workspace_role?: string;
}

export interface ListProjectMembersResponse {
  members: ProjectMember[];
  total: number;
}

/** Member summary shown in an owner's private-project recovery list. */
export interface PrivateProjectOverviewMember {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
}

/**
 * A private project as a workspace owner sees it from settings: who is in it,
 * never what is in it. `is_member` says whether the owner is one of them.
 */
export interface PrivateProjectOverview {
  id: string;
  title: string;
  icon: string | null;
  lead_type: "member" | "agent" | null;
  lead_id: string | null;
  created_at: string;
  archived_at: string | null;
  is_member: boolean;
  members: PrivateProjectOverviewMember[];
}

export interface ListPrivateProjectsResponse {
  projects: PrivateProjectOverview[];
  total: number;
}

// ProjectResource is a typed pointer from a project to an external resource.
// The resource_ref shape depends on resource_type. New types add a case in
// validateAndNormalizeResourceRef on the server and a renderer in the UI.
//
// Known types (UI must default-case unknown server-side additions):
//   - github_repo: cloud-side git checkout, ref = { url, ref?, default_branch_hint? }
//   - local_directory: agent execution on a specific daemon,
//     ref = { local_path, daemon_id, label?, execution_mode? }
export type ProjectResourceType = "github_repo" | "local_directory";

export interface GithubRepoResourceRef {
  url: string;
  ref?: string;
  default_branch_hint?: string;
}

/**
 * How tasks sharing one local directory are executed.
 *
 * - `in_place`: the agent works directly in the user's directory and tasks run
 *   one at a time — a second task waits in `waiting_local_directory`. Edits
 *   land in the user's working copy.
 * - `worktree`: each task gets its own git worktree of that repo inside the
 *   runtime's workspace, so tasks run concurrently and deliver their work as an
 *   `agent/<agent>/<task>` branch instead of touching the working copy.
 *
 * Absent means `in_place`: resources created before the mode existed keep their
 * original behavior, so this is optional rather than defaulted on the server.
 */
export type LocalDirectoryExecutionMode = "in_place" | "worktree";

export interface LocalDirectoryResourceRef {
  local_path: string;
  daemon_id: string;
  label?: string;
  execution_mode?: LocalDirectoryExecutionMode;
}

export type ProjectResourceRef =
  | GithubRepoResourceRef
  | LocalDirectoryResourceRef
  | Record<string, unknown>;

export interface ProjectResource {
  id: string;
  project_id: string;
  workspace_id: string;
  resource_type: ProjectResourceType;
  resource_ref: ProjectResourceRef;
  label: string | null;
  position: number;
  created_at: string;
  created_by: string | null;
}

export interface CreateProjectResourceRequest {
  resource_type: ProjectResourceType;
  resource_ref: ProjectResourceRef;
  label?: string;
  position?: number;
}

// resource_type is immutable server-side; partial-update payload mirrors that.
// Sending only the field(s) you want to change is fine — the server merges
// the request body with the existing row, including resource_ref shortcuts.
export interface UpdateProjectResourceRequest {
  resource_ref?: ProjectResourceRef;
  label?: string | null;
  position?: number;
}

export interface ListProjectResourcesResponse {
  resources: ProjectResource[];
  total: number;
}
