import type { Issue, IssueMetadata, IssueReaction } from "./issue";
import type { IssueProperty, IssuePropertyValues } from "./property";
import type { Agent } from "./agent";
import type { InboxItem } from "./inbox";
import type { Comment, Reaction } from "./comment";
import type { TimelineEntry } from "./activity";
import type { Workspace, MemberWithUser, Invitation } from "./workspace";
import type { Project } from "./project";
import type { Label } from "./label";
import type { AppRequestChangedPayload } from "./connected-apps";

// WebSocket event types (matching Go server protocol/events.go)
export type WSEventType =
  | "issue:created"
  | "issue:updated"
  | "issue_attachments:changed"
  | "issue:deleted"
  | "comment:created"
  | "comment:updated"
  | "comment:deleted"
  | "comment:resolved"
  | "comment:unresolved"
  | "agent:status"
  | "agent:created"
  | "agent:archived"
  | "agent:restored"
  | "task:queued"
  | "task:coalesced"
  | "task:dispatch"
  | "task:running"
  | "task:waiting_local_directory"
  | "task:progress"
  | "task:usage"
  | "task:completed"
  | "task:owner_completed"
  | "task:failed"
  | "task:message"
  | "task:cancelled"
  | "inbox:new"
  | "inbox:read"
  | "inbox:unread"
  | "inbox:archived"
  | "inbox:unarchived"
  | "inbox:deleted"
  | "inbox:snoozed"
  | "inbox:unsnoozed"
  | "inbox:batch-read"
  | "inbox:batch-archived"
  | "workspace:updated"
  | "workspace:deleted"
  | "member:added"
  | "member:updated"
  | "member:removed"
  | "daemon:heartbeat"
  | "daemon:register"
  | "runtime:rate_limits_updated"
  | "skill:created"
  | "skill:updated"
  | "skill:deleted"
  | "subscriber:added"
  | "subscriber:removed"
  | "activity:created"
  | "reaction:added"
  | "reaction:removed"
  | "issue_reaction:added"
  | "issue_reaction:removed"
  // A reported environment's state changed, or a section command was answered
  // (MYS-2980). Carries only the issue id — the server does not send the row,
  // and the row it changed may be one this client has never seen — so the
  // handler invalidates the issue's environments cache rather than patching it.
  | "environment:changed"
  | "chat:message"
  | "chat:done"
  | "chat:reply_notification"
  | "chat:project_activity"
  | "chat:quick_actions"
  | "chat:cancel_finalized"
  | "chat:wakeup_changed"
  | "chat:session_created"
  | "chat:session_read"
  | "chat:session_deleted"
  | "chat:session_updated"
  | "project:created"
  | "project:updated"
  | "project:deleted"
  | "project:members_changed"
  | "project:access_revoked"
  | "project_resource:created"
  | "project_resource:updated"
  | "project_resource:deleted"
  | "squad:created"
  | "squad:updated"
  | "squad:deleted"
  | "label:created"
  | "label:updated"
  | "label:deleted"
  | "issue_labels:changed"
  | "issue_status:changed"
  | "issue_workflow:changed"
  | "issue_view:changed"
  | "issue_view_preference:changed"
  | "issue_unread:changed"
  | "app_request:changed"
  | "app_call:created"
  | "issue_metadata:changed"
  | "issue_properties:changed"
  | "property:created"
  | "property:updated"
  | "pin:created"
  | "pin:deleted"
  | "pin:reordered"
  | "invitation:created"
  | "invitation:accepted"
  | "invitation:declined"
  | "invitation:revoked"
  | "github_installation:created"
  | "github_installation:deleted"
  | "vcs_connection:created"
  | "vcs_connection:deleted"
  | "lark_installation:created"
  | "lark_installation:revoked"
  | "slack_installation:created"
  | "slack_installation:revoked"
  | "dingtalk_installation:created"
  | "dingtalk_installation:revoked"
  | "dingtalk_installation:binding_updated"
  | "wecom_installation:created"
  | "wecom_installation:revoked"
  | "weixin_installation:created"
  | "weixin_installation:revoked"
  | "telegram_installation:created"
  | "telegram_installation:revoked"
  | "pull_request:linked"
  | "pull_request:updated"
  | "pull_request:unlinked"
  | "doc:created"
  | "doc:updated"
  | "doc:deleted"
  | "doc_folder:created"
  | "doc_folder:updated"
  | "doc_folder:deleted"
  | "doc_comment:changed"
  | "wakeup:changed";

export interface WSMessage<T = unknown> {
  type: WSEventType;
  payload: T;
  actor_id?: string;
  actor_type?: string;
}

export interface IssueCreatedPayload {
  issue: Issue;
}

export interface IssueUpdatedPayload {
  issue: Issue;
  // The server stamps issue:updated with which fields actually changed
  // (server/internal/handler/issue.go publish). assignee_changed lets the
  // realtime layer keep filtered myList caches in place on a non-membership
  // change instead of refetching; status_changed lets it reconcile board column
  // counts when a status change lands on an off-screen (unloaded) issue;
  // project_changed lets it drop a moved issue from the old project's filtered
  // list (the client-side cache diff is unreliable after an optimistic local
  // move — MUL-3669 / #4548). Other change flags are present on the wire too and
  // can be surfaced here when needed.
  assignee_changed?: boolean;
  status_changed?: boolean;
  project_changed?: boolean;
  parent_changed?: boolean;
  prev_parent_issue_id?: string | null;
  blockers_changed?: boolean;
  title_changed?: boolean;
  // Both ends of a duplicate-mark change (MUL-7349). The mark is not on Issue,
  // so these tell the realtime layer whose duplicate relations to refresh: the
  // issue itself, the original it now points at, and the original it pointed at
  // before (which lost a duplicate). Null when that end is empty.
  duplicate_of_issue_id?: string | null;
  prev_duplicate_of_issue_id?: string | null;
}

export interface IssueDeletedPayload {
  issue_id: string;
}

export interface IssueLabelsChangedPayload {
  issue_id: string;
  labels: Label[];
}

/** Personal: the recipient's unread mark on an issue changed. Workspace-tagged
 *  because personal events reach every connection the user has. */
export interface IssueUnreadChangedPayload {
  workspace_id: string;
  recipient_id: string;
  issue_id: string;
  unread: boolean;
}

export interface IssueAttachmentsChangedPayload {
  issue_id: string;
}

export interface IssueMetadataChangedPayload {
  issue_id: string;
  metadata: IssueMetadata;
}

export interface IssuePropertiesChangedPayload {
  issue_id: string;
  properties: IssuePropertyValues;
}

export interface PropertyChangedPayload {
  property: IssueProperty;
}

export interface AgentStatusPayload {
  agent: Agent;
}

export interface AgentCreatedPayload {
  agent: Agent;
}

export interface AgentArchivedPayload {
  agent: Agent;
}

export interface AgentRestoredPayload {
  agent: Agent;
}

export interface InboxNewPayload {
  item: InboxItem;
}

export interface InboxReadPayload {
  item_id: string;
  recipient_id: string;
}

/** Emitted when a recipient flips a notification back to unread. */
export interface InboxUnreadPayload {
  item_id: string;
  recipient_id: string;
}

export interface InboxArchivedPayload {
  item_id: string;
  recipient_id: string;
}

export interface InboxUnarchivedPayload {
  item_id: string;
  issue_id: string | null;
  recipient_id: string;
}

export interface InboxBatchReadPayload {
  recipient_id: string;
  count: number;
}

export interface InboxBatchArchivedPayload {
  recipient_id: string;
  count: number;
}

export interface CommentCreatedPayload {
  comment: Comment;
}

export interface CommentUpdatedPayload {
  comment: Comment;
}

export interface CommentDeletedPayload {
  comment_id: string;
  issue_id: string;
}

export interface CommentResolvedPayload {
  comment: Comment;
}

export interface CommentUnresolvedPayload {
  comment: Comment;
}

export interface WorkspaceUpdatedPayload {
  workspace: Workspace;
}

export interface WorkspaceDeletedPayload {
  workspace_id: string;
}

export interface MemberUpdatedPayload {
  member: MemberWithUser;
}

export interface MemberAddedPayload {
  member: MemberWithUser;
  workspace_id: string;
  workspace_name?: string;
}

export interface MemberRemovedPayload {
  member_id: string;
  user_id: string;
  workspace_id: string;
}

export interface SubscriberAddedPayload {
  issue_id: string;
  user_type: string;
  user_id: string;
  reason: string;
}

export interface SubscriberRemovedPayload {
  issue_id: string;
  user_type: string;
  user_id: string;
}

export interface ActivityCreatedPayload {
  issue_id: string;
  entry: TimelineEntry;
}

export interface TaskMessagePayload {
  /** Opaque tool-call identity, scoped to one backend execution. */
  call_id?: string;
  task_id: string;
  issue_id: string;
  chat_session_id?: string;
  seq: number;
  type: "text" | "thinking" | "tool_use" | "tool_result" | "error";
  tool?: string;
  content?: string;
  input?: Record<string, unknown>;
  output?: string;
  /** Tri-state: true when the daemon truncated tool output before upload. */
  output_truncated?: boolean;
  created_at?: string;
  /** True when the server stripped restricted tool input/output details. */
  details_hidden?: boolean;
}

export interface TaskQueuedPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
}

// task:coalesced fires when a comment folds into a run that has not started.
// The status is unchanged, but the run's trigger and covered comments changed,
// which moves its block under the newest comment it answers.
//
// Without it an open issue page keeps the run under the earlier comment and the
// new reply gets no visible queue row at all: nothing about the run's status
// changed, so no other event fires.
export interface TaskCoalescedPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
}

export interface TaskDispatchPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  runtime_id: string;
  chat_session_id?: string;
}

export interface TaskRunningPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
}

// task:waiting_local_directory fires when the daemon dequeues a task but
// can't immediately acquire the on-disk path lock — another task on this
// daemon is already executing in the same local_directory. The optional
// `wait_reason` mirrors the server-side hint (path / holder task id), but
// is not yet surfaced end-to-end; the UI today only reads the status.
export interface TaskWaitingLocalDirectoryPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
  wait_reason?: string;
}

export interface TaskCompletedPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
}

export interface TaskUsageUpdatedPayload {
  task_id: string;
  issue_id?: string;
  chat_session_id?: string;
  doc_id?: string;
}

export interface TaskOwnerCompletedPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
}

export interface TaskFailedPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
  failure_reason?: string;
  retry_pending?: boolean;
}

export interface TaskCancelledPayload {
  task_id: string;
  agent_id: string;
  issue_id: string;
  chat_session_id?: string;
  status: string;
}

export interface ReactionAddedPayload {
  reaction: Reaction;
  issue_id: string;
}

export interface ReactionRemovedPayload {
  comment_id: string;
  issue_id: string;
  emoji: string;
  actor_type: string;
  actor_id: string;
}

export interface IssueReactionAddedPayload {
  reaction: IssueReaction;
  issue_id: string;
}

export interface IssueReactionRemovedPayload {
  issue_id: string;
  emoji: string;
  actor_type: string;
  actor_id: string;
}

/** An issue's environments changed, or a command against one was answered
 *  (MYS-2980). Deliberately carries only the issue id: a command can create or
 *  end a row this client has no id for, so there is nothing to patch — the
 *  payload exists to say "refetch this issue's environments", matching the
 *  server's own minimal broadcast and web's `use-realtime-sync.ts:1085`. */
export interface EnvironmentChangedPayload {
  issue_id: string;
}

export interface ChatMessageEventPayload {
  chat_session_id: string;
  message_id: string;
  role: "user" | "assistant";
  content: string;
  task_id?: string;
  created_at: string;
}

export interface ChatReplyNotificationPayload {
  workspace_id: string;
  chat_session_id: string;
  message_id: string;
  title: string;
  body: string;
}

export type ChatProjectActivityPayload = Pick<
  ChatReplyNotificationPayload,
  "workspace_id" | "chat_session_id" | "message_id"
>;

export interface ChatDonePayload {
  chat_session_id: string;
  task_id: string;
  /** Optional OS-alert context for completed direct-chat replies. */
  notification?: { workspace_id: string; title: string };
  /**
   * Server populates these from the freshly-persisted assistant ChatMessage
   * row so the WS handler can write it into the messages cache inline. Older
   * servers (pre-#2123) only sent chat_session_id + task_id; treat every field
   * below as optional and fall back to a refetch when absent.
   */
  message_id?: string;
  content?: string;
  elapsed_ms?: number;
  created_at?: string;
  /**
   * "message" (default) or "no_response" — a completed direct-chat turn with
   * no text reply (MUL-4351). Optional/additive: older servers omit it, so the
   * consumer defaults to "message". Because direct-chat completion now always
   * persists exactly one assistant row, message_id/content/created_at are
   * populated alongside this even for a no_response turn.
   */
  message_kind?: import("./chat").ChatMessageKind;
  /** Server-validated follow-ups attached to the persisted assistant reply. */
  quick_actions?: import("./chat").ChatQuickAction[];
  /**
   * The daemon will follow up with a chat:quick_actions supplement for this
   * turn — render a placeholder. Never true alongside populated
   * quick_actions; absent on older servers/daemons.
   */
  quick_actions_pending?: boolean;
}

/**
 * chat:quick_actions — supplements a finished turn with the follow-up
 * suggestions from the daemon's background pass. An empty list is terminal:
 * "no suggestions this turn", resolve any placeholder.
 */
export interface ChatQuickActionsPayload {
  chat_session_id: string;
  task_id: string;
  message_id: string;
  quick_actions?: import("./chat").ChatQuickAction[];
  /**
   * The regeneration behind an explicit refresh failed: the actions carried
   * here are the turn's UNCHANGED prior pills, sent only to resolve the pending
   * spinner. Clients surface a "couldn't refresh" notice rather than treating
   * them as freshly generated. Absent/false on the normal success path and on
   * older servers.
   */
  failed?: boolean;
}

/**
 * Deferred outcome of a cancelled chat task (#5219). The cancel HTTP response
 * cannot carry it — the empty/non-empty judgment settles only after the
 * daemon's transcript flush — so the server broadcasts it here instead:
 * outcome "stopped" describes a freshly-persisted "Stopped." assistant row
 * (ChatDonePayload-shaped fields), outcome "restored" is a content-free
 * invalidation hint — the deleted prompt itself is durable server-side and
 * the initiator's client fetches it from the creator-authorized
 * draft-restores endpoint. All fields beyond the discriminator are optional —
 * treat defensively and fall back to a refetch.
 */
/**
 * A chat wakeup was created, changed, ended, or started a turn (`task_id`).
 * Delivered only to the conversation's owner.
 */
export interface ChatWakeupChangedPayload {
  chat_session_id: string;
  wakeup_id: string;
  status: string;
  task_id?: string;
}

export interface ChatCancelFinalizedPayload {
  outcome: "stopped" | "restored";
  chat_session_id: string;
  task_id: string;
  /**
   * The user who triggered the cancelled task. Only this user's client needs
   * to refetch draft restores; treat a missing value as "not me" (fail
   * closed — the durable restore is still picked up on the next session
   * open).
   */
  initiator_user_id?: string;
  message_id?: string;
  /** "Stopped." assistant row fields — set only for outcome "stopped". */
  content?: string;
  message_kind?: import("./chat").ChatMessageKind;
  created_at?: string;
  elapsed_ms?: number;
}

export interface ChatSessionCreatedPayload {
  workspace_id: string;
  chat_session_id: string;
  agent_id?: string;
  creator_id?: string;
  title?: string;
}

export interface ChatSessionReadPayload {
  chat_session_id: string;
}

export interface ChatSessionDeletedPayload {
  chat_session_id: string;
}

export interface ProjectCreatedPayload {
  project: Project;
}

export interface ProjectUpdatedPayload {
  /** Full project on shared updates; omitted on member-private chat/check-in updates. */
  project?: Project;
  /** Set on id-only personal updates when `project` is omitted. */
  project_id?: string;
}

export interface ProjectDeletedPayload {
  project_id: string;
}

export interface ProjectAccessRevokedPayload {
  project_id: string;
}

export interface ProjectResourceEventPayload {
  project_id?: string;
  resource_id?: string;
  resource?: { id?: string; project_id?: string };
}

export interface InvitationCreatedPayload {
  invitation: Invitation;
  workspace_name?: string;
}

export interface InvitationAcceptedPayload {
  invitation_id: string;
  member: MemberWithUser;
}

export interface InvitationDeclinedPayload {
  invitation_id: string;
  invitee_email: string;
}

export interface InvitationRevokedPayload {
  invitation_id: string;
  invitee_email: string;
}

/**
 * Maps every WSEventType to its payload interface. Events whose payload
 * shape isn't formally typed (server emits an object the client doesn't
 * meaningfully consume yet) fall back to `unknown` — callers must narrow
 * before access.
 *
 * Use via `WSEventPayload<E>` rather than indexing the map directly:
 *   const handler = (payload: WSEventPayload<"issue:created">) => { ... };
 *
 * Adding a new event: extend WSEventType first (above), then append a key
 * here. TS will compile-error every WSClient.on("new:event", …) site that
 * forgets the payload shape — that's the whole point.
 */
export interface WSEventPayloadMap {
  "issue:created": IssueCreatedPayload;
  "issue:updated": IssueUpdatedPayload;
  "issue:deleted": IssueDeletedPayload;
  "issue_attachments:changed": IssueAttachmentsChangedPayload;
  "issue_labels:changed": IssueLabelsChangedPayload;
  "issue_unread:changed": IssueUnreadChangedPayload;
  "issue_metadata:changed": IssueMetadataChangedPayload;
  "issue_properties:changed": IssuePropertiesChangedPayload;
  "property:created": PropertyChangedPayload;
  "property:updated": PropertyChangedPayload;
  "issue_reaction:added": IssueReactionAddedPayload;
  "issue_reaction:removed": IssueReactionRemovedPayload;
  "environment:changed": EnvironmentChangedPayload;
  "comment:created": CommentCreatedPayload;
  "comment:updated": CommentUpdatedPayload;
  "comment:deleted": CommentDeletedPayload;
  "comment:resolved": CommentResolvedPayload;
  "comment:unresolved": CommentUnresolvedPayload;
  "reaction:added": ReactionAddedPayload;
  "reaction:removed": ReactionRemovedPayload;
  "agent:status": AgentStatusPayload;
  "agent:created": AgentCreatedPayload;
  "agent:archived": AgentArchivedPayload;
  "agent:restored": AgentRestoredPayload;
  "task:queued": TaskQueuedPayload;
  "task:coalesced": TaskCoalescedPayload;
  "task:dispatch": TaskDispatchPayload;
  "task:running": TaskRunningPayload;
  "task:waiting_local_directory": TaskWaitingLocalDirectoryPayload;
  "task:completed": TaskCompletedPayload;
  "task:owner_completed": TaskOwnerCompletedPayload;
  "task:failed": TaskFailedPayload;
  "task:message": TaskMessagePayload;
  "task:cancelled": TaskCancelledPayload;
  "task:progress": unknown;
  "task:usage": TaskUsageUpdatedPayload;
  "inbox:new": InboxNewPayload;
  "inbox:read": InboxReadPayload;
  "inbox:unread": InboxUnreadPayload;
  "inbox:archived": InboxArchivedPayload;
  "inbox:unarchived": InboxUnarchivedPayload;
  "inbox:snoozed": { item_id?: string; issue_id?: string | null; recipient_id?: string; snoozed_until?: string };
  "inbox:unsnoozed": { item_id?: string; issue_id?: string | null; recipient_id?: string };
  "inbox:batch-read": InboxBatchReadPayload;
  "inbox:batch-archived": InboxBatchArchivedPayload;
  "workspace:updated": WorkspaceUpdatedPayload;
  "workspace:deleted": WorkspaceDeletedPayload;
  "member:added": MemberAddedPayload;
  "member:updated": MemberUpdatedPayload;
  "member:removed": MemberRemovedPayload;
  "subscriber:added": SubscriberAddedPayload;
  "subscriber:removed": SubscriberRemovedPayload;
  "activity:created": ActivityCreatedPayload;
  "chat:message": ChatMessageEventPayload;
  "chat:done": ChatDonePayload;
  "chat:reply_notification": ChatReplyNotificationPayload;
  "chat:project_activity": ChatProjectActivityPayload;
  "chat:quick_actions": ChatQuickActionsPayload;
  "chat:cancel_finalized": ChatCancelFinalizedPayload;
  "chat:wakeup_changed": ChatWakeupChangedPayload;
  "chat:session_created": ChatSessionCreatedPayload;
  "chat:session_read": ChatSessionReadPayload;
  "chat:session_deleted": ChatSessionDeletedPayload;
  "chat:session_updated": unknown;
  "project:created": ProjectCreatedPayload;
  "project:updated": ProjectUpdatedPayload;
  "project:deleted": ProjectDeletedPayload;
  "project:members_changed": { project_id?: string };
  "project:access_revoked": ProjectAccessRevokedPayload;
  "project_resource:created": ProjectResourceEventPayload;
  "project_resource:updated": ProjectResourceEventPayload;
  "project_resource:deleted": ProjectResourceEventPayload;
  "invitation:created": InvitationCreatedPayload;
  "invitation:accepted": InvitationAcceptedPayload;
  "invitation:declined": InvitationDeclinedPayload;
  "invitation:revoked": InvitationRevokedPayload;
  // No formal payload interfaces yet — server emits domain objects clients
  // currently consume as opaque triggers (refetch on receipt).
  "daemon:heartbeat": unknown;
  "daemon:register": unknown;
  "runtime:rate_limits_updated": { runtime_id?: string };
  "skill:created": unknown;
  "skill:updated": unknown;
  "skill:deleted": unknown;
  "squad:created": unknown;
  "squad:updated": unknown;
  "squad:deleted": unknown;
  "label:created": unknown;
  "label:updated": unknown;
  "label:deleted": unknown;
  "issue_status:changed": unknown;
  "issue_workflow:changed": unknown;
  "issue_view:changed": unknown;
  "issue_view_preference:changed": unknown;
  "inbox:deleted": { item_id?: string; issue_id?: string };
  "pin:created": unknown;
  "pin:deleted": unknown;
  "pin:reordered": unknown;
  "github_installation:created": unknown;
  "github_installation:deleted": unknown;
  "vcs_connection:created": unknown;
  "vcs_connection:deleted": unknown;
  "lark_installation:created": unknown;
  "lark_installation:revoked": unknown;
  "slack_installation:created": unknown;
  "slack_installation:revoked": unknown;
  "dingtalk_installation:created": unknown;
  "dingtalk_installation:revoked": unknown;
  "dingtalk_installation:binding_updated": unknown;
  "wecom_installation:created": unknown;
  "wecom_installation:revoked": unknown;
  "weixin_installation:created": unknown;
  "weixin_installation:revoked": unknown;
  "telegram_installation:created": unknown;
  "telegram_installation:revoked": unknown;
  "pull_request:linked": unknown;
  "pull_request:updated": unknown;
  "pull_request:unlinked": unknown;
  "doc:created": unknown;
  "doc:updated": { doc?: unknown; version?: unknown };
  "doc:deleted": { doc_id?: string };
  "doc_folder:created": unknown;
  "doc_folder:updated": { visibility_changed?: boolean };
  "doc_folder:deleted": unknown;
  "doc_comment:changed": { doc_id?: string };
  "wakeup:changed": { issue_id?: string };
  "app_request:changed": AppRequestChangedPayload;
  "app_call:created": { issue_id?: string | null; toolkit_slug?: string };
}

/**
 * Payload type for a given event. Lookup against WSEventPayloadMap with
 * `unknown` as the safety net — if a future WSEventType is added without
 * a map entry, callers see `unknown` (forced narrow) rather than `any`
 * (silent unsafe access).
 */
export type WSEventPayload<E extends WSEventType> =
  E extends keyof WSEventPayloadMap ? WSEventPayloadMap[E] : unknown;
