/**
 * Mobile-local zod schemas + fallbacks for endpoints whose responses aren't
 * yet schematised in @multica/core/api/schemas. Lenient by design — see the
 * leniency rationale at the top of the core file (string enums tolerated,
 * loose() so unknown server fields pass through, defaults so a missing
 * array doesn't take the page down).
 *
 * If web/desktop later need these same schemas, promote them to core; until
 * then they live here so mobile satisfies its "Parse, don't cast" rule
 * (root CLAUDE.md "API Response Compatibility") for these endpoints.
 */
import { z } from "zod";
import type {
  Agent,
  AgentActivityBucket,
  AgentEnvResponse,
  AgentInvocationTarget,
  AgentRunCount,
  AgentTask,
  AssigneeFrequencyEntry,
  Attachment,
  AutopilotCollaborator,
  AutopilotRun,
  AutopilotTrigger,
  WebhookDelivery,
  ChatMessage,
  ChatLastMessage,
  ChatPendingTask,
  ChatPinnedAgent,
  ChatQueuedTask,
  ChatQuotedMessage,
  ChatSession,
  ChatWakeup,
  CliLoginCodeResponse,
  Comment,
  CommentTriggerOutcome,
  CommentTriggerPreview,
  CommentTriggerPreviewAgent,
  CreatePersonalAccessTokenResponse,
  CronPreviewResponse,
  DashboardAgentRunTime,
  DashboardFailureByAgent,
  DashboardFailureBySquad,
  DashboardFailureDaily,
  DashboardRunTimeDaily,
  DashboardSquadRunTime,
  DashboardUsageByAgent,
  DashboardUsageBySquad,
  DashboardUsageDaily,
  InboxItem,
  SnoozedInboxIssue,
  SnoozeInboxIssueResponse,
  UnsnoozeInboxIssueResponse,
  Invitation,
  ShareLink,
  ShareLinkInfo,
  JoinShareLinkResult,
  IssueLabelsResponse,
  IssueStatusCategory,
  IssueStatusEntry,
  IssueSubscriber,
  IssueTreeNode,
  IssueTreeResponse,
  IssueTriggerPreview,
  IssueUnread,
  IssuePullRequestsResponse,
  IssuePullRequestSummary,
  IssuePullRequestSummariesResponse,
  TaskContextReceiptResponse,
  IssueWorkflowHandlerType,
  IssueWorkflow,
  IssueWorkflowDryRunResponse,
  WorkflowHandoffPreview,
  Label,
  ListIssueStatusesResponse,
  ListIssueWorkflowsResponse,
  ListLabelsResponse,
  ListProjectMembersResponse,
  ListProjectResourcesResponse,
  ListProjectsResponse,
  MemberRole,
  MemberWithUser,
  PinnedItem,
  PersonalAccessToken,
  PendingChatTasksResponse,
  PrioritizeQueuedChatTaskResponse,
  ReorderQueuedChatTasksResponse,
  Project,
  ProjectActivityEntry,
  ProjectActivityPage,
  ProjectChatActivity,
  ProjectCheckinStatus,
  CompactProjectChatResponse,
  CheckinDailyTime,
  CheckinQuietHours,
  ProjectMember,
  ProjectProgress,
  ProjectProgressAssignee,
  ProjectProgressDetail,
  ProjectProgressForecast,
  ProjectProgressLabel,
  ProjectProgressPoint,
  ProjectResource,
  ProjectSubscription,
  ResourceLabelsResponse,
  RuntimeDevice,
  RuntimeProfile,
  RuntimeRateLimitsResponse,
  RuntimeUpdate,
  RuntimeUpdateStatus,
  RuntimeUsage,
  RuntimeUsageByAgent,
  SearchIssuesResponse,
  SearchProjectsResponse,
  SendChatMessageResponse,
  Skill,
  SkillSummary,
  SkillVersion,
  SkillVersionSource,
  SkillVersionSummary,
  Squad,
  SquadBriefsResponse,
  SquadExportPreview,
  SquadMember,
  SquadMemberPreview,
  TaskAttribution,
  TaskMessagePayload,
  TaskTranscriptPurge,
  TaskUsage,
  ReassignTaskResponse,
  User,
  VCSConnection,
  ListVCSConnectionsResponse,
  ConnectVCSResponse,
  BeginLarkInstallResponse,
  LarkInstallation,
  LarkInstallStatusResponse,
  ListLarkInstallationsResponse,
  SlackInstallation,
  ListSlackInstallationsResponse,
  DingTalkInstallation,
  ListDingTalkInstallationsResponse,
  DingTalkGroup,
  DingTalkGroupBot,
  ListDingTalkGroupsResponse,
  WecomInstallation,
  ListWecomInstallationsResponse,
  BeginWecomInstallResponse,
  WecomInstallStatusResponse,
  WeixinInstallation,
  ListWeixinInstallationsResponse,
  WeixinLogin,
  TelegramInstallation,
  ListTelegramInstallationsResponse,
  Workspace,
  WorkspaceMcpServer,
  WorkspaceRuntimeRateLimitsResponse,
  PluginBinding,
  PluginBindingRequest,
  PluginInstallation,
  PluginInstallationListResponse,
  PluginCatalogContribution,
  PluginCatalogDiagnostic,
  PluginCatalogRelease,
  PluginCatalogResponse,
  PluginReleaseRequest,
  IssueWakeup,
  IssueWaitingSummaryRow,
  SystemWakeup,
  WakeupRun,
  WakeupCondition,
  WorkspaceWakeup,
  WorkspaceWakeupPage,
  WorkspaceSystemWakeup,
  WorkspaceWorkingAgent,
  AccountDeletionBlocker,
  AccountDeletionPreflight,
  AccountDeletionWorkspace,
  TwoFactorChallenge,
  TwoFactorPasskey,
  TwoFactorStatus,
  TwoFactorTotpSetup,
  AppAccountScope,
  AppAccessLevel,
  AppActionClass,
  AppActionPolicy,
  AppCatalogMode,
  AppConnection,
  AgentApp,
  AppsOverview,
  PersonalAppImpact,
  AppCatalogEntry,
  AppCatalogResponse,
  AppRule,
  AppToolCall,
  TeamAppImpact,
  AppRequest,
  AppRequestList,
  IssueAppCall,
  LarkDomainPreset,
  LarkDomainsResponse,
  LarkRegisterBeginResponse,
  LarkRegisterPollResponse,
  LarkManualAppResponse,
  LarkAuthBeginResponse,
  LarkAuthPollResponse,
  AppCallUsage,
  StorageUsage,
  StorageCleanupOption,
  StorageCleanupPreview,
  StorageCleanupResult,
  ComposioToolkit,
  ComposioConnectInitResponse,
  WorkspaceFeatures,
  WorkspaceFeatureState,
  PersonalAccessTokenScope,
  McpOAuthClientInfo,
  AuthorizeMcpOAuthResponse,
  McpOAuthGrant,
  McpCallLog,
  ListMcpCallLogsResponse,
  PrivateProjectOverviewMember,
  PrivateProjectOverview,
  ListPrivateProjectsResponse,
  RedeemLarkBindingTokenResponse,
  RedeemSlackBindingTokenResponse,
  RedeemDingTalkBindingTokenResponse,
  RedeemWecomBindingTokenResponse,
  RedeemTelegramBindingTokenResponse,
  BatchAgentEnvResult,
  BatchAgentEnvStatus,
  BatchUpdateAgentEnvResponse,
  RuntimeRestart,
  PausedWakeup,
  IssueWakeupSummaryRow,
} from "@multica/core/types";
import type { CloudRuntimeNode } from "@multica/core/runtimes";
import type { RenewalResponse as RefreshSessionResponse } from "@/lib/session-renewal-policy";
import type { MikaBootstrapResponse } from "@multica/core/types";
import type { ChatMessageKind } from "@multica/core/types/chat";
import {
  AutopilotRunSchema,
  IssueSchema,
  SkillSchema,
  EMPTY_SKILL,
} from "@multica/core/api/schemas";

/** Upload response. Only fields mobile actually consumes — `url` to put
 *  into the markdown link, `filename` for the `[📎 name](url)` form, `id`
 *  for future linking. `.loose()` so the server can add fields without
 *  breaking mobile. Web's AttachmentSchema (packages/core/api/schemas.ts:41)
 *  is even looser (only `id`); mobile validates more because the upload
 *  flow inserts `url` directly into editable text and an empty `url` would
 *  produce a broken link the user only notices after submit. */
export {
  AttachmentPresignUploadSchema,
  type AttachmentPresignUpload,
} from "@/lib/direct-upload";

export const AttachmentSchema: z.ZodType<Attachment> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  issue_id: z.string().nullable().default(null),
  comment_id: z.string().nullable().default(null),
  chat_session_id: z.string().nullable().default(null),
  chat_message_id: z.string().nullable().default(null),
  uploader_type: z.string().default(""),
  uploader_id: z.string().default(""),
  filename: z.string(),
  url: z.string(),
  download_url: z.string().default(""),
  markdown_url: z.string().default(""),
  content_type: z.string().default(""),
  size_bytes: z.number().default(0),
  created_at: z.string().default(""),
}).loose();

/** GET /api/issues/:id/attachments — array of attachments for the issue.
 *  Empty array fallback so a 5xx or shape mismatch doesn't crash markdown
 *  rendering — image URIs simply fail to resolve and fall back to fetch. */
export const AttachmentListSchema = z.array(AttachmentSchema).default([]);
export const EMPTY_ATTACHMENT_LIST: Attachment[] = [];

/** Agent question card (MUL-7067). Lenient on purpose: a question this client
 *  cannot read parses to undefined and the comment renders its Markdown copy,
 *  instead of one malformed payload blanking the timeline or crashing the card.
 *  Mirrors `packages/core/api/schemas.ts` in v0.17.4-myswy.1. */
export const AgentQuestionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional().catch(undefined),
  recommended: z.boolean().optional().catch(undefined),
});

export const AgentQuestionItemSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["single", "multiple"]).catch("single"),
  title: z.string().min(1),
  description: z.string().optional().catch(undefined),
  options: z.array(AgentQuestionOptionSchema).min(1),
  allow_other: z.boolean().catch(true),
});

export const AgentQuestionSchema = z
  .object({
    text: z.string().optional().catch(undefined),
    questions: z.array(AgentQuestionItemSchema).min(1),
  })
  .nullable()
  .optional()
  .catch(undefined);

export const AgentQuestionAnswerSchema = z
  .object({
    question_comment_id: z.string(),
    answers: z.array(
      z.object({
        question_id: z.string(),
        option_ids: z.array(z.string()).catch([]),
        other: z.string().optional().catch(undefined),
      }),
    ),
    annotations: z
      .array(z.object({ quote: z.string(), note: z.string() }))
      .optional()
      .catch(undefined),
    note: z.string().optional().catch(undefined),
  })
  .nullable()
  .optional()
  .catch(undefined);

export const CommentReplyActionItemSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set_status"), status: z.string().min(1) }),
  z.object({
    type: z.literal("mark_duplicate"),
    duplicate_of_issue_id: z.string().min(1),
    duplicate_of_identifier: z.string().optional().catch(undefined),
  }),
  z.object({
    type: z.literal("assign"),
    assignee_type: z.string().optional().catch(undefined),
    assignee_id: z.string().optional().catch(undefined),
  }),
  z.object({
    type: z.literal("set_priority"),
    priority: z.enum(["urgent", "high", "medium", "low", "none"]),
  }),
  z.object({ type: z.literal("resolve_thread") }),
]);

// Lenient per-item parse: a future action type from a newer server drops just
// that item instead of blanking the whole comment or timeline (MUL-11939).
export const CommentReplyActionsSchema = z
  .array(z.unknown())
  .transform((items) =>
    items.flatMap((item) => {
      const parsed = CommentReplyActionItemSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  )
  .nullable()
  .optional()
  .catch(undefined);

const CommentSupplementReceiptSchema = z.object({
  task_id: z.string(),
  agent_id: z.string().optional().catch(undefined),
  status: z.enum(["pending", "delivering", "delivered", "failed"]),
  failure_reason: z.string().optional().catch(undefined),
  delivered_at: z.string().optional().catch(undefined),
});

export const CommentSupplementReceiptsSchema = z
  .array(z.unknown())
  .transform((items) =>
    items.flatMap((item) => {
      const parsed = CommentSupplementReceiptSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  )
  .optional()
  .catch(undefined);

export const agentQuestionFields = {
  question: AgentQuestionSchema,
  question_answer: AgentQuestionAnswerSchema,
  question_answered_at: z.string().nullable().optional().catch(undefined),
  question_answer_comment_id: z.string().nullable().optional().catch(undefined),
  question_dismissed: z.boolean().optional().catch(undefined),
  reply_actions: CommentReplyActionsSchema,
  reply_actions_text: z.string().nullable().optional().catch(undefined),
};

/** Comment write endpoints all return a full Comment. Used by createComment /
 *  updateComment / resolveComment / unresolveComment / dismissCommentQuestion
 *  via fetchValidatedWith. Empty fallback yields `id: ""` so downstream code
 *  (the mutations' onSuccess writers) can detect drift and fall back to
 *  invalidate. */
export const CommentSchema = z.object({
  id: z.string(),
  issue_id: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  author_type: z.string().default("member"),
  author_id: z.string().default(""),
  content: z.string().default(""),
  type: z.string().default("comment"),
  parent_id: z.string().nullable().default(null),
  reactions: z.array(z.unknown()).default([]),
  attachments: z.array(z.unknown()).default([]),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
  resolved_at: z.string().nullable().default(null),
  resolved_by_type: z.string().nullable().default(null),
  resolved_by_id: z.string().nullable().default(null),
  pinned_at: z.string().nullable().optional().catch(undefined),
  pinned_by_type: z.string().nullable().optional().catch(undefined),
  pinned_by_id: z.string().nullable().optional().catch(undefined),
  actor_source: z.string().nullable().optional().catch(undefined),
  actor_source_label: z.string().nullable().optional().catch(undefined),
  source_task_id: z.string().nullable().optional(),
  supplements: CommentSupplementReceiptsSchema,
  supplement_task_id: z.string().optional().catch(undefined),
  supplement_status: z
    .enum(["pending", "delivering", "delivered", "failed"])
    .optional()
    .catch(undefined),
  supplement_failure_reason: z.string().optional().catch(undefined),
  supplement_delivered_at: z.string().optional().catch(undefined),
  deleted_at: z.string().nullable().optional().catch(undefined),
  // The aggregate optimistic-concurrency token (MYS-2132). Optional because
  // older servers do not send it; `.catch(undefined)` so a malformed value
  // downgrades to "no token" instead of failing the whole response. Losing it
  // is not harmless — a caller with no token cannot be refused, so its edit
  // silently overwrites a concurrent one — which is why the write path reads
  // it from the TIMELINE entry, whose schema parses the same field.
  revision: z.number().optional().catch(undefined),
  // The parent issue's revision after this mutation bumped it. Same
  // optional/lenient treatment, and same consumer (`useEditComment`).
  issue_revision: z.number().optional().catch(undefined),
  ...agentQuestionFields,
}).loose() as unknown as z.ZodType<Comment>;

export const EMPTY_COMMENT: Comment = {
  id: "",
  issue_id: "",
  author_type: "member",
  author_id: "",
  content: "",
  type: "comment",
  parent_id: null,
  reactions: [],
  attachments: [],
  created_at: "",
  updated_at: "",
  resolved_at: null,
  resolved_by_type: null,
  resolved_by_id: null,
};

/** Response of `POST /api/comments/{id}/question-answer` (MUL-7067): the
 *  answered question and the member's answer comment. An unreadable response
 *  degrades to empty ids, which the caller treats as "refresh the timeline". */
export const AnswerCommentQuestionResponseSchema = z
  .object({
    question: CommentSchema,
    answer: CommentSchema,
    // False only when the answer is saved but the asking agent did not start.
    // Servers before this field always started it.
    agent_started: z
      .boolean()
      .optional()
      .catch(undefined)
      .transform((v) => v ?? true),
  })
  .loose();

export const EMPTY_ANSWER_COMMENT_QUESTION_RESPONSE: {
  question: Comment;
  answer: Comment;
  agent_started: boolean;
} = {
  question: EMPTY_COMMENT,
  answer: EMPTY_COMMENT,
  agent_started: true,
};

/** Agent this comment WOULD trigger — same shape as core's
 *  `CommentTriggerPreviewAgentSchema`, mirrored locally (mobile schemas are
 *  mobile-owned; see file header). The trigger-preview endpoint omits blocked
 *  target NAMES (enumeration-safety), so `name` may be absent exactly when a
 *  blocked outcome labels it. */
export const CommentTriggerPreviewAgentSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  avatar_url: z.string().optional(),
  source: z.string().default(""),
  reason: z.string().default(""),
}).loose();

/** Per-target outcome of an explicit @agent / @squad mention (MUL-4525 §2).
 *  `target_id` is required to correlate with the client's rendered mention; a
 *  malformed entry (missing id) is dropped rather than failing the whole
 *  payload. */
export const CommentTriggerOutcomeSchema = z.object({
  target_type: z.string().default(""),
  target_id: z.string(),
  status: z.string().default(""),
  reason_code: z.string().default(""),
}).loose();

/** `POST /api/issues/:id/comments/trigger-preview` response. Malformed
 *  blocked entries are dropped INDIVIDUALLY so one bad item never discards
 *  the valid set; a non-array degrades to []. Empty preview = "nobody
 *  triggers" → the composer renders no chips. */
export const CommentTriggerPreviewSchema = z.object({
  agents: z.array(CommentTriggerPreviewAgentSchema).default([]),
  blocked: z
    .array(z.unknown())
    .catch([])
    .default([])
    .transform((items) =>
      items.flatMap((item) => {
        const parsed = CommentTriggerOutcomeSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
}).loose() as unknown as z.ZodType<CommentTriggerPreview>;

export const EMPTY_COMMENT_TRIGGER_PREVIEW: CommentTriggerPreview = {
  agents: [],
  blocked: [],
};

/** GET/PUT /api/notification-preferences. Preferences are partial — absent
 *  keys mean "default (= all)", an explicit "muted" turns the group off.
 *  Loose() so future group additions on the backend don't break parsing.
 *  Value type is z.string() (not z.enum) so a future server-side value like
 *  "snoozed" downgrades gracefully (read sites treat unknown as enabled)
 *  instead of failing schema parse and dropping the entire preferences map.
 *  Per CLAUDE.md "Enum drift downgrades, not crashes". */
export const NotificationPreferenceResponseSchema = z.object({
  workspace_id: z.string().default(""),
  preferences: z.record(z.string(), z.string()).default({}),
  auto_archive_prompt: z.boolean().optional().catch(undefined),
}).loose();
export const EMPTY_NOTIFICATION_PREFERENCES = {
  workspace_id: "",
  preferences: {},
} as const;

// The viewer's unread issues (`GET /api/issues/unread`). `outcome` stays a
// string so future kinds still light the dot; malformed JSON degrades to empty.
export const IssueUnreadSchema = z.object({
  issue_id: z.string(),
  outcome: z.string(),
  agent_id: z.string().nullish().transform((v) => v ?? null),
  task_id: z.string().nullish().transform((v) => v ?? null),
  comment_id: z.string().nullish().transform((v) => v ?? null),
  created_at: z.string(),
}).loose();

export const IssueUnreadPageSchema = z.object({
  items: z.array(IssueUnreadSchema),
  next_cursor: z.string().nullish().transform((v) => v ?? null),
}).loose();

export const EMPTY_ISSUE_UNREAD_PAGE: {
  items: IssueUnread[];
  next_cursor: string | null;
} = {
  items: [],
  next_cursor: null,
};

export const LabelSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  resource_type: z.string().optional(),
  name: z.string(),
  description: z.string().nullable().optional(),
  color: z.string(),
  usage_count: z.number().optional(),
  created_at: z.string(),
  updated_at: z.string(),
}).loose();

export const EMPTY_LABEL: Label = {
  id: "",
  workspace_id: "",
  name: "",
  color: "",
  created_at: "",
  updated_at: "",
};

export const ListLabelsResponseSchema = z.object({
  labels: z.array(LabelSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_LIST_LABELS_RESPONSE: ListLabelsResponse = {
  labels: [],
  total: 0,
};

export const IssueLabelsResponseSchema = z.object({
  labels: z.array(LabelSchema).default([]),
}).loose();

export const EMPTY_ISSUE_LABELS_RESPONSE: IssueLabelsResponse = {
  labels: [],
};

// Labels attached to a resource (agent/skill). Same shape as the issue-labels
// response — `{ labels: Label[] }` per packages/core/types/label.ts
// (`ResourceLabelsResponse = IssueLabelsResponse`). Drift-degrades to [] so a
// malformed payload just renders as "no labels" rather than blanking the page.
export const ResourceLabelsResponseSchema = z.object({
  labels: z.array(LabelSchema).default([]),
}).loose();

// --- Issue status catalog (MUL-6243) ---
// Workspace status catalog contract. `category` is parsed as a plain string
// rather than an enum: a newer server could report a category this build does
// not know, and failing the whole catalog parse would leave the UI with no
// statuses at all. Consumers resolve through the catalog, which falls back to
// rendering by name/color for unrecognized categories.
export const IssueStatusEntrySchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  key: z.string(),
  name: z.string(),
  description: z.string().optional().default(""),
  category: z.string(),
  color: z.string().optional().default("#6b7280"),
  is_system: z.boolean().optional().default(false),
  position: z.number().optional().default(0),
  archived_at: z.string().nullable().optional().default(null),
  created_at: z.string(),
  updated_at: z.string(),
}).loose();

export const EMPTY_ISSUE_STATUS_ENTRY: IssueStatusEntry = {
  id: "",
  workspace_id: "",
  key: "",
  name: "",
  description: "",
  category: "backlog",
  color: "#6b7280",
  is_system: false,
  position: 0,
  archived_at: null,
  created_at: "",
  updated_at: "",
};

export const ListIssueStatusesResponseSchema = z.object({
  statuses: z.array(IssueStatusEntrySchema).default([]),
  categories: z.array(z.string()).default([]),
  total: z.number().default(0),
}).loose();

// The fallback carries the 7 built-ins' keys as categories, so a client
// talking to a server that predates this endpoint still has the canonical
// list.
export const EMPTY_LIST_ISSUE_STATUSES_RESPONSE: ListIssueStatusesResponse = {
  statuses: [],
  categories: [
    "backlog",
    "todo",
    "in_progress",
    "in_review",
    "done",
    "blocked",
    "cancelled",
  ],
  total: 0,
};

export const EMPTY_RESOURCE_LABELS_RESPONSE: ResourceLabelsResponse = {
  labels: [],
};

/**
 * Workspace workflows (MUL-7420) — `GET /api/issue-workflows`.
 *
 * Transcribed from upstream `packages/core/api/schemas.ts` rather than
 * imported: the fork's core has no workflow schema yet. The handler enum
 * degrades an unknown type to `"none"` on purpose, exactly as upstream does —
 * a newer server may add a handler this build cannot render, and the step's
 * STATUS must still show. Dropping the step instead would take a column off
 * the board, which is the kind of silent divergence this round removes.
 */
const ISSUE_WORKFLOW_HANDLER_TYPES = new Set<string>([
  "none",
  "agent",
  "squad",
  "member",
  "project_lead",
  "creator",
]);

const IssueWorkflowHandlerSchema = z
  .object({
    type: z.string().transform((value): IssueWorkflowHandlerType =>
      ISSUE_WORKFLOW_HANDLER_TYPES.has(value)
        ? (value as IssueWorkflowHandlerType)
        : "none",
    ),
    id: z.string().optional(),
  })
  .loose();

const IssueWorkflowStepSchema = z
  .object({
    status_key: z.string(),
    handler: IssueWorkflowHandlerSchema.default({ type: "none" }),
    instructions: z.string().default(""),
    next_status_key: z.string().optional(),
    back_status_key: z.string().optional(),
  })
  .loose();

export const IssueWorkflowSchema = z
  .object({
    id: z.string(),
    workspace_id: z.string(),
    name: z.string(),
    description: z.string().default(""),
    is_default: z.boolean().default(false),
    owner_id: z.string().nullable().default(null),
    steps: z.array(IssueWorkflowStepSchema).default([]),
    project_ids: z.array(z.string()).default([]),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
  })
  .loose();

export const ListIssueWorkflowsResponseSchema = z
  .object({
    workflows: z.array(IssueWorkflowSchema).default([]),
    total: z.number().default(0),
  })
  .loose();

export const EMPTY_LIST_ISSUE_WORKFLOWS_RESPONSE: ListIssueWorkflowsResponse = {
  workflows: [],
  total: 0,
};

/**
 * The "nothing was written" workflow — used only when a WRITE's response body
 * drifted, and defined so the save path can recognise it rather than mistake it
 * for a real row.
 *
 * It exists because `setWorkflowHandoff` (MYS-2889 follow-up) is the one
 * workflow write whose answer the client READS: the project-only scope returns
 * a NEW workflow row (the copy), so the caller has to know which row the change
 * landed on to patch the cache. Reading a drifted body as success would patch
 * nothing and leave the card showing the old handoff while claiming it saved,
 * so `handoffSaveResultKind` treats an empty id as "no row to patch" and the
 * mutation invalidates instead.
 */
/**
 * `POST /api/issue-workflows/{id}/brief` — the text a column's handler would
 * receive for an unsaved handoff (MUL-7420).
 *
 * Transcribed from upstream `IssueWorkflowBriefPreviewSchema`. The default is
 * the EMPTY string rather than a required field, because the endpoint answers a
 * member handler with `{"brief": ""}` legitimately — "a member is told nothing"
 * is the real answer there, not a drift.
 *
 * A body that drifted to something else entirely also lands on `""`, and the
 * caller must not present that as 「这位负责人不会收到说明」 unless the READ
 * succeeded. The distinction is kept by `previewWorkflowBrief` using raw
 * `this.fetch`: a failed request rejects, and only a *successful* one with an
 * unreadable body degrades — the same contract `previewWorkflowHandoff` has.
 */
export const IssueWorkflowBriefPreviewSchema = z
  .object({ brief: z.string().default("") })
  .loose();

export const EMPTY_ISSUE_WORKFLOW: IssueWorkflow = {
  id: "",
  workspace_id: "",
  name: "",
  description: "",
  is_default: false,
  owner_id: null,
  steps: [],
  project_ids: [],
  created_at: "",
  updated_at: "",
};

/**
 * `POST /api/projects/{id}/workflow` with `dry_run: true` — what a switch
 * would do to the project's issues (MYS-2690).
 *
 * Transcribed from the server's `workflowMappingPlan`
 * (`server/internal/handler/issue_workflow.go:102`). The three counts default
 * to 0 and the rows to `[]` for the same reason every read schema here does:
 * a body that drifted must degrade to "nothing to move" — a statement the
 * caller already handles — rather than throw into a screen. The DANGEROUS
 * direction is the other one, and it is handled where it belongs: a plan whose
 * `affected_issues` is 0 while `required` is not gets its total recomputed
 * from the rows (`lib/project-workflow.ts:mappingAffectedIssues`), so a
 * drifted count can never print "update 0 issues" beside a real move.
 */
const IssueWorkflowMappingRequirementSchema = z
  .object({
    status_key: z.string(),
    issue_count: z.number().default(0),
    suggested_status_key: z.string().default(""),
  })
  .loose();

const IssueWorkflowStatusCountSchema = z
  .object({
    status_key: z.string(),
    issue_count: z.number().default(0),
  })
  .loose();

export const IssueWorkflowMappingPlanSchema = z
  .object({
    required: z.array(IssueWorkflowMappingRequirementSchema).default([]),
    unchanged: z.array(IssueWorkflowStatusCountSchema).default([]),
    total_issues: z.number().default(0),
    affected_issues: z.number().default(0),
  })
  .loose();

export const IssueWorkflowDryRunResponseSchema = z
  .object({
    dry_run: z.literal(true).default(true),
    plan: IssueWorkflowMappingPlanSchema,
  })
  .loose();

/** The "nothing would move" plan. Used when the dry run's body drifted: the
 *  honest reading of a body this client cannot parse is "no statuses to map",
 *  and the subsequent write either succeeds or the server names the statuses
 *  it wants — a refusal the write channel reports with its own sentence. */
export const EMPTY_ISSUE_WORKFLOW_DRY_RUN: IssueWorkflowDryRunResponse = {
  dry_run: true,
  plan: { required: [], unchanged: [], total_issues: 0, affected_issues: 0 },
};

/**
 * `GET /api/issues/{id}/workflow-handoff` — what a status change or project
 * move would do (MUL-7420, MYS-2743).
 *
 * Transcribed from the deployed server's real bodies, not from the idealised
 * type. Two facts about that server shape the schema:
 *
 *  - `workflow_name`, `handler_type`, `handler_id` and `brief` are
 *    `json:"...,omitempty"`, so a **no-handoff** answer omits all four
 *    entirely. They therefore default rather than being required: a schema
 *    that demanded them would fail on every ordinary status change, and the
 *    fallback would then be indistinguishable from "no handoff" — the defect
 *    this iteration removes.
 *  - `handler_type` is an open string on the wire. An unknown value degrades to
 *    null (the dialog then shows no reassignment sentence) instead of failing
 *    the parse, which is the repo's standard enum-drift rule.
 *
 * `previous_runs` defaults to `[]` because the box it drives is "there are runs
 * to stop"; a body that drifted must not conjure runs into existence.
 */
const HANDOFF_HANDLER_TYPES = new Set(["agent", "squad", "member"]);

const WorkflowHandoffRunSchema = z
  .object({
    task_id: z.string(),
    agent_id: z.string(),
    status: z.string().default(""),
    started_at: z.string().nullable().default(null),
  })
  .loose();

export const WorkflowHandoffPreviewSchema = z
  .object({
    handoff: z.boolean().default(false),
    workflow_name: z.string().default(""),
    from_status: z.string().default(""),
    to_status: z.string().default(""),
    handler_type: z
      .string()
      .nullable()
      .optional()
      .transform((value): WorkflowHandoffPreview["handler_type"] =>
        value && HANDOFF_HANDLER_TYPES.has(value)
          ? (value as "agent" | "squad" | "member")
          : null,
      ),
    handler_id: z
      .string()
      .nullable()
      .optional()
      .transform((value) => value || null),
    previous_assignee_type: z.string().nullable().default(null),
    previous_assignee_id: z.string().nullable().default(null),
    previous_runs: z.array(WorkflowHandoffRunSchema).default([]),
    brief: z.string().default(""),
  })
  .loose();

/** A preview the client could not read says "no handoff, no handler". Only ever
 *  the fallback for an UNPARSEABLE body — never a stand-in for a failed
 *  request, which must stay distinguishable (see `lib/workflow-handoff.ts`). */
export const EMPTY_WORKFLOW_HANDOFF_PREVIEW: WorkflowHandoffPreview = {
  handoff: false,
  workflow_name: "",
  from_status: "",
  to_status: "",
  handler_type: null,
  handler_id: null,
  previous_assignee_type: null,
  previous_assignee_id: null,
  previous_runs: [],
  brief: "",
};

/**
 * A project's progress summary (`Project.progress`, and the `progress` key of
 * `GET /api/projects/{id}/progress`).
 *
 * `unit` is `.catch("issues")` rather than a strict literal: the only value the
 * server sends today is "issues", and a future "points" unit must degrade to a
 * readable number instead of failing the project parse.
 */
export const ProjectProgressSchema: z.ZodType<ProjectProgress> = z
  .object({
    unit: z.literal("issues").catch("issues"),
    scope: z.number().default(0),
    completed: z.number().default(0),
    started: z.number().default(0),
    unstarted: z.number().default(0),
    cancelled: z.number().default(0),
    percent: z.number().default(0),
  })
  .loose();

const ProjectProgressAssigneeSchema: z.ZodType<ProjectProgressAssignee> = z
  .object({
    // Null is the UNASSIGNED bucket, a real row: filtering it out would make
    // the breakdown's totals disagree with `scope`.
    assignee_type: z.enum(["member", "agent", "squad"]).nullable().catch(null),
    assignee_id: z.string().nullable().default(null),
    scope: z.number().default(0),
    completed: z.number().default(0),
    started: z.number().default(0),
  })
  .loose();

const ProjectProgressLabelSchema: z.ZodType<ProjectProgressLabel> = z
  .object({
    // Null is the "no label" bucket, for the same reason as the assignee row.
    label_id: z.string().nullable().default(null),
    scope: z.number().default(0),
    completed: z.number().default(0),
    started: z.number().default(0),
  })
  .loose();

const ProjectProgressPointSchema: z.ZodType<ProjectProgressPoint> = z
  .object({
    // Calendar day ("YYYY-MM-DD"). Parsed as UTC midnight by the renderer —
    // see `projects/progress.ts` — so it is deliberately left a string here.
    date: z.string(),
    scope: z.number().default(0),
    started: z.number().default(0),
    completed: z.number().default(0),
  })
  .loose();

const ProjectProgressForecastSchema: z.ZodType<ProjectProgressForecast> = z
  .object({
    completion_date: z.string(),
    weekly_velocity: z.number().default(0),
  })
  .loose();

/**
 * `GET /api/projects/{id}/progress` — the summary plus everything the progress
 * panel draws. Every sub-list defaults to empty and the forecast to null, so a
 * server that sends only `progress` still renders a usable panel.
 */
export const ProjectProgressDetailSchema: z.ZodType<ProjectProgressDetail> = z
  .object({
    progress: ProjectProgressSchema,
    by_assignee: z.array(ProjectProgressAssigneeSchema).default([]),
    by_label: z.array(ProjectProgressLabelSchema).default([]).catch([]),
    history: z.array(ProjectProgressPointSchema).default([]),
    // Null is an ANSWER here ("not enough recent data to forecast"), not a
    // missing field — the panel then says so instead of showing a date.
    forecast: ProjectProgressForecastSchema.nullable().default(null).catch(null),
  })
  .loose();

export const EMPTY_PROJECT_PROGRESS_DETAIL: ProjectProgressDetail = {
  progress: {
    unit: "issues",
    scope: 0,
    completed: 0,
    started: 0,
    unstarted: 0,
    cancelled: 0,
    percent: 0,
  },
  by_assignee: [],
  by_label: [],
  history: [],
  forecast: null,
};

/**
 * One entry of `GET /api/projects/{id}/activity`.
 *
 * `action` / `details` deliberately mirror the issue timeline's vocabulary so
 * the existing `formatActivity` renders both — and an action this client does
 * not know must still render (API Response Compatibility), which is why
 * `action` is a plain string with no enum.
 */
const ProjectActivityEntrySchema: z.ZodType<ProjectActivityEntry> = z
  .object({
    id: z.string(),
    issue_id: z.string(),
    issue_identifier: z.string().default(""),
    issue_title: z.string().default(""),
    issue_status: z.string().default(""),
    actor_type: z.string().default(""),
    actor_id: z.string().default(""),
    action: z.string(),
    details: z.record(z.string(), z.unknown()).default({}).catch({}),
    created_at: z.string(),
  })
  .loose();

/** One page of the project activity feed. `next_cursor: null` is the last
 *  page — it is a CURSOR, not an offset, so it must be echoed back verbatim. */
export const ProjectActivityPageSchema: z.ZodType<ProjectActivityPage> = z
  .object({
    entries: z.array(ProjectActivityEntrySchema).default([]),
    next_cursor: z.string().nullable().default(null),
  })
  .loose();

export const EMPTY_PROJECT_ACTIVITY_PAGE: ProjectActivityPage = {
  entries: [],
  next_cursor: null,
};

export const CheckinQuietHoursSchema: z.ZodType<CheckinQuietHours> = z.object({
  enabled: z.boolean(),
  start: z.string(),
  end: z.string(),
  timezone: z.string(),
}).loose();

export const CheckinDailyTimeSchema: z.ZodType<CheckinDailyTime> = z.object({
  time: z.string(),
  timezone: z.string(),
}).loose();

export const ProjectSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  status: z.string(),
  priority: z.string(),
  lead_type: z.string().nullable(),
  lead_id: z.string().nullable(),
  // .default(null) so a project from an older backend that omits these keys
  // parses to null instead of degrading the batch to the empty fallback.
  start_date: z.string().nullable().default(null),
  due_date: z.string().nullable().default(null),
  // The workflow this project runs (MUL-7420). null is the workspace Default —
  // NOT "unset", and NOT "leave it alone" (see lib/project-workflow.ts). An
  // older server omits the key; default(null) folds that into the same answer,
  // which is also how the server itself reads an absent reference.
  workflow_id: z.string().nullable().default(null),
  // Who may see this project (MUL-8472). The deployed server always sends it;
  // `.default("workspace")` only covers an older response shape. It must NOT
  // default to "private": that would hide a public project from every
  // non-member on the phone alone. Read it through resolveProjectVisibility.
  visibility: z.string().default("workspace"),
  // Archive state (MUL-8861). Orthogonal to `status`; read it through
  // `isProjectArchived`, never by comparing status. `.default(null)` only
  // covers an older response shape — an absent field means "not archived",
  // because archiving is what writes this column.
  archived_at: z.string().nullable().default(null),
  archived_by_type: z.string().nullable().default(null),
  archived_by_id: z.string().nullable().default(null),
  // The progress summary. `.optional()` — NOT `.default(...)` — because the
  // two states are different answers: an ABSENT field means "this server does
  // not compute progress" (fall back to issue_count / done_count), while a
  // present all-zero object means "this project has no issues". Defaulting
  // would erase that distinction and make every old-server project read 0%.
  progress: ProjectProgressSchema.optional().catch(undefined),
  // Project Workbench V0 (MUL-11612): Lead Agent + private 1:1 chat + proactive check-in.
  // All optional + .catch(undefined) so older servers or malformed optional fields never
  // degrade the project read.
  lead_agent_id: z.string().nullable().optional().catch(undefined),
  chat_session_id: z.string().nullable().optional().catch(undefined),
  chat_session_owner_id: z.string().nullable().optional().catch(undefined),
  description_revision: z.number().optional().catch(undefined),
  checkin_quiet_hours: CheckinQuietHoursSchema.nullable().optional().catch(undefined),
  checkin_enabled: z.boolean().optional().catch(undefined),
  checkin_interval_seconds: z.number().optional().catch(undefined),
  checkin_daily_time: CheckinDailyTimeSchema.nullable().optional().catch(undefined),
  checkin_paused_reason: z.string().nullable().optional().catch(undefined),
  checkin_last_checked_at: z.string().nullable().optional().catch(undefined),
  checkin_last_outcome: z.string().nullable().optional().catch(undefined),
  checkin_last_note: z.string().nullable().optional().catch(undefined),
  checkin_next_at: z.string().nullable().optional().catch(undefined),
  created_at: z.string(),
  updated_at: z.string(),
  issue_count: z.number().default(0),
  done_count: z.number().default(0),
  resource_count: z.number().default(0),
}).loose();

export const ProjectCheckinStatusSchema: z.ZodType<ProjectCheckinStatus> = z
  .object({
    instructions: z.string().optional().catch(undefined),
    default_instructions: z.string().optional().catch(undefined),
    quiet: z.boolean().optional().catch(undefined),
    quiet_boundary: z.string().optional().catch(undefined),
    status: z
      .enum([
        "idle",
        "running",
        "silent",
        "reported",
        "failed",
        "timeout",
        "offline",
        "cancelled",
        "unknown",
      ])
      .catch("unknown"),
    manual: z.boolean().catch(false),
    failure_reason: z.string().optional().catch(undefined),
    at: z.string().optional().catch(undefined),
    message_id: z.string().optional().catch(undefined),
    brief: z.string().optional().catch(undefined),
    next_at: z.string().optional().catch(undefined),
    overdue: z.boolean().catch(false),
  })
  .loose();

export const EMPTY_PROJECT_CHECKIN_STATUS: ProjectCheckinStatus = {
  status: "unknown",
  manual: false,
  overdue: false,
};

const ProjectChatActivityItemSchema = z
  .object({
    project_id: z.string().min(1),
    title: z.string().default(""),
    session_id: z.string().min(1),
    message_id: z.string().nullable().default(null),
    failed: z.boolean().catch(false),
    unread_failure: z.boolean().catch(false),
    archived: z.boolean().catch(false),
  })
  .loose();

export const ProjectChatActivitySchema: z.ZodType<ProjectChatActivity[]> = z
  .array(z.unknown())
  .transform((items) =>
    items.flatMap((item) => {
      const parsed = ProjectChatActivityItemSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }),
  );

export const EMPTY_PROJECT_CHAT_ACTIVITY: ProjectChatActivity[] = [];

export const ListProjectsResponseSchema = z.object({
  projects: z.array(ProjectSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_LIST_PROJECTS_RESPONSE: ListProjectsResponse = {
  projects: [],
  total: 0,
};

/**
 * `POST /api/projects/{id}/archive` — the archived project plus the autopilots
 * the archive paused. `paused_autopilot_ids` defaults to `[]` so a response
 * that omits it reads as "nothing was paused" rather than failing the parse;
 * the project body itself is the same shape every other project read returns,
 * so a malformed archive response degrades to the ordinary project fallback.
 */
export const ArchiveProjectResponseSchema = ProjectSchema.extend({
  paused_autopilot_ids: z.array(z.string()).default([]),
}).loose();

/**
 * `GET` / `PUT` / `DELETE /api/projects/{id}/subscription` — all three answer
 * `{ subscribed: boolean }` (iteration 303).
 *
 * `.default(false)` on the field and a fallback of `{ subscribed: false }` at
 * the call sites look like the same choice, and they are not: this default only
 * rescues a body that PARSES but omits the key, while an unparseable body takes
 * the caller's fallback. Both mean "we could not read a subscription", which
 * the UI must treat as UNKNOWN rather than "not subscribed" — see
 * `project-subscription-known.ts`. The default exists so a renamed-but-present
 * payload still yields a usable object instead of blanking the toggle.
 */
export const ProjectSubscriptionSchema = z
  .object({ subscribed: z.boolean().default(false) })
  .loose();

export const EMPTY_PROJECT_SUBSCRIPTION: ProjectSubscription = {
  subscribed: false,
};

/**
 * A project's member row (MUL-8472). Distinct from the workspace `Member`
 * schema: this is membership OF a project. `workspace_role` is optional on the
 * wire (`omitempty` server-side) and defaults to "" so a response that omits it
 * still parses — the UI then falls back to the member's role from the workspace
 * directory rather than claiming the person is an ordinary member.
 */
export const ProjectMemberSchema = z.object({
  project_id: z.string(),
  user_id: z.string(),
  name: z.string(),
  email: z.string(),
  avatar_url: z.string().nullable().default(null),
  added_by: z.string().nullable().default(null),
  created_at: z.string(),
  workspace_role: z.string().default(""),
}).loose();

export const ListProjectMembersResponseSchema = z.object({
  members: z.array(ProjectMemberSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_LIST_PROJECT_MEMBERS_RESPONSE: ListProjectMembersResponse = {
  members: [],
  total: 0,
};

// Fallback for `GET /api/projects/{id}` when the response shape drifts.
// `id` defaults to empty — caller can detect "not found / drift" by checking
// `data.id === ""` and rendering an error state instead of pretending the
// data is valid. Status / priority cast to the enum literals so TS callers
// downstream still flow correctly; runtime values came from the schema
// (`z.string()`), which would have already passed.
export const EMPTY_PROJECT: Project = {
  id: "",
  workspace_id: "",
  title: "",
  description: null,
  icon: null,
  status: "planned",
  priority: "none",
  lead_type: null,
  lead_id: null,
  start_date: null,
  due_date: null,
  // Absent means public — see ProjectSchema's visibility note. Stated
  // explicitly so a reader does not have to infer it from the optional type.
  visibility: "workspace",
  archived_at: null,
  archived_by_type: null,
  archived_by_id: null,
  created_at: "",
  updated_at: "",
  issue_count: 0,
  done_count: 0,
  resource_count: 0,
};

// Project resources are typed pointers to external resources (today: GitHub
// repos). resource_ref shape varies per resource_type; lenient on both
// `resource_type` (so a future type doesn't crash the list) and
// `resource_ref` (passes through unchanged for the renderer to dispatch on).
const ProjectResourceSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  workspace_id: z.string(),
  resource_type: z.string(),
  resource_ref: z.unknown(),
  label: z.string().nullable(),
  position: z.number().default(0),
  created_at: z.string(),
  created_by: z.string().nullable(),
}).loose();

export const ListProjectResourcesResponseSchema = z.object({
  resources: z.array(ProjectResourceSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_LIST_PROJECT_RESOURCES_RESPONSE: ListProjectResourcesResponse = {
  resources: [],
  total: 0,
};

// =====================================================
// Chat (sessions / messages / pending task)
// =====================================================
// Lenient on every field that's purely informational (status enum, timestamps,
// agent/creator ids). `.loose()` so server-added fields pass through. The two
// fields mobile keys behaviour on — `id` and `chat_session_id` — are required.

/**
 * Every `message_kind` the server can expose (`normalizeMessageKind`,
 * server/internal/handler/chat.go). Declared once and shared by the session
 * preview and the message row so the two can never drift — they did: the
 * preview knew `onboarding_opening` while the row's enum did not, and its
 * `.catch("message")` silently rewrote the opening into an ordinary reply,
 * leaving the starter-cards branch unreachable on a real device.
 *
 * Typed against core's `ChatMessageKind` so adding a kind there fails the
 * build here instead of degrading silently at runtime.
 */
const CHAT_MESSAGE_KINDS = [
  "message",
  "no_response",
  "onboarding_kickoff",
  "onboarding_opening",
  "wakeup",
  "project_notice",
  "project_kickoff",
  "project_checkin",
] as const satisfies readonly ChatMessageKind[];

/** Preview of a session's most recent message — drives the IM-style row's
 *  subtitle (web chat-thread-list.tsx). Optional so older / non-list payloads
 *  stay valid; `message_kind` and `failure_reason` follow the core types. */
export const ChatLastMessageSchema: z.ZodType<ChatLastMessage> = z.object({
  content: z.string().default(""),
  role: z.enum(["user", "assistant"]).catch("assistant"),
  created_at: z.string().default(""),
  failure_reason: z.string().nullable().optional(),
  message_kind: z.enum(CHAT_MESSAGE_KINDS).optional(),
}).loose();

export const ChatSessionSchema: z.ZodType<ChatSession> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  agent_id: z.string().default(""),
  creator_id: z.string().default(""),
  title: z.string().default(""),
  // Enum drift defense (root CLAUDE.md "Enum drift downgrades, not crashes"):
  // unknown server values fall back to "active" so the row still renders.
  status: z.enum(["active", "archived"]).catch("active"),
  has_unread: z.boolean().default(false),
  // Unread assistant messages after the read cursor. Optional (not defaulted)
  // so the badge math can tell "older server didn't send it" from a real 0 —
  // the tab badge sums `unread_count ?? 0`, same rule as web's sidebar.
  unread_count: z.number().optional(),
  // Pinned chats sort above unpinned ones (web chatThreadList parity). Older
  // servers omit the flag — default false so the row still sorts by activity;
  // catch protects against malformed values the same way the enum does above.
  pinned: z.boolean().default(false).catch(false),
  is_project_main: z.boolean().optional().catch(undefined),
  // Latest message preview (IM-style subtitle). Optional so list payloads that
  // predate the field still parse; older servers may also send `null` for an
  // empty conversation.
  last_message: ChatLastMessageSchema.nullable().optional(),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const ChatSessionListSchema = z.array(ChatSessionSchema).default([]);

export const EMPTY_CHAT_SESSION_LIST: ChatSession[] = [];

/**
 * Lenient quote preview schema: a malformed quote only drops the quote line,
 * never the message or queued task carrying it (web schemas.ts:1245-1251).
 */
export const ChatQuotedMessageSchema: z.ZodType<ChatQuotedMessage | undefined> = z
  .object({
    id: z.string().min(1),
    role: z.enum(["user", "assistant"]).optional().catch(undefined),
    content: z.string().optional().catch(undefined),
    attachment_name: z.string().optional().catch(undefined),
    unavailable: z.boolean().optional().catch(undefined),
  })
  .loose()
  .optional()
  .catch(undefined);

// `attachments` carried for parity rendering only — v1 doesn't author them on
// mobile. AttachmentSchema is reused as-is.
export const ChatMessageSchema: z.ZodType<ChatMessage> = z.object({
  id: z.string(),
  chat_session_id: z.string(),
  // If the server ever introduces a third role, fall back to "assistant" so
  // the message renders (as a left-aligned bubble) instead of crashing the
  // list. Matches Enum drift defense.
  role: z.enum(["user", "assistant"]).catch("assistant"),
  content: z.string().default(""),
  task_id: z.string().nullable().default(null),
  input_task_id: z.string().nullish().catch(undefined),
  created_at: z.string().default(""),
  attachments: z.array(AttachmentSchema).optional(),
  quoted_message: ChatQuotedMessageSchema,
  failure_reason: z.string().nullable().optional(),
  elapsed_ms: z.number().nullable().optional(),
  message_kind: z.enum(CHAT_MESSAGE_KINDS).catch("message").optional(),
  wakeup_id: z.string().nullish().catch(undefined),
  // One malformed optional suggestion must not erase an otherwise valid
  // conversation. The server validates these too; this is mixed-version and
  // corrupted-cache defense at the mobile boundary.
  quick_actions: z.array(z.object({
    label: z.string(),
    prompt: z.string(),
    primary: z.boolean().optional(),
  }).loose()).catch([]).optional().default([]),
}).loose();

export const CompactProjectChatResponseSchema: z.ZodType<CompactProjectChatResponse> =
  z
    .object({
      compacted: z.boolean().catch(false),
      already_compact: z.boolean().catch(false),
      summary_updated: z.boolean().catch(false),
      notice_message: ChatMessageSchema.nullable().optional().catch(undefined),
    })
    .loose();

export const EMPTY_COMPACT_PROJECT_CHAT_RESPONSE: CompactProjectChatResponse = {
  compacted: false,
  already_compact: false,
  summary_updated: false,
};

export const ChatMessageListSchema = z.array(ChatMessageSchema).default([]);

export const EMPTY_CHAT_MESSAGE_LIST: ChatMessage[] = [];

/**
 * Cursor into a session's message history — the server's
 * `ChatMessagesCursorResponse` (`server/internal/handler/chat.go:977-980`).
 * `before_created_at` + `before_id` are the composite key, not just the
 * timestamp: two messages can share a created_at at second granularity, and
 * the id breaks the tie.
 */
export const ChatMessagesCursorSchema = z
  .object({
    created_at: z.string(),
    id: z.string(),
  })
  .loose();

export type ChatMessagesCursor = z.infer<typeof ChatMessagesCursorSchema>;

/**
 * One window of a session's history. `has_more` + `next_cursor` are the whole
 * point: they let the list open on the newest 50 messages and walk backwards
 * on demand instead of pulling the entire transcript on every session open.
 */
export const ChatMessagesPageSchema = z
  .object({
    messages: ChatMessageListSchema,
    limit: z.number().default(50),
    has_more: z.boolean().default(false),
    next_cursor: ChatMessagesCursorSchema.nullable().default(null),
  })
  .loose();

export type ChatMessagesPage = z.infer<typeof ChatMessagesPageSchema>;

export const EMPTY_CHAT_MESSAGES_PAGE: ChatMessagesPage = {
  messages: [],
  limit: 50,
  has_more: false,
  next_cursor: null,
};

export const ChatQueuedTaskSchema: z.ZodType<ChatQueuedTask> = z.object({
  queue_after_task_id: z.string().optional().catch(undefined),
  task_id: z.string(),
  status: z.string().default("queued"),
  created_at: z.string().default(""),
  message_id: z.string().optional(),
  message_kind: z.enum(CHAT_MESSAGE_KINDS).catch("message").optional(),
  content: z.string().optional(),
  quoted_message: ChatQuotedMessageSchema,
  wakeup_id: z.string().optional().catch(undefined),
}).loose();

export const EMPTY_CHAT_QUEUED_TASK: ChatQueuedTask = {
  task_id: "",
  status: "queued",
  created_at: "",
};

const ChatQueuedTasksSchema = z.array(z.unknown()).transform((tasks) =>
  tasks.flatMap((task) => {
    const parsed = ChatQueuedTaskSchema.safeParse(task);
    return parsed.success ? [parsed.data] : [];
  }),
);

// All root fields are optional — server returns an empty object when no
// task is in flight. Ignore malformed queue rows without discarding a valid
// head, matching packages/core/api/schemas.ts.
export const ChatPendingTaskSchema: z.ZodType<ChatPendingTask> = z.object({
  task_id: z.string().optional(),
  status: z.string().optional(),
  created_at: z.string().optional(),
  wait_reason: z.string().optional().catch(undefined),
  supports_queue: z.boolean().optional(),
  can_supplement: z.boolean().optional().catch(undefined),
  queued_tasks: ChatQueuedTasksSchema.optional(),
}).loose();

export const EMPTY_CHAT_PENDING_TASK: ChatPendingTask = {};

/** Mirrors web's PrioritizeQueuedChatTaskResponseSchema
 *  (packages/core/api/schemas.ts:1516) — Steer 的响应携带被引导的
 *  task_id 与（可选的）被抢占的 active_task_id。 */
export const PrioritizeQueuedChatTaskResponseSchema:
  z.ZodType<PrioritizeQueuedChatTaskResponse> = z.object({
    task_id: z.string(),
    active_task_id: z.string().optional(),
  }).loose();

export const EMPTY_PRIORITIZE_QUEUED_CHAT_TASK_RESPONSE:
  PrioritizeQueuedChatTaskResponse = { task_id: "" };

/** Mirrors web's ReorderQueuedChatTasksResponseSchema (packages/core/api/schemas.ts:3290). */
export const ReorderQueuedChatTasksResponseSchema:
  z.ZodType<ReorderQueuedChatTasksResponse> = z.object({
    queued_tasks: ChatQueuedTasksSchema,
  }).loose();

export const EMPTY_REORDER_QUEUED_CHAT_TASKS_RESPONSE:
  ReorderQueuedChatTasksResponse = { queued_tasks: [] };

/**
 * Chat wakeup row schema — single malformed row drops cleanly rather than
 * failing the conversation's wakeup strip or sheet (web schemas.ts:3203-3256).
 */
export const ChatWakeupSchema: z.ZodType<ChatWakeup> = z.object({
  id: z.string().min(1),
  chat_session_id: z.string().min(1),
  chat_session_title: z.string().optional().catch(undefined),
  project_id: z.string().nullable().optional().catch(undefined),
  project_title: z.string().optional().catch(undefined),
  is_project_main: z.boolean().optional().catch(undefined),
  agent_id: z.string().default(""),
  title: z.string().default(""),
  instruction: z.string().default(""),
  kind: z.enum(["condition", "at", "check"]),
  condition: z.record(z.string(), z.unknown()).nullish().catch(undefined),
  progress: z
    .object({
      ready: z.number().default(0),
      total: z.number().default(0),
      items: z
        .array(
          z.object({
            issue_id: z.string(),
            identifier: z.string(),
            title: z.string().default(""),
            status: z.string().default(""),
            satisfied: z.boolean().default(false),
            blocked: z.boolean().optional(),
          }).loose(),
        )
        .default([]),
    })
    .loose()
    .nullish()
    .catch(undefined),
  interval_seconds: z.number().nullable().default(null),
  fire_at: z.string().nullable().default(null),
  next_eval_at: z.string().default(""),
  expires_at: z.string().default(""),
  status: z.enum(["active", "fired", "expired", "cancelled", "failed"]),
  end_reason: z.string().nullable().default(null),
  ended_at: z.string().nullable().default(null),
  check_count: z.number().default(0),
  last_check_note: z.string().nullable().default(null),
  last_checked_at: z.string().nullable().default(null),
  last_task_id: z.string().nullable().default(null),
  last_task_status: z.string().optional().catch(undefined),
  last_fired_at: z.string().nullable().default(null),
  last_error: z.string().nullable().default(null),
  source_message_id: z.string().nullable().default(null),
  source_task_id: z.string().nullable().default(null),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const ChatWakeupListSchema = z.array(z.unknown()).transform((rows) =>
  rows.flatMap((row) => {
    const parsed = ChatWakeupSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  }),
);

export const EMPTY_CHAT_WAKEUP_LIST: ChatWakeup[] = [];

/** Per-user pinned quick-agent entry (`GET/POST /api/chat/pinned-agents`). */
export const ChatPinnedAgentSchema: z.ZodType<ChatPinnedAgent> = z.object({
  agent_id: z.string().min(1),
  position: z.number().default(0),
}).loose();

export const EMPTY_CHAT_PINNED_AGENT: ChatPinnedAgent = {
  agent_id: "",
  position: 0,
};

export const ChatPinnedAgentListSchema = z.array(z.unknown()).transform((rows) =>
  rows.flatMap((row) => {
    const parsed = ChatPinnedAgentSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  }),
);

export const EMPTY_CHAT_PINNED_AGENT_LIST: ChatPinnedAgent[] = [];

/** Aggregate of in-flight chat tasks for the current user in this workspace
 *  (GET /api/chat/pending-tasks) — the IM list's "typing…" indicator source.
 *  Mirrors web's `PendingChatTasksResponse` shape. */
export const PendingChatTasksSchema: z.ZodType<PendingChatTasksResponse> =
  z.object({
    tasks: z
      .array(
        z.object({
          task_id: z.string(),
          status: z.string().default(""),
          chat_session_id: z.string(),
        }).loose(),
      )
      .default([]),
  }).loose();

export const EMPTY_PENDING_CHAT_TASKS: PendingChatTasksResponse = {
  tasks: [],
};

export const SendChatMessageResponseSchema: z.ZodType<SendChatMessageResponse> = z.object({
  queue_after_task_id: z.string().optional().catch(undefined),
  steered: z.boolean().optional().catch(undefined),
  message_created_at: z.string().optional().catch(undefined),
  message_task_id: z.string().optional().catch(undefined),
  message_id: z.string(),
  task_id: z.string(),
  supports_queue: z.boolean().optional(),
  queued: z.boolean().optional().catch(undefined),
  created_at: z.string().default(""),
}).loose();

// Live timeline emitted by the agent runtime while a task is running. Each
// row is one execution step (thinking / tool_use / tool_result / text /
// error). Mirrors web's TaskMessagePayload type and the WS `task:message`
// payload so the mobile cache shape stays interchangeable with web's.
export const TaskMessagePayloadSchema: z.ZodType<TaskMessagePayload> = z.object({
  call_id: z.string().optional().catch(undefined),
  task_id: z.string(),
  issue_id: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  chat_session_id: z.string().optional(),
  seq: z.number().default(0),
  // Enum drift defense: unknown server-side types fall back to "text" so
  // the row still renders (as a plain markdown chunk) instead of crashing
  // the timeline. Matches root CLAUDE.md "Enum drift downgrades, not crashes".
  type: z
    .enum(["text", "thinking", "tool_use", "tool_result", "error"])
    .catch("text"),
  tool: z.string().optional(),
  content: z.string().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  output: z.string().optional(),
  output_truncated: z.boolean().optional().catch(undefined),
  created_at: z.string().optional(),
  details_hidden: z.boolean().optional().catch(undefined),
}).loose();

export const TaskMessageListSchema = z.array(TaskMessagePayloadSchema).default([]);

export const EMPTY_TASK_MESSAGE_LIST: TaskMessagePayload[] = [];

// Context receipt (`GET /api/tasks/:id/context-receipt`, MUL-9013). Lenient:
// unknown enum values pass through as strings, and a malformed row is dropped
// rather than failing the whole receipt.
const ContextReceiptSourceSchema = z.object({
  kind: z.string(),
  name: z.string().optional(),
  bytes: z.number().catch(0),
  sha256: z.string().optional(),
  delivery: z.string().catch(""),
  path: z.string().optional(),
  load: z.string().catch("unverified"),
  verified_version: z.string().optional(),
  parent: z.string().optional(),
}).loose();

const ContextReceiptSchema = z.object({
  schema_version: z.number().catch(1),
  runtime: z.string().catch(""),
  runtime_version: z.string().optional(),
  model: z.string().optional(),
  prompt_bytes: z.number().catch(0),
  brief_bytes: z.number().catch(0),
  brief_delivery: z.string().catch(""),
  resumed_session: z.boolean().catch(false),
  fresh_retry: z.boolean().optional().catch(undefined),
  mcp_servers: z.array(z.string()).catch([]),
  sources: z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((row) => {
        const parsed = ContextReceiptSourceSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
}).loose();

export const TaskContextReceiptResponseSchema = z.object({
  receipt: ContextReceiptSchema.nullable().catch(null),
  recorded_at: z.string().optional(),
}).loose();

export const EMPTY_TASK_CONTEXT_RECEIPT_RESPONSE: TaskContextReceiptResponse = {
  receipt: null,
};

// =====================================================
// Interactive Issue Tree (`GET /api/issues/:id/tree`)
// =====================================================

export const IssueTreeNodeSchema: z.ZodType<IssueTreeNode> = z
  .object({
    id: z.string().min(1),
    workspace_id: z.string().default(""),
    number: z.number().default(0).catch(0),
    identifier: z.string().default(""),
    title: z.string().default(""),
    status: z.string().default("todo"),
    status_category: z
      .enum([
        "backlog",
        "todo",
        "in_progress",
        "in_review",
        "done",
        "blocked",
        "cancelled",
      ])
      .optional()
      .catch(undefined),
    status_name: z.string().optional().catch(undefined),
    priority: z
      .enum(["urgent", "high", "medium", "low", "none"])
      .default("none")
      .catch("none"),
    assignee_type: z
      .enum(["member", "agent", "squad"])
      .nullable()
      .default(null)
      .catch(null),
    assignee_id: z.string().nullable().default(null).catch(null),
    parent_issue_id: z.string().nullable().default(null).catch(null),
    project_id: z.string().nullable().default(null).catch(null),
    stage: z.number().nullable().default(null).catch(null),
  })
  .loose() as unknown as z.ZodType<IssueTreeNode>;

/** Per-item lenient parse: one drifted node drops cleanly instead of breaking the whole tree. */
export const IssueTreeResponseSchema: z.ZodType<IssueTreeResponse> = z
  .object({
    root_id: z.string().default(""),
    current_id: z.string().default(""),
    nodes: z
      .array(z.unknown())
      .default([])
      .catch([])
      .transform((items) =>
        items.flatMap((item) => {
          const parsed = IssueTreeNodeSchema.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    truncated: z.boolean().default(false).catch(false),
    truncated_reason: z.string().optional().catch(undefined),
    max_depth: z.number().optional().catch(undefined),
  })
  .loose() as unknown as z.ZodType<IssueTreeResponse>;

export const EMPTY_ISSUE_TREE_RESPONSE: IssueTreeResponse = {
  root_id: "",
  current_id: "",
  nodes: [],
  truncated: false,
};

// =====================================================
// Search (issues + projects)
// =====================================================
// Mirrors SearchIssueResult / SearchProjectResult in packages/core/types/api.ts.
// Web does not currently route search responses through parseWithFallback, so
// the schemas live mobile-side. Promote to core when web adopts the same
// defense.
//
// match_source is the server's hint of which field matched. Enum-drift defense
// (root CLAUDE.md "Enum drift downgrades, not crashes"): unknown values fall
// back to "title" so the row still renders without a snippet line.

const SearchIssueResultSchema = IssueSchema.safeExtend({
  match_source: z.enum(["title", "description", "comment"]).catch("title"),
  matched_snippet: z.string().optional(),
});

export const SearchIssuesResponseSchema = z.object({
  issues: z.array(SearchIssueResultSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_SEARCH_ISSUES_RESPONSE: SearchIssuesResponse = {
  issues: [],
  total: 0,
};

const SearchProjectResultSchema = ProjectSchema.safeExtend({
  match_source: z.enum(["title", "description"]).catch("title"),
  matched_snippet: z.string().optional(),
});

export const SearchProjectsResponseSchema = z.object({
  projects: z.array(SearchProjectResultSchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_SEARCH_PROJECTS_RESPONSE: SearchProjectsResponse = {
  projects: [],
  total: 0,
};

// =====================================================
// Agent tasks (per-issue runs, active + history)
// =====================================================
// Mirrors AgentTask in packages/core/types/agent.ts. Backend handlers:
//   GET  /api/issues/{id}/active-task → { tasks: AgentTask[] } (may be empty)
//   GET  /api/issues/{id}/task-runs   → AgentTask[]
// Lenient on every field — status / kind / failure_reason all use `.catch()`
// so a future server-side enum value renders a generic fallback rather than
// crashing the row (root CLAUDE.md "Enum drift downgrades, not crashes").

// Accountable-human provenance for a run (MUL-4302 §9, web
// `packages/views/issues/components/attribution-badge.tsx`). The server owns
// the `source` vocabulary and may add levels, so it stays a free `string` —
// an unknown value degrades to its raw label rather than failing the parse
// (lib/task-attribution.ts `attributionSourceLabelKey` returns null for it).
// Every member is optional, including `attribution` itself: older backends
// don't send the object at all, and a task whose human never resolved comes
// back with `initiator` absent. A bare `z` object strips unknown keys, which
// is exactly why this has to be declared — without it the payload arrives but
// the parsed task drops it.
const AttributionUserSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  email: z.string().optional(),
  avatar_url: z.string().optional(),
}).loose();

export const TaskAttributionSchema: z.ZodType<TaskAttribution> = z.object({
  source: z.string().default(""),
  // Core declares `precise` required, so a missing flag defaults to `true`
  // (confident). Behaviourally identical to leaving it undefined: the only
  // reader is `isAttributionUncertain`, which tests `precise === false`.
  precise: z.boolean().default(true),
  initiator: AttributionUserSchema.optional(),
  originator: AttributionUserSchema.optional(),
  evidence: z.object({ kind: z.string(), ref_id: z.string() }).loose().optional(),
  rule_version_id: z.string().optional(),
  delegated_from_task_id: z.string().optional(),
  retry_of_task_id: z.string().optional(),
  rerun_of_task_id: z.string().optional(),
  requested_at: z.string().optional().catch(undefined),
}).loose();

// Optional string-id list that degrades to "absent" when the server sends
// something else. Mirrors core's `OptionalStringArraySchema`
// (packages/core/api/schemas.ts:1371-1377): a malformed list costs the row the
// one figure it feeds, never the whole task.
const OptionalStringArraySchema = z.preprocess(
  (value) =>
    Array.isArray(value) && value.every((item) => typeof item === "string")
      ? value
      : undefined,
  z.array(z.string()).optional(),
);

// Same "absent rather than wrong" rule for a single optional string / boolean.
// A server that sends `can_supplement: "true"` (a string, which Go's encoding
// would never do — but a proxy or a hand-rolled client could) must not make the
// composer offer to steer a turn: the capability check would then be decided by
// JavaScript truthiness instead of the server's own contract.
const OptionalStringSchema = z.preprocess(
  (value) => (typeof value === "string" ? value : undefined),
  z.string().optional(),
);

const OptionalBooleanSchema = z.preprocess(
  (value) => (typeof value === "boolean" ? value : undefined),
  z.boolean().optional(),
);

// One (provider, model) slice of a run's token usage. Mirrors core's
// `TaskUsageSchema` (packages/core/api/schemas.ts:1383-1391).
//
// This is a DECLARED parse rather than leaving the field to `AgentTaskSchema`'s
// `.loose()` passthrough, because the two are not equivalent here: `.loose()`
// hands `task.usage` to the cost math exactly as the server sent it, so one
// malformed slice (`input_tokens: "12"`, a null entry) reaches `estimateCost`
// and turns every usage figure on the surface into `NaN` — a corruption that
// spreads silently through the totals the user reads. Declaring the shape with
// per-field defaults means a slice missing one counter still prices on the
// counters it does have, which is core's stated rule ("0 rather than failing
// the row").
const TaskUsageSchema = z.object({
  provider: z.string().optional(),
  model: z.string().default(""),
  input_tokens: z.number().default(0),
  output_tokens: z.number().default(0),
  cache_read_tokens: z.number().default(0),
  cache_write_tokens: z.number().default(0),
  cost_usd_ticks: z.number().optional(),
  credits_micros: z.number().optional().catch(undefined),
}).loose();

export const TaskUsageResponseSchema: z.ZodType<{ usage: TaskUsage[] }> = z
  .object({
    usage: z.array(TaskUsageSchema).catch([]),
  })
  .loose();

export const EMPTY_TASK_USAGE_RESPONSE: { usage: TaskUsage[] } = { usage: [] };

export const AgentTaskSchema: z.ZodType<AgentTask> = z.object({
  id: z.string(),
  agent_id: z.string().default(""),
  runtime_id: z.string().default(""),
  issue_id: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  issue_identifier: z.string().optional().catch(undefined),
  issue_title: z.string().optional().catch(undefined),
  status: z
    .enum([
      "queued",
      "dispatched",
      "waiting_local_directory",
      // A retry parked until `fire_at` (migration 128, `CreateRetryTask`). It
      // is parsed rather than collapsed into `queued`: the two mean different
      // things on screen ("waiting in line" vs "waiting out a backoff"), web's
      // execution log gives the row a different tone, and web leaves only
      // `deferred` out of its "has this been run" count. The `.catch` below
      // still degrades any FUTURE status this build does not know to `queued`
      // — that is the API-compatibility path, and it must not swallow a status
      // the client can actually name.
      "deferred",
      "running",
      "completed",
      "failed",
      "cancelled",
    ])
    .catch("queued"),
  priority: z.number().default(0),
  dispatched_at: z.string().nullable().default(null),
  started_at: z.string().nullable().default(null),
  completed_at: z.string().nullable().default(null),
  transcript_purged_at: z.string().nullable().optional().catch(undefined),
  transcript_purged_by: z.string().optional().catch(undefined),
  result: z.unknown().default(null),
  error: z.string().nullable().default(null),
  // Backend uses empty string ("") as the "not failed" sentinel (Go
  // `omitempty` on a custom string-typed enum). Normalize that to `undefined`
  // so downstream truthy checks (`if (task.failure_reason)`) don't have to
  // special-case both null/undefined AND "".
  //
  // Open string, NOT a closed enum (iteration 270). The server's taxonomy
  // (`server/pkg/taskfailure`) has 22 canonical values plus the pre-MUL-1949
  // coarse ones still on historical rows, and it keeps growing;
  // `packages/core/types/agent.ts` declares the field as
  // `TaskFailureReason | (string & {}) | ""` for exactly that reason. A
  // six-member enum ending in `.catch("")` rewrote every other value to the
  // empty sentinel, so on this deployment 130 of 134 failed runs (97.0%)
  // reached the UI with no reason at all — the `failureReason.*` labels were
  // already in the bundle, with nothing left to look up. Anything string-like
  // survives; only a non-string degrades, and it degrades to "no reason"
  // rather than costing the row.
  failure_reason: z
    .unknown()
    .transform((v) => (typeof v === "string" && v !== "" ? v : undefined)),
  cancelled_by_comment_change: OptionalBooleanSchema,
  reassigned_to_task_id: OptionalStringSchema,
  reassigned_to_agent_id: OptionalStringSchema,
  // Who stopped a cancelled run (MYS iteration 270). The wire value is open
  // (`packages/core/types/agent.ts` `TaskCancellationActor`) and the field is
  // absent on older rows and on cancellations recorded without an actor, so
  // the whole object stays optional and each member stays optional. A
  // partially-populated actor is kept rather than dropped: `type` alone still
  // says "the system did this", which is the distinction the UI needs, and
  // the label layer refuses to print a name it does not have.
  cancelled_by: z
    .object({
      type: z.string().optional(),
      id: z.string().optional(),
      name: z.string().optional(),
    })
    .optional()
    .catch(undefined)
    .transform((v) => (v && typeof v.type === "string" ? { ...v, type: v.type } : undefined)),
  created_at: z.string().default(""),
  chat_session_id: z.string().optional(),
  autopilot_run_id: z.string().optional(),
  squad_id: OptionalStringSchema,
  is_leader_task: OptionalBooleanSchema,
  doc_id: OptionalStringSchema,
  doc_thread_id: OptionalStringSchema,
  parent_task_id: z.string().optional(),
  attempt: z.number().optional(),
  trigger_comment_id: z.string().optional(),
  trigger_summary: z.string().optional(),
  kind: z.enum(["comment", "autopilot", "chat", "quick_create", "direct"]).optional().catch("direct"),
  work_dir: z.string().optional(),
  // The path a reader may actually see. `work_dir` stays clipboard-only (it is
  // an absolute path on someone's machine); `relative_work_dir` is the
  // workspace-relative form the transcript panel prints
  // (packages/core/types/agent.ts:360-377).
  relative_work_dir: z.string().optional(),
  // Present only on runs whose agent left a branch behind. This backend does
  // not send it today (verified against GET /api/issues/:id/task-runs); the
  // parse is declared so an upgraded backend starts rendering it with no
  // client change, and the panel's row stays conditional either way.
  branch_name: z.string().optional(),
  // Assigner's handoff note (MUL-3375) — also a trigger signal: a run carrying
  // one reads as a direct assignment rather than the generic initial run.
  handoff_note: z.string().optional(),
  // The wakeup rule that started this run (MYS-2023). Optional, and read
  // conditionally: absent on every task no rule started. It is the second
  // half of the "is this issue still going to be worked on" test for a
  // `deferred` task — `deferred` + a wakeup means the rule will fire, so the
  // row counts as queued; `deferred` alone does not. See
  // `packages/core/issues/surface/issue-activity.ts`.
  wakeup_id: z.string().optional(),
  // Comment coverage. `coalesced_comment_ids` excludes the newest trigger, so
  // the planned coverage is its union with `trigger_comment_id`;
  // `delivered_comment_ids` is the authoritative receipt once claimed. Both
  // degrade independently — a malformed one must cost the row its coverage
  // figure, not erase the task (core's rule for these additive fields).
  coalesced_comment_ids: OptionalStringArraySchema,
  delivered_comment_ids: OptionalStringArraySchema,
  attribution: TaskAttributionSchema.optional(),
  // This run's own token consumption, one entry per (provider, model). Only
  // the issue execution-log endpoint hydrates it — the per-agent task list
  // omits the field entirely (verified against both endpoints), which is why
  // the transcript chip is present on runs opened from an issue and absent on
  // runs opened from an agent's activity tab.
  usage: z.array(TaskUsageSchema).optional().catch(undefined),
  // Steering metadata (iteration 298). `.loose()` would pass these through
  // anyway, but they are DECLARED because the failure mode of a silent
  // passthrough is asymmetric: a malformed `can_supplement: "true"` (string)
  // reaching `isSteerableTask` is truthy-adjacent and would offer "add to
  // running turn" for a turn the server will refuse. `z.boolean()` with no
  // `.catch` is wrong the other way (it would fail the whole row), so each
  // degrades to "absent" — the same state an older server produces, which
  // `isSteerableTask` already reads as "not steerable".
  supplement_capability: OptionalStringSchema,
  supplement_comment_ids: OptionalStringArraySchema,
  can_supplement: OptionalBooleanSchema,
}).loose();

export const AgentTaskListSchema = z.array(AgentTaskSchema).default([]);

export const ReassignTaskResponseSchema: z.ZodType<ReassignTaskResponse> = z
  .object({
    cancelled_task: AgentTaskSchema,
    task: AgentTaskSchema,
    coalesced: z.boolean().default(false),
    assignee_updated: z.boolean().default(false),
  })
  .loose();

export const TaskTranscriptPurgeSchema: z.ZodType<TaskTranscriptPurge> = z
  .object({
    transcript_purged_at: z.string().nullable().catch(null),
    transcript_purged_by: z.string().catch(""),
    messages_deleted: z.number().catch(0),
  })
  .loose();

export const EMPTY_TASK_TRANSCRIPT_PURGE: TaskTranscriptPurge = {
  transcript_purged_at: null,
  transcript_purged_by: "",
  messages_deleted: 0,
};

// Per-agent daily activity for the last 30 days, anchored on completed_at.
// Mirrors AgentActivityBucket in packages/core/types/agent.ts:195-200, fed by
// GET /api/agent-activity-30d. Lenient — numeric fields default so a missing
// count renders the sparkline flat rather than crashing it.
export const AgentActivityBucketSchema: z.ZodType<AgentActivityBucket> = z.object({
  agent_id: z.string().default(""),
  bucket_at: z.string().default(""),
  task_count: z.number().default(0),
  failed_count: z.number().default(0),
}).loose();

export const AgentActivityBucketListSchema = z
  .array(AgentActivityBucketSchema)
  .default([]);

export const EMPTY_AGENT_ACTIVITY_BUCKET_LIST: AgentActivityBucket[] = [];

// 30-day total run count per agent, feeding the agents-list RUNS sort.
// Mirrors AgentRunCount in packages/core/types/agent.ts:202-205, fed by
// GET /api/agent-run-counts. Lenient — a missing count reads as "no runs",
// which sorts the agent to the bottom rather than dropping the row.
export const AgentRunCountSchema: z.ZodType<AgentRunCount> = z.object({
  agent_id: z.string().default(""),
  run_count: z.number().default(0),
}).loose();

export const AgentRunCountListSchema = z.array(AgentRunCountSchema).default([]);

export const EMPTY_AGENT_RUN_COUNT_LIST: AgentRunCount[] = [];

// Privacy-safe display summary from GET /api/working-agents — one row per
// user-authored agent holding at least one RUNNING issue task. Mirrors
// WorkspaceWorkingAgent in packages/core/types/agent.ts:211-220. `issue_ids`
// is the narrowed set of issues this agent's running tasks reference, which is
// what lets a caller intersect the projection with the rows it is showing.
// Lenient: a row missing its id carries no usable key (it could not be
// matched to an agent, and the avatar stack would render a blank chip), so
// the id defaults to "" and the caller filters those out rather than
// rendering a nameless entry.
export const WorkspaceWorkingAgentSchema: z.ZodType<WorkspaceWorkingAgent> =
  z.object({
    id: z.string().default(""),
    name: z.string().default(""),
    avatar_url: z.string().nullable().default(null),
    running_task_count: z.number().default(0),
    issue_ids: z.array(z.string()).default([]),
  }).loose();

export const WorkspaceWorkingAgentListSchema = z
  .array(WorkspaceWorkingAgentSchema)
  .default([]);

export const EMPTY_WORKSPACE_WORKING_AGENT_LIST: WorkspaceWorkingAgent[] = [];

// Per-actor assignment frequency for the current user, feeding the assignee
// picker's usage sort. Mirrors AssigneeFrequencyEntry in
// packages/core/types/activity.ts, fed by GET /api/assignee-frequency. The
// server already returns the rows sorted by frequency DESC; the client
// re-sorts anyway so the order survives a server that stops doing so.
// Lenient — a row missing either identifier carries no usable key and is
// dropped by the lookup builder rather than sorting every actor to zero.
export const AssigneeFrequencyEntrySchema: z.ZodType<AssigneeFrequencyEntry> =
  z.object({
    assignee_type: z.string().default(""),
    assignee_id: z.string().default(""),
    frequency: z.number().default(0),
  }).loose();

export const AssigneeFrequencyListSchema = z
  .array(AssigneeFrequencyEntrySchema)
  .default([]);

export const EMPTY_ASSIGNEE_FREQUENCY_LIST: AssigneeFrequencyEntry[] = [];

export const ActiveTasksResponseSchema = z.object({
  tasks: z.array(AgentTaskSchema).default([]),
}).loose();

export interface ActiveTasksResponse {
  tasks: AgentTask[];
}

export const EMPTY_AGENT_TASK_LIST: AgentTask[] = [];
export const EMPTY_ACTIVE_TASKS_RESPONSE: ActiveTasksResponse = { tasks: [] };

// POST /api/agents/:id/cancel-tasks → { cancelled: N }. Drift fallback is an
// explicit zero so a mismatched backend degrades to "no active tasks" rather
// than an unactionable error (web parity: agent-row-actions handleCancelTasks).
export const CancelAgentTasksResponseSchema = z.object({
  cancelled: z.number().default(0),
}).loose();

export interface CancelAgentTasksResponse {
  cancelled: number;
}

export const EMPTY_CANCEL_AGENT_TASKS_RESPONSE: CancelAgentTasksResponse = {
  cancelled: 0,
};

// =====================================================
// Issue subscriptions
// =====================================================
// Who is subscribed to an issue and why (`reason`). Server-driven and
// open-ended (core/types/subscriber.ts): `delegated` means an agent created
// the issue on the member's behalf — the UI must explain that subscription.
// Treat an unrecognised reason as a direct subscription rather than dropping
// the row, matching core's policy.

export const IssueSubscriberSchema = z.object({
  issue_id: z.string(),
  user_type: z.string(),
  user_id: z.string(),
  reason: z.string().default("manual"),
  created_at: z.string(),
}).loose();

export const IssueSubscriberListSchema = z
  .array(IssueSubscriberSchema)
  .default([]);

export const EMPTY_ISSUE_SUBSCRIBER_LIST: IssueSubscriber[] = [];

// Subscribe / unsubscribe mutations answer the *resulting* state
// (`{"subscribed": true}`), and core's client discards it. Mobile keeps it so
// tests can assert the caller-visible transition without a follow-up fetch.
export const SubscribeStatusSchema = z
  .object({ subscribed: z.boolean().default(false) })
  .loose();

export interface SubscribeStatusResponse {
  subscribed: boolean;
}

// Batch issue write endpoints answer a count (`{"updated": N}` /
// `{"deleted": N}`). Both handlers skip per-issue failures with `continue` and
// report the count they actually committed, so this number is the ONLY thing
// that tells a full write from a partial one — and the UI now branches on it
// (`lib/batch-write-outcome.ts`).
//
// The count is therefore nullable, and the sentinel is `null`, not `0`. With a
// `0` sentinel a response the client cannot read (schema drift, a renamed
// field, a proxy's error envelope) would parse to "committed 0 of N" — the
// client inventing a partial-failure claim the server never made. `null` says
// the honest thing: no count was read, so make no count-shaped claim. For the
// same reason the field is REQUIRED rather than `.default(0)`: a missing
// `updated` is an unreadable count, not a zero one.
export const BatchUpdateResultSchema = z
  .object({ updated: z.number() })
  .loose();

export interface BatchUpdateResult {
  /** Committed row count, or `null` when the response carried no readable one. */
  updated: number | null;
}

export const UNREAD_BATCH_UPDATE_RESULT: BatchUpdateResult = { updated: null };

export const BatchDeleteResultSchema = z
  .object({ deleted: z.number() })
  .loose();

export interface BatchDeleteResult {
  /** Deleted row count, or `null` when the response carried no readable one. */
  deleted: number | null;
}

export const UNREAD_BATCH_DELETE_RESULT: BatchDeleteResult = { deleted: null };

// =====================================================
// User / Workspace / Inbox / Member / Agent
// =====================================================
// Mobile reads these on every cold start (auth → workspaces → inbox → members
// → agents form the boot sequence). A schema drift in any of them used to
// cascade — getMe failure flushed the user, listWorkspaces failure landed the
// app on the workspace picker with no entries. With parseWithFallback every
// drift downgrades to "stale defaults render", and the user can keep working.
//
// All five are `.loose()` so additive backend fields (`onboarded_at` style
// flags) pass through without breaking parsing. Required identity fields
// (id, slug, etc.) stay required — a response that genuinely lacks them is
// unusable and parseWithFallback should fall back to the empty sentinel.

export const UserSchema: z.ZodType<User> = z.object({
  id: z.string(),
  name: z.string().default(""),
  email: z.string().default(""),
  avatar_url: z.string().nullable().default(null),
  onboarded_at: z.string().nullable().default(null),
  onboarding_questionnaire: z.record(z.string(), z.unknown()).default({}),
  starter_content_state: z.string().nullable().default(null),
  language: z.string().nullable().default(null),
  profile_description: z.string().default(""),
  timezone: z.string().nullable().default(null),
  github_login: z.string().nullable().optional().catch(undefined),
  github_noreply_email: z.string().nullable().optional().catch(undefined),
  git_name: z.string().nullable().optional().catch(undefined),
  git_email: z.string().nullable().optional().catch(undefined),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

// `id: ""` is the sentinel for "drifted / unauthenticated"; downstream code
// that switches on `user.id` will treat empty-string as a logged-out state
// (the auth hook also clears the cache on 401, so this is rarely seen).
export const EMPTY_USER: User = {
  id: "",
  name: "",
  email: "",
  avatar_url: null,
  onboarded_at: null,
  onboarding_questionnaire: {},
  starter_content_state: null,
  language: null,
  profile_description: "",
  timezone: null,
  created_at: "",
  updated_at: "",
};

export const WorkspaceSchema: z.ZodType<Workspace> = z.object({
  id: z.string(),
  name: z.string().default(""),
  slug: z.string().default(""),
  description: z.string().nullable().default(null),
  context: z.string().nullable().default(null),
  settings: z.record(z.string(), z.unknown()).default({}),
  repos: z.array(z.object({ url: z.string() }).loose()).default([]),
  issue_prefix: z.string().default(""),
  avatar_url: z.string().nullable().default(null),
  feature_flags: z.record(z.string(), z.boolean()).optional().catch(undefined),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
  pinned_at: z.string().nullable().optional().catch(null),
}).loose();

export const WorkspacePinnedResponseSchema = z
  .object({
    pinned_at: z.string().nullable().catch(null),
  })
  .loose();

export const WorkspaceListSchema = z.array(WorkspaceSchema).default([]);
export const EMPTY_WORKSPACE_LIST: Workspace[] = [];

/** Pin metadata only — display fields (title / status / icon) are NOT here,
 *  consumers derive them from `issueDetailOptions` / `projectDetailOptions`.
 *  Matches the design in packages/core/types/pin.ts.
 *
 *  `item_type` covers all three types web can pin (`PinnedItemType`): the
 *  previous `enum(["issue","project"]).catch("issue")` rewrote a pinned `view`
 *  into an `issue`, so the row queried the VIEW id as an ISSUE id, 404'd, and
 *  rendered as a dead pin the user was told to delete.
 *
 *  The `.catch("issue")` stays, per "Enum drift downgrades, not crashes": a
 *  type this build has never heard of must not fail the whole array parse (the
 *  fetch would fall back to an EMPTY list and every pin would vanish). The
 *  downgrade is only safe because the row is no longer allowed to delete on a
 *  failed lookup — see `pinned-screen.tsx`, where only a resolved
 *  issue/project/view may be unpinned directly. */
export const PinnedItemSchema: z.ZodType<PinnedItem> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  user_id: z.string().default(""),
  item_type: z.enum(["issue", "project", "view"]).catch("issue"),
  item_id: z.string(),
  position: z.number().default(0),
  created_at: z.string().default(""),
}).loose();

export const PinListSchema = z.array(PinnedItemSchema).default([]);
export const EMPTY_PIN_LIST: PinnedItem[] = [];

/**
 * `details` as the server actually sends it: a flat bag of scalars, whose
 * values are NOT all strings.
 *
 * This was `z.record(z.string(), z.string())`, and that is stricter than the
 * contract. Measured against the live server: an `autopilot_paused`
 * notification carries
 * `{reason: "auto_paused_high_failure_rate", fail_pct: 90.6, total_runs: 235,
 * failed_runs: 213, lookback_seconds: 604800, threshold_min_runs: 50,
 * threshold_fail_ratio: 0.9, autopilot_id: …, autopilot_title: …}` — four
 * numbers among the strings. The old schema rejected the whole ROW, and
 * because `InboxListSchema` is an array whose parse fails as a unit, one such
 * row rejected the entire LIST: `parseWithFallback` then handed back the empty
 * fallback, so a page containing an autopilot notification rendered as "no
 * archived notifications" over a full archive. Silent, and silent in the worst
 * direction — it looked like data loss.
 *
 * Upstream never hit this because its `InboxItemListSchema` omits `details`
 * entirely and passes the key through `.loose()`; this is the mobile-side
 * equivalent of that leniency, kept inside the declared type rather than
 * widening it and the consumers with it.
 *
 * Scalars are coerced to their string form (so a number cannot fail the parse),
 * and a structural value — a nested object or array, which no consumer reads
 * out of this flat map — is dropped rather than allowed to fail the row.
 * Nothing parses these values back into numbers; the one key with behaviour
 * attached, `comment_id`, is a uuid string on the wire and stays byte-identical.
 */
const InboxDetailsSchema = z
  .record(z.string(), z.unknown())
  .nullable()
  .default(null)
  .transform((details) => {
    if (!details) return null;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(details)) {
      if (typeof value === "string") out[key] = value;
      else if (typeof value === "number" || typeof value === "boolean") {
        out[key] = String(value);
      }
    }
    return out;
  });

const InboxItemSchema: z.ZodType<InboxItem> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  // Recipient is always a real actor in the dataset, but defend against
  // either field going missing — mobile's actor lookup tolerates null.
  recipient_type: z.enum(["member", "agent"]).catch("member"),
  recipient_id: z.string().default(""),
  // `actor_type` includes "system" for platform-triggered notifications
  // (packages/core/types/inbox.ts:28). ActorAvatar handles all three plus
  // null. Enum drift falls back to null so the row still renders without an
  // avatar instead of crashing the list.
  actor_type: z
    .enum(["member", "agent", "system"])
    .nullable()
    .catch(null),
  actor_id: z.string().nullable().default(null),
  // `type` discriminates the rendered detail-label. Unknown values pass
  // through as raw strings — `InboxDetailLabel` has a default branch that
  // shows the raw type as fallback (components/inbox/detail-label.tsx).
  type: z.string() as unknown as z.ZodType<InboxItem["type"]>,
  severity: z
    .enum(["action_required", "attention", "info"])
    .catch("info"),
  issue_id: z.string().nullable().default(null),
  issue_identifier: z.string().nullish().catch(null).optional(),
  title: z.string().default(""),
  body: z.string().nullable().default(null),
  issue_status: z.string().nullable().default(null) as unknown as z.ZodType<
    InboxItem["issue_status"]
  >,
  // Projected by the archived-page query (`GET /api/inbox/archived/page`) so
  // the archive's priority filter has something to match on. Optional rather
  // than defaulted: a server that predates the projection omits the key, and
  // "absent" has to stay distinguishable from "the issue has no priority" —
  // `inboxPriorityFilterSupport` reads exactly that difference to decide
  // whether offering a priority filter would lie. `null` here means the
  // server spoke and the answer is "no priority" (issue-less notification, or
  // an issue explicitly set to none).
  issue_priority: z
    .enum(["urgent", "high", "medium", "low", "none"])
    .nullable()
    .catch(null)
    .optional() as unknown as z.ZodType<InboxItem["issue_priority"]>,
  issue_title: z.string().nullish().catch(null).optional(),
  read: z.boolean().default(false),
  archived: z.boolean().default(false),
  created_at: z.string().default(""),
  details: InboxDetailsSchema,
  // Snooze times (MUL-9333). Optional, not defaulted: a server that predates
  // snooze omits both keys, and "absent" has to stay distinguishable from a
  // value — `isInboxItemSnoozed` reads absence as "not snoozed", which would
  // be the same answer for `null`, but keeping the field optional means a
  // future server can tell the client apart from an old one. A malformed time
  // degrades to `null` (not snoozed) rather than failing the row: a bad
  // timestamp must never be the reason a notification disappears from the
  // list.
  snoozed_until: z
    .string()
    .nullish()
    .catch(null)
    .optional() as unknown as z.ZodType<InboxItem["snoozed_until"]>,
  snoozed_at: z
    .string()
    .nullish()
    .catch(null)
    .optional() as unknown as z.ZodType<InboxItem["snoozed_at"]>,
  settled_at: z.string().nullish().catch(null).optional(),
  result_at: z.string().nullish().catch(null).optional(),
}).loose();

export const InboxListSchema = z.array(InboxItemSchema).default([]);
export const EMPTY_INBOX_LIST: InboxItem[] = [];

/**
 * The viewer's snoozed issues (`GET /api/inbox/snoozed`).
 *
 * Degrades in two directions, matching how the rest of this file treats a
 * list of rows the inbox can live without:
 *
 *   - a single bad row is DROPPED, not fatal — one issue with a broken field
 *     must not empty the whole Snoozed tab;
 *   - a body that is not an array at all reads as "nothing snoozed", the
 *     state that hides nothing (the entries stay in the main list until the
 *     server stops sending them).
 *
 * `updates` is coerced rather than required to be a number: it is a count the
 * row renders as text, and a server that one day sends it as a string should
 * not cost the user the entry.
 */
export const SnoozedInboxIssueSchema: z.ZodType<SnoozedInboxIssue> = z.object({
  issue_id: z.string(),
  issue_identifier: z.string().min(1).nullish().catch(null).default(null),
  issue_title: z.string().nullish().catch(null).default(null),
  issue_status: z
    .string()
    .min(1)
    .nullish()
    .catch(null)
    .default(null) as unknown as z.ZodType<SnoozedInboxIssue["issue_status"]>,
  item_id: z.string(),
  snoozed_until: z.string(),
  snoozed_at: z.string(),
  updates: z.coerce.number().int().nonnegative().catch(0).default(0),
  standalone: z.boolean().catch(false).default(false),
}).loose();

/**
 * Per-element, not whole-array: `z.array(...)` fails AS A UNIT, so one bad
 * entry would blank the tab over every entry the server still holds. Each row
 * is parsed on its own and dropped when it cannot be read — the same
 * degradation `InboxDetailsSchema` above applies for the same reason.
 */
export const SnoozedInboxListSchema = z
  .unknown()
  .transform((raw) => {
    if (!Array.isArray(raw)) return [];
    const rows: SnoozedInboxIssue[] = [];
    for (const entry of raw) {
      const parsed = SnoozedInboxIssueSchema.safeParse(entry);
      if (parsed.success) rows.push(parsed.data);
    }
    return rows;
  })
  .catch([]);

export const EMPTY_SNOOZED_INBOX: SnoozedInboxIssue[] = [];

/**
 * `POST /api/inbox/:id/snooze` and `/unsnooze` responses. Both name the issue
 * they acted on; snooze also reports the time it settled on, because the
 * server may round or clamp the one that was asked for.
 */
export const SnoozeInboxResponseSchema = z.object({
  issue_id: z.string(),
  // `.default(null)` after `.nullish()`: nullish yields `undefined` for an
  // absent key, and `.catch` never runs on a value that parsed. Without the
  // default the field would be missing rather than explicitly null.
  snoozed_until: z.string().nullish().catch(null).default(null),
}).loose();

export const UnsnoozeInboxResponseSchema = z.object({
  issue_id: z.string(),
  count: z.number().int().nonnegative().optional(),
  discarded: z.number().int().nonnegative().optional(),
}).loose();

/**
 * `POST /api/inbox/issues/{issueId}/snooze` (MUL-11141).
 * Strict on `created`: validation failure falls back to `created: false` at
 * the API layer so Undo never discards real inbox notifications by mistake.
 */
export const SnoozeInboxIssueSchema: z.ZodType<SnoozeInboxIssueResponse> = z
  .object({
    issue_id: z.string().min(1),
    item_id: z.string().min(1),
    snoozed_until: z.string().min(1),
    count: z.number().int().nonnegative(),
    created: z.boolean(),
  })
  .loose();

/** `POST /api/inbox/issues/{issueId}/unsnooze` (MUL-11141). */
export const UnsnoozeInboxIssueSchema: z.ZodType<UnsnoozeInboxIssueResponse> = z
  .object({
    issue_id: z.string().min(1),
    count: z.number().int().nonnegative(),
    discarded: z.number().int().nonnegative(),
  })
  .loose();

/**
 * `GET /api/issues/subscribed` — current member's subscribed issue IDs.
 * Canonical server payload is `{ issue_ids: string[] }`; degrades non-string
 * elements out and tolerates a bare array defensively.
 */
export const SubscribedIssueIdsSchema = z
  .union([
    z
      .object({
        issue_ids: z.array(z.unknown()),
      })
      .loose()
      .transform((obj) =>
        obj.issue_ids.filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    z
      .array(z.unknown())
      .transform((ids) =>
        ids.filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
  ]);
export const EMPTY_SUBSCRIBED_ISSUE_IDS: string[] = [];

/**
 * `GET /api/squads/involved` — squad IDs behind the viewer's "my agents"
 * relation (squads led by an owned agent or otherwise involving the viewer).
 * Fail-closed: an empty fallback would silently hide every squad row under
 * the filter, so a body lacking `squad_ids` fails parsing (mirrors web
 * `InvolvedSquadIdsSchema`, packages/core/api/schemas.ts:4153).
 */
export const InvolvedSquadIdsSchema = z
  .object({
    squad_ids: z
      .array(z.unknown())
      .transform((ids) =>
        ids.filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
  })
  .loose();

/**
 * `POST /api/cli-login-code` — one-time CLI remote login code bound to the
 * PKCE S256 challenge. Fail-closed: without a code the UI reports an error.
 */
export const CliLoginCodeResponseSchema: z.ZodType<CliLoginCodeResponse> = z
  .object({
    code: z.string().default(""),
    expires_in: z.number().int().nonnegative().default(0),
  })
  .loose();

export const EMPTY_CLI_LOGIN_CODE_RESPONSE: CliLoginCodeResponse = {
  code: "",
  expires_in: 0,
};

/**
 * `GET /api/me/github/connect` — personal GitHub OAuth connect URL response.
 * Mirrors `packages/core/api/schemas.ts` `GitHubConnectResponseSchema`.
 */
export const PersonalGitHubConnectResponseSchema = z
  .object({
    connection_id: z.string().optional(),
    url: z.string().optional(),
    configured: z.boolean().default(false),
  })
  .loose();

/**
 * One page of `GET /api/inbox/archived/page`. Mirrors web's
 * `ArchivedInboxPageSchema` (packages/core/api/schemas.ts) including its
 * cross-field refinement, which is not decoration: `has_more` and
 * `next_cursor` are two spells of one fact, and a response where they
 * disagree is one the client cannot act on — "more" with no cursor renders a
 * load-more that can never load, and a cursor under `has_more: false` would
 * have the client throw away the rest of the archive. Rejecting the page lets
 * `parseWithFallback` degrade it to the caller's fallback instead of
 * rendering a truncated list that looks complete.
 */
export const ArchivedInboxPageSchema = z
  .object({
    items: z.array(InboxItemSchema).default([]),
    next_cursor: z.string().min(1).nullable(),
    has_more: z.boolean(),
  })
  .refine(
    (page) =>
      page.has_more === (page.next_cursor !== null) &&
      (!page.has_more || page.items.length > 0),
  )
  .transform((page) => ({
    items: page.items,
    nextCursor: page.next_cursor,
    hasMore: page.has_more,
  }));

/**
 * `GET /api/inbox/archived/facets`. The counts are what the filter menu
 * prints, so a missing or negative one is drift the menu must not show —
 * `.nonnegative()` plus a whole-object parse means a malformed body falls
 * back to "no facets" and the menu renders its own loading/error state
 * rather than counts that add up to nothing.
 */
export const ArchivedInboxFacetsSchema = z
  .object({
    statuses: z.record(z.string(), z.number().int().nonnegative()),
    priorities: z.record(z.string(), z.number().int().nonnegative()),
    actors: z.record(z.string(), z.number().int().nonnegative()),
    unread_count: z.number().int().nonnegative(),
  })
  .transform((facets) => ({
    statuses: facets.statuses,
    priorities: facets.priorities,
    actors: facets.actors,
    unreadCount: facets.unread_count,
  }));

/**
 * A workspace member (iteration 309 — guests).
 *
 * `role` is parsed as a plain string, exactly as web does
 * (`web/main:packages/core/api/schemas.ts:4923`). It used to be
 * `z.enum(["owner","admin","member"]).catch("member")`, which did two harmful
 * things at once on the live deployment (`workspace_guests: true`):
 *
 *   - a **guest** was silently relabelled a **member** — a seatless visitor
 *     shown as a seat-holder, sorted into the seated tier, and offered
 *     member-only affordances;
 *   - any role the client had not heard of collapsed to the same `"member"`,
 *     so the coercion was indistinguishable from a role the server really sent.
 *
 * A string keeps the server's answer intact and pushes the narrowing to the
 * places that actually branch on a role (`member-guards`, the row menus), where
 * an unknown value reads as "the most restrictive role" instead of "member".
 *
 * `project_ids` is the projects a guest can see — the server sends it for
 * guests only, so it stays optional: absent means "not a guest" (or an older
 * server), never "sees nothing".
 *
 * The `as MemberRole` transform is the one cast here, and it is deliberate: the
 * schema's contract is "keep whatever the server said" (web's `z.string()`),
 * while the interface's contract is "this is a role the UI has a rule for". The
 * four known roles are all real; anything else is a role this build predates,
 * and keeping it verbatim lets the guards fall through to their restrictive
 * branch instead of silently promoting it to `member`.
 */
export const MemberWithUserSchema: z.ZodType<MemberWithUser> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  user_id: z.string().default(""),
  role: z
    .string()
    .default("member")
    .transform((role) => role as MemberRole),
  created_at: z.string().default(""),
  name: z.string().default(""),
  email: z.string().default(""),
  avatar_url: z.string().nullable().default(null),
  project_ids: z.array(z.string()).optional(),
}).loose();

export const MemberListSchema = z.array(MemberWithUserSchema).default([]);
export const EMPTY_MEMBER_LIST: MemberWithUser[] = [];

export const InvitationSchema: z.ZodType<Invitation> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  inviter_id: z.string().default(""),
  invitee_email: z.string().default(""),
  invitee_user_id: z.string().nullable().default(null),
  // Same "keep the server's answer" contract as MemberWithUserSchema's role.
  role: z
    .string()
    .default("member")
    .transform((role) => role as MemberRole),
  status: z
    .enum(["pending", "accepted", "declined", "expired"])
    .catch("pending")
    .default("pending"),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
  expires_at: z.string().default(""),
  inviter_name: z.string().optional(),
  inviter_email: z.string().optional(),
  workspace_name: z.string().optional(),
  /** The projects a guest invitation grants (present for guest invitations). */
  project_ids: z.array(z.string()).optional(),
}).loose();

export const EMPTY_INVITATION: Invitation = {
  id: "",
  workspace_id: "",
  inviter_id: "",
  invitee_email: "",
  invitee_user_id: null,
  role: "member",
  status: "pending",
  created_at: "",
  updated_at: "",
  expires_at: "",
};

export const InvitationListSchema = z.array(InvitationSchema).default([]);
export const EMPTY_INVITATION_LIST: Invitation[] = [];

/**
 * A workspace share link (iteration 305).
 *
 * Two fields carry deliberate looseness and both come from the live server:
 *
 *   - `expires_at` / `max_uses` are nullable rather than optional because the
 *     API sends them with `omitempty`, and "no cap" must stay distinguishable
 *     from "zero". `.nullable().default(null)` handles both a missing key and
 *     an explicit null — an old backend and a new one mean the same thing here.
 *   - `role` stays `z.string()`. The server stores and returns whatever role
 *     the row holds (`guest` already exists behind a flag); narrowing it to
 *     `MemberRole` would relabel an admin link as a member one. The UI narrows
 *     for its own picker via `shareLinkRoleOption`.
 *
 * `use_count` is coerced from a number and floored: a malformed negative would
 * otherwise print as "-3 uses".
 */
export const ShareLinkSchema: z.ZodType<ShareLink> = z
  .object({
    id: z.string(),
    workspace_id: z.string().default(""),
    code: z.string().default(""),
    created_by: z.string().default(""),
    role: z.string().default("member"),
    expires_at: z.string().nullable().default(null),
    max_uses: z.number().nullable().default(null),
    use_count: z.number().default(0),
    is_active: z.boolean().default(true),
    created_at: z.string().default(""),
    creator_name: z.string().optional(),
    creator_email: z.string().optional(),
  })
  .loose();

export const ShareLinkListSchema = z.array(ShareLinkSchema).default([]);
export const EMPTY_SHARE_LINK_LIST: ShareLink[] = [];

/**
 * The unauthenticated pre-join preview.
 *
 * `workspace_slug` is required rather than defaulted: the landing page's whole
 * job after a successful join is navigating into that workspace, and a preview
 * without a slug cannot do it. Falling back to `""` would render a "join" card
 * whose confirmation goes nowhere.
 */
export const ShareLinkInfoSchema: z.ZodType<ShareLinkInfo> = z
  .object({
    workspace_name: z.string().default(""),
    workspace_slug: z.string().default(""),
    creator_name: z.string().optional(),
    role: z.string().default("member"),
  })
  .loose();

export const JoinShareLinkResultSchema: z.ZodType<JoinShareLinkResult> = z
  .object({
    member: MemberWithUserSchema,
    workspace_id: z.string().default(""),
    workspace_slug: z.string().default(""),
  })
  .loose();

/**
 * The pre-join preview's fallback.
 *
 * Deliberately carries an EMPTY name and slug rather than a plausible-looking
 * one: schema drift must render as "we could not load this invite", never as a
 * card inviting the user into a workspace called "". `workspace_name === ""`
 * is what the landing page branches on.
 */
export const EMPTY_SHARE_LINK_INFO: ShareLinkInfo = {
  workspace_name: "",
  workspace_slug: "",
  role: "member",
};

/**
 * The join response's fallback.
 *
 * Same reasoning as above, one step sharper: `workspace_slug === ""` is the
 * only signal that the join response was unreadable, and the landing page
 * refuses to navigate on it (a navigation to `//inbox` is a dead route). The
 * member's `id` is what distinguishes a real response.
 */
export const EMPTY_JOIN_SHARE_LINK_RESULT: JoinShareLinkResult = {
  member: {
    id: "",
    workspace_id: "",
    user_id: "",
    role: "member",
    created_at: "",
    name: "",
    email: "",
    avatar_url: null,
  },
  workspace_id: "",
  workspace_slug: "",
};

const AgentInvocationTargetSchema: z.ZodType<AgentInvocationTarget> = z
  .object({
    target_type: z.enum(["workspace", "member", "team"]).catch("team"),
    target_id: z
      .string()
      .nullable()
      .optional()
      .catch(null)
      .transform((v) => v ?? null),
  })
  .loose();

export const AgentConversationStarterSchema = z.object({
  label: z.string().default(""),
  prompt: z.string().default(""),
});

// Agent schema is loose on every enum / structural field — the agent table is
// where new modes/visibilities/statuses get added most often. We need only id,
// name, avatar_url, and a couple of flags for the assignee picker + chat
// header; everything else is informational and safe to default.
export const AgentSchema: z.ZodType<Agent> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  runtime_id: z.string().default(""),
  runtime_bound: z.boolean().optional(),
  name: z.string().default(""),
  description: z.string().default(""),
  instructions: z.string().default(""),
  // The read-only product half of a system agent's prompt (MYS-2162). Served
  // from the backend binary, absent for ordinary agents and omitted entirely by
  // a backend that predates the field.
  //
  // `.optional()` keeps "the server has no such field" distinct from "the
  // server sent an empty one" — `hasSystemPromptLayer` reads that difference —
  // and `.catch(undefined)` is the drift defense for the field itself. Without
  // the declaration it rode the `.loose()` passthrough, which for a well-typed
  // string changes nothing; what it changes is a drifted value. `null`, or a
  // number from some future payload, would pass through untouched, reach
  // `systemPromptLayer`'s `.trim()` and throw inside the render — taking down
  // the agent screen over one unread field. Caught here it degrades to "no
  // system layer", which is this screen's honest reading of a value it cannot
  // use. `.catch` rather than `.default("")` for the same reason `.optional()`:
  // a default would synthesise an empty string and erase the distinction.
  system_instructions: z.string().optional().catch(undefined),
  // Conversation starters (MUL-6629): the suggestions a new chat offers.
  // Before this the field was simply not declared, so zod's object behaviour
  // dropped it and EVERY agent looked unconfigured — the chat empty state then
  // rendered the same three hard-coded prompts regardless of what its author
  // had written. Defaults to `[]`, matching a server that has never had any
  // set; `selectConversationStarters` owns the fallback decision.
  conversation_starters: z.array(AgentConversationStarterSchema).default([]),
  avatar_url: z.string().nullable().default(null),
  runtime_mode: z.string().catch("daemon") as unknown as z.ZodType<
    Agent["runtime_mode"]
  >,
  runtime_config: z.record(z.string(), z.unknown()).default({}),
  custom_args: z.array(z.string()).default([]),
  // MUL-2600: agent resource shape no longer carries custom_env or
  // custom_env_redacted. Mobile keeps only the coarse metadata that
  // mirrors web's expectations (the env screen reads the key count here
  // and reveals real values only via the dedicated /env endpoint).
  has_custom_env: z.boolean().optional(),
  custom_env_key_count: z.number().optional(),
  visibility: z.string().catch("workspace") as unknown as z.ZodType<
    Agent["visibility"]
  >,
  permission_mode: z.enum(["private", "public_to"]).catch("private"),
  invocation_targets: z.array(AgentInvocationTargetSchema).default([]),
  status: z.string().catch("active") as unknown as z.ZodType<Agent["status"]>,
  max_concurrent_tasks: z.number().default(1),
  model: z.string().default(""),
  owner_id: z.string().nullable().default(null),
  skills: z.array(z.unknown()).default([]) as unknown as z.ZodType<
    Agent["skills"]
  >,
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
  archived_at: z.string().nullable().default(null),
  archived_by: z.string().nullable().default(null),
}).loose();

export const AgentListSchema = z.array(AgentSchema).default([]);
export const EMPTY_AGENT_LIST: Agent[] = [];

// Only `id` has no default on AgentSchema, so an empty id is the whole
// fallback — the same reasoning as EMPTY_MIKA_BOOTSTRAP below. Callers read
// `id === ""` as "the body did not parse" and must not mistake it for a real
// agent (see `ApiClient.getAgent`, whose caller distinguishes 403 from
// everything else by status, not by this value).
export const EMPTY_AGENT: Agent = AgentSchema.parse({ id: "" });

// Response of POST /api/agents/mika — the workspace's Mika plus the caller's
// conversation with it, resolved together server-side so two clients cannot
// each open their own onboarding session (web types this as
// `MikaBootstrapResponse`, packages/core/types/agent.ts:438). Built on
// AgentSchema so Mika's `system_key` rides the same passthrough — the card's
// identity check reads it, so a schema that stripped it would silently break
// the "is this Mika" predicate (see lib/mika.ts).
export const MikaBootstrapResponseSchema: z.ZodType<MikaBootstrapResponse> =
  z
    .object({
      ...(AgentSchema as unknown as z.ZodObject<z.ZodRawShape>).shape,
      onboarding_session: ChatSessionSchema.optional(),
    })
    // `.loose()` is load-bearing, not stylistic: the shape spread above
    // flattens AgentSchema but not its passthrough, so without this the
    // parse would strip `system_key` — and `isMikaAgent` would then report
    // false for a real Mika on every visit.
    .loose() as unknown as z.ZodType<MikaBootstrapResponse>;

// Only `id` has no default on AgentSchema, so an empty id is the whole
// fallback. `onboarding_session` is deliberately absent: the caller reads
// that as "retry", never as a conversation to navigate to.
export const EMPTY_MIKA_BOOTSTRAP: MikaBootstrapResponse =
  MikaBootstrapResponseSchema.parse({ id: "" });

// Wire shape of `GET /api/agents/{id}/env` (MUL-2600). Kept deliberately
// distinct from `AgentSchema` so a read of /env can never be served from a
// generic agent cache by name confusion — the only field worth anything here
// is the plaintext map, served only to the owner / workspace owner+admin.
export const AgentEnvSchema: z.ZodType<AgentEnvResponse> = z
  .object({
    agent_id: z.string().default(""),
    custom_env: z.record(z.string(), z.string()).default({}),
  })
  .loose();
export const EMPTY_AGENT_ENV: AgentEnvResponse = { agent_id: "", custom_env: {} };

// Runtime device — the daemon (local or cloud) an agent binds to. Mobile reads
// it for the presence dot: `status` + `last_seen_at` drive the three-state
// availability derivation in @multica/core/agents/derive-presence. All other
// fields default safely so a backend that adds optional new metadata
// (timezone, visibility flags, etc.) doesn't break the parse.
export const RuntimeSchema: z.ZodType<RuntimeDevice> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  daemon_id: z.string().nullable().default(null),
  name: z.string().default(""),
  runtime_mode: z.string().catch("local") as unknown as z.ZodType<
    RuntimeDevice["runtime_mode"]
  >,
  provider: z.string().default(""),
  launch_header: z.string().default(""),
  // The two fields presence derivation actually reads. Status defaults to
  // "offline" — a runtime row with an unparseable status is treated as
  // unreachable, which is the safe degrade for the dot.
  status: z.enum(["online", "offline"]).catch("offline"),
  last_seen_at: z.string().nullable().default(null),
  device_info: z.string().default(""),
  metadata: z.record(z.string(), z.unknown()).default({}),
  // Custom display-name override (MUL-4217) and the runtime profile id
  // (MUL-3284) — loaded-bearing for the runtime management actions and the
  // "Built-in vs Custom" badge. Explicit null defaults match web's
  // @multica/core/types RuntimeDevice; a backend that omits the fields is
  // treated as "no override / built-in".
  custom_name: z.string().nullable().default(null),
  profile_id: z.string().nullable().default(null),
  owner_id: z.string().nullable().default(null),
  visibility: z.string().catch("private") as unknown as z.ZodType<
    RuntimeDevice["visibility"]
  >,
  // Members granted access while the runtime stays private (MUL-8185).
  // Defaults to the empty list — the same strict degrade `visibility` gets —
  // so a backend that predates member sharing parses as "nobody was granted
  // access" instead of inventing grants.
  shared_with: z.array(z.string()).default([]),
  timezone: z.string().default(""),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const RuntimeListSchema = z.array(RuntimeSchema).default([]);
export const EMPTY_RUNTIME_LIST: RuntimeDevice[] = [];

// Daemon self-update record (iteration-83, A2.4; expanded iter333 for
// scheduled/cancelled/expired, active_tasks, cancellable, and active-update
// lookup) — mirrors web `@multica/core/api/schemas.ts` RuntimeUpdateSchema.
export const RuntimeUpdateStatusSchema = z
  .enum([
    "pending",
    "scheduled",
    "running",
    "completed",
    "failed",
    "timeout",
    "cancelled",
    "expired",
  ])
  .catch("pending") as unknown as z.ZodType<RuntimeUpdateStatus>;

export const RuntimeUpdateSchema: z.ZodType<RuntimeUpdate> = z.object({
  // id is required by the update endpoint — a body missing it is malformed
  // and degrades to the fallback failed record rather than being silently
  // blanked by defaults.
  id: z.string(),
  runtime_id: z.string().default(""),
  status: RuntimeUpdateStatusSchema,
  target_version: z.string().default(""),
  output: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  active_tasks: z.number().optional().catch(undefined),
  cancellable: z.boolean().default(false).catch(false),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const ActiveRuntimeUpdateResponseSchema = z
  .object({
    update: RuntimeUpdateSchema.nullable().catch(null),
  })
  .loose();

const RestartInstanceSchema = z
  .object({
    id: z.string().min(1),
    profile: z.string().regex(/^([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127})?$/),
    pid: z.number().int().positive(),
    active_tasks: z.number().int().nonnegative(),
  })
  .loose();

export const RuntimeRestartSchema: z.ZodType<RuntimeRestart> = z
  .object({
    instance: RestartInstanceSchema.nullable().catch(null),
    ambiguous: z.boolean().catch(true),
    operation: z
      .object({
        id: z.string().regex(/^[0-9a-f]{32}$/),
        status: z
          .enum([
            "queued",
            "restarting",
            "completed",
            "preflight_failed",
            "unavailable",
            "cancelled",
            "expired",
            "unconfirmed",
          ])
          .catch("unconfirmed"),
        source: RestartInstanceSchema,
        successor: RestartInstanceSchema.optional().catch(undefined),
        registration: z
          .object({
            registered: z.number().int().nonnegative(),
            failed: z.array(z.string()).default([]),
            fallback: z.array(z.string()).default([]),
            incomplete: z.boolean().catch(true),
          })
          .optional()
          .catch(undefined),
        updated_at: z.string().min(1),
      })
      .nullable(),
  })
  .loose();

export function failedRuntimeUpdate(
  runtimeId: string,
  error: string,
): RuntimeUpdate {
  return {
    id: "",
    runtime_id: runtimeId,
    status: "failed",
    target_version: "",
    output: undefined,
    error,
    cancellable: false,
    created_at: "",
    updated_at: "",
  };
}

// Cloud runtime node (iteration-82, A2.2) — mirrors
// packages/core/runtimes/cloud-runtime.ts CloudRuntimeNode. Lenient fields
// so a partially malformed row renders as an unknown-status node instead of
// blanking the whole cloud-runtime dialog.
export const CloudRuntimeNodeSchema: z.ZodType<CloudRuntimeNode> = z.object({
  id: z.string().default(""),
  owner_id: z.string().default(""),
  instance_id: z.string().default(""),
  region: z.string().default(""),
  instance_type: z.string().default(""),
  image_id: z.string().default(""),
  subnet_id: z.string().default(""),
  name: z.string().default(""),
  status: z.string().default("unknown"),
  tags: z.record(z.string(), z.string()).default({}),
  metadata: z.record(z.string(), z.unknown()).default({}),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const CloudRuntimeNodeListSchema = z
  .array(CloudRuntimeNodeSchema)
  .default([]);
export const EMPTY_CLOUD_RUNTIME_NODE: CloudRuntimeNode = {
  id: "",
  owner_id: "",
  instance_id: "",
  region: "",
  instance_type: "",
  image_id: "",
  subnet_id: "",
  name: "",
  status: "unknown",
  tags: {},
  metadata: {},
  created_at: "",
  updated_at: "",
};
export const EMPTY_CLOUD_RUNTIME_NODE_LIST: CloudRuntimeNode[] = [];

// Custom runtime profile (iteration-82, A2.3) — mirrors @multica/core/types
// RuntimeProfile. The browse/create/edit dialog reads display_name,
// protocol_family, command_name/fixed_args (reformatted for the command-line
// field), description, enabled/visibility; every other field defaults so a
// lean backend payload still renders.
export const RuntimeProfileSchema: z.ZodType<RuntimeProfile> = z.object({
  id: z.string().default(""),
  workspace_id: z.string().default(""),
  display_name: z.string().default(""),
  protocol_family: z.string().default("claude") as unknown as z.ZodType<
    RuntimeProfile["protocol_family"]
  >,
  command_name: z.string().default(""),
  description: z.string().nullable().default(null),
  fixed_args: z.array(z.string()).default([]),
  visibility: z.string().catch("workspace") as unknown as z.ZodType<
    RuntimeProfile["visibility"]
  >,
  created_by: z.string().nullable().default(null),
  enabled: z.boolean().default(true),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
}).loose();

export const RuntimeProfileListSchema = z
  .array(RuntimeProfileSchema)
  .default([]);
export const EMPTY_RUNTIME_PROFILE_LIST: RuntimeProfile[] = [];

// Squad schema — fields mobile actually consumes for the @mention suggestion
// bar (id, name, archived_at filter), the squad list/detail pages
// (member_count / member_preview / leader_id), plus identity/timestamp
// fields safe to default. `.loose()` so the server can add squad fields
// without breaking the parser.
export const SquadSchema: z.ZodType<Squad> = z.object({
  id: z.string(),
  workspace_id: z.string().default(""),
  name: z.string().default(""),
  description: z.string().default(""),
  instructions: z.string().default(""),
  avatar_url: z.string().nullable().default(null),
  leader_id: z.string().default(""),
  creator_id: z.string().default(""),
  created_at: z.string().default(""),
  updated_at: z.string().default(""),
  archived_at: z.string().nullable().default(null),
  archived_by: z.string().nullable().default(null),
  member_count: z.number().default(0),
  member_preview: z
    .array(
      z
        .object({
          member_type: z
            .string() as unknown as z.ZodType<SquadMemberPreview["member_type"]>,
          member_id: z.string().default(""),
          role: z.string().default(""),
        })
        .loose(),
    )
    .default([]),
  handoff_mode: z.enum(["leader", "direct"]).optional().catch(undefined),
}).loose();

export const SquadBriefsResponseSchema: z.ZodType<SquadBriefsResponse> = z
  .object({
    handoff_mode: z.enum(["leader", "direct"]).catch("leader").default("leader"),
    briefs: z
      .array(
        z
          .object({
            member_type: z
              .enum(["agent", "member"])
              .catch("agent")
              .default("agent"),
            member_id: z.string().default(""),
            is_leader: z.boolean().default(false),
            brief: z.string().default(""),
          })
          .loose(),
      )
      .default([]),
  })
  .loose();

export const EMPTY_SQUAD_BRIEFS: SquadBriefsResponse = {
  handoff_mode: "leader",
  briefs: [],
};

export const SquadListSchema = z.array(SquadSchema).default([]);
export const EMPTY_SQUAD_LIST: Squad[] = [];

// Single squad membership row (GET/POST /api/squads/:id/members). Drift-safe
// defaults so a new server field can't collapse the detail roster.
export const SquadMemberSchema = z.object({
  id: z.string().default(""),
  squad_id: z.string().default(""),
  member_type: z.string().default("member"),
  member_id: z.string().default(""),
  role: z.string().default(""),
  created_at: z.string().default(""),
}).loose();

export const SquadMemberListSchema = z.array(SquadMemberSchema).default([]);
export const EMPTY_SQUAD_MEMBER_LIST: SquadMember[] = [];

// Per-member working/idle/offline/unstable/archived buckets (server derives
// in handler/squad.go). status is `string | null` (not the narrow union) so a
// new server bucket can't fail the parse — the UI renders a neutral pill.
const SquadMemberStatusSchema = z
  .object({
    member_type: z.string().default(""),
    member_id: z.string().default(""),
    status: z.string().nullable().default(null),
    active_issues: z
      .array(
        z
          .object({
            issue_id: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
            identifier: z.string().default(""),
            title: z.string().default(""),
            issue_status: z.string().default(""),
          })
          .loose(),
      )
      .default([]),
    last_active_at: z.string().nullable().default(null),
  })
  .loose();

export const SquadMemberStatusListResponseSchema = z
  .object({
    members: z.array(SquadMemberStatusSchema).default([]),
  })
  .loose();

const SquadExportSummarySchema = z
  .object({
    id: z.string().default(""),
    name: z.string().default(""),
    description: z.string().default(""),
    handoff_mode: z.enum(["leader", "direct"]).catch("leader").default("leader"),
  })
  .loose();

const SquadExportMemberSchema = z
  .object({
    key: z.string().default(""),
    member_type: z.enum(["agent", "member"]).catch("agent"),
    member_id: z.string().default(""),
    name: z.string().default(""),
    role: z.string().default(""),
    is_leader: z.boolean().default(false),
    is_archived: z.boolean().default(false),
    accessible: z.boolean().default(true),
    skill_ids: z.array(z.string()).catch([]).default([]),
  })
  .loose();

const SquadExportSkillSchema = z
  .object({
    id: z.string().default(""),
    name: z.string().default(""),
    description: z.string().default(""),
    origin_type: z.string().default("manual"),
    source_url: z.string().default(""),
    agent_ids: z.array(z.string()).catch([]).default([]),
  })
  .loose();

export const SquadExportPreviewSchema: z.ZodType<SquadExportPreview> = z
  .object({
    squad: SquadExportSummarySchema.catch({
      id: "",
      name: "",
      description: "",
      handoff_mode: "leader",
    }).default({
      id: "",
      name: "",
      description: "",
      handoff_mode: "leader",
    }),
    members: z
      .array(z.unknown())
      .catch([])
      .default([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = SquadExportMemberSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    skills: z
      .array(z.unknown())
      .catch([])
      .default([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = SquadExportSkillSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
  })
  .loose();

export const EMPTY_SQUAD_EXPORT_PREVIEW: SquadExportPreview = {
  squad: { id: "", name: "", description: "", handoff_mode: "leader" },
  members: [],
  skills: [],
};

export const EMPTY_SQUAD_MEMBER_STATUS_LIST = { members: [] };

// Single-issue fallback used by getIssue. Mobile reuses IssueSchema from core
// for parsing; this sentinel lets parseWithFallback yield a structurally-
// valid Issue when the response drifts. `id: ""` flags drift downstream — the
// detail screen treats it as "issue not found" and shows the empty state.
export const EMPTY_ISSUE_FALLBACK: import("@multica/core/types").Issue = {
  id: "",
  workspace_id: "",
  number: 0,
  identifier: "",
  title: "",
  description: null,
  status: "backlog",
  priority: "none",
  assignee_type: null,
  assignee_id: null,
  creator_type: "member",
  creator_id: "",
  parent_issue_id: null,
  project_id: null,
  position: 0,
  stage: null,
  start_date: null,
  due_date: null,
  metadata: {},
  properties: {},
  created_at: "",
  updated_at: "",
};

// Child issues (direct sub-issues) of a parent — `GET /api/issues/:id/children`.
// Mirrors core's ChildIssuesResponseSchema (packages/core/api/schemas.ts:1135).
// `.default([])` keeps a missing `issues` key from taking the page down.
export const ChildIssuesResponseSchema = z.object({
  issues: z.array(IssueSchema).default([]),
}).loose();

// Fallback for the children response when the shape drifts. The list region
// treats `issues.length === 0` as "no sub-issues" and hides itself entirely.
export const EMPTY_CHILD_ISSUES_RESPONSE: {
  issues: import("@multica/core/types").Issue[];
} = {
  issues: [],
};

// Both sides of an issue's duplicate relation — `GET /api/issues/:id/duplicates`
// (MUL-7349). Mirrors core's IssueDuplicatesResponseSchema
// (packages/core/api/schemas.ts:1175) and web's `listIssueDuplicates`
// (packages/core/api/client.ts:1560, which parses with the same fallback).
//
// Both halves default rather than being required: the section and the banner
// both read "no relation" as "render nothing", so a drifted envelope hides a
// section instead of blanking the issue page.
export const IssueDuplicatesResponseSchema = z.object({
  duplicate_of: IssueSchema.nullable().default(null),
  duplicates: z.array(IssueSchema).default([]),
}).loose();

export const EMPTY_ISSUE_DUPLICATES_RESPONSE: import("@multica/core/types").IssueDuplicates =
  {
    duplicate_of: null,
    duplicates: [],
  };

// ---------------------------------------------------------------------------
// Linked pull requests of an issue — `GET /api/issues/:id/pull-requests`.
// Mirrors core's GitHubPullRequestSchema / IssuePullRequestsResponseSchema
// (packages/core/api/schemas.ts:261,297). `.loose()` passes unknown server
// fields through; every snapshot field is optional with a defensive default,
// because older backends omit them and a missing field must never fabricate
// a positive CI / mergeability verdict (src: packages/core/github/
// pull-request-status.ts). The PR lifecycle is a single `state` enum
// (open | closed | merged | draft); `merged_at` non-null confirms merged.
// ---------------------------------------------------------------------------

export const GitHubPullRequestSchema = z.object({
  id: z.string(),
  provider: z.string().optional().default("github"),
  workspace_id: z.string(),
  repo_owner: z.string(),
  repo_name: z.string(),
  number: z.number(),
  title: z.string(),
  state: z.string(),
  html_url: z.string(),
  branch: z.string().nullable(),
  author_login: z.string().nullable(),
  author_avatar_url: z.string().nullable(),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  pr_created_at: z.string(),
  pr_updated_at: z.string(),
  link_source: z.string().optional().catch(undefined),
  mergeable: z.string().nullable().optional(),
  merge_state_status: z.string().nullable().optional(),
  snapshot_available: z.boolean().optional(),
  checks_rollup: z.string().nullable().optional(),
  checks_conclusion: z.string().nullable().optional(),
  checks_total: z.number().optional().default(0),
  checks_passed: z.number().optional().default(0),
  checks_failed: z.number().optional().default(0),
  checks_running: z.number().optional().default(0),
  checks_pending: z.number().optional().default(0),
  failed_check_names: z.array(z.string()).optional().default([]),
  snapshot_stale: z.boolean().optional().default(false),
  snapshot_fetched_at: z.string().nullable().optional(),
  mergeable_state: z.string().nullable().optional(),
  additions: z.number().optional().default(0),
  deletions: z.number().optional().default(0),
  changed_files: z.number().optional().default(0),
}).loose();

export const PRAutoCompleteSchema = z.object({
  state: z.string(),
  pull_request_ids: z.array(z.string()).default([]),
  issue_disabled: z.boolean().default(false),
  workspace_enabled: z.boolean().default(true),
  target_status: z.string().optional().catch(undefined),
}).loose();

export const PRAutoLinkSchema = z.object({
  active: z.boolean(),
  reason: z.string().optional().catch(undefined),
}).loose();

export const IssuePullRequestsResponseSchema = z.object({
  pull_requests: z.array(GitHubPullRequestSchema).default([]),
  auto_complete: PRAutoCompleteSchema.nullable().optional().default(null).catch(null),
  auto_link: PRAutoLinkSchema.nullable().optional().default(null).catch(null),
}).loose();

// Fallback for the pull-requests response when the shape drifts or the
// request fails — an empty list hides the section (same as web's
// EMPTY_ISSUE_PULL_REQUESTS_RESPONSE).
export const EMPTY_ISSUE_PULL_REQUESTS_RESPONSE: IssuePullRequestsResponse = {
  pull_requests: [],
  auto_complete: null,
  auto_link: null,
};

/**
 * One issue -> PR summary row for workspace-wide list/board PR chips
 * (`GET /api/issues/pull-requests`). Malformed rows drop individually so one
 * bad link never blanks chips across the entire workspace.
 */
export const IssuePullRequestSummarySchema: z.ZodType<IssuePullRequestSummary> =
  z
    .object({
      issue_id: z.string(),
      id: z.string(),
      provider: z.string().optional().default("github"),
      repo_owner: z.string(),
      repo_name: z.string(),
      number: z.number(),
      title: z.string().optional().default(""),
      state: z.string(),
      html_url: z.string(),
    })
    .loose();

export const IssuePullRequestSummariesResponseSchema: z.ZodType<IssuePullRequestSummariesResponse> =
  z
    .object({
      pull_requests: z
        .array(z.unknown())
        .default([])
        .transform((items) => {
          const valid: IssuePullRequestSummary[] = [];
          for (const item of items) {
            const parsed = IssuePullRequestSummarySchema.safeParse(item);
            if (parsed.success) valid.push(parsed.data);
          }
          return valid;
        }),
    })
    .loose();

export const EMPTY_ISSUE_PULL_REQUEST_SUMMARIES_RESPONSE: IssuePullRequestSummariesResponse =
  {
    pull_requests: [],
  };

// ---------------------------------------------------------------------------
// Autopilot detail + runs schemas. The LIST endpoint is covered by core's
// ListAutopilotsResponseSchema (packages/core/api/schemas.ts:1821) and its
// run objects by core's AutopilotRunSchema — both imported from
// @multica/core/api/schemas by data/api.ts. Core ships no schema for the
// detail (GET /api/autopilots/:id) or runs-list (GET /api/autopilots/:id/
// runs) responses, so their shapes live here under the same drift rules:
// enums stay z.string(), .loose() tolerates unknown fields, defaults keep a
// reshaped response from taking the page down.
// ---------------------------------------------------------------------------

export const AutopilotTriggerSchema = z.object({
  id: z.string(),
  autopilot_id: z.string(),
  kind: z.string(),
  enabled: z.boolean(),
  cron_expression: z.string().nullable(),
  timezone: z.string().nullable(),
  next_run_at: z.string().nullable(),
  webhook_token: z.string().nullable(),
  // webhook_path/webhook_url absent on older servers — optional.
  webhook_path: z.string().nullable().optional(),
  webhook_url: z.string().nullable().optional(),
  label: z.string().nullable(),
  // event_filters only present for webhook triggers (accept-all otherwise).
  event_filters: z.unknown().nullable().optional(),
  last_fired_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).loose();

// Detail endpoint response (GetAutopilotResponse). `subscribers` /
// `enough` fields only populate on detail; `can_write` / `can_manage_access`
// are absent on older servers — optional by contract.
export const AutopilotDetailSchema = z.object({
  autopilot: z
    .object({
      id: z.string(),
      workspace_id: z.string(),
      title: z.string(),
      description: z.string().nullable().optional(),
      project_id: z.string().nullable().optional(),
      // Pre-MUL-2429 servers omit assignee_type; "agent" is the default.
      assignee_type: z.string().default("agent"),
      assignee_id: z.string(),
      status: z.string(),
      execution_mode: z.string(),
      issue_title_template: z.string().nullable().optional(),
      created_by_type: z.string(),
      created_by_id: z.string(),
      last_run_at: z.string().nullable().optional(),
      created_at: z.string(),
      updated_at: z.string(),
      trigger_kinds: z.array(z.string()).optional(),
      next_run_at: z.string().nullable().optional(),
      last_run_status: z.string().nullable().optional(),
      can_write: z.boolean().optional(),
      can_manage_access: z.boolean().optional(),
      pause_reason: z.string().nullable().optional(),
      subscribers: z.unknown().nullable().optional(),
    })
    .loose(),
  // Only the detail endpoint populates triggers (list returns []).
  triggers: z.array(AutopilotTriggerSchema).default([]),
  // Members explicitly granted write access; absent on older servers.
  collaborators: z.unknown().nullable().optional(),
}).loose();

export const EMPTY_AUTOPILOT_DETAIL: {
  autopilot: {
    id: string;
    workspace_id: string;
    title: string;
    description: string | null | undefined;
    project_id: string | null | undefined;
    assignee_type: string;
    assignee_id: string;
    status: string;
    execution_mode: string;
    issue_title_template: string | null | undefined;
    created_by_type: string;
    created_by_id: string;
    last_run_at: string | null | undefined;
    created_at: string;
    updated_at: string;
    trigger_kinds: string[] | undefined;
    next_run_at: string | null | undefined;
    last_run_status: string | null | undefined;
    can_write: boolean | undefined;
    can_manage_access: boolean | undefined;
    pause_reason: string | null | undefined;
    subscribers: unknown | null | undefined;
  };
  triggers: AutopilotTrigger[];
  collaborators: unknown | null | undefined;
} = {
  autopilot: {
    id: "",
    workspace_id: "",
    title: "",
    description: null,
    project_id: null,
    assignee_type: "agent",
    assignee_id: "",
    status: "",
    execution_mode: "",
    issue_title_template: null,
    created_by_type: "",
    created_by_id: "",
    last_run_at: null,
    created_at: "",
    updated_at: "",
    trigger_kinds: undefined,
    next_run_at: null,
    last_run_status: null,
    can_write: undefined,
    can_manage_access: undefined,
    pause_reason: null,
    subscribers: null,
  },
  triggers: [],
  collaborators: null,
};

export const ListAutopilotRunsResponseSchema = z.object({
  runs: z.array(AutopilotRunSchema).default([]),
  total: z.number().default(0),
}).loose();

// Grant/revoke access responses return the full updated collaborator list.
// Members-only; `granted_by` / `created_at` may be absent on a stray payload,
// so they default to empty rather than dropping the row.
export const AutopilotCollaboratorSchema = z.object({
  user_type: z.literal("member").default("member"),
  user_id: z.string(),
  granted_by: z.string().default(""),
  created_at: z.string().default(""),
}).loose();

export const AutopilotCollaboratorsResponseSchema = z.object({
  collaborators: z.array(AutopilotCollaboratorSchema).default([]),
}).loose();

export const EMPTY_AUTOPILOT_COLLABORATORS: {
  collaborators: AutopilotCollaborator[];
} = {
  collaborators: [],
};

// Webhook deliveries — the list is slim (no raw_body / selected_headers /
// response_body); detail returns the full row. Server enums (status /
// signature_status) stay z.string() so a new server value degrades to a
// generic row instead of dropping the whole list (API Response
// Compatibility).
export const WebhookDeliverySchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  autopilot_id: z.string(),
  trigger_id: z.string().default(""),
  provider: z.string().default(""),
  event: z.string().default(""),
  dedupe_key: z.string().nullable().default(null),
  dedupe_source: z.string().nullable().default(null),
  signature_status: z.string().default("not_required"),
  status: z.string().default("queued"),
  attempt_count: z.number().default(0),
  dispatch_attempts: z.number().default(0),
  available_at: z.string().default(""),
  content_type: z.string().nullable().default(null),
  response_status: z.number().nullable().default(null),
  autopilot_run_id: z.string().nullable().default(null),
  replayed_from_delivery_id: z.string().nullable().default(null),
  error: z.string().nullable().default(null),
  received_at: z.string().default(""),
  last_attempt_at: z.string().default(""),
  created_at: z.string().default(""),
  // Detail-only fields — the list endpoint omits them.
  selected_headers: z.unknown().nullable().optional(),
  raw_body: z.string().nullable().optional(),
  response_body: z.string().nullable().optional(),
}).loose();

export const ListWebhookDeliveriesResponseSchema = z.object({
  deliveries: z.array(WebhookDeliverySchema).default([]),
  total: z.number().default(0),
}).loose();

export const EMPTY_LIST_WEBHOOK_DELIVERIES_RESPONSE: {
  deliveries: WebhookDelivery[];
  total: number;
} = {
  deliveries: [],
  total: 0,
};

export const FALLBACK_WEBHOOK_DELIVERY: WebhookDelivery = {
  id: "",
  workspace_id: "",
  autopilot_id: "",
  trigger_id: "",
  provider: "",
  event: "",
  dedupe_key: null,
  dedupe_source: null,
  signature_status: "not_required",
  status: "queued",
  attempt_count: 0,
  dispatch_attempts: 0,
  available_at: "",
  content_type: null,
  response_status: null,
  autopilot_run_id: null,
  replayed_from_delivery_id: null,
  error: null,
  received_at: "",
  last_attempt_at: "",
  created_at: "",
};

// Fallback for a rotated-webhook-token response that drifts: id stays empty
// so callers can detect "could not read the updated trigger" downstream.
// kind reads "webhook" because rotate is only offered on webhook triggers,
// so that is the only kind this fallback is ever handed out for.
export const EMPTY_AUTOPILOT_TRIGGER: AutopilotTrigger = {
  id: "",
  autopilot_id: "",
  kind: "webhook",
  enabled: false,
  cron_expression: null,
  timezone: null,
  next_run_at: null,
  webhook_token: null,
  webhook_path: null,
  webhook_url: null,
  label: null,
  event_filters: null,
  last_fired_at: null,
  created_at: "",
  updated_at: "",
};

// GET /api/autopilots/cron-preview — used by the schedule trigger form to
// pre-validate a cron expression before POST. `null` next_runs is the
// client-side sentinel for "unreadable response" (never "never fires").
export const CronPreviewResponseSchema = z.object({
  next_runs: z.array(z.string()).nullable().default(null),
}).loose();

export const EMPTY_CRON_PREVIEW_RESPONSE: CronPreviewResponse = {
  next_runs: null,
};

// ---------------------------------------------------------------------------
// Autopilot create/trigger FORM request contracts. Core ships these only as
// TS interfaces (packages/core/types/autopilot.ts) — no zod — so the form
// layer owns the zod contract that validates "the form state is shaped
// correctly before we POST" (drift defense: server enums stay z.string(),
// a reshaped payload must not reach the wire). The trigger form schema also
// covers edit mode (enabled absent → unchanged).
// ---------------------------------------------------------------------------

export const CreateAutopilotFormSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  project_id: z.string().nullable().optional(),
  assignee_type: z.string().default("agent"),
  assignee_id: z.string().min(1),
  execution_mode: z.string().min(1),
  // Member subscribers to auto-subscribe on every created issue. Zod strips
  // unknown keys by default, so the form contract must carry it explicitly or
  // a subscriber payload would silently vanish before POST.
  subscribers: z
    .array(
      z.object({
        user_type: z.literal("member"),
        user_id: z.string(),
      }),
    )
    .optional(),
});

export const AutopilotTriggerFormSchema = z.object({
  kind: z.enum(["schedule", "webhook"]),
  cron_expression: z.string().optional(),
  timezone: z.string().optional(),
  label: z.string().optional(),
  enabled: z.boolean().optional(),
  // Webhook-only: event filters ({event, actions?}[]). Zod strips unknown
  // keys by default, so without this field a trigger POST would silently drop
  // the filters — the form-layer drift defense must carry it explicitly.
  event_filters: z
    .array(z.object({ event: z.string(), actions: z.array(z.string()).optional() }))
    .optional(),
});

export type AutopilotTriggerFormValues = z.infer<
  typeof AutopilotTriggerFormSchema
>;

export const EMPTY_LIST_AUTOPILOT_RUNS_RESPONSE: {
  runs: AutopilotRun[];
  total: number;
} = {
  runs: [],
  total: 0,
};

// Helpers re-exported for ergonomic single-import at the call site.
export type { Label, Project, ProjectResource, Skill, SkillSummary };

// Skills. `SkillSchema` has drift defense (`.loose()` + defaults) in core —
// re-export it alongside a list-level schema so api.listSkills can apply
// the same defense to a bare `SkillSummary[]` payload.
export { SkillSchema, EMPTY_SKILL };

export const SkillListSchema = z.array(SkillSchema).default([]);
export const EMPTY_SKILL_LIST: SkillSummary[] = [];

export const SkillImportExistingSkillSchema = z
  .object({
    id: z.string(),
    name: z.string().default(""),
    created_by: z.string().nullable().optional().default(null),
  })
  .loose();

export const SkillImportResultSchema = z
  .object({
    status: z.string().default("failed"),
    reason: z.string().optional().default(""),
    skill: SkillSchema.optional(),
    existing_skill: SkillImportExistingSkillSchema.optional(),
  })
  .loose();

export type SkillImportResult = z.infer<typeof SkillImportResultSchema>;

export const EMPTY_SKILL_IMPORT_RESULT: SkillImportResult = {
  status: "failed",
  reason: "",
};

const SKILL_VERSION_SOURCES: readonly [SkillVersionSource, ...SkillVersionSource[]] = [
  "baseline",
  "create",
  "update",
  "import",
  "refresh",
  "restore",
];

export const SkillVersionSummarySchema: z.ZodType<SkillVersionSummary> = z
  .object({
    id: z.string(),
    skill_id: z.string(),
    version: z.number(),
    name: z.string().optional().default(""),
    source: z.enum(SKILL_VERSION_SOURCES).catch("update"),
    restored_from_version: z.number().nullable().optional().default(null),
    created_by: z.string().nullable().optional().default(null),
    created_at: z.string().optional().default(""),
  })
  .loose();

export const SkillVersionSummaryListSchema = z
  .array(SkillVersionSummarySchema)
  .default([]);

export const EMPTY_SKILL_VERSION_SUMMARY_LIST: SkillVersionSummary[] = [];

export const SkillVersionSchema: z.ZodType<SkillVersion> = z
  .object({
    id: z.string(),
    skill_id: z.string(),
    version: z.number(),
    name: z.string().optional().default(""),
    source: z.enum(SKILL_VERSION_SOURCES).catch("update"),
    restored_from_version: z.number().nullable().optional().default(null),
    created_by: z.string().nullable().optional().default(null),
    created_at: z.string().optional().default(""),
    description: z.string().optional().default(""),
    content: z.string().optional().default(""),
    files: z
      .array(
        z
          .object({
            path: z.string(),
            content: z.string().optional().default(""),
          })
          .loose(),
      )
      .optional()
      .default([]),
  })
  .loose();

export const EMPTY_SKILL_VERSION: SkillVersion = {
  id: "",
  skill_id: "",
  version: 0,
  name: "",
  source: "update",
  restored_from_version: null,
  created_by: null,
  created_at: "",
  description: "",
  content: "",
  files: [],
};

// Workspace usage rollups (iteration-34 usage screen). Mirrors core's
// DashboardUsageDailySchema / DashboardUsageByAgentSchema field-for-field
// (packages/core/api/schemas.ts:1206) so the token buckets aggregate
// identically to web; numeric defaults degrade a drift response to zeros
// rather than crashing the page.
const CostSplitShape = {
  cost_usd_ticks: z.number().default(0),
  uncosted_input_tokens: z.number().default(0),
  uncosted_output_tokens: z.number().default(0),
  uncosted_cache_read_tokens: z.number().default(0),
  uncosted_cache_write_tokens: z.number().default(0),
};

export const DashboardUsageDailySchema: z.ZodType<DashboardUsageDaily> = z
  .object({
    date: z.string().default(""),
    provider: z.string().default(""),
    model: z.string().default(""),
    input_tokens: z.number().default(0),
    output_tokens: z.number().default(0),
    cache_read_tokens: z.number().default(0),
    cache_write_tokens: z.number().default(0),
    ...CostSplitShape,
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardUsageDailyListSchema = z
  .array(DashboardUsageDailySchema)
  .default([]);

export const DashboardUsageByAgentSchema: z.ZodType<DashboardUsageByAgent> = z
  .object({
    agent_id: z.string().default(""),
    provider: z.string().default(""),
    model: z.string().default(""),
    input_tokens: z.number().default(0),
    output_tokens: z.number().default(0),
    cache_read_tokens: z.number().default(0),
    cache_write_tokens: z.number().default(0),
    ...CostSplitShape,
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardUsageByAgentListSchema = z
  .array(DashboardUsageByAgentSchema)
  .default([]);

export const DashboardUsageBySquadSchema: z.ZodType<DashboardUsageBySquad> = z
  .object({
    squad_id: z.string().default(""),
    agent_id: z.string().default(""),
    provider: z.string().default(""),
    model: z.string().default(""),
    input_tokens: z.number().default(0),
    output_tokens: z.number().default(0),
    cache_read_tokens: z.number().default(0),
    cache_write_tokens: z.number().default(0),
    ...CostSplitShape,
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardUsageBySquadListSchema = z
  .array(DashboardUsageBySquadSchema)
  .default([]);

export const EMPTY_DASHBOARD_USAGE_BY_SQUAD: DashboardUsageBySquad[] = [];

// Runtime-level usage rollups (iteration-93 runtime detail usage section).
// Mirrors core's RuntimeUsageSchema / RuntimeUsageByAgentSchema
// (packages/core/api/schemas.ts:1290) — unlike the dashboard schemas, the
// cost split fields stay `.optional()` so `estimateCost` can tell "old backend,
// no split" (undefined → full-token estimate) apart from "0 tokens left"
// (present 0 → straight through), the same way web's uncostedTokens does.
// Cost arrives as integer sub-cent ticks (1e-10 USD).
export const RuntimeUsageSchema: z.ZodType<RuntimeUsage> = z
  .object({
    runtime_id: z.string().default(""),
    date: z.string().default(""),
    provider: z.string().default(""),
    model: z.string().default(""),
    input_tokens: z.number().default(0),
    output_tokens: z.number().default(0),
    cache_read_tokens: z.number().default(0),
    cache_write_tokens: z.number().default(0),
    cost_usd_ticks: z.number().optional(),
    uncosted_input_tokens: z.number().optional(),
    uncosted_output_tokens: z.number().optional(),
    uncosted_cache_read_tokens: z.number().optional(),
    uncosted_cache_write_tokens: z.number().optional(),
  })
  .loose();

export const RuntimeUsageListSchema = z.array(RuntimeUsageSchema).default([]);

export const RuntimeUsageByAgentSchema: z.ZodType<RuntimeUsageByAgent> = z
  .object({
    agent_id: z.string().default(""),
    provider: z.string().default(""),
    model: z.string().default(""),
    input_tokens: z.number().default(0),
    output_tokens: z.number().default(0),
    cache_read_tokens: z.number().default(0),
    cache_write_tokens: z.number().default(0),
    cost_usd_ticks: z.number().optional(),
    uncosted_input_tokens: z.number().optional(),
    uncosted_output_tokens: z.number().optional(),
    uncosted_cache_read_tokens: z.number().optional(),
    uncosted_cache_write_tokens: z.number().optional(),
    task_count: z.number().default(0),
  })
  .loose();

export const RuntimeUsageByAgentListSchema = z
  .array(RuntimeUsageByAgentSchema)
  .default([]);

export const EMPTY_RUNTIME_USAGE: RuntimeUsage[] = [];
export const EMPTY_RUNTIME_USAGE_BY_AGENT: RuntimeUsageByAgent[] = [];

const RuntimeRateLimitStatusSchema = z
  .enum(["allowed", "warning", "rejected", ""])
  .catch("");

const RuntimeRateLimitWindowSchema = z
  .object({
    kind: z
      .enum(["session", "weekly", "weekly_opus", "weekly_sonnet", "monthly", "other"])
      .catch("other"),
    label: z.string().optional().catch(undefined),
    used_percent: z.number().optional().catch(undefined),
    window_minutes: z.number().default(0).catch(0),
    resets_at: z.string().optional().catch(undefined),
    status: RuntimeRateLimitStatusSchema.default(""),
  })
  .loose();

const RuntimeRateLimitsSchema = z
  .object({
    plan_type: z.string().default("").catch(""),
    status: RuntimeRateLimitStatusSchema.default(""),
    windows: z
      .array(z.unknown())
      .catch([])
      .default([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = RuntimeRateLimitWindowSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    credits: z
      .object({
        has_credits: z.boolean().default(false),
        unlimited: z.boolean().default(false),
        balance: z.string().default(""),
      })
      .loose()
      .optional()
      .catch(undefined),
    observed_at: z.string(),
  })
  .loose();

export const RuntimeRateLimitsResponseSchema: z.ZodType<RuntimeRateLimitsResponse> =
  z
    .object({
      rate_limits: RuntimeRateLimitsSchema.nullable().catch(null),
    })
    .loose();

export const EMPTY_RUNTIME_RATE_LIMITS: RuntimeRateLimitsResponse = {
  rate_limits: null,
};

export const WorkspaceRuntimeRateLimitsResponseSchema: z.ZodType<WorkspaceRuntimeRateLimitsResponse> =
  z
    .object({
      rate_limits: z
        .record(z.string(), z.unknown())
        .catch({})
        .default({})
        .transform((entries) => {
          const out: Record<string, z.infer<typeof RuntimeRateLimitsSchema>> = {};
          for (const [id, raw] of Object.entries(entries)) {
            const parsed = RuntimeRateLimitsSchema.safeParse(raw);
            if (parsed.success) out[id] = parsed.data;
          }
          return out;
        }),
    })
    .loose();

export const EMPTY_WORKSPACE_RUNTIME_RATE_LIMITS: WorkspaceRuntimeRateLimitsResponse = {
  rate_limits: {},
};

// Dashboard failure rollups (iteration-44 Errors tab). Mirrors core's
// DashboardFailureDailySchema / DashboardFailureByAgentSchema field-for-field
// (packages/core/api/schemas.ts:1265) — the empty `failure_reason` string is
// the *succeeded* bucket, so numeric defaults degrade a drift response to a
// zero-count row rather than inventing a failure.
export const DashboardFailureDailySchema: z.ZodType<DashboardFailureDaily> = z
  .object({
    date: z.string().default(""),
    failure_reason: z.string().default(""),
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardFailureDailyListSchema = z
  .array(DashboardFailureDailySchema)
  .default([]);

export const EMPTY_DASHBOARD_FAILURE_DAILY: DashboardFailureDaily[] = [];

export const DashboardFailureByAgentSchema: z.ZodType<DashboardFailureByAgent> = z
  .object({
    agent_id: z.string().default(""),
    failure_reason: z.string().default(""),
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardFailureByAgentListSchema = z
  .array(DashboardFailureByAgentSchema)
  .default([]);

export const EMPTY_DASHBOARD_FAILURE_BY_AGENT: DashboardFailureByAgent[] = [];

export const DashboardFailureBySquadSchema: z.ZodType<DashboardFailureBySquad> = z
  .object({
    squad_id: z.string().default(""),
    agent_id: z.string().default(""),
    failure_reason: z.string().default(""),
    task_count: z.number().default(0),
  })
  .loose();

export const DashboardFailureBySquadListSchema = z
  .array(DashboardFailureBySquadSchema)
  .default([]);

export const EMPTY_DASHBOARD_FAILURE_BY_SQUAD: DashboardFailureBySquad[] = [];

// Dashboard run-time rollups (iteration-45 Time/Tasks dimension). Mirrors
// core's DashboardAgentRunTimeSchema / DashboardRunTimeDailySchema
// field-for-field (packages/core/api/schemas.ts:1237) — cancelled_count
// defaults to 0 so a backend that predates cancellation still renders (those
// rows carry no cancelled segment, which is exactly what that backend
// measured).
export const DashboardAgentRunTimeSchema: z.ZodType<DashboardAgentRunTime> = z
  .object({
    agent_id: z.string().default(""),
    total_seconds: z.number().default(0),
    task_count: z.number().default(0),
    failed_count: z.number().default(0),
    cancelled_count: z.number().default(0),
  })
  .loose();

export const DashboardAgentRunTimeListSchema = z
  .array(DashboardAgentRunTimeSchema)
  .default([]);

export const EMPTY_DASHBOARD_AGENT_RUN_TIME: DashboardAgentRunTime[] = [];

export const DashboardSquadRunTimeSchema: z.ZodType<DashboardSquadRunTime> = z
  .object({
    squad_id: z.string().default(""),
    agent_id: z.string().default(""),
    total_seconds: z.number().default(0),
    task_count: z.number().default(0),
    metered_task_count: z.number().optional().catch(undefined),
    failed_count: z.number().default(0),
    cancelled_count: z.number().default(0),
  })
  .loose();

export const DashboardSquadRunTimeListSchema = z
  .array(DashboardSquadRunTimeSchema)
  .default([]);

export const EMPTY_DASHBOARD_SQUAD_RUN_TIME: DashboardSquadRunTime[] = [];

export const DashboardRunTimeDailySchema: z.ZodType<DashboardRunTimeDaily> = z
  .object({
    date: z.string().default(""),
    total_seconds: z.number().default(0),
    task_count: z.number().default(0),
    failed_count: z.number().default(0),
    cancelled_count: z.number().default(0),
  })
  .loose();

export const DashboardRunTimeDailyListSchema = z
  .array(DashboardRunTimeDailySchema)
  .default([]);

export const EMPTY_DASHBOARD_RUN_TIME_DAILY: DashboardRunTimeDaily[] = [];

const PersonalAccessTokenScopeListSchema = z
  .array(z.unknown())
  .transform((items) =>
    items.filter(
      (item): item is PersonalAccessTokenScope =>
        item === "full" || item === "mcp:read" || item === "mcp:write",
    ),
  );

// Personal access tokens (account-level, mirrors packages/core/types/api.ts
// PersonalAccessToken). Lenient: nullable dates default to null so a drifted
// body degrades to a row with blank metadata instead of a crash.
const personalAccessTokenShape = {
  id: z.string().default(""),
  name: z.string().default(""),
  token_prefix: z.string().default(""),
  scopes: PersonalAccessTokenScopeListSchema.optional().catch(undefined),
  workspace_id: z.string().nullable().optional().catch(undefined),
  workspace_slug: z.string().nullable().optional().catch(undefined),
  workspace_name: z.string().nullable().optional().catch(undefined),
  expires_at: z.string().nullable().default(null),
  last_used_at: z.string().nullable().default(null),
  created_at: z.string().default(""),
};

export const PersonalAccessTokenSchema: z.ZodType<PersonalAccessToken> = z
  .object(personalAccessTokenShape)
  .loose();

export const PersonalAccessTokenListSchema = z
  .array(PersonalAccessTokenSchema)
  .default([]);

export const CreatePersonalAccessTokenResponseSchema: z.ZodType<CreatePersonalAccessTokenResponse> =
  z
    .object({ ...personalAccessTokenShape, token: z.string().default("") })
    .loose();

/** One workspace MCP server library / agent-assignment entry (mirrors
 *  packages/core/api/schemas.ts WorkspaceMcpServerSchema + GH #6062). The
 *  API is deliberately write-only: only identity + transport round-trip, the
 *  stored `config` never returns. `enabled` is present only on an agent's
 *  assignment list (the per-binding toggle); the library listing omits it.
 *  `.loose()` so a newer server can add fields without breaking mobile. */
export const WorkspaceMcpServerSchema: z.ZodType<WorkspaceMcpServer> = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    name: z.string().default(""),
    transport: z.string().default("unknown"),
    enabled: z.boolean().optional(),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
  })
  .loose();

export const WorkspaceMcpServerListSchema = z
  .array(WorkspaceMcpServerSchema)
  .default([]);

export const EMPTY_WORKSPACE_MCP_SERVER: WorkspaceMcpServer = {
  id: "",
  workspace_id: "",
  name: "",
  transport: "unknown",
  created_at: "",
  updated_at: "",
};

export const EMPTY_WORKSPACE_MCP_SERVER_LIST: WorkspaceMcpServer[] = [];

// ── VCS integration (iteration-59) ──────────────────────────────────────────
// Self-hosted Git provider connections (Forgejo / Gitea / GitLab), mirroring
// `packages/core/types/vcs.ts`. Secrets never round-trip; the list endpoint
// returns identities only. `webhook_url` is empty when the server has no
// public URL configured (the UI then prefixes `webhook_path`). The three
// deployment/visibility flags (`available` / `configured` / `can_manage`) are
// optional — older backends omit them, and each is defaulted to the policy
// core's client contract (available→true so the section still renders,
// configured→false, can_manage→false) rather than crashing the page.
//
// The provider field is z.string() (not z.enum) so a future server-side
// provider value renders verbatim instead of failing the whole parse — same
// drift-downgrades-not-crashes rule as NotificationPreferenceResponseSchema.
// The base object is kept untyped (ZodObject) so Connect... can safeExtend it;
// the exported schemas carry the core type via `as unknown as`, same pattern
// as CommentSchema above.
const VCSConnectionObjectSchema = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    provider: z.string().default("forgejo"),
    instance_url: z.string().default(""),
    account_login: z.string().default(""),
    webhook_url: z.string().default(""),
    webhook_path: z.string().default(""),
    created_at: z.string().default(""),
  })
  .loose();

export const VCSConnectionSchema: z.ZodType<VCSConnection> =
  VCSConnectionObjectSchema as unknown as z.ZodType<VCSConnection>;

export const ListVCSConnectionsResponseSchema: z.ZodType<ListVCSConnectionsResponse> =
  z
    .object({
      connections: z.array(VCSConnectionSchema).default([]),
      // visibility / deployment flags — all optional (see note above)
      available: z.boolean().optional(),
      configured: z.boolean().optional(),
      can_manage: z.boolean().optional(),
    })
    .loose() as unknown as z.ZodType<ListVCSConnectionsResponse>;

export const EMPTY_VCS_CONNECTION: VCSConnection = {
  id: "",
  workspace_id: "",
  provider: "forgejo",
  instance_url: "",
  account_login: "",
  webhook_url: "",
  webhook_path: "",
  created_at: "",
};

/** Connection response after connecting (or rotating) — the one-time
 *  plaintext webhook secret is included exactly once. */
export const ConnectVCSResponseSchema: z.ZodType<ConnectVCSResponse> =
  VCSConnectionObjectSchema.safeExtend({
    webhook_secret: z.string().default(""),
  }) as unknown as z.ZodType<ConnectVCSResponse>;

export const EMPTY_LIST_VCS_CONNECTIONS_RESPONSE: ListVCSConnectionsResponse = {
  connections: [],
  available: true,
  configured: false,
  can_manage: false,
};

// ── External-channel installations (iteration-98 / A14) ──────────────────────
// Per-agent channel bindings (Lark / Slack / DingTalk / WeCom), mirroring
// `packages/core/types/{lark,slack,dingtalk,wecom}.ts`. Each list endpoint
// returns `{ installations[], configured, install_supported? }`:
// `configured` gates the bind entry point (false → "ask the operator"),
// `install_supported` gates NEW installs only — an already-bound agent still
// renders its connected card when the flag flips off. Optional/lenient fields
// follow the core "drift downgrades, never crashes" rule: a backend that omits
// (or a future server that adds) a field never takes down the page; status
// uses z.string() so an unknown lifecycle value renders instead of failing the
// parse, and the UI only treats "active" as connected.
const LarkInstallationObjectSchema = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    app_id: z.string().default(""),
    tenant_key: z.string().nullable().optional(),
    bot_open_id: z.string().default(""),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
    region: z.string().optional(),
    installed_at: z.string().default(""),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
  })
  .loose();

export const LarkInstallationSchema: z.ZodType<LarkInstallation> =
  LarkInstallationObjectSchema as unknown as z.ZodType<LarkInstallation>;

export const ListLarkInstallationsResponseSchema: z.ZodType<ListLarkInstallationsResponse> =
  z
    .object({
      installations: z.array(LarkInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
    })
    .loose() as unknown as z.ZodType<ListLarkInstallationsResponse>;

export const EMPTY_LARK_INSTALLATION: LarkInstallation = {
  id: "",
  workspace_id: "",
  agent_id: "",
  app_id: "",
  bot_open_id: "",
  installer_user_id: "",
  status: "revoked",
  installed_at: "",
  created_at: "",
  updated_at: "",
};

export const EMPTY_LIST_LARK_INSTALLATIONS_RESPONSE: ListLarkInstallationsResponse = {
  installations: [],
  configured: false,
};

// Lark device-flow install (iteration 170) — the two halves of the
// scan-to-bind handshake, mirroring `packages/core/types/lark.ts:48-83`.
// `begin` hands back the session + QR URL and the cadence to poll at;
// the status read is discriminated by `status`, with `error_reason` the
// stable code the UI switches on (never `error_message`, which is a
// diagnostic tail). Both parse leniently: a missing cadence falls back to
// the 5s default and an unknown status renders as "pending" rather than
// killing the poll loop, so a server that grows a new lifecycle value
// degrades instead of stranding the user on a stale QR.
const BeginLarkInstallResponseObjectSchema = z
  .object({
    session_id: z.string().default(""),
    qr_code_url: z.string().default(""),
    expires_in_seconds: z.number().default(0),
    poll_interval_seconds: z.number().default(5),
  })
  .loose();

export const BeginLarkInstallResponseSchema: z.ZodType<BeginLarkInstallResponse> =
  BeginLarkInstallResponseObjectSchema as unknown as z.ZodType<BeginLarkInstallResponse>;

export const EMPTY_BEGIN_LARK_INSTALL_RESPONSE: BeginLarkInstallResponse = {
  session_id: "",
  qr_code_url: "",
  expires_in_seconds: 0,
  poll_interval_seconds: 5,
};

const LarkInstallStatusResponseObjectSchema = z
  .object({
    status: z.string().default("pending"),
    installation_id: z.string().optional(),
    error_reason: z.string().optional(),
    error_message: z.string().optional(),
  })
  .loose();

export const LarkInstallStatusResponseSchema: z.ZodType<LarkInstallStatusResponse> =
  LarkInstallStatusResponseObjectSchema as unknown as z.ZodType<LarkInstallStatusResponse>;

export const EMPTY_LARK_INSTALL_STATUS_RESPONSE: LarkInstallStatusResponse = {
  status: "pending",
};

const SlackInstallationObjectSchema = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    team_id: z.string().default(""),
    bot_user_id: z.string().default(""),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
    installed_at: z.string().default(""),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
  })
  .loose();

export const SlackInstallationSchema: z.ZodType<SlackInstallation> =
  SlackInstallationObjectSchema as unknown as z.ZodType<SlackInstallation>;

export const ListSlackInstallationsResponseSchema: z.ZodType<ListSlackInstallationsResponse> =
  z
    .object({
      installations: z.array(SlackInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
    })
    .loose() as unknown as z.ZodType<ListSlackInstallationsResponse>;

export const EMPTY_SLACK_INSTALLATION: SlackInstallation = {
  id: "",
  workspace_id: "",
  agent_id: "",
  team_id: "",
  bot_user_id: "",
  installer_user_id: "",
  status: "revoked",
  installed_at: "",
  created_at: "",
  updated_at: "",
};

export const EMPTY_LIST_SLACK_INSTALLATIONS_RESPONSE: ListSlackInstallationsResponse = {
  installations: [],
  configured: false,
};

const DingTalkInstallationObjectSchema = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
    installed_at: z.string().default(""),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
    // False only when an admin is looking at an installation whose Agent row is
    // gone (the Agent was hard-deleted). Absent on older backends, so it stays
    // optional — `.default(true)` would turn "the server never said" into an
    // assertion that the agent exists.
    agent_available: z.boolean().optional(),
    // DingTalk staff ids linked by the CURRENT user only. Absent means "none
    // linked"; the server scopes this per member so it can never leak another
    // member's DingTalk identity.
    bound_dingtalk_user_ids: z.array(z.string()).optional(),
  })
  .loose();

export const DingTalkInstallationSchema: z.ZodType<DingTalkInstallation> =
  DingTalkInstallationObjectSchema as unknown as z.ZodType<DingTalkInstallation>;

export const ListDingTalkInstallationsResponseSchema: z.ZodType<ListDingTalkInstallationsResponse> =
  z
    .object({
      installations: z.array(DingTalkInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
      // Retired upstream in MUL-6426 along with the group-routes endpoints.
      // Declared so a drifted value cannot ride `.loose()` into a truthiness
      // check; nothing in mobile branches on it any more (group discovery has
      // its own gate, `group_discovery_supported`).
      group_routing_supported: z.boolean().optional(),
    })
    .loose() as unknown as z.ZodType<ListDingTalkInstallationsResponse>;

/** One bot of one installation inside one observed group. */
export const DingTalkGroupBotSchema: z.ZodType<DingTalkGroupBot> = z
  .object({
    installation_id: z.string().default(""),
    agent_id: z.string().default(""),
    bot_name: z.string().default(""),
    bot_identity_issue: z.string().default(""),
    last_active_at: z.string().optional(),
    mention_count: z.number().optional(),
  })
  .loose() as unknown as z.ZodType<DingTalkGroupBot>;

export const DingTalkGroupSchema: z.ZodType<DingTalkGroup> = z
  .object({
    conversation_id: z.string().default(""),
    conversation_title: z.string().default(""),
    // `.catch([])` as well as `.default([])`: a group whose `bots` arrived as
    // something other than an array must degrade to "no bots" — the row then
    // simply does not belong to any installation — instead of throwing inside
    // the list render and taking the whole card down.
    bots: z.array(DingTalkGroupBotSchema).catch([]).default([]),
  })
  .loose() as unknown as z.ZodType<DingTalkGroup>;

export const ListDingTalkGroupsResponseSchema: z.ZodType<ListDingTalkGroupsResponse> =
  z
    .object({
      groups: z.array(DingTalkGroupSchema).default([]),
      // The capability gate. Defaults to FALSE, never true: a body that drifted
      // must not make the phone poll an endpoint the server may not have.
      group_discovery_supported: z.boolean().default(false),
      inactive_group_counts: z.record(z.string(), z.number()).optional(),
      bot_identities: z.record(z.string(), DingTalkGroupBotSchema).optional(),
      next_offset: z.number().optional(),
    })
    .loose() as unknown as z.ZodType<ListDingTalkGroupsResponse>;

export const EMPTY_LIST_DINGTALK_GROUPS_RESPONSE: ListDingTalkGroupsResponse = {
  groups: [],
  group_discovery_supported: false,
};

export const EMPTY_DINGTALK_INSTALLATION: DingTalkInstallation = {
  id: "",
  workspace_id: "",
  agent_id: "",
  installer_user_id: "",
  status: "revoked",
  installed_at: "",
  created_at: "",
  updated_at: "",
};

export const EMPTY_LIST_DINGTALK_INSTALLATIONS_RESPONSE: ListDingTalkInstallationsResponse = {
  installations: [],
  configured: false,
};

const WecomInstallationObjectSchema = z
  .object({
    id: z.string().default(""),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    bot_id: z.string().default(""),
    bot_name: z.string().optional(),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
  })
  .loose();

export const WecomInstallationSchema: z.ZodType<WecomInstallation> =
  WecomInstallationObjectSchema as unknown as z.ZodType<WecomInstallation>;

export const ListWecomInstallationsResponseSchema: z.ZodType<ListWecomInstallationsResponse> =
  z
    .object({
      installations: z.array(WecomInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
      scan_install_supported: z.boolean().optional(),
    })
    .loose() as unknown as z.ZodType<ListWecomInstallationsResponse>;

export const BeginWecomInstallResponseSchema: z.ZodType<BeginWecomInstallResponse> =
  z
    .object({
      session_id: z.string(),
      status: z.string().default("error"),
      poll_interval_seconds: z.number().optional().default(1),
    })
    .loose();

export const MALFORMED_BEGIN_WECOM_INSTALL_RESPONSE: BeginWecomInstallResponse = {
  session_id: "",
  status: "error",
  poll_interval_seconds: 1,
};

export const WecomInstallStatusResponseSchema: z.ZodType<WecomInstallStatusResponse> =
  z
    .object({
      status: z.string().default("error"),
      qr_code_url: z.string().optional(),
      expires_in_seconds: z.number().optional(),
      poll_interval_seconds: z.number().optional().default(2),
      installation_id: z.string().optional(),
      error_reason: z.string().optional(),
    })
    .loose();

export const MALFORMED_WECOM_INSTALL_STATUS_RESPONSE: WecomInstallStatusResponse = {
  status: "error",
  poll_interval_seconds: 2,
  error_reason: "internal_error",
};

// WeChat (Weixin iLink QR login) schemas — mirrors `packages/core/weixin/schema.ts`.
export const WeixinInstallationSchema: z.ZodType<WeixinInstallation> = z
  .object({
    id: z.string(),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    bot_id: z.string().default(""),
    user_id: z.string().default(""),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
    installed_at: z.string().default(""),
  })
  .loose();

export const ListWeixinInstallationsResponseSchema: z.ZodType<ListWeixinInstallationsResponse> =
  z
    .object({
      installations: z.array(WeixinInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
    })
    .loose();

export const EMPTY_LIST_WEIXIN_INSTALLATIONS_RESPONSE: ListWeixinInstallationsResponse = {
  installations: [],
  configured: false,
};

export const isWeixinVerificationRequired = (status?: string) =>
  status?.includes("need_verifycode") === true;

export const WeixinLoginSchema: z.ZodType<WeixinLogin> = z
  .object({
    id: z.string().min(1),
    status: z
      .union([
        z.enum([
          "wait",
          "scaned",
          "scaned_but_redirect",
          "confirmed",
          "expired",
          "verify_code_blocked",
          "binded_redirect",
          "cancelled",
          "error",
        ]),
        z.string().refine(isWeixinVerificationRequired),
      ])
      .catch("error"),
    qr_code_url: z.string().optional(),
    installation_id: z.string().optional(),
    expires_at: z.string().default(""),
  })
  .loose()
  .refine((login) => login.status !== "confirmed" || !!login.installation_id);

export const INVALID_WEIXIN_LOGIN: WeixinLogin = {
  id: "",
  status: "error",
  expires_at: "",
};

export const isWeixinLoginPending = (status?: string) =>
  status === "wait" ||
  status === "scaned" ||
  isWeixinVerificationRequired(status) ||
  status === "scaned_but_redirect";

// Telegram BYO Bot schemas — mirrors `packages/core/api/schemas.ts`.
export const TelegramInstallationSchema: z.ZodType<TelegramInstallation> = z
  .object({
    id: z.string(),
    workspace_id: z.string().default(""),
    agent_id: z.string().default(""),
    bot_id: z.string().default(""),
    bot_username: z.string().default(""),
    installer_user_id: z.string().default(""),
    status: z.string().default("revoked"),
    installed_at: z.string().default(""),
    created_at: z.string().default(""),
    updated_at: z.string().default(""),
  })
  .loose();

export const EMPTY_TELEGRAM_INSTALLATION: TelegramInstallation = {
  id: "",
  workspace_id: "",
  agent_id: "",
  bot_id: "",
  bot_username: "",
  installer_user_id: "",
  status: "revoked",
  installed_at: "",
  created_at: "",
  updated_at: "",
};

export const ListTelegramInstallationsResponseSchema: z.ZodType<ListTelegramInstallationsResponse> =
  z
    .object({
      installations: z.array(TelegramInstallationSchema).default([]),
      configured: z.boolean().default(false),
      install_supported: z.boolean().optional(),
    })
    .loose();

export const EMPTY_LIST_TELEGRAM_INSTALLATIONS_RESPONSE: ListTelegramInstallationsResponse = {
  installations: [],
  configured: false,
};

export const EMPTY_WECOM_INSTALLATION: WecomInstallation = {
  id: "",
  workspace_id: "",
  agent_id: "",
  bot_id: "",
  installer_user_id: "",
  status: "revoked",
};

export const EMPTY_LIST_WECOM_INSTALLATIONS_RESPONSE: ListWecomInstallationsResponse = {
  installations: [],
  configured: false,
};

// ── Plugins (iteration-99) ──────────────────────────────────────────────────
// Plugin catalog + workspace installations, mirroring `packages/core/types/
// plugin.ts` and the zod schemas in `packages/core/api/schemas.ts:78-202`.
// Lenient by design: a backend that omits (or a future server that adds) a
// field never takes the page down — every array defaults to `[]`, booleans
// default false, and unknown keys pass through via `.loose()`.
const PluginBindingSchema = z
  .object({
    scope_type: z.string().default("workspace"),
    scope_id: z.string().default(""),
    enabled: z.boolean().default(false),
    revision: z.number().default(0),
  })
  .loose();

export const PluginInstallationSchema: z.ZodType<PluginInstallation> = z
  .object({
    id: z.string(),
    plugin_key: z.string().default(""),
    display_name: z.string().default(""),
    desired_version: z.string().default(""),
    active_version: z.string().optional(),
    enabled: z.boolean().default(false),
    desired_generation: z.number().default(0),
    active_generation: z.number().default(0),
    lifecycle_status: z.string().default("error"),
    health_state: z.string().optional(),
    health_reason: z.string().optional(),
    description: z.string().optional(),
    publisher: z.string().default(""),
    publisher_type: z.string().default(""),
    trust_tier: z.string().default(""),
    source_kind: z.string().default("bundled"),
    source_ref: z.string().default(""),
    uploader_id: z.string().optional(),
    manifest_digest: z.string().default(""),
    archive_digest: z.string().default(""),
    artifact_digest: z.string().default(""),
    signature_verified: z.boolean().default(false),
    requested_capabilities: z.array(z.string()).default([]),
    available_versions: z.array(z.string()).default([]),
    contributions: z.array(z.string()).default([]),
    contribution_details: z.array(
      z
        .object({
          key: z.string(),
          type: z.string().default(""),
          name: z.string().default(""),
          description: z.string().default(""),
          entry_path: z.string().default(""),
          entry_digest: z.string().default(""),
        })
        .loose(),
    ).default([]),
    bindings: z.array(PluginBindingSchema).default([]),
  })
  .loose() as unknown as z.ZodType<PluginInstallation>;

export const EMPTY_PLUGIN_INSTALLATION: PluginInstallation = {
  id: "",
  plugin_key: "",
  display_name: "",
  desired_version: "",
  enabled: false,
  desired_generation: 0,
  active_generation: 0,
  lifecycle_status: "error",
  publisher: "",
  publisher_type: "",
  trust_tier: "",
  source_kind: "bundled",
  source_ref: "",
  manifest_digest: "",
  archive_digest: "",
  artifact_digest: "",
  signature_verified: false,
  requested_capabilities: [],
  available_versions: [],
  contributions: [],
  contribution_details: [],
  bindings: [],
};

export const PluginInstallationListResponseSchema: z.ZodType<PluginInstallationListResponse> =
  z
    .object({
      plugins: z.array(PluginInstallationSchema).default([]),
    })
    .loose() as unknown as z.ZodType<PluginInstallationListResponse>;

export const EMPTY_PLUGIN_INSTALLATION_LIST: PluginInstallationListResponse = {
  plugins: [],
};

const PluginCatalogContributionSchema: z.ZodType<PluginCatalogContribution> =
  z
    .object({
      key: z.string(),
      type: z.string().default(""),
      name: z.string().default(""),
      description: z.string().default(""),
      entry_path: z.string().default(""),
      entry_digest: z.string().default(""),
    })
    .loose() as unknown as z.ZodType<PluginCatalogContribution>;

export const PluginCatalogReleaseSchema: z.ZodType<PluginCatalogRelease> = z
  .object({
    plugin_key: z.string(),
    name: z.string().default(""),
    description: z.string().default(""),
    version: z.string(),
    publisher: z.string().default(""),
    publisher_type: z.string().default(""),
    trust_tier: z.string().default(""),
    source_kind: z.string().default("bundled"),
    source_ref: z.string().default(""),
    requested_capabilities: z.array(z.string()).default([]),
    host_api: z.string().default(""),
    required_daemon_features: z.array(z.string()).default([]),
    signature_key_id: z.string().default(""),
    signature_verified: z.boolean().default(false),
    manifest_digest: z.string().default(""),
    archive_digest: z.string().default(""),
    artifact_digest: z.string().default(""),
    compatible: z.boolean().default(false),
    compatibility_reason: z.string().optional(),
    contributions: z.array(PluginCatalogContributionSchema).default([]),
    installation: PluginInstallationSchema.optional(),
  })
  .loose() as unknown as z.ZodType<PluginCatalogRelease>;

export const PluginCatalogResponseSchema: z.ZodType<PluginCatalogResponse> = z
  .object({
    releases: z.array(PluginCatalogReleaseSchema).default([]),
    diagnostics: z.array(
      z
        .object({
          source_ref: z.string().default(""),
          code: z.string().default("unknown"),
          message: z.string().default(""),
        })
        .loose(),
    ).default([]),
    supported: z.boolean().optional().default(true),
  })
  .loose() as unknown as z.ZodType<PluginCatalogResponse>;

export const EMPTY_PLUGIN_CATALOG: PluginCatalogResponse = {
  releases: [],
  diagnostics: [],
  supported: false,
};

/** Request bodies for install / upgrade (mirrors core PluginReleaseRequest). */
export const PluginReleaseRequestSchema: z.ZodType<PluginReleaseRequest> = z
  .object({
    plugin_key: z.string(),
    version: z.string(),
  })
  .loose() as unknown as z.ZodType<PluginReleaseRequest>;

/** Request body for enable/disable (mirrors core PluginBindingRequest). */
export const PluginBindingRequestSchema: z.ZodType<PluginBindingRequest> = z
  .object({
    scope_type: z.string(),
    scope_id: z.string(),
  })
  .loose() as unknown as z.ZodType<PluginBindingRequest>;

// ── App config / feature flags (iteration-99) ───────────────────────────────
// /api/config — once read by web at boot into `@multica/core/config`, mobile
// now lazily fetches it to gate flag-controlled surfaces (Plugins etc.).
// AppConfigResponse is deliberately mobile-local (core exposes the schema
// under packages/core/api/schemas.ts, not core/types). Lenient: older servers
// omit feature_flags / vcs_integration_available, each defaulting safe.
export interface AppConfigResponse {
  cdn_domain: string;
  cdn_signed?: boolean;
  allow_signup: boolean;
  google_client_id?: string;
  posthog_key?: string;
  posthog_host?: string;
  analytics_environment?: string;
  daemon_server_url?: string;
  daemon_app_url?: string;
  workspace_creation_disabled?: boolean;
  vcs_integration_available?: boolean;
  feature_flags?: Record<string, boolean>;
  comment_delete_keep_replies_supported?: boolean;
  agent_conversation_starters_supported?: boolean;
  server_version?: string;
}

const BooleanWithDefaultSchema = (fallback: boolean) =>
  z.boolean().default(fallback);

const FeatureFlagsSchema = z.record(
  z.string(),
  BooleanWithDefaultSchema(false),
).default({});

export const AppConfigSchema = z
  .object({
    cdn_domain: z.string().default(""),
    cdn_signed: BooleanWithDefaultSchema(false),
    allow_signup: BooleanWithDefaultSchema(true),
    google_client_id: z.string().optional(),
    posthog_key: z.string().optional(),
    posthog_host: z.string().optional(),
    analytics_environment: z.string().optional(),
    daemon_server_url: z.string().optional(),
    daemon_app_url: z.string().optional(),
    workspace_creation_disabled: BooleanWithDefaultSchema(false).optional(),
    vcs_integration_available: BooleanWithDefaultSchema(false).optional(),
    feature_flags: FeatureFlagsSchema,
    // Deployment capability (#8296): deleting a comment keeps its replies.
    // Absent on older servers, which delete the replies too, so it fails
    // closed — see `lib/comment-deletion.ts`.
    comment_delete_keep_replies_supported:
      BooleanWithDefaultSchema(false).optional(),
    // Deployment capability (MUL-6629): the server persists per-agent
    // conversation starters and answers `conversation_starters` on reads.
    // Fails closed — an older server that omits it gets no starter editor and
    // no deep link into one, rather than a surface whose save is dropped.
    agent_conversation_starters_supported:
      BooleanWithDefaultSchema(false).optional(),
    server_version: z.string().optional(),
  })
  .loose();

export const EMPTY_APP_CONFIG: AppConfigResponse = {
  cdn_domain: "",
  cdn_signed: false,
  allow_signup: true,
  google_client_id: "",
  daemon_server_url: "",
  daemon_app_url: "",
  workspace_creation_disabled: false,
  vcs_integration_available: false,
  feature_flags: {},
  comment_delete_keep_replies_supported: false,
  agent_conversation_starters_supported: false,
};

// ── Feedback (iteration-100) ───────────────────────────────────────────────
// POST /api/feedback — global help/feedback alignment with web
// (packages/core/feedback/types.ts + packages/core/api/client.ts createFeedback,
//  server/internal/handler/feedback.go). Types are deliberately mobile-local
// (core keeps them under packages/core/feedback, not core/types). Lenient:
// kind may be absent (server falls back to "general"), extra fields pass
// through, a drift response degrades to the empty shape.
export const FEEDBACK_KINDS = ["bug", "feature", "general", "praise"] as const;

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FeedbackKindSchema = z.enum(FEEDBACK_KINDS);

/** Request body for POST /api/feedback (mirrors web CreateFeedbackInput). */
export interface CreateFeedbackInput {
  message: string;
  url?: string;
  workspace_id?: string;
  kind?: FeedbackKind;
  context?: unknown;
}

export const CreateFeedbackInputSchema: z.ZodType<CreateFeedbackInput> = z
  .object({
    message: z.string(),
    url: z.string().optional(),
    workspace_id: z.string().optional(),
    kind: FeedbackKindSchema.optional(),
    context: z.unknown().optional(),
  })
  .loose() as unknown as z.ZodType<CreateFeedbackInput>;

/** Response shape of POST /api/feedback (201). */
export interface CreateFeedbackResponse {
  id: string;
  created_at: string;
}

export const CreateFeedbackResponseSchema: z.ZodType<CreateFeedbackResponse> =
  z
    .object({
      id: z.string().default(""),
      created_at: z.string().default(""),
    })
    .loose() as unknown as z.ZodType<CreateFeedbackResponse>;

export const EMPTY_FEEDBACK_RESPONSE: CreateFeedbackResponse = {
  id: "",
  created_at: "",
};

// ---- Wakeups (MYS-2023) -------------------------------------------------
//
// Same lenient posture as the rest of this file. The load-bearing decision is
// `condition`: it is a seven-way discriminated union on the wire, and the
// renderer branches on `type` / `field`. Parsing it strictly would turn a
// server that adds an eighth variant into a dropped condition — the row would
// render with no description at all. So it is validated as "an object with a
// string `type`", and each variant's own fields are read defensively by the
// renderer, which already has a fallback sentence (`wakeups.cond.childrenAll`)
// for a shape it cannot name.

/** The discriminator plus whatever else the variant carries. `loose()` keeps
 *  the variant's own fields (`field`, `value`, `stage`, …) instead of
 *  stripping them, and `passthrough` on `type` keeps the parse total. */
export const WakeupConditionSchema = z
  .object({ type: z.string() })
  .loose() as unknown as z.ZodType<WakeupCondition>;

/**
 * The rule object itself, kept un-cast so a LATER schema can derive from it.
 *
 * `IssueWakeupSchema` below is annotated `z.ZodType<IssueWakeup>`, which erases
 * the concrete `ZodObject` type — and with it `.omit()` / `.extend()`. The
 * workspace table's row is this same rule minus `instruction` plus the issue's
 * own facts, so it derives from this const rather than re-listing thirty
 * fields that would drift the first time the server adds one.
 */
const IssueWakeupObject = z.object({
  id: z.string(),
  issue_id: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  // NULLABLE, and that is not defensive padding: the live server sends
  // `agent_id: null` for a rule whose target agent was deleted. Measured on
  // mu.zztweb.top — one of nine active rows came back with a null agent_id and
  // a `created_by_agent` source, and a `z.string()` here rejects the WHOLE
  // page, so that single row blanked the entire workspace table (caught on the
  // Pixel 5, not by the mocked suite). An empty string is the right degrade:
  // the row still renders, and `wakeups.no_target` says it has no agent.
  agent_id: z
    .string()
    .nullable()
    .transform((value) => value ?? "")
    .default(""),
  // The server hydrates this; a rule whose agent was deleted sends no name, so
  // the row degrades to "no target" rather than being dropped.
  agent_name: z
    .string()
    .nullable()
    .transform((value) => value ?? "")
    .default(""),
  instruction: z.string().default(""),
  // Unknown kind → "event", the conservative reading: the row still renders,
  // and `trigger()` describes it as waiting rather than claiming a schedule it
  // cannot read.
  kind: z.enum(["event", "at", "every", "cron"]).catch("event"),
  mode: z.enum(["once", "continuous"]).catch("once"),
  event_types: z.array(z.string()).default([]),
  filter_agent_id: z.string().nullable().default(null),
  filter_task_id: z.string().nullable().default(null),
  filter_actor_type: z.enum(["member", "agent"]).nullable().catch(null),
  filter_actor_id: z.string().nullable().default(null),
  filter_actor_name: z.string().nullable().default(null),
  interval_seconds: z.number().nullable().default(null),
  cron_expression: z.string().nullable().default(null),
  timezone: z.string().default("UTC"),
  next_fire_at: z.string().nullable().default(null),
  enabled: z.boolean().default(false),
  revision: z.number().optional(),
  disabled_at: z.string().nullable().default(null),
  last_task_id: z.string().nullable().default(null),
  last_error: z.string().nullable().default(null),
  filter_agent_name: z.string().nullable().default(null),
  last_task_status: z.string().nullable().default(null),
  expires_at: z.string().nullable().default(null),
  expiry_seconds: z.number().nullable().default(null),
  on_timeout: z.enum(["wake", "end"]).nullable().catch(null),
  timed_out_at: z.string().nullable().default(null),
  created_by_agent: z.boolean().optional(),
  created_at: z.string().nullable().default(null).optional(),
  created_by_name: z.string().nullable().default(null),
  source_agent_id: z.string().nullable().default(null),
  source_agent_name: z.string().nullable().default(null),
  condition: WakeupConditionSchema.nullable().default(null),
  max_fires: z.number().nullable().default(null),
  fire_count: z.number().default(0),
  paused_reason: z.enum(["max_fires", "loop", "rate"]).nullable().catch(null),
}).loose();

export const IssueWakeupSchema: z.ZodType<IssueWakeup> = IssueWakeupObject;

export const IssueWakeupListSchema = z.array(IssueWakeupSchema).default([]);
export const EMPTY_ISSUE_WAKEUP_LIST: IssueWakeup[] = [];

/**
 * `GET /api/issue-wakeup-paused` — rules the platform paused on open issues.
 * Mirrors `packages/core/api/schemas.ts` `PausedWakeupSchema`.
 */
export const PausedWakeupSchema: z.ZodType<PausedWakeup> = z
  .object({
    issue_id: z.string(),
    id: z.string(),
    agent_id: z.string(),
    paused_reason: z.enum(["max_fires", "loop", "rate"]).catch("rate"),
  })
  .loose();

export const PausedWakeupListSchema = z
  .array(z.unknown())
  .transform((raw) => {
    const rows: PausedWakeup[] = [];
    for (const entry of raw) {
      const parsed = PausedWakeupSchema.safeParse(entry);
      if (parsed.success) rows.push(parsed.data);
    }
    return rows;
  });

export const EMPTY_PAUSED_WAKEUP_LIST: PausedWakeup[] = [];

/**
 * `GET /api/issue-wakeup-summaries` — workspace-wide active wakeup summaries.
 * Mirrors `packages/core/api/schemas.ts` `IssueWakeupSummaryRowSchema`.
 */
export const IssueWakeupSummaryRowSchema: z.ZodType<IssueWakeupSummaryRow> =
  IssueWakeupObject.pick({
    id: true,
    issue_id: true,
    agent_id: true,
    agent_name: true,
    kind: true,
    mode: true,
    event_types: true,
    filter_task_id: true,
    filter_agent_name: true,
    interval_seconds: true,
    filter_actor_type: true,
    filter_actor_id: true,
    filter_actor_name: true,
    cron_expression: true,
    timezone: true,
    next_fire_at: true,
    expires_at: true,
    condition: true,
    created_by_agent: true,
    created_at: true,
  })
    .extend({
      active_count: z.number().int().positive(),
      event_count: z.number().int().nonnegative(),
    })
    .loose();

export const IssueWakeupSummaryListSchema = z
  .array(z.unknown())
  .transform((raw) => {
    const rows: IssueWakeupSummaryRow[] = [];
    for (const entry of raw) {
      const parsed = IssueWakeupSummaryRowSchema.safeParse(entry);
      if (parsed.success) rows.push(parsed.data);
    }
    return rows;
  });

export const EMPTY_ISSUE_WAKEUP_SUMMARY_LIST: IssueWakeupSummaryRow[] = [];

/**
 * `GET /api/issue-waiting-summaries` — workspace-wide active one-shot
 * continuation waits (`self` | `child_done` | `blockers_done`).
 * Mirrors `packages/core/api/schemas.ts` `IssueWaitingSummaryRowSchema`.
 */
export const IssueWaitingSummaryRowSchema: z.ZodType<IssueWaitingSummaryRow> =
  IssueWakeupObject.pick({
    id: true,
    issue_id: true,
    agent_id: true,
    agent_name: true,
    kind: true,
    mode: true,
    event_types: true,
    filter_task_id: true,
    filter_agent_name: true,
    interval_seconds: true,
    filter_actor_type: true,
    filter_actor_id: true,
    filter_actor_name: true,
    cron_expression: true,
    timezone: true,
    next_fire_at: true,
    expires_at: true,
    condition: true,
    created_by_agent: true,
    created_at: true,
  })
    .extend({
      // System rules (`child_done`, `blockers_done`) omit or null `agent_id`.
      agent_id: z
        .string()
        .nullish()
        .catch(null)
        .transform((v) => v ?? ""),
      agent_name: z
        .string()
        .nullish()
        .catch(null)
        .transform((v) => v ?? ""),
      waiting_source: z
        .enum(["self", "child_done", "blockers_done"])
        .catch("self"),
      waiting_until: z.string().nullable().optional().catch(undefined),
      issue_title: z.string().nullable().optional().catch(null),
      issue_identifier: z.string().nullable().optional().catch(null),
      issue_status: z
        .string()
        .nullable()
        .optional()
        .catch(null) as unknown as z.ZodType<
        IssueWaitingSummaryRow["issue_status"]
      >,
    })
    .loose();

/**
 * Per-element tolerant list parser for `GET /api/issue-waiting-summaries`:
 * a single broken row is dropped instead of blanking the whole Waiting tab,
 * while a non-array body fails so callers can surface a retryable load error.
 */
export const IssueWaitingSummaryListSchema = z
  .array(z.unknown())
  .transform((raw) => {
    const rows: IssueWaitingSummaryRow[] = [];
    for (const entry of raw) {
      const parsed = IssueWaitingSummaryRowSchema.safeParse(entry);
      if (parsed.success) rows.push(parsed.data);
    }
    return rows;
  });

/** GET /api/issues/:id/system-wakeups — the platform's own rules. */
export const SystemWakeupSchema: z.ZodType<SystemWakeup> = z.object({
  // Empty until the rule exists on the issue (the first sub-issue change).
  id: z.string().default(""),
  revision: z.number().default(0),
  // The only platform rule today; `catch` keeps an unknown one parseable so a
  // future rule still renders its row instead of vanishing.
  rule: z.literal("child_done").catch("child_done"),
  enabled: z.boolean().default(false),
  instruction: z.string().default(""),
  default_instruction: z.string().default(""),
  customized: z.boolean().default(false),
  paused_reason: z.enum(["max_fires", "loop", "rate"]).nullable().catch(null),
  staged: z.boolean().default(false),
  stage: z.number().nullable().default(null),
  total: z.number().default(0),
  remaining: z.number().default(0),
  waiting: z.array(z.string()).default([]),
  target: z
    .object({
      type: z.enum(["agent", "squad", "member"]).catch("agent"),
      id: z.string().default(""),
      name: z.string().default(""),
    })
    .nullable()
    .catch(null),
  blocked: z
    .enum(["", "backlog", "member_assignee", "no_assignee"])
    .catch(""),
  workspace_default: z.boolean().default(false),
}).loose();

export const SystemWakeupListSchema = z.array(SystemWakeupSchema).default([]);
export const EMPTY_SYSTEM_WAKEUP_LIST: SystemWakeup[] = [];

/** GET /api/issues/:id/wakeups/:wakeupId/runs — a rule's trigger history. */
export const WakeupRunSchema: z.ZodType<WakeupRun> = z.object({
  id: z.string(),
  // Open string: the run statuses are the task statuses, and this build's
  // `AgentTask` union already trails the server's.
  status: z.string().default(""),
  created_at: z.string().default(""),
  started_at: z.string().nullable().default(null),
  completed_at: z.string().nullable().default(null),
  checkin_note: z.string().default(""),
  triggers: z.array(z.string()).default([]),
  commented: z.boolean().default(false),
}).loose();

export const WakeupRunListSchema = z.array(WakeupRunSchema).default([]);
export const EMPTY_WAKEUP_RUN_LIST: WakeupRun[] = [];

/**
 * GET /api/issue-wakeups — the workspace-wide rule table (MYS-2043).
 *
 * `IssueWakeupSchema` minus `instruction`, plus the issue's own facts, the
 * manage flag and the run counters. Built by omitting the one field the
 * endpoint does not send rather than by re-listing the other thirty: a rule
 * table row and a rule are the same rule, and two hand-maintained field lists
 * would drift the first time the server adds one.
 */
export const WorkspaceWakeupSchema: z.ZodType<WorkspaceWakeup> =
  IssueWakeupObject.omit({ instruction: true }).extend({
    issue_title: z.string().default(""),
    issue_identifier: z.string().default(""),
    issue_closed: z.boolean().default(false),
    // Defaults to false — the conservative reading. Web derives the same
    // gate server-side (`issue_wakeup.go:74-90`); a client that assumed true
    // would draw live controls on rows the server will refuse.
    can_manage: z.boolean().default(false),
    active_runs: z.number().default(0),
    task: AgentTaskSchema.nullable().default(null),
    // An unknown source degrades to "member", web's own `catch` default: the
    // row still renders and its source cell still names a person.
    source: z.enum(["member", "agent", "system"]).catch("member"),
    runs_7d: z.number().default(0),
    rule: z.literal("child_done").nullable().default(null),
    system_stage: z.number().nullable().default(null),
    system_remaining: z.number().nullable().default(null),
    target_type: z.string().nullable().default(null),
  }) as unknown as z.ZodType<WorkspaceWakeup>;

/** The five scope inventories. Every one defaults to 0: a server that omits a
 *  scope shows "—"-less zeros rather than crashing the segmented control. */
export const WorkspaceWakeupPageSchema: z.ZodType<WorkspaceWakeupPage> = z.object({
  items: z.array(WorkspaceWakeupSchema).default([]),
  total: z.number().default(0),
  counts: z
    .object({
      active: z.number().default(0),
      all: z.number().default(0),
      paused: z.number().default(0),
      disabled: z.number().default(0),
      ended: z.number().default(0),
    })
    .default({ active: 0, all: 0, paused: 0, disabled: 0, ended: 0 }),
  agents: z
    .array(z.object({ id: z.string(), name: z.string() }))
    .default([]),
}) as unknown as z.ZodType<WorkspaceWakeupPage>;

export const EMPTY_WORKSPACE_WAKEUP_PAGE: WorkspaceWakeupPage = {
  items: [],
  total: 0,
  counts: { active: 0, all: 0, paused: 0, disabled: 0, ended: 0 },
  agents: [],
};

/** GET /api/system-wakeups — the platform rule's workspace default. */
export const WorkspaceSystemWakeupSchema: z.ZodType<WorkspaceSystemWakeup> =
  z.object({
    // `catch` rather than a literal: a future platform rule must still render
    // its row instead of failing the whole page's parse.
    rule: z.literal("child_done").catch("child_done"),
    enabled: z.boolean().default(false),
    instruction: z.string().default(""),
    builtin_instruction: z.string().default(""),
    customized: z.number().default(0),
  }) as unknown as z.ZodType<WorkspaceSystemWakeup>;

export const WorkspaceSystemWakeupListSchema = z
  .array(WorkspaceSystemWakeupSchema)
  .default([]);
export const EMPTY_WORKSPACE_SYSTEM_WAKEUP_LIST: WorkspaceSystemWakeup[] = [];

/** `POST /api/issues/preview-trigger` fallback. The schema itself is core's
 *  (`packages/core/api/schemas.ts:888`, a pure Zod export on the sharing
 *  whitelist); only the mobile-side empty value lives here, following the
 *  `EMPTY_COMMENT_TRIGGER_PREVIEW` precedent above. "No run would start" is
 *  the honest reading of a malformed or unreachable answer, and it is the
 *  benign direction for the one consumer: the create form's caption stays
 *  parked rather than promising a run that may not happen. */
export const EMPTY_ISSUE_TRIGGER_PREVIEW: IssueTriggerPreview = {
  triggers: [],
  total_count: 0,
};

/**
 * `POST /api/auth/refresh` — sliding session renewal (MYS-2538).
 *
 * Fail CLOSED: an unreadable response means "nothing was renewed", so the
 * client keeps the session it already has and retries later. A fallback that
 * claimed renewal would hand the app an empty credential and sign the user
 * out — the exact failure this feature exists to prevent.
 *
 * `renewed: false` is a normal answer, not an error: it means the session is
 * not inside its renewal window yet.
 */
export const RefreshSessionResponseSchema = z
  .object({
    token: z.string().optional(),
    expires_at: z.string().optional(),
    renewed: z.boolean().catch(false).default(false),
    check_again_in_seconds: z.number().int().nonnegative().catch(0).default(0),
  })
  .loose();

export const EMPTY_REFRESH_SESSION_RESPONSE: RefreshSessionResponse = {
  expires_at: undefined,
  renewed: false,
  check_again_in_seconds: 0,
};

// ---------------------------------------------------------------------------
// Account deletion (`/api/me/deletion/*`, MUL-10578).
// Mirrors packages/core/api/schemas.ts:3853-3920.
// Unknown blocker kinds pass through as strings and still block. A preflight
// that fails to parse falls back to "cannot delete" so an irreversible action
// degrades safely.
// ---------------------------------------------------------------------------

export const AccountDeletionWorkspaceSchema: z.ZodType<AccountDeletionWorkspace> =
  z
    .object({
      id: z.string(),
      name: z.string().default(""),
      slug: z.string().default(""),
      role: z.string().default(""),
      member_count: z.number().default(0),
    })
    .loose();

export const AccountDeletionBlockerSchema: z.ZodType<AccountDeletionBlocker> = z
  .object({
    kind: z.string(),
    workspace: AccountDeletionWorkspaceSchema.nullable().default(null),
  })
  .loose();

export const AccountDeletionPreflightSchema: z.ZodType<AccountDeletionPreflight> =
  z
    .object({
      email: z.string().default(""),
      can_delete: z.boolean(),
      blockers: z.array(AccountDeletionBlockerSchema).default([]),
      workspaces_to_delete: z.array(AccountDeletionWorkspaceSchema).default([]),
      workspaces_to_leave: z.array(AccountDeletionWorkspaceSchema).default([]),
    })
    .loose()
    // A server that reports a blocker never allows deletion, whatever can_delete says.
    .transform((p) => ({
      ...p,
      can_delete: p.can_delete && p.blockers.length === 0,
    }));

export const EMPTY_ACCOUNT_DELETION_PREFLIGHT: AccountDeletionPreflight = {
  email: "",
  can_delete: false,
  blockers: [],
  workspaces_to_delete: [],
  workspaces_to_leave: [],
};

const AccountDeletionBlockedBodySchema = z
  .object({
    code: z.literal("account_deletion_blocked"),
    blockers: z.array(AccountDeletionBlockerSchema).default([]),
  })
  .loose();

const AccountDeletionChangedBodySchema = z
  .object({
    code: z.literal("account_deletion_changed"),
    preflight: AccountDeletionPreflightSchema,
  })
  .loose();

/**
 * Current preflight carried by a 409 `account_deletion_changed` from
 * `POST /api/me/deletion`. Null for any other error body.
 */
export function parseAccountDeletionChanged(
  body: unknown,
): AccountDeletionPreflight | null {
  const result = AccountDeletionChangedBodySchema.safeParse(body);
  return result.success ? result.data.preflight : null;
}

/**
 * Blockers carried by a 409 `account_deletion_blocked` from
 * `POST /api/me/deletion/code` or `POST /api/me/deletion`, or null otherwise.
 */
export function parseAccountDeletionBlockers(
  body: unknown,
): AccountDeletionBlocker[] | null {
  const result = AccountDeletionBlockedBodySchema.safeParse(body);
  return result.success ? result.data.blockers : null;
}

// ---------------------------------------------------------------------------
// Two-step verification (`/auth/two-factor`, `/api/me/two-factor/*`, MUL-11964).
// Mirrors packages/core/api/schemas.ts:3922-4066.
// ---------------------------------------------------------------------------

export const TwoFactorPasskeySchema: z.ZodType<TwoFactorPasskey> = z
  .object({
    id: z.string().min(1),
    name: z.string().catch(""),
    created_at: z.string().catch(""),
    last_used_at: z.string().nullable().catch(null),
  })
  .loose();

// Older servers without passkey fields omit totp_available/totp_enabled/
// totp_enabled_at/passkeys_available/passkeys; derive TOTP fields from
// available/enabled/enabled_at just like web.
export const TwoFactorStatusSchema: z.ZodType<TwoFactorStatus> = z
  .object({
    available: z.boolean(),
    enabled: z.boolean().default(false),
    enabled_at: z.string().nullable().default(null),
    recovery_codes_remaining: z.number().int().nonnegative().catch(0),
    totp_available: z.boolean().optional(),
    totp_enabled: z.boolean().optional(),
    totp_enabled_at: z.string().nullable().optional(),
    passkeys_available: z.boolean().catch(false).default(false),
    passkeys: z.array(TwoFactorPasskeySchema).catch([]).default([]),
  })
  .loose()
  .transform((status) => ({
    ...status,
    totp_available: status.totp_available ?? status.available,
    totp_enabled: status.totp_enabled ?? status.enabled,
    totp_enabled_at:
      status.totp_enabled_at === undefined
        ? status.enabled_at
        : status.totp_enabled_at,
  }));

/** Feature off, or a server without 2FA endpoints: hide settings entry. */
export const TWO_FACTOR_UNAVAILABLE: TwoFactorStatus = {
  available: false,
  enabled: false,
  enabled_at: null,
  recovery_codes_remaining: 0,
  totp_available: false,
  totp_enabled: false,
  totp_enabled_at: null,
  passkeys_available: false,
  passkeys: [],
};

/** Fallback after a 2xx disable whose body could not be parsed. */
export const TWO_FACTOR_TURNED_OFF: TwoFactorStatus = {
  available: true,
  enabled: false,
  enabled_at: null,
  recovery_codes_remaining: 0,
  totp_available: true,
  totp_enabled: false,
  totp_enabled_at: null,
  passkeys_available: false,
  passkeys: [],
};

export const TwoFactorTotpSetupSchema: z.ZodType<TwoFactorTotpSetup> = z
  .object({
    secret: z.string().min(1),
    otpauth_url: z.string().min(1),
    expires_in: z.number().positive().catch(900),
  })
  .loose();

export const TwoFactorRecoveryCodesSchema = z
  .object({
    recovery_codes: z.array(z.string().min(1)).min(1),
  })
  .loose();

export const TwoFactorNewRecoveryCodesSchema = z
  .object({
    recovery_codes: z.array(z.string().min(1)).default([]),
  })
  .loose();

export const TwoFactorLoginResponseSchema = z
  .object({
    token: z.string().min(1),
    user: UserSchema,
  })
  .loose();

const TWO_FACTOR_DEFAULT_METHODS = ["totp", "recovery_code"];

const TwoFactorRequiredBodySchema = z
  .object({
    code: z.literal("two_factor_required"),
    challenge: z.string().min(1),
    methods: z.array(z.string()).catch(TWO_FACTOR_DEFAULT_METHODS),
    expires_in: z.number().positive().nullable().catch(null),
  })
  .loose();

/**
 * Challenge carried by a 403 `two_factor_required` from `POST /auth/verify-code`
 * or `POST /auth/google`. Null for any other error body.
 */
export function parseTwoFactorRequired(
  body: unknown,
): TwoFactorChallenge | null {
  const result = TwoFactorRequiredBodySchema.safeParse(body);
  if (!result.success) return null;
  const { challenge, methods, expires_in } = result.data;
  return { challenge, methods, expiresIn: expires_in };
}

// ── Connected Apps, Native Lark / Feishu CLI, App Requests & App Call Quota ──
// Mirrors web/main `packages/core/api/schemas.ts:6158-6340` and
// `AppCallUsageSchema` / `WorkspaceFeaturesSchema`. Enum fields fall back to
// their safest value, `redacted` defaults to `true` (withhold unless explicit),
// and `.loose()` allows forward-compatible server fields.

const appNullableString = z.string().nullish().transform((v) => v ?? null);
export const AppAccountScopeSchema: z.ZodType<AppAccountScope> = z
  .enum(["team", "personal"])
  .catch("personal");
export const AppAccessLevelSchema: z.ZodType<AppAccessLevel> = z
  .enum(["read", "confirm_writes", "write"])
  .catch("confirm_writes");
export const AppActionClassSchema: z.ZodType<AppActionClass> = z
  .enum(["read", "write", "send", "delete", "share"])
  .catch("send");
export const AppActionPolicySchema: z.ZodType<AppActionPolicy> = z
  .enum(["allow", "confirm", "block"])
  .catch("confirm");
export const AppCatalogModeSchema: z.ZodType<AppCatalogMode> = z
  .enum(["all", "curated", "custom"])
  .catch("curated");

export const AppConnectionMetadataSchema = z
  .object({
    brand: z.string().optional().catch(undefined),
    app_id: z.string().optional().catch(undefined),
    account_name: z.string().optional().catch(undefined),
    granted_domains: z.array(z.string()).optional().catch(undefined),
    granted_scopes: z.array(z.string()).optional().catch(undefined),
  })
  .loose();

export const AppConnectionSchema: z.ZodType<AppConnection> = z
  .object({
    id: z.string(),
    toolkit_slug: z.string(),
    status: z.string().default("active"),
    connected_by: appNullableString,
    connected_at: z.string().default(""),
    last_used_at: appNullableString,
    actions_blocked: z.boolean().default(false).catch(false),
    metadata: AppConnectionMetadataSchema.optional().catch(undefined),
  })
  .loose();

export const AgentAppSchema: z.ZodType<AgentApp> = z
  .object({
    agent_id: z.string(),
    toolkit_slug: z.string(),
    account_scope: AppAccountScopeSchema,
    level: AppAccessLevelSchema,
  })
  .loose();

export const AppsOverviewSchema: z.ZodType<AppsOverview> = z
  .object({
    catalog_mode: AppCatalogModeSchema,
    allowed_toolkits: z.array(z.string()).default([]).catch([]),
    can_manage: z.boolean().default(false).catch(false),
    team: z.array(AppConnectionSchema).default([]),
    personal: z.array(AppConnectionSchema).default([]),
    agent_apps: z.array(AgentAppSchema).default([]),
    team_requests: z
      .array(
        z
          .object({
            toolkit_slug: z.string(),
            requested_by: z.array(z.string()).default([]).catch([]),
            asked_by: z.array(z.string()).optional().catch(undefined),
            agent_ids: z.array(z.string()).default([]).catch([]),
            last_requested_at: z.string().default(""),
          })
          .loose(),
      )
      .default([])
      .catch([]),
  })
  .loose();

export const EMPTY_APPS_OVERVIEW: AppsOverview = {
  catalog_mode: "curated",
  allowed_toolkits: [],
  can_manage: false,
  team: [],
  personal: [],
  agent_apps: [],
  team_requests: [],
};

export const PersonalAppImpactSchema: z.ZodType<PersonalAppImpact> = z
  .object({
    agents: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string().default(""),
            workspace_id: z.string().default(""),
            workspace_name: z.string().default(""),
            running: z.boolean().default(false).catch(false),
          })
          .loose(),
      )
      .default([]),
  })
  .loose();

export const EMPTY_PERSONAL_APP_IMPACT: PersonalAppImpact = { agents: [] };

export const AppCatalogEntrySchema: z.ZodType<AppCatalogEntry> = z
  .object({
    slug: z.string(),
    name: z.string().default(""),
    logo: z.string().optional().catch(undefined),
    category: z.string().optional().catch(undefined),
    category_id: z.string().optional().catch(undefined),
    curated: z.boolean().default(false).catch(false),
    recommended_scope: AppAccountScopeSchema.optional(),
    allowed: z.boolean().optional().catch(undefined),
    connect_method: z.enum(["oauth", "key"]).optional().catch(undefined),
    provider: z.string().optional().catch(undefined),
  })
  .loose();

export const AppCatalogResponseSchema: z.ZodType<AppCatalogResponse> = z
  .object({
    catalog_mode: AppCatalogModeSchema,
    apps: z.array(AppCatalogEntrySchema).default([]),
  })
  .loose();

export const EMPTY_APP_CATALOG: AppCatalogResponse = {
  catalog_mode: "curated",
  apps: [],
};

export const AppSettingsResponseSchema = z
  .object({
    catalog_mode: AppCatalogModeSchema,
    allowed_toolkits: z.array(z.string()).default([]).catch([]),
  })
  .loose();

export const AppRulesResponseSchema: z.ZodType<{ rules: AppRule[] }> = z
  .object({
    rules: z
      .array(
        z
          .object({
            action_class: AppActionClassSchema,
            policy: AppActionPolicySchema,
            default_policy: AppActionPolicySchema,
            custom: z.boolean().default(false).catch(false),
          })
          .loose(),
      )
      .default([]),
  })
  .loose();

export const AppActivityResponseSchema: z.ZodType<{ calls: AppToolCall[] }> = z
  .object({
    calls: z
      .array(
        z
          .object({
            id: z.string(),
            agent_id: z.string(),
            issue_id: appNullableString,
            chat_session_id: appNullableString,
            triggered_by: appNullableString,
            tool_slug: z.string(),
            action_class: AppActionClassSchema,
            outcome: z.string(),
            error: appNullableString,
            created_at: z.string(),
          })
          .loose(),
      )
      .default([]),
  })
  .loose();

export const EMPTY_APP_ACTIVITY: { calls: AppToolCall[] } = { calls: [] };

export const TeamAppImpactSchema: z.ZodType<TeamAppImpact> = z
  .object({
    agents: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string().default(""),
          })
          .loose(),
      )
      .default([]),
    active_tasks: z.number().default(0).catch(0),
    active_autopilots: z.number().default(0).catch(0),
    pending_requests: z.number().default(0).catch(0),
  })
  .loose();

export const EMPTY_TEAM_APP_IMPACT: TeamAppImpact = {
  agents: [],
  active_tasks: 0,
  active_autopilots: 0,
  pending_requests: 0,
};

export const AgentAppsResponseSchema: z.ZodType<{ apps: AgentApp[] }> = z
  .object({
    apps: z.array(AgentAppSchema).default([]),
  })
  .loose();

export const EMPTY_AGENT_APPS: { apps: AgentApp[] } = { apps: [] };

export const AppRequestSchema: z.ZodType<AppRequest> = z
  .object({
    id: z.string(),
    kind: z.enum(["action", "connect"]).catch("action"),
    status: z.string(),
    agent_id: z.string(),
    issue_id: appNullableString,
    chat_session_id: appNullableString,
    approver_user_id: z.string(),
    account_scope: AppAccountScopeSchema,
    toolkit_slug: z.string(),
    tool_slug: z.string().default(""),
    action_class: AppActionClassSchema,
    summary: z.string().default(""),
    arguments: z.record(z.string(), z.unknown()).optional().catch(undefined),
    approved_arguments: z
      .record(z.string(), z.unknown())
      .optional()
      .catch(undefined),
    result: z.unknown().optional(),
    error: appNullableString,
    reason: appNullableString,
    // Withhold arguments & result unless the server explicitly says false.
    redacted: z.boolean().default(true).catch(true),
    adds_app: z.boolean().default(false).catch(false),
    can_decide: z.boolean().optional().catch(undefined),
    expires_at: z.string(),
    decided_by: appNullableString,
    decided_at: appNullableString,
    created_at: z.string(),
  })
  .loose();

export const AppRequestListSchema: z.ZodType<AppRequestList> = z
  .object({
    requests: z.array(AppRequestSchema).default([]),
    next_before: appNullableString,
  })
  .loose();

export const EMPTY_APP_REQUEST_LIST: AppRequestList = {
  requests: [],
  next_before: null,
};

export const IssueAppCallsResponseSchema: z.ZodType<{ calls: IssueAppCall[] }> =
  z
    .object({
      calls: z
        .array(
          z
            .object({
              id: z.string(),
              task_id: appNullableString,
              agent_id: z.string(),
              account_scope: AppAccountScopeSchema,
              account_owner_user_id: appNullableString,
              toolkit_slug: z.string(),
              tool_slug: z.string(),
              action_class: AppActionClassSchema,
              outcome: z.string(),
              request_id: appNullableString,
              error: appNullableString,
              created_at: z.string(),
            })
            .loose(),
        )
        .default([]),
    })
    .loose();

export const EMPTY_ISSUE_APP_CALLS: { calls: IssueAppCall[] } = { calls: [] };

export const AppConnectInitSchema: z.ZodType<ComposioConnectInitResponse> = z
  .object({ redirect_url: z.string().min(1) })
  .loose();

export const ComposioToolkitSchema: z.ZodType<ComposioToolkit> = z
  .object({
    slug: z.string(),
    name: z.string().default(""),
    logo: z.string().optional().catch(undefined),
    category: z.string().optional().catch(undefined),
    connectable: z.boolean().default(true).catch(true),
  })
  .loose();

export const ComposioToolkitListSchema = z
  .array(ComposioToolkitSchema)
  .default([]);

export const LarkDomainPresetSchema: z.ZodType<LarkDomainPreset> = z
  .object({
    key: z.string().min(1),
    recommended: z.boolean().catch(false),
    scopes: z.array(z.string()).catch([]),
  })
  .loose();

export const LarkDomainsResponseSchema: z.ZodType<LarkDomainsResponse> = z
  .object({
    domains: z.array(LarkDomainPresetSchema).catch([]),
    existing_app: z
      .object({
        brand: z.string().catch("feishu"),
        app_id: z.string().min(1),
        status: z.string().catch("active"),
        account_name: z.string().optional().catch(undefined),
        granted_domains: z.array(z.string()).optional().catch(undefined),
        granted_scopes: z.array(z.string()).optional().catch(undefined),
      })
      .loose()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
  })
  .loose();

export const EMPTY_LARK_DOMAINS_RESPONSE: LarkDomainsResponse = {
  domains: [],
  existing_app: null,
};

export const LarkRegisterBeginResponseSchema: z.ZodType<LarkRegisterBeginResponse> =
  z
    .object({
      session_token: z.string().min(1),
      verification_url: z.string().min(1),
      user_code: z.string().optional().catch(undefined),
      expires_in: z.number().catch(300),
      interval: z.number().catch(5),
      brand: z.string().catch("feishu"),
    })
    .loose();

export const LarkRegisterPollResponseSchema: z.ZodType<LarkRegisterPollResponse> =
  z
    .object({
      status: z.enum(["pending", "ready", "expired", "denied", "error"]),
      brand: z.string().optional().catch(undefined),
      app_id: z.string().optional().catch(undefined),
      session_token: z.string().optional().catch(undefined),
      interval: z.number().optional().catch(undefined),
      message: z.string().optional().catch(undefined),
    })
    .loose();

export const LarkManualAppResponseSchema: z.ZodType<LarkManualAppResponse> = z
  .object({
    status: z.string().min(1),
    app_id: z.string().min(1),
    brand: z.string().min(1),
  })
  .loose();

export const LarkAuthBeginResponseSchema: z.ZodType<LarkAuthBeginResponse> = z
  .object({
    session_token: z.string().min(1),
    verification_url: z.string().min(1),
    user_code: z.string().optional().catch(undefined),
    expires_in: z.number().catch(300),
    interval: z.number().catch(5),
    brand: z.string().catch("feishu"),
    app_id: z.string().min(1),
    scopes: z.array(z.string()).optional().catch(undefined),
    domains: z.array(z.string()).optional().catch(undefined),
  })
  .loose();

export const LarkAuthPollResponseSchema: z.ZodType<LarkAuthPollResponse> = z
  .object({
    status: z.enum(["pending", "connected", "expired", "denied", "error"]),
    brand: z.string().optional().catch(undefined),
    app_id: z.string().optional().catch(undefined),
    account_name: z.string().optional().catch(undefined),
    granted_scopes: z.array(z.string()).optional().catch(undefined),
    granted_domains: z.array(z.string()).optional().catch(undefined),
    interval: z.number().optional().catch(undefined),
    message: z.string().optional().catch(undefined),
    connection: AppConnectionSchema.optional().catch(undefined),
  })
  .loose();

export const AppCallUsageSchema: z.ZodType<AppCallUsage> = z
  .object({
    action: z.enum(["off", "observe", "enforce"]).catch("off"),
    used: z.number().int().nonnegative().nullable().catch(null).default(null),
    limit: z.number().int().nonnegative().nullable().catch(null).default(null),
    reached: z.boolean().nullable().catch(null).default(null),
    reset_at: z.string().nullable().catch(null).default(null),
    members: z
      .array(
        z
          .object({
            user_id: z.string().nullable().catch(null).default(null),
            calls: z.number().int().nonnegative(),
          })
          .loose(),
      )
      .nullable()
      .catch(null)
      .default(null),
  })
  .loose()
  .transform(
    (value): AppCallUsage =>
      value.action === "off" || value.limit === null || value.used === null
        ? {
            action: "off",
            used: null,
            limit: null,
            reached: null,
            resetAt: null,
            members: [],
          }
        : {
            action: value.action,
            used: value.used,
            limit: value.limit,
            reached:
              value.action === "enforce"
                ? (value.reached ?? value.used >= value.limit)
                : null,
            resetAt: value.reset_at,
            members: (value.members ?? []).map((m) => ({
              userId: m.user_id,
              calls: m.calls,
            })),
          },
  );

export const EMPTY_APP_CALL_USAGE: AppCallUsage = {
  action: "off",
  used: null,
  limit: null,
  reached: null,
  resetAt: null,
  members: [],
};

// Attachment storage usage & cleanup (MUL-9489 / MUL-11338) — mirrors
// `web/main:packages/core/api/schemas.ts`.
export const StorageUsageSchema: z.ZodType<StorageUsage> = z
  .object({
    action: z.enum(["off", "observe", "enforce"]).catch("off"),
    used_bytes: z.number().int().nonnegative().nullable().catch(null).default(null),
    limit_bytes: z.number().int().nonnegative().nullable().catch(null).default(null),
    reached: z.boolean().nullable().catch(null).default(null),
  })
  .loose()
  .transform(
    (value): StorageUsage =>
      value.action === "off" || value.limit_bytes === null
        ? { action: "off", usedBytes: null, limitBytes: null, reached: null }
        : {
            action: value.action,
            usedBytes: value.used_bytes,
            limitBytes: value.limit_bytes,
            reached:
              value.action === "enforce" && value.used_bytes !== null
                ? (value.reached ?? false)
                : null,
          },
  );

export const EMPTY_STORAGE_USAGE: StorageUsage = {
  action: "off",
  usedBytes: null,
  limitBytes: null,
  reached: null,
};

export const StorageCleanupOptionSchema: z.ZodType<StorageCleanupOption> = z
  .object({
    older_than_days: z.number().int().nonnegative().catch(0).default(0),
    attachment_count: z.number().int().nonnegative().catch(0).default(0),
    issue_count: z.number().int().nonnegative().catch(0).default(0),
    total_bytes: z.number().int().nonnegative().catch(0).default(0),
  })
  .loose()
  .transform(
    (value): StorageCleanupOption => ({
      olderThanDays: value.older_than_days,
      attachmentCount: value.attachment_count,
      issueCount: value.issue_count,
      totalBytes: value.total_bytes,
    }),
  );

export const StorageCleanupPreviewSchema: z.ZodType<StorageCleanupPreview> = z
  .object({
    preview_id: z.string().catch("").default(""),
    options: z.array(StorageCleanupOptionSchema).catch([]).default([]),
  })
  .loose()
  .transform(
    (value): StorageCleanupPreview => ({
      previewId: value.preview_id,
      options: value.options,
    }),
  );

export const EMPTY_STORAGE_CLEANUP_PREVIEW: StorageCleanupPreview = {
  previewId: "",
  options: [],
};

export const StorageCleanupResultSchema: z.ZodType<StorageCleanupResult> = z
  .object({
    deleted_count: z.number().int().nonnegative().catch(0).default(0),
    freed_bytes: z.number().int().nonnegative().catch(0).default(0),
    has_more: z.boolean().catch(false).default(false),
    remaining_count: z.number().int().nonnegative().catch(0).default(0),
  })
  .loose()
  .transform(
    (value): StorageCleanupResult => ({
      deletedCount: value.deleted_count,
      freedBytes: value.freed_bytes,
      hasMore: value.has_more,
      remainingCount: value.remaining_count,
    }),
  );

export const EMPTY_STORAGE_CLEANUP_RESULT: StorageCleanupResult = {
  deletedCount: 0,
  freedBytes: 0,
  hasMore: false,
  remainingCount: 0,
};

const WorkspaceFeatureStateSchema = z
  .object({ state: z.enum(["available", "locked"]).catch("available") })
  .loose()
  .transform((value): WorkspaceFeatureState => value.state)
  .catch("available" as const);

export const WorkspaceFeaturesSchema: z.ZodType<WorkspaceFeatures> = z
  .object({
    features: z.record(z.string(), WorkspaceFeatureStateSchema).catch({}),
    limits: z
      .object({
        dashboard_history_days: z
          .number()
          .int()
          .positive()
          .nullable()
          .catch(null)
          .default(null),
      })
      .loose()
      .transform((value) => ({
        dashboardHistoryDays: value.dashboard_history_days,
      }))
      .catch({ dashboardHistoryDays: null })
      .default({ dashboardHistoryDays: null }),
  })
  .loose()
  .transform(
    (value): WorkspaceFeatures => ({
      features: value.features as WorkspaceFeatures["features"],
      limits: value.limits,
    }),
  );

export const EMPTY_WORKSPACE_FEATURES: WorkspaceFeatures = {
  features: {},
  limits: { dashboardHistoryDays: null },
};

// ── Multica MCP OAuth 2.1 & Call Logs (v0.17.4-myswy.2) ──────────────────────

export const McpOAuthClientInfoSchema: z.ZodType<McpOAuthClientInfo> = z
  .object({
    client_id: z.string().default(""),
    client_name: z.string().default(""),
    client_uri: z.string().default(""),
    redirect_uri: z.string().default(""),
    redirect_host: z.string().default(""),
    locked_workspace_slug: z.string().default(""),
    requested_scopes: PersonalAccessTokenScopeListSchema.catch([]).default([]),
  })
  .loose();

export const AuthorizeMcpOAuthResponseSchema: z.ZodType<AuthorizeMcpOAuthResponse> = z
  .object({
    redirect_to: z.string().default(""),
  })
  .loose();

export const McpOAuthGrantSchema: z.ZodType<McpOAuthGrant> = z
  .object({
    id: z.string(),
    client_id: z.string().default(""),
    client_name: z.string().default(""),
    workspace_id: z.string().default(""),
    workspace_name: z.string().default(""),
    workspace_slug: z.string().default(""),
    scopes: PersonalAccessTokenScopeListSchema.catch([]).default([]),
    last_used_at: z.string().nullable().catch(null).default(null),
    created_at: z.string().default(""),
  })
  .loose();

export const McpOAuthGrantListSchema: z.ZodType<McpOAuthGrant[]> = z
  .array(z.unknown())
  .transform((rows) =>
    rows.flatMap((row) => {
      const parsed = McpOAuthGrantSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    }),
  );

export const EMPTY_MCP_OAUTH_GRANT_LIST: McpOAuthGrant[] = [];

export const McpCallLogSchema: z.ZodType<McpCallLog> = z
  .object({
    id: z.string(),
    workspace_id: z.string().nullable().optional().catch(undefined),
    user_id: z.string().default(""),
    user_name: z.string().optional().catch(undefined),
    auth_type: z.string().default("pat"),
    token_id: z.string().nullable().optional().catch(undefined),
    grant_id: z.string().nullable().optional().catch(undefined),
    token_name: z.string().default(""),
    token_prefix: z.string().default(""),
    client_name: z.string().default(""),
    tool_name: z.string().default(""),
    action_kind: z.enum(["read", "write"]).catch("read"),
    status: z.enum(["ok", "error", "denied"]).catch("ok"),
    error_message: z.string().optional().catch(undefined),
    duration_ms: z.number().catch(0).default(0),
    target_type: z.string().optional().catch(undefined),
    target_id: z.string().optional().catch(undefined),
    issue_id: z.string().nullable().optional().catch(undefined),
    issue_identifier: z.string().optional().catch(undefined),
    summary: z.string().optional().catch(undefined),
    idempotency_key: z.string().optional().catch(undefined),
    created_at: z.string().default(""),
  })
  .loose();

export const ListMcpCallLogsResponseSchema: z.ZodType<ListMcpCallLogsResponse> = z
  .object({
    logs: z
      .array(z.unknown())
      .default([])
      .catch([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = McpCallLogSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    clients: z
      .array(z.unknown())
      .default([])
      .catch([])
      .transform((rows) => rows.filter((r): r is string => typeof r === "string")),
    has_more: z.boolean().catch(false).default(false),
    next_cursor: z.string().optional().catch(undefined),
    can_view_workspace: z.boolean().optional().catch(false).default(false),
  })
  .loose();

export const EMPTY_LIST_MCP_CALL_LOGS_RESPONSE: ListMcpCallLogsResponse = {
  logs: [],
  clients: [],
  has_more: false,
  can_view_workspace: false,
};

// ── Owner Private Project Recovery (v0.17.4-myswy.2) ─────────────────────────

export const PrivateProjectOverviewMemberSchema: z.ZodType<PrivateProjectOverviewMember> = z
  .object({
    user_id: z.string(),
    name: z.string().catch(""),
    email: z.string().catch(""),
    avatar_url: z.string().nullable().default(null).catch(null),
  })
  .loose();

export const PrivateProjectOverviewSchema: z.ZodType<PrivateProjectOverview> = z
  .object({
    id: z.string(),
    title: z.string().catch(""),
    icon: z.string().nullable().default(null).catch(null),
    lead_type: z.enum(["member", "agent"]).nullable().default(null).catch(null),
    lead_id: z.string().nullable().default(null).catch(null),
    created_at: z.string().catch(""),
    archived_at: z.string().nullable().default(null).catch(null),
    is_member: z.boolean().catch(false),
    members: z
      .array(z.unknown())
      .default([])
      .catch([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = PrivateProjectOverviewMemberSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
  })
  .loose();

export const ListPrivateProjectsResponseSchema: z.ZodType<ListPrivateProjectsResponse> = z
  .object({
    projects: z
      .array(z.unknown())
      .default([])
      .catch([])
      .transform((rows) =>
        rows.flatMap((row) => {
          const parsed = PrivateProjectOverviewSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        }),
      ),
    total: z.number().default(0).catch(0),
  })
  .loose();

export const EMPTY_LIST_PRIVATE_PROJECTS_RESPONSE: ListPrivateProjectsResponse = {
  projects: [],
  total: 0,
};

// ── 5-Channel IM Binding Token Redemption (v0.17.4-myswy.2) ──────────────────

export const RedeemLarkBindingTokenResponseSchema: z.ZodType<RedeemLarkBindingTokenResponse> = z
  .object({
    workspace_id: z.string().default(""),
    installation_id: z.string().default(""),
    lark_open_id: z.string().default(""),
  })
  .loose();

export const EMPTY_REDEEM_LARK_BINDING_TOKEN_RESPONSE: RedeemLarkBindingTokenResponse = {
  workspace_id: "",
  installation_id: "",
  lark_open_id: "",
};

export const RedeemSlackBindingTokenResponseSchema: z.ZodType<RedeemSlackBindingTokenResponse> = z
  .object({
    workspace_id: z.string().default(""),
    installation_id: z.string().default(""),
    slack_user_id: z.string().default(""),
  })
  .loose();

export const EMPTY_REDEEM_SLACK_BINDING_TOKEN_RESPONSE: RedeemSlackBindingTokenResponse = {
  workspace_id: "",
  installation_id: "",
  slack_user_id: "",
};

export const RedeemDingTalkBindingTokenResponseSchema: z.ZodType<RedeemDingTalkBindingTokenResponse> = z
  .object({
    workspace_id: z.string().default(""),
    installation_id: z.string().default(""),
    dingtalk_user_id: z.string().default(""),
  })
  .loose();

export const EMPTY_REDEEM_DINGTALK_BINDING_TOKEN_RESPONSE: RedeemDingTalkBindingTokenResponse = {
  workspace_id: "",
  installation_id: "",
  dingtalk_user_id: "",
};

export const RedeemWecomBindingTokenResponseSchema: z.ZodType<RedeemWecomBindingTokenResponse> = z
  .object({
    workspace_id: z.string().default(""),
    installation_id: z.string().default(""),
    wecom_user_id: z.string().default(""),
  })
  .loose();

export const EMPTY_REDEEM_WECOM_BINDING_TOKEN_RESPONSE: RedeemWecomBindingTokenResponse = {
  workspace_id: "",
  installation_id: "",
  wecom_user_id: "",
};

export const RedeemTelegramBindingTokenResponseSchema: z.ZodType<RedeemTelegramBindingTokenResponse> = z
  .object({
    workspace_id: z.string().default(""),
    installation_id: z.string().default(""),
    telegram_user_id: z.string().default(""),
  })
  .loose();

export const EMPTY_REDEEM_TELEGRAM_BINDING_TOKEN_RESPONSE: RedeemTelegramBindingTokenResponse = {
  workspace_id: "",
  installation_id: "",
  telegram_user_id: "",
};

// =====================================================
// Iteration 333: Agent Avatar Suggestion, Batch Env, Inbox Read/Delete
// =====================================================

const GENERATED_AVATAR_PATH = z
  .string()
  .regex(/^\/api\/agent-avatars\/v[1-9]\d*\/(?:0|[1-9]\d*)\.png$/);

export const AgentAvatarSuggestionSchema = z
  .object({
    avatar_url: GENERATED_AVATAR_PATH,
  })
  .loose();

const BATCH_AGENT_ENV_STATUSES: readonly string[] = [
  "updated",
  "unchanged",
  "skipped",
  "failed",
];

export const BatchAgentEnvResultSchema: z.ZodType<BatchAgentEnvResult> = z
  .object({
    agent_id: z.string(),
    status: z.string(),
    reason: z.string().optional(),
    added: z.array(z.string()).optional(),
    overwritten: z.array(z.string()).optional(),
    removed: z.array(z.string()).optional(),
  })
  .loose()
  .transform(
    (value): BatchAgentEnvResult => ({
      agent_id: value.agent_id,
      status: BATCH_AGENT_ENV_STATUSES.includes(value.status)
        ? (value.status as BatchAgentEnvStatus)
        : "skipped",
      ...(value.reason !== undefined ? { reason: value.reason } : {}),
      added: value.added ?? [],
      overwritten: value.overwritten ?? [],
      removed: value.removed ?? [],
    }),
  );

export const BatchUpdateAgentEnvResponseSchema: z.ZodType<BatchUpdateAgentEnvResponse> =
  z
    .object({
      dry_run: z.boolean().catch(false),
      results: z.array(BatchAgentEnvResultSchema),
    })
    .loose()
    .transform(
      (value): BatchUpdateAgentEnvResponse => ({
        dry_run: value.dry_run,
        results: value.results,
      }),
    );

export const UNCONFIRMED_BATCH_AGENT_ENV: BatchUpdateAgentEnvResponse = {
  dry_run: false,
  results: [],
  unconfirmed: true,
};

export const InboxReadSchema = z
  .object({
    count: z.number().int().nonnegative(),
  })
  .loose();

export const InboxDeleteSchema = z
  .object({
    count: z.number().int().nonnegative(),
  })
  .loose();
