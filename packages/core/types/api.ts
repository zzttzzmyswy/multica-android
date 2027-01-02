import type { Issue, IssueMetadata, IssueStatus, IssuePriority, IssueAssigneeType } from "./issue";
import type { MemberRole } from "./workspace";
import type { Project } from "./project";

// Issue API
export interface CreateIssueRequest {
  title: string;
  description?: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  assignee_type?: IssueAssigneeType;
  assignee_id?: string;
  parent_issue_id?: string;
  project_id?: string;
  /** Ordered stage (>= 1) grouping this sub-issue under its parent. */
  stage?: number;
  start_date?: string;
  due_date?: string;
  attachment_ids?: string[];
  /** Issue-scoped label IDs to attach in the same transaction as the create.
   *  Unknown or non-issue ids are rejected by the server with 400. */
  label_ids?: string[];
}

export interface UpdateIssueRequest {
  /** Issue IDs to add as prerequisites of THIS issue. The server stores the
   *  edge on the waiting issue (`server/internal/handler/issue_blocker.go`), so
   *  this field is only ever meaningful on the blocked side — "A blocks B" is
   *  written by PUTting `blocked_by: [A]` to B, not to A. At most 100 per
   *  request; unknown ids are rejected with 400. */
  blocked_by?: string[];
  /** Issue IDs to drop from THIS issue's prerequisites. A `via: "stage"` edge
   *  cannot be removed this way — it belongs to the parent's stage barrier. */
  remove_blocked_by?: string[];
  /** Aggregate optimistic-concurrency token: the `Issue.revision` the editor
   *  read before producing this update. The server refuses the write with
   *  `revision_conflict` when the issue has moved on since, instead of
   *  overwriting the other writer.
   *
   *  Coarser than the per-field baselines below — any issue activity bumps it,
   *  so it rejects edits that a `title_base` / `description_base` check would
   *  have merged. The mobile edit form is a whole-document editor, so it is the
   *  right granularity there: both fields are produced from one reading of the
   *  issue, and a partial merge of two divergent documents is worse than
   *  asking.
   *
   *  Sending it is what makes the write safe; omitting it keeps the old
   *  last-write-wins behaviour, which is why every value-picker write that
   *  patches ONE independent column still omits it. */
  expected_revision?: number;
  title?: string;
  /** Authoritative title the editor had adopted before producing this update. */
  title_base?: string;
  description?: string;
  /** Authoritative description the editor had adopted before producing this
   * update. The server uses it to merge channel media that landed meanwhile. */
  description_base?: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  assignee_type?: IssueAssigneeType | null;
  assignee_id?: string | null;
  position?: number;
  start_date?: string | null;
  due_date?: string | null;
  parent_issue_id?: string | null;
  project_id?: string | null;
  /** Ordered stage (>= 1); null clears it (unstaged). */
  stage?: number | null;
  /** Attachment IDs to bind to this issue alongside the description update.
   *  Used by the description editor to register newly uploaded files so they
   *  surface in `issueAttachments` and keep their preview Eye on refresh. */
  attachment_ids?: string[];
  /** Skip starting the agent run this write would trigger ("暂时不启动",
   *  MUL-3375). The assignee/status change still applies. Control field —
   *  strip from optimistic cache patches; never written onto the Issue. */
  suppress_run?: boolean;
  /** Free-text handoff instruction injected into the started run's opening
   *  context (MUL-3375). Only consumed when a run actually starts. Control
   *  field — strip from optimistic cache patches. */
  handoff_note?: string;
  /** Marks this issue as a duplicate of another issue (MUL-7349). The server
   *  turns the request into a status write to `cancelled`, so the caller does
   *  not have to send `status` — and may not send any other status.
   *
   *  WRITE-ONLY and not on `Issue`: the read side is `Issue.duplicate_of`
   *  (the resolved original), so echoing this id into a cache would leave
   *  every optimistic row carrying a phantom field the server's response then
   *  "removes". Strip it from optimistic patches, exactly like
   *  `suppress_run` / `handoff_note`.
   *
   *  There is deliberately no way to send `null`: the server rejects it and
   *  says to change the status instead, because leaving `cancelled` is what
   *  clears a mark (server/internal/handler/issue_duplicate.go). */
  duplicate_of_issue_id?: string;
  /** When a status change hands the issue off to a workflow step's handler,
   *  also stop the active runs of the agent it was taken from (MUL-7420).
   *  Carried from the handoff confirmation's pre-checked "stop it" box.
   *  Control field — strip from optimistic cache patches. Only meaningful
   *  alongside a status change that actually hands off; the server ignores it
   *  otherwise. */
  stop_previous_assignee_runs?: boolean;
  /** With a project move: enter the destination workflow's column the issue
   *  lands on, handing it off like a status change (MUL-7420). Without it a
   *  project move is administrative and starts nothing. Control field — strip
   *  from optimistic cache patches. */
  enter_workflow_step?: boolean;
}

/**
 * Server-owned drag intent. The client may use a provisional position for its
 * optimistic animation, but the canonical position is derived from these
 * workspace-scoped neighbors by `POST /api/issues/:id/move`.
 */
export interface MoveIssueRequest
  extends Pick<
    UpdateIssueRequest,
    | "status"
    | "assignee_type"
    | "assignee_id"
    | "parent_issue_id"
    | "project_id"
    | "stop_previous_assignee_runs"
  > {
  before_id: string | null;
  after_id: string | null;
}

/** Inputs to `POST /api/issues/preview-trigger`. A nil prospective field means
 *  "leave unchanged"; `isCreate` previews a not-yet-persisted issue. */
export interface IssueTriggerPreviewParams {
  issueIds?: string[];
  isCreate?: boolean;
  assigneeType?: IssueAssigneeType | null;
  assigneeId?: string | null;
  status?: IssueStatus;
}

/** One issue that WILL start a run under the prospective write. `agent_id` is
 *  the runnable agent (squad leader for squads). `handoff_supported` is the
 *  soft-gate signal: false when the target runtime is too old to render a
 *  handoff note (gray the note box; the assignment still works). */
export interface IssueTriggerPreviewItem {
  issue_id: string;
  agent_id: string;
  source: string;
  handoff_supported: boolean;
}

export interface IssueTriggerPreview {
  triggers: IssueTriggerPreviewItem[];
  total_count: number;
}

export interface ListIssuesParams {
  limit?: number;
  offset?: number;
  workspace_id?: string;
  /** Flat-table quick search. Matches issue title words or an exact issue number. */
  q?: string;
  status?: IssueStatus;
  /** Multi-value table facet. OR within the field. */
  statuses?: IssueStatus[];
  priority?: IssuePriority;
  /** Multi-value table facet. OR within the field. */
  priorities?: IssuePriority[];
  assignee_id?: string;
  assignee_ids?: string[];
  /**
   * Narrow to issues assigned to the given actor kinds (member / agent /
   * squad). Same semantics as `ListGroupedIssuesParams.assignee_types` —
   * powers the workspace Members/Agents tabs server-side.
   */
  assignee_types?: IssueAssigneeType[];
  creator_id?: string;
  project_id?: string;
  /** Actor-aware table facets. OR within each field. */
  assignee_filters?: IssueActorRef[];
  include_no_assignee?: boolean;
  creator_filters?: IssueActorRef[];
  project_ids?: string[];
  include_no_project?: boolean;
  label_ids?: string[];
  /** Restrict the window to root issues instead of filtering loaded pages. */
  top_level_only?: boolean;
  /**
   * Hard restriction of the window to the given issue ids (the table's
   * agents-working facet sends the live running-issue set). An EMPTY array is
   * meaningful and yields an EMPTY window — omit the field entirely for "no
   * restriction".
   */
  ids?: string[];
  /**
   * Widen the assignee filter to issues where the user is the *indirect*
   * assignee — assignee is one of the user's owned agents, or a squad that
   * involves the user (human member / leader-via-owned-agent / agent member
   * owned by the user). Direct member assignment is intentionally excluded:
   * `involves_user_id` and `assignee_id=<user>` (tab "Assigned to me") produce
   * disjoint result sets by construction.
   */
  involves_user_id?: string;
  /** JSONB containment filter on `issue.metadata`. AND across keys. */
  metadata?: IssueMetadata;
  /** Custom-property filter: definition id → accepted values (option ids or
   *  "true"/"false" for checkbox). OR within a definition, AND across. */
  properties?: Record<string, string[]>;
  open_only?: boolean;
  /**
   * Restrict the result to issues with at least one of `start_date` /
   * `due_date` set. Used by the Project Gantt view so it doesn't have to
   * page through every issue on the project just to discard the unscheduled
   * majority on the client.
   */
  scheduled?: boolean;
  date_field?: "created_at" | "updated_at";
  date_start?: string;
  date_end?: string;
  sort_by?:
    | "position"
    | "status"
    | "priority"
    | "title"
    | "created_at"
    | "updated_at"
    | "start_date"
    | "due_date"
    | `property:${string}`;
  sort_direction?: "asc" | "desc";
}

export interface IssueActorRef {
  type: IssueAssigneeType;
  id: string;
}

export interface ListGroupedIssuesParams {
  group_by: "assignee";
  limit?: number;
  offset?: number;
  workspace_id?: string;
  statuses?: IssueStatus[];
  priorities?: IssuePriority[];
  assignee_types?: IssueAssigneeType[];
  assignee_id?: string;
  assignee_ids?: string[];
  creator_id?: string;
  project_id?: string;
  /** See `ListIssuesParams.involves_user_id` — same semantics. */
  involves_user_id?: string;
  /** JSONB containment filter on `issue.metadata`. AND across keys. */
  metadata?: IssueMetadata;
  /** Custom-property filter: definition id → accepted values (option ids or
   *  "true"/"false" for checkbox). OR within a definition, AND across. */
  properties?: Record<string, string[]>;
  assignee_filters?: IssueActorRef[];
  include_no_assignee?: boolean;
  creator_filters?: IssueActorRef[];
  project_ids?: string[];
  include_no_project?: boolean;
  label_ids?: string[];
  group_assignee_type?: IssueAssigneeType | "none";
  group_assignee_id?: string;
  date_field?: "created_at" | "updated_at";
  date_start?: string;
  date_end?: string;
  sort_by?:
    | "position"
    | "status"
    | "priority"
    | "title"
    | "created_at"
    | "updated_at"
    | "start_date"
    | "due_date"
    | `property:${string}`;
  sort_direction?: "asc" | "desc";
}

/** Raw backend response shape for `GET /api/issues`. */
export interface ListIssuesResponse {
  issues: Issue[];
  total: number;
}

export interface IssueAssigneeGroup {
  id: string;
  assignee_type: IssueAssigneeType | null;
  assignee_id: string | null;
  issues: Issue[];
  total: number;
}

/** Raw backend response shape for `GET /api/issues/grouped?group_by=assignee`. */
export interface GroupedIssuesResponse {
  groups: IssueAssigneeGroup[];
}

// Server-authoritative Table query contract. Membership, grouping and counts
// are evaluated against the complete result set; the browser only owns view
// state such as collapsed groups/parents.
export type IssueTableScope =
  | { kind: "workspace"; assignee_types?: IssueAssigneeType[] }
  | { kind: "project"; project_id: string; assignee_types?: IssueAssigneeType[] }
  | { kind: "assignee"; actor: IssueActorRef }
  | { kind: "creator"; actor: IssueActorRef }
  | { kind: "my"; relation: "assigned" | "created" | "involved" | "any" };

export interface IssueTableFilters {
  statuses?: IssueStatus[];
  priorities?: IssuePriority[];
  assignees?: IssueActorRef[];
  include_no_assignee?: boolean;
  creators?: IssueActorRef[];
  project_ids?: string[];
  include_no_project?: boolean;
  label_ids?: string[];
  properties?: Record<string, string[]>;
  date?: {
    field: "created_at" | "updated_at";
    start: string;
    end: string;
  };
  working_only?: boolean;
  /** Match the running-task issue projection returned by
   *  `/api/working-agents`. An explicit empty list matches nothing. */
  working_issue_ids?: string[];
  include_sub_issues?: boolean;
}

export type IssueTableSortField =
  | "position"
  | "status"
  | "priority"
  | "title"
  | "created_at"
  | "updated_at"
  | "start_date"
  | "due_date"
  | `property:${string}`;

export interface IssueTableQuerySpec {
  scope: IssueTableScope;
  filters: IssueTableFilters;
  search?: string;
  sort: {
    field: IssueTableSortField;
    direction: "asc" | "desc";
  };
}

export type IssueTableGroupSpec =
  | { kind: "none" }
  | { kind: "status" }
  | { kind: "assignee" }
  | { kind: "project" }
  | { kind: "parent" }
  | {
      kind: "compound";
      primary: "assignee" | "project" | "parent";
      secondary: "status";
      /** Optional visible secondary buckets. When present, the server pages
       * only primary groups that contain at least one matching card and
       * returns `total` for that complete visible result set. */
      secondary_values?: IssueStatus[];
    }
  | { kind: "property"; property_id: string; include_empty?: boolean };

/** Response-side actor reference. Kept open for forward compatibility: an
 * installed desktop client may receive a new actor kind from a newer server. */
export interface IssueTableActorRef {
  type: string;
  id: string;
}

export interface IssueTableParentRef {
  id: string;
  number: number;
  identifier: string;
  title: string;
  status: string;
}

export type IssueTableGroupValue =
  | { kind: "status"; status: string }
  | { kind: "assignee"; actor: IssueTableActorRef | null }
  | { kind: "project"; project_id: string | null }
  | {
      kind: "parent";
      parent_id: string | null;
      parent: IssueTableParentRef | null;
      value_state: "value" | "unavailable" | "unset";
    }
  | {
      kind: "property";
      property_id: string;
      value?: string | boolean | null;
      value_state: "value" | "unavailable" | "unset";
    };

export interface IssueTableGroupDescriptor {
  key: string;
  value: IssueTableGroupValue;
  count: number;
  /** Present for compound groups. These opaque keys can be passed straight
   * back to `/table/rows`; clients must not reconstruct them. */
  secondary_groups?: IssueTableGroupDescriptor[];
}

export interface IssueTablePageRequest {
  limit?: number;
  cursor?: string | null;
}

export interface IssueTableGroupsRequest {
  query: IssueTableQuerySpec;
  group: Exclude<IssueTableGroupSpec, { kind: "none" }>;
  page?: IssueTablePageRequest;
}

export interface IssueTableGroupsResponse {
  query_fingerprint: string;
  total: number;
  groups: IssueTableGroupDescriptor[];
  next_cursor: string | null;
}

export interface IssueTableRowsRequest {
  query: IssueTableQuerySpec;
  group: IssueTableGroupSpec;
  group_key: string | null;
  hierarchy: { enabled: boolean };
  parent_id: string | null;
  page?: IssueTablePageRequest;
}

export interface IssueTableRow {
  issue: Issue;
  direct_child_count: number;
}

export interface IssueTableRowsResponse {
  query_fingerprint: string;
  group_key: string | null;
  parent_id: string | null;
  total: number;
  rows: IssueTableRow[];
  branch_total: number;
  next_cursor: string | null;
}

export type IssueTableFacetSpec =
  | { kind: "status" }
  | { kind: "priority" }
  | { kind: "assignee" }
  | { kind: "creator" }
  | { kind: "project" }
  | { kind: "label" }
  | { kind: "property"; property_id: string }
  /** Agents running issue work inside this surface. `key` is the agent id,
   *  `count` its running-task count. Evaluated against the surface's own scope
   *  and filters, so the header chip counts the same rows the list shows. */
  | { kind: "working_agents" };

export interface IssueTableFacetsRequest {
  query: IssueTableQuerySpec;
  facets: IssueTableFacetSpec[];
  /** Existing callers default to true. Count-only UIs can skip the extra scan. */
  include_total?: boolean;
}

export interface IssueTableFacetValue {
  key: string;
  count: number;
}

export interface IssueTableFacet {
  kind: IssueTableFacetSpec["kind"];
  property_id?: string;
  values: IssueTableFacetValue[];
}

export interface IssueTableFacetsResponse {
  query_fingerprint: string;
  total: number;
  facets: IssueTableFacet[];
}

/** One agent running issue work inside a single issue surface. Projected from
 *  the `working_agents` facet, so the count is already narrowed by that
 *  surface's scope and every active filter. Name/avatar are resolved from the
 *  workspace agent directory, not carried here. */
export interface WorkingAgentSummary {
  id: string;
  running_task_count: number;
}

/** Per-status bucket in the paginated issue cache. `total` is the server count (all pages), not the length of `issues`. */
export interface IssueStatusBucket {
  issues: Issue[];
  total: number;
}

/**
 * Frontend cache shape for the issue list. Data is bucketed by status so
 * each column can paginate independently. Assembled from per-status
 * `api.listIssues` responses by the query functions in `issues/queries.ts`.
 */
export interface ListIssuesCache {
  byStatus: Partial<Record<IssueStatus, IssueStatusBucket>>;
}

export interface SearchIssueResult extends Issue {
  match_source: "title" | "description" | "comment";
  matched_snippet?: string;
  matched_description_snippet?: string;
  matched_comment_snippet?: string;
}

export interface SearchIssuesResponse {
  issues: SearchIssueResult[];
  total: number;
}

export interface SearchProjectResult extends Project {
  match_source: "title" | "description";
  matched_snippet?: string;
}

export interface SearchProjectsResponse {
  projects: SearchProjectResult[];
  total: number;
}

export interface UpdateMeRequest {
  name?: string;
  avatar_url?: string;
  language?: string;
  /** Free-form self-description (max 2000 chars). Pass "" to clear. */
  profile_description?: string;
  /** IANA tz to pin; "" clears back to browser-tz; undefined leaves untouched. */
  timezone?: string;
  /** Optional Git co-author display name; "" clears to null; undefined leaves untouched. */
  git_name?: string;
  /** Optional Git co-author email; "" clears to null; undefined leaves untouched. */
  git_email?: string;
}

export interface CreateMemberRequest {
  email: string;
  role?: MemberRole;
  /** Required for a guest: the projects it can access. */
  project_ids?: string[];
}

export interface UpdateMemberRequest {
  role: MemberRole;
  /** Required when the member becomes a guest. */
  project_ids?: string[];
}

// Personal Access Tokens
export type PersonalAccessTokenScope = "full" | "mcp:read" | "mcp:write";

export interface PersonalAccessToken {
  id: string;
  name: string;
  token_prefix: string;
  scopes?: PersonalAccessTokenScope[];
  workspace_id?: string | null;
  workspace_slug?: string | null;
  workspace_name?: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface CreatePersonalAccessTokenRequest {
  name: string;
  expires_in_days?: number;
  scopes?: PersonalAccessTokenScope[];
  workspace_id?: string | null;
}

export interface CreatePersonalAccessTokenResponse extends PersonalAccessToken {
  token: string;
}

// Public MCP OAuth 2.1
export interface McpOAuthClientInfo {
  client_id: string;
  client_name: string;
  client_uri: string;
  redirect_uri: string;
  redirect_host: string;
  locked_workspace_slug: string;
  requested_scopes: PersonalAccessTokenScope[];
}

export interface AuthorizeMcpOAuthRequest {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state?: string;
  workspace_id: string;
  access: "rw" | "ro";
  resource?: string;
}

export interface AuthorizeMcpOAuthResponse {
  redirect_to: string;
}

export interface McpOAuthGrant {
  id: string;
  client_id: string;
  client_name: string;
  workspace_id: string;
  workspace_name: string;
  workspace_slug: string;
  scopes: PersonalAccessTokenScope[];
  last_used_at: string | null;
  created_at: string;
}

export type McpCallActionKind = "read" | "write";
export type McpCallStatus = "ok" | "error" | "denied";

export interface McpCallLog {
  id: string;
  workspace_id?: string | null;
  user_id: string;
  user_name?: string;
  auth_type: "pat" | "oauth" | string;
  token_id?: string | null;
  grant_id?: string | null;
  token_name: string;
  token_prefix: string;
  client_name: string;
  tool_name: string;
  action_kind: McpCallActionKind;
  status: McpCallStatus;
  error_message?: string;
  duration_ms: number;
  target_type?: string;
  target_id?: string;
  issue_id?: string | null;
  issue_identifier?: string;
  summary?: string;
  idempotency_key?: string;
  created_at: string;
}

export interface ListMcpCallLogsParams {
  scope?: "me" | "workspace";
  action?: "all" | "read" | "write";
  status?: "all" | "ok" | "failed" | "error" | "denied";
  client?: string;
  comment_id?: string;
  before?: string;
  include_clients?: boolean;
  limit?: number;
}

export interface ListMcpCallLogsResponse {
  logs: McpCallLog[];
  clients: string[];
  has_more: boolean;
  next_cursor?: string;
  can_view_workspace?: boolean;
}

// Batch Agent Env (MUL-7653)
export type BatchAgentEnvStatus = "updated" | "unchanged" | "skipped" | "failed";

export interface BatchAgentEnvResult {
  agent_id: string;
  status: BatchAgentEnvStatus;
  reason?: string;
  added: string[];
  overwritten: string[];
  removed: string[];
}

export interface BatchUpdateAgentEnvRequest {
  agent_ids: string[];
  set?: Record<string, string>;
  unset?: string[];
  dry_run?: boolean;
}

export interface BatchUpdateAgentEnvResponse {
  dry_run: boolean;
  results: BatchAgentEnvResult[];
  /** True when the client could not parse the server's response. */
  unconfirmed?: boolean;
}

// CLI remote login (MUL-11130)
export interface CliLoginCodeResponse {
  code: string;
  expires_in: number;
}

// Pagination
export interface PaginationParams {
  limit?: number;
  offset?: number;
}
