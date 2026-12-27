import type { IssuePriority, IssueStatus } from "./issue";

export type InboxSeverity = "action_required" | "attention" | "info";

export type InboxItemType =
  | "issue_assigned"
  | "issue_subscribed"
  // Personal snooze reminder created from outside the inbox (MUL-11141).
  | "issue_snoozed"
  // A new issue in a project the recipient subscribes to.
  | "issue_created"
  | "unassigned"
  | "assignee_changed"
  | "status_changed"
  | "priority_changed"
  | "start_date_changed"
  | "due_date_changed"
  | "new_comment"
  | "mentioned"
  // A new comment in a doc discussion the recipient wrote in, or one that
  // mentions them. Details carry doc_id, thread_id and the quoted text.
  | "doc_comment"
  | "doc_mentioned"
  | "review_requested"
  | "task_completed"
  | "task_failed"
  | "agent_blocked"
  | "agent_completed"
  | "reaction_added"
  | "quick_create_done"
  | "quick_create_failed"
  // Quick create whose outcome could not be verified. Distinct from
  // quick_create_failed because it must NOT be rendered with failure framing:
  // the issue may actually have been created.
  | "quick_create_unconfirmed"
  // System notifications, which are intentionally issue-less — they are also
  // the only notifications with no `issue_status` and no `issue_priority`,
  // which is why the archive's facet counts come up short of its row count
  // without them. Present on the wire (observed live in the archived inbox)
  // but missing from this union until iteration 238, so `typeLabel` in the
  // mobile app had no key to resolve and rendered the raw id
  // ("inbox.type.autopilot_paused") on screen.
  | "autopilot_paused"
  | "autopilot_quota_exceeded"
  // The workspace used its monthly app tool calls; sent to owners and admins.
  | "app_tool_calls_quota_exceeded"
  // Sub-issues of an issue assigned to the recipient closed (the child_done
  // system rule notifies a member assignee instead of waking an agent).
  | "children_done"
  | "blockers_done"
  // A workspace owner added themselves to a private project the recipient is
  // a member of. Issue-less: details carry project_id, project_title and
  // joined_by (the owner's name).
  | "project_owner_joined"
  // Connected Apps (MUL-8516): an agent waits on the recipient to confirm an
  // app call, or to connect their account.
  | "app_action_requested"
  // Structured agent question card waiting for a member's answer (MUL-7067).
  | "agent_question"
  // Dismissed agent question converted to a personal follow-up reminder (MUL-11760).
  | "question_follow_up"
  | "app_action_reminder"
  | "app_connect_requested"
  | "app_action_result";

/**
 * One workspace's unread inbox count in the cross-workspace summary
 * (`GET /api/inbox/unread-summary`). The sidebar uses this to light a dot on
 * the workspace switcher when a workspace OTHER than the active one has
 * unread items.
 */
export interface InboxWorkspaceUnread {
  workspace_id: string;
  count: number;
}

export interface InboxItem {
  id: string;
  workspace_id: string;
  recipient_type: "member" | "agent";
  recipient_id: string;
  actor_type: "member" | "agent" | "system" | null;
  actor_id: string | null;
  type: InboxItemType;
  severity: InboxSeverity;
  issue_id: string | null;
  /** The linked issue's identifier (e.g. MYS-123). Absent on older servers. */
  issue_identifier?: string | null;
  title: string;
  body: string | null;
  issue_status: IssueStatus | null;
  /**
   * Current priority of the linked issue, projected alongside `issue_status`.
   * Optional, not required: a build shipped against a server that predates
   * this projection must still parse, and `null` covers both "no linked
   * issue" and "server omits the column" without inventing a priority the
   * issue does not have.
   */
  issue_priority?: IssuePriority | null;
  /**
   * Current title of the linked issue. `title` is a snapshot taken when the
   * notification was written and goes stale once the issue is renamed.
   * Optional for older backends.
   */
  issue_title?: string | null;
  read: boolean;
  archived: boolean;
  created_at: string;
  details: Record<string, string> | null;
  /**
   * When the issue comes back from a snooze (MUL-9333).
   *
   * A listed row only carries a time that has PASSED — the server leaves a
   * snoozed issue out of the list until then. The client still has to drop it
   * itself: the cache holds the row it fetched before the snooze, and that
   * copy would otherwise sit in the list until the next refetch.
   *
   * Optional rather than required: a server that predates snooze omits the
   * key, and "absent" has to read as "not snoozed" rather than as a date.
   */
  snoozed_until?: string | null;
  /** When that snooze began. */
  snoozed_at?: string | null;
  /**
   * When the viewer put an agent to work on the issue after this row arrived,
   * which settles what it asked of them. Absent on older servers.
   */
  settled_at?: string | null;
  /**
   * When a handoff the viewer followed live became its request's result: it is
   * news since then, not since `created_at`. Absent on older servers.
   */
  result_at?: string | null;
}

/**
 * One snoozed issue in the viewer's inbox (`GET /api/inbox/snoozed`).
 *
 * `item_id` is the issue's newest notification — the id both snooze endpoints
 * take. It is NOT `issue_id`: the endpoints act on a notification, and the
 * server resolves the issue from it.
 */
export interface SnoozedInboxIssue {
  issue_id: string;
  /** The issue's identifier (MUL-123); older servers omit it. */
  issue_identifier?: string | null;
  /** The issue's title and status; older servers omit them, leaving the row to fetch the issue. */
  issue_title?: string | null;
  issue_status?: IssueStatus | null;
  item_id: string;
  snoozed_until: string;
  snoozed_at: string;
  /** Notifications that arrived on the issue while it was snoozed. */
  updates: number;
  /** True when the snooze is a standalone reminder with no real inbox notifications (MUL-11141). */
  standalone?: boolean;
}

export interface SnoozeInboxIssueResponse {
  issue_id: string;
  item_id: string;
  snoozed_until: string;
  count: number;
  created: boolean;
}

export interface UnsnoozeInboxIssueResponse {
  issue_id: string;
  count: number;
  discarded: number;
}

/**
 * One page of the archived inbox (`GET /api/inbox/archived/page`).
 *
 * `nextCursor` is opaque and server-minted — the client only ever hands it
 * back verbatim. `hasMore` is redundant with `nextCursor !== null` by
 * contract, and the schema enforces that agreement rather than trusting it:
 * a page claiming more with no cursor to fetch it would render a "load more"
 * that can never load, and a page claiming the end while carrying a cursor
 * would silently truncate the archive — the exact failure this endpoint
 * exists to fix.
 */
export interface ArchivedInboxPage {
  items: InboxItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

/**
 * Counts for the archived view's filter menu (`GET /api/inbox/archived/facets`).
 *
 * Each number is the row count a selection would actually reveal: the server
 * computes every dimension against the OTHER active dimensions while ignoring
 * its own, so a count never promises rows another active filter excludes.
 * `unreadCount` is the `unreadOnly` toggle's count, on the same footing.
 */
export interface ArchivedInboxFacets {
  statuses: Record<string, number>;
  priorities: Record<string, number>;
  /** Actor keys — `inboxActorKey` in `packages/core/inbox/filter-store.ts`. */
  actors: Record<string, number>;
  unreadCount: number;
}
