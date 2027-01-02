/**
 * Mobile-owned fetch wrapper. Mirrors the surface area of
 * packages/core/api/client.ts that mobile actually uses, but lives in
 * apps/mobile/ so we control retry/timeout/error handling independently.
 *
 * Types are imported via `import type` from @multica/core/types — zero
 * runtime coupling. Zod schemas + fallbacks are imported from
 * @multica/core/api/schemas (pure data, on the mobile sharing whitelist).
 *
 * Design checklist (apps/mobile/CLAUDE.md "Lessons → ApiClient capability list"):
 *   1. Zod parseWithFallback for endpoints with schemas (drift defense)
 *   2. onUnauthorized callback on 401 (auto sign-out, avoids retry loops)
 *   3. X-Request-ID per request + structured logger (debug + tracing)
 *   4. Bearer auth + X-Workspace-Slug — NOT cookie auth (no CSRF, no credentials)
 */
import type {
  Agent,
  AgentActivityBucket,
  AgentBuilderRuntimeSwitch,
  AgentBuilderSession,
  AgentBuilderSessionSummary,
  AgentEnvResponse,
  AgentQuestionAnnotation,
  AgentQuestionAnswerItem,
  AgentRunCount,
  AgentTask,
  Attachment,
  AssigneeFrequencyEntry,
  Autopilot,
  AutopilotCollaboratorsResponse,
  AutopilotRun,
  AutopilotTrigger,
  WebhookDelivery,
  ListWebhookDeliveriesResponse,
  ChatMessage,
  ChatPendingTask,
  ChatSession,
  ChatDraftRestoresResponse,
  CancelTaskResponse,
  CliLoginCodeResponse,
  Comment,
  CommentTriggerPreview,
  CreateAgentRequest,
  CreateAutopilotRequest,
  CreateAutopilotTriggerRequest,
  CreateIssueRequest,
  CreateLabelRequest,
  CreateMemberRequest,
  CreatePersonalAccessTokenRequest,
  CreatePersonalAccessTokenResponse,
  McpOAuthClientInfo,
  AuthorizeMcpOAuthRequest,
  AuthorizeMcpOAuthResponse,
  McpOAuthGrant,
  ListMcpCallLogsParams,
  ListMcpCallLogsResponse,
  ListPrivateProjectsResponse,
  RedeemLarkBindingTokenResponse,
  RedeemSlackBindingTokenResponse,
  RedeemDingTalkBindingTokenResponse,
  RedeemWecomBindingTokenResponse,
  RedeemTelegramBindingTokenResponse,
  BatchUpdateAgentEnvRequest,
  BatchUpdateAgentEnvResponse,
  RuntimeRestart,
  PausedWakeup,
  IssueWakeupSummaryRow,
  CreatePropertyRequest,
  CreateIssueStatusRequest,
  CreateProjectRequest,
  CreateProjectResourceRequest,
  ArchivedInboxFacets,
  ArchivedInboxPage,
  CreateQuickActionRequest,
  CronPreviewResponse,
  GetAutopilotResponse,
  GitHubConnectResponse,
  GitHubInstallation,
  IssuePullRequestsResponse,
  IssuePullRequestSummariesResponse,
  IssueUnread,
  TaskContextReceiptResponse,
  GitHubRepository,
  InboxItem,
  SnoozedInboxIssue,
  SnoozeInboxIssueResponse,
  UnsnoozeInboxIssueResponse,
  InboxWorkspaceUnread,
  Invitation,
  ShareLink,
  ShareLinkInfo,
  JoinShareLinkResult,
  CreateShareLinkRequest,
  IssueEnvironmentCommand,
  IssueEnvironmentsResponse,
  StartIssueEnvironmentRequest,
  Issue,
  IssueDuplicates,
  IssueLabelsResponse,
  IssuePriority,
  IssuePropertiesResponse,
  IssueProperty,
  IssuePropertyValue,
  IssueSubscriber,
  IssueTreeResponse,
  IssueTriggerPreview,
  IssueTriggerPreviewParams,
  IssueWakeup,
  IssueWaitingSummaryRow,
  WorkspaceWakeupFilters,
  WorkspaceWakeupPage,
  WorkspaceSystemWakeup,
  WorkspaceWorkingAgent,
  WorkspaceWorkingAgentType,
  WorkspaceWorkingAgentMineRelation,
  IssueWakeupInput,
  SystemWakeup,
  WakeupRun,
  IssueTableFacetsRequest,
  IssueTableFacetsResponse,
  IssueTableGroupsRequest,
  IssueTableGroupsResponse,
  IssueTableRowsRequest,
  IssueTableRowsResponse,
  Label,
  LabelResourceType,
  IssueReaction,
  ListAutopilotRunsResponse,
  ListAutopilotsResponse,
  ListGitHubInstallationsResponse,
  ListGitHubRepositoriesResponse,
  ListVCSConnectionsResponse,
  ConnectVCSRequest,
  ConnectVCSResponse,
  BeginLarkInstallResponse,
  LarkInstallStatusResponse,
  ListLarkInstallationsResponse,
  ListSlackInstallationsResponse,
  ListDingTalkInstallationsResponse,
  ListDingTalkGroupsResponse,
  ListDingTalkGroupsParams,
  ListWecomInstallationsResponse,
  BeginWecomInstallResponse,
  WecomInstallStatusResponse,
  RegisterSlackBYORequest,
  RegisterDingTalkBYORequest,
  RegisterWecomBYORequest,
  SlackInstallation,
  DingTalkInstallation,
  WecomInstallation,
  WeixinInstallation,
  ListWeixinInstallationsResponse,
  WeixinLogin,
  TelegramInstallation,
  ListTelegramInstallationsResponse,
  RegisterTelegramRequest,
  ListIssuesParams,
  ListIssuesResponse,
  ListLabelsResponse,
  ListProjectMembersResponse,
  ListProjectResourcesResponse,
  ListProjectsResponse,
  ArchiveProjectResponse,
  CompactProjectChatResponse,
  ProjectChatActivity,
  ProjectCheckinStatus,
  ProjectSubscription,
  ListPropertiesResponse,
  ListIssueStatusesResponse,
  ListIssueWorkflowsResponse,
  IssueWorkflowDryRunResponse,
  IssueWorkflowMappingPlan,
  IssueWorkflow,
  IssueWorkflowWriteRequest,
  SetProjectWorkflowRequest,
  SetWorkflowHandoffRequest,
  ListQuickActionsResponse,
  MemberWithUser,
  UpdateMemberRequest,
  QuickAction,
  UpdateQuickActionRequest,
  PinnedItem,
  PinnedItemType,
  PendingChatTasksResponse,
  PrioritizeQueuedChatTaskResponse,
  ReorderQueuedChatTasksResponse,
  ChatPinnedAgent,
  ChatQueuedTask,
  ChatWakeup,
  ChatWakeupTiming,
  Project,
  ProjectResource,
  Reaction,
  ReorderPinsRequest,
  RuntimeDevice,
  RuntimeRateLimitsResponse,
  RuntimeUpdate,
  RuntimeProfile,
  RuntimeUsage,
  RuntimeUsageByAgent,
  RuntimeModelListRequest,
  CreateRuntimeProfileRequest,
  UpdateRuntimeProfileRequest,
  WorkspaceRuntimeRateLimitsResponse,
  DashboardAgentRunTime,
  DashboardFailureByAgent,
  DashboardFailureBySquad,
  DashboardFailureDaily,
  DashboardRunTimeDaily,
  DashboardSquadRunTime,
  DashboardUsageDaily,
  DashboardUsageByAgent,
  DashboardUsageBySquad,
  SearchIssuesResponse,
  SearchProjectsResponse,
  SendChatMessageResponse,
  SetAgentSkillsRequest,
  SetAgentRuntimeSkillEnabledRequest,
  RuntimeLocalSkillListRequest,
  RuntimeLocalSkillsResult,
  RuntimeLocalSkillSummary,
  CreateRuntimeLocalSkillImportRequest,
  RuntimeLocalSkillImportRequest,
  DisabledRuntimeSkill,
  Skill,
  SkillSummary,
  SkillVersion,
  SkillVersionSummary,
  StoredAgentDraft,
  CreateSkillRequest,
  UpdateSkillRequest,
  Squad,
  SquadBriefsResponse,
  SquadExportPreview,
  SquadMember,
  SquadMemberStatusListResponse,
  ExportSquadRequest,
  AddSquadMemberRequest,
  CreateSquadRequest,
  NotificationPreferenceResponse,
  NotificationPreferences,
  PersonalAccessToken,
  ResourceLabelsResponse,
  RemoveSquadMemberRequest,
  TaskMessagePayload,
  TaskTranscriptPurge,
  TaskUsage,
  ReassignTaskResponse,
  TimelineEntry,
  MoveIssueRequest,
  UpdateAgentEnvRequest,
  UpdateAgentRequest,
  UpdateAutopilotRequest,
  UpdateAutopilotTriggerRequest,
  UpdateIssueRequest,
  UpdateLabelRequest,
  UpdateMeRequest,
  UpdateProjectRequest,
  UpdateProjectResourceRequest,
  UpdatePropertyRequest,
  UpdateIssueStatusRequest,
  IssueStatusCategory,
  IssueStatusEntry,
  UpdateSquadMemberRoleRequest,
  UpdateSquadRequest,
  User,
  Workspace,
  WorkspaceMcpServer,
  WorkspaceRepo,
  GitHubPullRequest,
  CreateWorkspaceSubscriptionCheckoutRequest,
  CreateWorkspaceSubscriptionCheckoutResponse,
  CreateWorkspaceSubscriptionPortalResponse,
  WorkspaceSubscriptionEntitlements,
  WorkspaceSubscriptionPrices,
  WorkspaceSubscriptionSeatReconcileResult,
  WorkspaceSubscriptionSummary,
  PluginBinding,
  PluginBindingRequest,
  PluginInstallation,
  PluginInstallationListResponse,
  PluginCatalogResponse,
  PluginReleaseRequest,
  MikaBootstrapResponse,
  StartMikaOnboardingResponse,
  CommentSubIssuePreview,
  CommentSubIssueManualIssue,
  CommentSubIssueQuickCreate,
  WorkflowHandoffPreview,
  ProjectProgressDetail,
  ProjectActivityPage,
  Doc,
  DocComment,
  DocFolder,
  DocSummary,
  DocTaskRun,
  DocTree,
  DocVersion,
  DocVisibility,
  CreateDocRequest,
  UpdateDocRequest,
  CreateDocFolderRequest,
  CreateDocCommentRequest,
  ReorderDocTreeRequest,
  SearchDocsResponse,
  AccountDeletionPreflight,
  TwoFactorPasskey,
  TwoFactorSetupAuthorization,
  TwoFactorStatus,
  TwoFactorTotpSetup,
  TwoFactorVerification,
  AppAccountScope,
  AppActionClass,
  AppActionPolicy,
  AppCatalogMode,
  AppCatalogResponse,
  AppRequest,
  AppRequestList,
  AppRule,
  AppToolCall,
  AppsOverview,
  AgentApp,
  IssueAppCall,
  PersonalAppImpact,
  TeamAppImpact,
  UpdateAgentAppsRequest,
  LarkDomainsResponse,
  LarkRegisterBeginResponse,
  LarkRegisterPollResponse,
  LarkManualAppResponse,
  LarkAuthBeginResponse,
  LarkAuthPollResponse,
  ComposioToolkit,
  ComposioConnectInitResponse,
  AppCallUsage,
  StorageUsage,
  StorageCleanupPreview,
  StorageCleanupResult,
  WorkspaceFeatures,
} from "@multica/core/types";
import type {
  CloudRuntimeNode,
  CreateCloudRuntimeNodeRequest,
} from "@multica/core/runtimes";
import type { MikaOnboardingLanguage } from "@multica/core/onboarding";
import {
  AgentBuilderRuntimeSwitchSchema,
  AgentBuilderSessionListSchema,
  AgentBuilderSessionSchema,
  StartMikaOnboardingResponseSchema,
  AutopilotRunSchema,
  EMPTY_AGENT_BUILDER_SESSION,
  EMPTY_AGENT_BUILDER_SESSION_LIST,
  EMPTY_ISSUE_PROPERTY,
  EMPTY_ISSUE_PROPERTIES_RESPONSE,
  EMPTY_ISSUE_VIEW_PREFERENCE,
  EMPTY_GITHUB_CONNECT_RESPONSE,
  EMPTY_LIST_AUTOPILOTS_RESPONSE,
  EMPTY_LIST_GITHUB_INSTALLATIONS_RESPONSE,
  EMPTY_LIST_GITHUB_REPOSITORIES_RESPONSE,
  EMPTY_ISSUE_TABLE_FACETS_RESPONSE,
  EMPTY_ISSUE_TABLE_GROUPS_RESPONSE,
  EMPTY_ISSUE_TABLE_ROWS_RESPONSE,
  EMPTY_LIST_ISSUES_RESPONSE,
  EMPTY_LIST_PROPERTIES_RESPONSE,
  EMPTY_LIST_QUICK_ACTIONS_RESPONSE,
  EMPTY_QUICK_ACTION,
  EMPTY_SQUAD,
  EMPTY_TIMELINE_ENTRIES,
  FALLBACK_AUTOPILOT_RUN,
  CreateWorkspaceSubscriptionCheckoutResponseSchema,
  CreateWorkspaceSubscriptionPortalResponseSchema,
  GitHubConnectResponseSchema,
  IssuePropertiesResponseSchema,
  IssuePropertySchema,
  IssueSchema,
  IssueTableFacetsResponseSchema,
  IssueTableGroupsResponseSchema,
  IssueTableRowsResponseSchema,
  IssueViewListSchema,
  IssueViewPreferenceSchema,
  IssueViewSchema,
  ListAutopilotsResponseSchema,
  ListGitHubInstallationsResponseSchema,
  ListGitHubRepositoriesResponseSchema,
  ListIssuesResponseSchema,
  ListPropertiesResponseSchema,
  ListQuickActionsResponseSchema,
  QuickActionRenderSchema,
  QuickActionSchema,
  TimelineEntriesSchema,
  WorkspaceSubscriptionEntitlementsSchema,
  WorkspaceSubscriptionPricesSchema,
  WorkspaceSubscriptionSeatReconcileResultSchema,
  WorkspaceSubscriptionSummarySchema,
  RuntimeModelListRequestSchema,
  MALFORMED_RUNTIME_MODEL_LIST_REQUEST,
  agentBuilderRuntimeSwitchFallback,
  // Cross-workspace unread summary. Taken from core rather than mirrored into
  // data/schemas.ts: core already owns this endpoint's schema for web, and a
  // second copy is exactly the drift the shared-module rule exists to prevent.
  InboxUnreadSummarySchema,
  EMPTY_INBOX_UNREAD_SUMMARY,
  // The run-enqueue predicate preview (`POST /api/issues/preview-trigger`).
  // Core already owns this endpoint's schema for web, and it is a pure Zod
  // export on the sharing whitelist — mobile reuses it instead of mirroring a
  // second copy. Only the mobile-side fallback value lives in data/schemas.ts.
  IssueTriggerPreviewSchema,
  // Source context (MYS-2137) — the preview read behind the "create a
  // sub-issue from this comment" confirm surface. Same sharing rule as the
  // line above: core owns both for web, so mobile reuses them rather than
  // mirroring a second copy. `EMPTY_COMMENT_SUB_ISSUE_PREVIEW` is the fallback,
  // and its empty `capture_token` is what makes a drifted read fail closed.
  CommentSubIssuePreviewSchema,
  EMPTY_COMMENT_SUB_ISSUE_PREVIEW,
  // Cancellation + deferred draft restore (#5219). Core owns both schemas for
  // web and its fallbacks, and the server's response *shape* is the contract
  // the two clients must read identically — a `cancelled_chat_message` the
  // mobile copy parsed differently from web's would lose the user's prompt on
  // one client and not the other. Same sharing rule as the lines above.
  CancelTaskResponseSchema,
  EMPTY_CANCEL_TASK_RESPONSE,
  ChatDraftRestoresResponseSchema,
  EMPTY_CHAT_DRAFT_RESTORES,
  // Issue environments (MYS-2980). Core owns the schema because web and mobile
  // read the SAME payload and must decode it the same way — a row this client
  // dropped and web kept would make the two clients disagree about which
  // services the issue has running.
  IssueEnvironmentsResponseSchema,
  EMPTY_ISSUE_ENVIRONMENTS_RESPONSE,
  IssueEnvironmentCommandSchema,
  EMPTY_ISSUE_ENVIRONMENT_COMMAND,
} from "@multica/core/api/schemas";
import type {
  CreateIssueViewRequest,
  IssueView,
  IssueViewPreference,
} from "@multica/core/api/schemas";
import {
  ActiveTasksResponseSchema,
  AgentEnvSchema,
  AgentListSchema,
  AgentSchema,
  AgentTaskListSchema,
  CancelAgentTasksResponseSchema,
  AutopilotDetailSchema,
  AutopilotTriggerSchema,
  AutopilotCollaboratorsResponseSchema,
  EMPTY_AUTOPILOT_COLLABORATORS,
  WebhookDeliverySchema,
  ListWebhookDeliveriesResponseSchema,
  EMPTY_LIST_WEBHOOK_DELIVERIES_RESPONSE,
  FALLBACK_WEBHOOK_DELIVERY,
  AttachmentListSchema,
  AttachmentSchema,
  AnswerCommentQuestionResponseSchema,
  ChatMessageListSchema,
  ChatMessagesPageSchema,
  ChatPinnedAgentListSchema,
  ChatPinnedAgentSchema,
  ChatQueuedTaskSchema,
  ChatWakeupListSchema,
  CommentSchema,
  ChatPendingTaskSchema,
  ChatSessionListSchema,
  ChatSessionSchema,
  PrioritizeQueuedChatTaskResponseSchema,
  ReorderQueuedChatTasksResponseSchema,
  ChildIssuesResponseSchema,
  IssueDuplicatesResponseSchema,
  IssueTreeResponseSchema,
  EMPTY_ISSUE_TREE_RESPONSE,
  EMPTY_ISSUE_DUPLICATES_RESPONSE,
  CreatePersonalAccessTokenResponseSchema,
  WorkspacePinnedResponseSchema,
  McpOAuthClientInfoSchema,
  AuthorizeMcpOAuthResponseSchema,
  McpOAuthGrantListSchema,
  EMPTY_MCP_OAUTH_GRANT_LIST,
  ListMcpCallLogsResponseSchema,
  EMPTY_LIST_MCP_CALL_LOGS_RESPONSE,
  ListPrivateProjectsResponseSchema,
  EMPTY_LIST_PRIVATE_PROJECTS_RESPONSE,
  RedeemLarkBindingTokenResponseSchema,
  EMPTY_REDEEM_LARK_BINDING_TOKEN_RESPONSE,
  RedeemSlackBindingTokenResponseSchema,
  EMPTY_REDEEM_SLACK_BINDING_TOKEN_RESPONSE,
  RedeemDingTalkBindingTokenResponseSchema,
  EMPTY_REDEEM_DINGTALK_BINDING_TOKEN_RESPONSE,
  RedeemWecomBindingTokenResponseSchema,
  EMPTY_REDEEM_WECOM_BINDING_TOKEN_RESPONSE,
  RedeemTelegramBindingTokenResponseSchema,
  EMPTY_REDEEM_TELEGRAM_BINDING_TOKEN_RESPONSE,
  CronPreviewResponseSchema,
  DashboardFailureDailyListSchema,
  DashboardFailureByAgentListSchema,
  DashboardFailureBySquadListSchema,
  DashboardAgentRunTimeListSchema,
  DashboardSquadRunTimeListSchema,
  DashboardRunTimeDailyListSchema,
  EMPTY_DASHBOARD_AGENT_RUN_TIME,
  EMPTY_DASHBOARD_SQUAD_RUN_TIME,
  EMPTY_DASHBOARD_RUN_TIME_DAILY,
  EMPTY_DASHBOARD_FAILURE_DAILY,
  EMPTY_DASHBOARD_FAILURE_BY_AGENT,
  EMPTY_DASHBOARD_FAILURE_BY_SQUAD,
  DashboardUsageDailyListSchema,
  DashboardUsageByAgentListSchema,
  DashboardUsageBySquadListSchema,
  EMPTY_DASHBOARD_USAGE_BY_SQUAD,
  EMPTY_RUNTIME_USAGE,
  EMPTY_RUNTIME_USAGE_BY_AGENT,
  RuntimeUsageListSchema,
  RuntimeUsageByAgentListSchema,
  EMPTY_ACTIVE_TASKS_RESPONSE,
  EMPTY_AGENT,
  EMPTY_AGENT_ENV,
  EMPTY_AGENT_LIST,
  EMPTY_AGENT_TASK_LIST,
  EMPTY_CANCEL_AGENT_TASKS_RESPONSE,
  EMPTY_AUTOPILOT_DETAIL,
  EMPTY_AUTOPILOT_TRIGGER,
  ArchivedInboxFacetsSchema,
  ArchivedInboxPageSchema,
  EMPTY_ATTACHMENT_LIST,
  EMPTY_CHAT_MESSAGE_LIST,
  EMPTY_CHAT_MESSAGES_PAGE,
  EMPTY_CHAT_PENDING_TASK,
  EMPTY_CHAT_PINNED_AGENT,
  EMPTY_CHAT_PINNED_AGENT_LIST,
  EMPTY_CHAT_QUEUED_TASK,
  EMPTY_CHAT_SESSION_LIST,
  EMPTY_CHAT_WAKEUP_LIST,
  EMPTY_REORDER_QUEUED_CHAT_TASKS_RESPONSE,
  EMPTY_CHILD_ISSUES_RESPONSE,
  EMPTY_COMMENT,
  EMPTY_ANSWER_COMMENT_QUESTION_RESPONSE,
  EMPTY_CRON_PREVIEW_RESPONSE,
  EMPTY_INBOX_LIST,
  EMPTY_SNOOZED_INBOX,
  EMPTY_INVITATION_LIST,
  EMPTY_INVITATION,
  EMPTY_ISSUE_FALLBACK,
  EMPTY_ISSUE_PULL_REQUESTS_RESPONSE,
  EMPTY_ISSUE_PULL_REQUEST_SUMMARIES_RESPONSE,
  EMPTY_CLI_LOGIN_CODE_RESPONSE,
  EMPTY_SKILL_IMPORT_RESULT,
  EMPTY_LIST_AUTOPILOT_RUNS_RESPONSE,
  EMPTY_LABEL,
  CliLoginCodeResponseSchema,
  GitHubPullRequestSchema,
  InvolvedSquadIdsSchema,
  IssuePullRequestsResponseSchema,
  IssuePullRequestSummariesResponseSchema,
  SkillImportResultSchema,
  EMPTY_LIST_LABELS_RESPONSE,
  EMPTY_LIST_PROJECT_RESOURCES_RESPONSE,
  EMPTY_LIST_PROJECT_MEMBERS_RESPONSE,
  EMPTY_LIST_PROJECTS_RESPONSE,
  EMPTY_MEMBER_LIST,
  EMPTY_NOTIFICATION_PREFERENCES,
  EMPTY_PIN_LIST,
  EMPTY_PENDING_CHAT_TASKS,
  EMPTY_PRIORITIZE_QUEUED_CHAT_TASK_RESPONSE,
  EMPTY_PROJECT,
  EMPTY_RUNTIME_LIST,
  EMPTY_SEARCH_ISSUES_RESPONSE,
  EMPTY_SEARCH_PROJECTS_RESPONSE,
  EMPTY_SQUAD_LIST,
  EMPTY_USER,
  EMPTY_WORKSPACE_LIST,
  InboxListSchema,
  SnoozedInboxListSchema,
  SnoozeInboxResponseSchema,
  UnsnoozeInboxResponseSchema,
  SnoozeInboxIssueSchema,
  UnsnoozeInboxIssueSchema,
  SubscribedIssueIdsSchema,
  EMPTY_SUBSCRIBED_ISSUE_IDS,
  InvitationSchema,
  InvitationListSchema,
  ShareLinkListSchema,
  ShareLinkInfoSchema,
  JoinShareLinkResultSchema,
  EMPTY_SHARE_LINK_LIST,
  EMPTY_SHARE_LINK_INFO,
  EMPTY_JOIN_SHARE_LINK_RESULT,
  NotificationPreferenceResponseSchema,
  ListAutopilotRunsResponseSchema,
  ListLabelsResponseSchema,
  LabelSchema,
  ListProjectResourcesResponseSchema,
  ListProjectMembersResponseSchema,
  ListProjectsResponseSchema,
  MemberListSchema,
  PersonalAccessTokenListSchema,
  PinListSchema,
  PinnedItemSchema,
  PendingChatTasksSchema,
  ProjectSchema,
  ArchiveProjectResponseSchema,
  ProjectCheckinStatusSchema,
  EMPTY_PROJECT_CHECKIN_STATUS,
  CompactProjectChatResponseSchema,
  EMPTY_COMPACT_PROJECT_CHAT_RESPONSE,
  ProjectChatActivitySchema,
  EMPTY_PROJECT_CHAT_ACTIVITY,
  ProjectSubscriptionSchema,
  EMPTY_PROJECT_SUBSCRIPTION,
  ProjectProgressDetailSchema,
  EMPTY_PROJECT_PROGRESS_DETAIL,
  ProjectActivityPageSchema,
  EMPTY_PROJECT_ACTIVITY_PAGE,
  AssigneeFrequencyListSchema,
  EMPTY_ASSIGNEE_FREQUENCY_LIST,
  RuntimeListSchema,
  RuntimeRateLimitsResponseSchema,
  EMPTY_RUNTIME_RATE_LIMITS,
  WorkspaceRuntimeRateLimitsResponseSchema,
  EMPTY_WORKSPACE_RUNTIME_RATE_LIMITS,
  SearchIssuesResponseSchema,
  SearchProjectsResponseSchema,
  SendChatMessageResponseSchema,
  SkillListSchema,
  EMPTY_SKILL_LIST,
  SkillSchema,
  EMPTY_SKILL,
  SkillVersionSummaryListSchema,
  EMPTY_SKILL_VERSION_SUMMARY_LIST,
  SkillVersionSchema,
  EMPTY_SKILL_VERSION,
  SquadListSchema,
  SquadSchema,
  SquadBriefsResponseSchema,
  EMPTY_SQUAD_BRIEFS,
  SquadExportPreviewSchema,
  EMPTY_SQUAD_EXPORT_PREVIEW,
  SquadMemberListSchema,
  SquadMemberStatusListResponseSchema,
  EMPTY_SQUAD_MEMBER_LIST,
  EMPTY_SQUAD_MEMBER_STATUS_LIST,
  TaskMessageListSchema,
  EMPTY_TASK_MESSAGE_LIST,
  TaskUsageResponseSchema,
  EMPTY_TASK_USAGE_RESPONSE,
  TaskTranscriptPurgeSchema,
  EMPTY_TASK_TRANSCRIPT_PURGE,
  ReassignTaskResponseSchema,
  UserSchema,
  WorkspaceListSchema,
  WorkspaceMcpServerSchema,
  WorkspaceMcpServerListSchema,
  EMPTY_WORKSPACE_MCP_SERVER,
  EMPTY_WORKSPACE_MCP_SERVER_LIST,
  IssueSubscriberListSchema,
  EMPTY_ISSUE_SUBSCRIBER_LIST,
  IssueWakeupListSchema,
  EMPTY_ISSUE_WAKEUP_LIST,
  IssueWaitingSummaryListSchema,
  SystemWakeupListSchema,
  EMPTY_SYSTEM_WAKEUP_LIST,
  WorkspaceWakeupPageSchema,
  EMPTY_WORKSPACE_WAKEUP_PAGE,
  WorkspaceSystemWakeupListSchema,
  EMPTY_WORKSPACE_SYSTEM_WAKEUP_LIST,
  WakeupRunListSchema,
  EMPTY_WAKEUP_RUN_LIST,
  SubscribeStatusSchema,
  type SubscribeStatusResponse,
  BatchUpdateResultSchema,
  UNREAD_BATCH_UPDATE_RESULT,
  type BatchUpdateResult,
  BatchDeleteResultSchema,
  UNREAD_BATCH_DELETE_RESULT,
  type BatchDeleteResult,
  VCSConnectionSchema,
  ListVCSConnectionsResponseSchema,
  ConnectVCSResponseSchema,
  EMPTY_LIST_VCS_CONNECTIONS_RESPONSE,
  ListLarkInstallationsResponseSchema,
  EMPTY_LIST_LARK_INSTALLATIONS_RESPONSE,
  ListSlackInstallationsResponseSchema,
  EMPTY_LIST_SLACK_INSTALLATIONS_RESPONSE,
  ListDingTalkInstallationsResponseSchema,
  EMPTY_LIST_DINGTALK_INSTALLATIONS_RESPONSE,
  ListWecomInstallationsResponseSchema,
  EMPTY_LIST_WECOM_INSTALLATIONS_RESPONSE,
  BeginWecomInstallResponseSchema,
  MALFORMED_BEGIN_WECOM_INSTALL_RESPONSE,
  WecomInstallStatusResponseSchema,
  MALFORMED_WECOM_INSTALL_STATUS_RESPONSE,
  ListWeixinInstallationsResponseSchema,
  EMPTY_LIST_WEIXIN_INSTALLATIONS_RESPONSE,
  WeixinLoginSchema,
  INVALID_WEIXIN_LOGIN,
  TelegramInstallationSchema,
  EMPTY_TELEGRAM_INSTALLATION,
  ListTelegramInstallationsResponseSchema,
  EMPTY_LIST_TELEGRAM_INSTALLATIONS_RESPONSE,
  BeginLarkInstallResponseSchema,
  EMPTY_BEGIN_LARK_INSTALL_RESPONSE,
  LarkInstallStatusResponseSchema,
  EMPTY_LARK_INSTALL_STATUS_RESPONSE,
  SlackInstallationSchema,
  EMPTY_SLACK_INSTALLATION,
  DingTalkInstallationSchema,
  EMPTY_DINGTALK_INSTALLATION,
  ListDingTalkGroupsResponseSchema,
  EMPTY_LIST_DINGTALK_GROUPS_RESPONSE,
  WecomInstallationSchema,
  EMPTY_WECOM_INSTALLATION,
  ResourceLabelsResponseSchema,
  EMPTY_RESOURCE_LABELS_RESPONSE,
  IssueStatusEntrySchema,
  ListIssueStatusesResponseSchema,
  EMPTY_ISSUE_STATUS_ENTRY,
  EMPTY_LIST_ISSUE_STATUSES_RESPONSE,
  // Workspace workflows (MUL-7420) — the read behind every status control's
  // option list. Mobile-local schema: the fork's core has no workflow schema
  // yet (see data/schemas.ts).
  ListIssueWorkflowsResponseSchema,
  EMPTY_LIST_ISSUE_WORKFLOWS_RESPONSE,
  IssueWorkflowDryRunResponseSchema,
  EMPTY_ISSUE_WORKFLOW_DRY_RUN,
  // Editing one column's handoff (MUL-7420, MYS-2889 follow-up) — the write
  // whose answer names the row it landed on, and the unsaved-brief preview.
  IssueWorkflowSchema,
  EMPTY_ISSUE_WORKFLOW,
  IssueWorkflowBriefPreviewSchema,
  // Handoff confirmation (MUL-7420, MYS-2743) — what a status change or a
  // project move would do, asked BEFORE writing.
  WorkflowHandoffPreviewSchema,
  EMPTY_WORKFLOW_HANDOFF_PREVIEW,
  CloudRuntimeNodeListSchema,
  CloudRuntimeNodeSchema,
  EMPTY_CLOUD_RUNTIME_NODE,
  EMPTY_CLOUD_RUNTIME_NODE_LIST,
  RuntimeProfileListSchema,
  EMPTY_RUNTIME_PROFILE_LIST,
  RuntimeUpdateSchema,
  AppsOverviewSchema,
  EMPTY_APPS_OVERVIEW,
  AppCatalogResponseSchema,
  EMPTY_APP_CATALOG,
  AppConnectInitSchema,
  AppSettingsResponseSchema,
  AppRulesResponseSchema,
  AppActivityResponseSchema,
  EMPTY_APP_ACTIVITY,
  TeamAppImpactSchema,
  EMPTY_TEAM_APP_IMPACT,
  PersonalAppImpactSchema,
  EMPTY_PERSONAL_APP_IMPACT,
  AgentAppsResponseSchema,
  EMPTY_AGENT_APPS,
  AppRequestSchema,
  AppRequestListSchema,
  EMPTY_APP_REQUEST_LIST,
  IssueAppCallsResponseSchema,
  EMPTY_ISSUE_APP_CALLS,
  ComposioToolkitListSchema,
  LarkDomainsResponseSchema,
  EMPTY_LARK_DOMAINS_RESPONSE,
  LarkRegisterBeginResponseSchema,
  LarkRegisterPollResponseSchema,
  LarkManualAppResponseSchema,
  LarkAuthBeginResponseSchema,
  LarkAuthPollResponseSchema,
  AppCallUsageSchema,
  EMPTY_APP_CALL_USAGE,
  StorageUsageSchema,
  EMPTY_STORAGE_USAGE,
  StorageCleanupPreviewSchema,
  EMPTY_STORAGE_CLEANUP_PREVIEW,
  StorageCleanupResultSchema,
  EMPTY_STORAGE_CLEANUP_RESULT,
  WorkspaceFeaturesSchema,
  EMPTY_WORKSPACE_FEATURES,
  failedRuntimeUpdate,
  PluginCatalogResponseSchema,
  EMPTY_PLUGIN_CATALOG,
  PluginInstallationListResponseSchema,
  EMPTY_PLUGIN_INSTALLATION_LIST,
  PluginInstallationSchema,
  EMPTY_PLUGIN_INSTALLATION,
  AppConfigSchema,
  EMPTY_APP_CONFIG,
  AgentActivityBucketListSchema,
  EMPTY_AGENT_ACTIVITY_BUCKET_LIST,
  AgentRunCountListSchema,
  EMPTY_AGENT_RUN_COUNT_LIST,
  WorkspaceWorkingAgentListSchema,
  EMPTY_WORKSPACE_WORKING_AGENT_LIST,
  CreateFeedbackResponseSchema,
  EMPTY_FEEDBACK_RESPONSE,
  CommentTriggerPreviewSchema,
  EMPTY_COMMENT_TRIGGER_PREVIEW,
  EMPTY_ISSUE_TRIGGER_PREVIEW,
  MikaBootstrapResponseSchema,
  EMPTY_MIKA_BOOTSTRAP,
  RefreshSessionResponseSchema,
  EMPTY_REFRESH_SESSION_RESPONSE,
  AccountDeletionPreflightSchema,
  EMPTY_ACCOUNT_DELETION_PREFLIGHT,
  TwoFactorPasskeySchema,
  TwoFactorStatusSchema,
  TWO_FACTOR_UNAVAILABLE,
  TWO_FACTOR_TURNED_OFF,
  TwoFactorTotpSetupSchema,
  TwoFactorRecoveryCodesSchema,
  TwoFactorNewRecoveryCodesSchema,
  TwoFactorLoginResponseSchema,
  IssueUnreadPageSchema,
  EMPTY_ISSUE_UNREAD_PAGE,
  TaskContextReceiptResponseSchema,
  EMPTY_TASK_CONTEXT_RECEIPT_RESPONSE,
  AgentTaskSchema,
  ActiveRuntimeUpdateResponseSchema,
  RuntimeRestartSchema,
  AgentAvatarSuggestionSchema,
  BatchUpdateAgentEnvResponseSchema,
  UNCONFIRMED_BATCH_AGENT_ENV,
  InboxReadSchema,
  InboxDeleteSchema,
  PausedWakeupListSchema,
  EMPTY_PAUSED_WAKEUP_LIST,
  IssueWakeupSummaryListSchema,
  EMPTY_ISSUE_WAKEUP_SUMMARY_LIST,
} from "./schemas";
import {
  ApiError,
  SkillImportSkippedError,
  apiErrorCode,
  parseRetryAfterMs,
  remapSkillImportError,
} from "./api-error";
import {
  DocCommentListSchema,
  DocCommentSchema,
  DocFolderSchema,
  DocSchema,
  DocSearchResponseSchema,
  DocSummarySchema,
  DocTaskRunListSchema,
  DocTreeSchema,
  DocVersionListSchema,
  DocVersionSchema,
  EMPTY_DOC_COMMENT_LIST,
  EMPTY_DOC_SEARCH_RESPONSE,
  EMPTY_DOC_TASK_RUN_LIST,
  EMPTY_DOC_TREE,
  EMPTY_DOC_VERSION_LIST,
} from "./docs-schemas";
import type { ZodType } from "zod";
import type { AppConfigResponse, CancelAgentTasksResponse } from "./schemas";
import type { RenewalResponse as RefreshSessionResponse } from "@/lib/session-renewal-policy";
import type {
  ChatMessagesCursor,
  ChatMessagesPage,
  CreateFeedbackInput,
  CreateFeedbackResponse,
} from "./schemas";
import { Directory, File, Paths } from "expo-file-system";
import { downloadCacheDirectoryName } from "@/lib/download-store";
import * as LegacyFileSystem from "expo-file-system/legacy";
import {
  COMPLETE_UPLOAD_ATTEMPTS,
  COMPLETE_UPLOAD_RETRY_MS,
  DirectUploadUnavailableError,
  createAbortError,
  delayAbortable,
  directUploadFallsBack,
  filterPresignPutHeaders,
  isAbortError,
  isCompleteUploadRetryable,
  resolveUploadSizeBytes,
  validatePresignUploadResponse,
  type AttachmentPresignUpload,
} from "@/lib/direct-upload";
import { getCurrentSlug } from "./workspace-store";
import { resilientGetPolicy } from "@/lib/network-resilience";
import { getApiBaseUrl, getEnvBaseUrl, setApiBaseUrl } from "./server-config";
import { parseWithFallback } from "@/lib/parse-response";
import { parseTimelineEntriesFast } from "@/lib/fast-timeline-parse";
import { CHAT_DRAFT_RESTORE_CAPABILITY } from "@/lib/chat-draft-restore";
import { clientCapabilitiesHeader } from "@/lib/guest-capability";
import {
  clientIdentityHeaders,
  type ClientIdentitySource,
} from "@/lib/client-identity";
import type { ArchivedInboxFilters } from "@/lib/inbox-filters";
import { createRequestId } from "@/lib/request-id";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { sanitizeBasename } from "@/lib/attachment-download";

if (!getEnvBaseUrl()) {
  throw new Error(
    "EXPO_PUBLIC_API_URL is not set. Add it to apps/mobile/.env.development.local " +
      "(see apps/mobile/.env.staging for an example).",
  );
}

export interface LoginResponse {
  token: string;
  user: User;
}

/** Mobile file payload for `uploadFile`. RN doesn't have a browser `File`
 *  object; the fetch `FormData` polyfill accepts `{ uri, name, type }`
 *  directly and streams from disk. expo-image-picker / expo-document-picker
 *  return assets that map straight onto this shape. */
export interface FileAsset {
  uri: string;
  name: string;
  type: string;
  /** File byte size when known (e.g. from image/document picker). Enables
   *  presigned direct upload without an extra disk stat. */
  size?: number;
}

export interface DirectUploadPutParams {
  uploadUrl: string;
  fileUri: string;
  headers: Record<string, string>;
  signal?: AbortSignal;
}

export type DirectUploadPutTransport = (
  params: DirectUploadPutParams,
) => Promise<{ status: number }>;

export type DirectUploadSizeProbe = (uri: string) => number | null;

async function defaultDirectUploadPut(
  params: DirectUploadPutParams,
): Promise<{ status: number }> {
  const { uploadUrl, fileUri, headers, signal } = params;
  if (signal?.aborted) throw createAbortError();
  const uploadType = LegacyFileSystem.FileSystemUploadType?.BINARY_CONTENT ?? 0;
  const options = {
    httpMethod: "PUT" as const,
    uploadType,
    headers,
  };
  if (typeof LegacyFileSystem.createUploadTask === "function" && signal) {
    const task = LegacyFileSystem.createUploadTask(uploadUrl, fileUri, options);
    const onAbort = () => {
      void task.cancelAsync().catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      const result = await task.uploadAsync();
      if (signal.aborted) throw createAbortError();
      if (!result) throw new Error("Upload to storage failed: no response");
      return { status: result.status };
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }
  const result = await LegacyFileSystem.uploadAsync(uploadUrl, fileUri, options);
  if (signal?.aborted) throw createAbortError();
  return { status: result.status };
}

function defaultDirectUploadSizeProbe(uri: string): number | null {
  try {
    const file = new File(uri);
    if (
      file.exists &&
      typeof file.size === "number" &&
      Number.isFinite(file.size) &&
      file.size >= 0
    ) {
      return file.size;
    }
  } catch {
    // Opaque / virtual URI (content://, ph://) — fall back to multipart.
  }
  return null;
}

/** PATCH /api/workspaces/{id} body — mirrors the param shape of
 *  packages/core/api/client.ts:updateWorkspace. The server trims `name`
 *  and rejects an empty one with 400 "name is required"; a non-empty
 *  rename also notifies the daemon + pushes EventWorkspaceUpdated. */
export interface UpdateWorkspaceRequest {
  name?: string;
  description?: string;
  context?: string;
  settings?: Record<string, unknown>;
  repos?: WorkspaceRepo[];
  issue_prefix?: string;
  avatar_url?: string;
}

/** Result of `ApiClient.downloadFile` — a local copy of an attachment's
 *  bytes written to the app cache, ready to hand to a system viewer/share
 *  sheet. The original remote URL and auth are not echoed back. */
export interface LocalDownload {
  /** `file://` URI of the downloaded bytes on the device. */
  uri: string;
  /** The safe basename written to cache (derived from the requested name). */
  name: string;
}

/** Web mirrors this from `packages/core/constants/upload.ts`. Mobile keeps
 *  its own copy per the `mirror, don't import` rule in apps/mobile/CLAUDE.md. */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

/** Wait `ms` milliseconds, rejecting immediately if `signal` aborts. */
function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason ??
        Object.assign(new Error("aborted"), { name: "AbortError" }),
    );
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        signal?.reason ??
          Object.assign(new Error("aborted"), { name: "AbortError" }),
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Rows per archived-inbox page. 50 matches web's `listArchivedInboxPage`,
 * which pins `limit=50` for the same reason the server pins the ceiling at
 * 100: the archive grows without end, so page size is a scroll-length
 * decision, and two clients disagreeing about it would make the same archive
 * feel like a different list to scroll. Exported so the "has more" logic and
 * the tests share the one number instead of restating it.
 */
export const ARCHIVED_INBOX_PAGE_SIZE = 50;

/** Messages per page when walking a chat session's history backwards.
 *  Mirrors web's `chatMessagesPageOptions` default (`packages/core/chat/
 *  queries.ts:144`, `limit = 50`) and the server's own default
 *  (`server/internal/handler/chat.go:990`) — the three must agree or the
 *  first paint and every follow-up page would show different window sizes. */
const CHAT_MESSAGES_PAGE_LIMIT = 50;

/** Rows one `listIssuesByIds` request may return, and therefore the number of
 *  ids it may name per request (MYS-2156).
 *
 *  This is the SERVER's number, not a client preference: `ListIssues` clamps
 *  `limit` to 100 (`server/internal/handler/issue.go:945`, the same clamp on
 *  the table path at :1488), so a request naming more than 100 ids silently
 *  returns only the first 100 that match — every id past that is resolved to
 *  nothing, and the parents it named fall into the orphan lane. Chunking at the
 *  clamp is what makes the batch correct at any size, and it is also what keeps
 *  the request count at `ceil(N/100)`.
 *
 *  Deliberately NOT web's `CHILDREN_BY_PARENTS_CHUNK_SIZE = 200`: that constant
 *  is the parent cap of a different endpoint (`/api/issues/children`, whose
 *  handler enforces `listChildrenByParentsLimit = 200`). This path pages a
 *  LIST response, so the list's 100-row clamp is the binding constraint. */
export const ISSUES_BY_IDS_CHUNK_SIZE = 100;

/** Build the query string for a DingTalk group listing. Mirrors core's
 *  `dingTalkGroupSearch` (packages/core/api/client.ts) one-for-one.
 *
 *  Only the four documented params are forwarded: the server rejects an unknown
 *  `activity` value with 400 and demands `installation_id` whenever `activity`
 *  is set, so forwarding a stray key would turn a legitimate read into a 400. */
function dingTalkGroupSearch(params: ListDingTalkGroupsParams): string {
  const search = new URLSearchParams();
  if (params.activity) search.set("activity", params.activity);
  if (params.installationId) search.set("installation_id", params.installationId);
  if (params.offset !== undefined) search.set("offset", String(params.offset));
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export {
  ApiError,
  SkillImportSkippedError,
  apiErrorCode,
  parseRetryAfterMs,
  remapSkillImportError,
};

/**
 * Unwrap a structured `{ status, skill, reason, existing_skill }` payload from
 * `POST /api/skills/import` (multipart archive upload). Mirrors
 * `skillFromImportResult` in `packages/core/api/client.ts:966`.
 */
export function skillFromImportResult(raw: unknown, endpoint: string): Skill {
  const result = parseWithFallback(
    raw,
    SkillImportResultSchema,
    EMPTY_SKILL_IMPORT_RESULT,
    { endpoint },
  );
  if (
    (result.status === "created" || result.status === "updated") &&
    result.skill
  ) {
    const skill = parseWithFallback(result.skill, SkillSchema, EMPTY_SKILL, {
      endpoint,
    });
    if (skill.id) return skill;
  }
  if (result.status === "skipped") {
    throw new SkillImportSkippedError(
      result.reason || "Skill already exists",
      result.existing_skill,
    );
  }
  throw new Error(result.reason || "Import failed");
}

function twoFactorSetupBody(authorization: TwoFactorSetupAuthorization) {
  return "emailCode" in authorization
    ? { email_code: authorization.emailCode }
    : authorization;
}

/** Thrown by getAttachmentTextContent when the server refuses to inline a
 *  file because it exceeds the 2 MB cap (413). Mirrors core's
 *  PreviewTooLargeError so UI can map to a "too large, please download"
 *  affordance with the Download CTA still available. */
export class PreviewTooLargeError extends ApiError {
  constructor() {
    super("attachment too large for inline preview", 413);
    this.name = "PreviewTooLargeError";
  }
}

/** Thrown by getAttachmentTextContent when the server's text whitelist
 *  rejects the content type (415). Mirrors core's PreviewUnsupportedError. */
export class PreviewUnsupportedError extends ApiError {
  constructor() {
    super("attachment type not supported for inline preview", 415);
    this.name = "PreviewUnsupportedError";
  }
}

/** Raised when a progress-tracked download is aborted by the user (or the
 *  task is superseded). Callers that record a download history map this to
 *  the "cancelled" terminal state instead of a failure. */
export class DownloadCancelledError extends Error {
  constructor() {
    super("Download cancelled");
    this.name = "DownloadCancelledError";
  }
}

/** Build the query string for a dashboard rollup: ?days= plus an optional
 *  ?project_id= (iteration-87 page-scoped project filter) and the viewer's
 *  ?tz= (iteration 169).
 *
 *  `tz` is what the server slices every day bucket on, so a rollup fetched
 *  without one comes back bucketed in UTC — a different answer from the one
 *  web shows for the same account, and the reason it is a required argument
 *  rather than an optional one. Mirrors packages/core/dashboard/queries.ts,
 *  where `tz` is threaded into every rollup and into every query key. A
 *  null/undefined projectId keeps the URL byte-identical to the
 *  whole-workspace shape. */
function dashboardRollupUrl(
  path: string,
  days: number,
  projectId: string | null | undefined,
  tz: string,
  squadId?: string | null,
): string {
  let url = `${path}?days=${days}`;
  if (projectId) url += `&project_id=${projectId}`;
  if (tz) url += `&tz=${encodeURIComponent(tz)}`;
  if (squadId) url += `&squad_id=${encodeURIComponent(squadId)}`;
  return url;
}

/**
 * Body shared by both subscribe endpoints: an omitted target means "the
 * caller", which the server resolves from the request actor
 * (server/internal/handler/subscriber.go:59-108). Mirrors core's
 * `subscriberTarget` (packages/core/api/client.ts:502).
 */
function subscriberTarget(
  userId?: string,
  userType?: string,
): Record<string, string> {
  const body: Record<string, string> = {};
  if (userId) body.user_id = userId;
  if (userType) body.user_type = userType;
  return body;
}

export interface ApiClientOptions {
  /** Called once when the server returns 401. The platform layer wires this
   *  to clear the token + navigate to /login so a stale token doesn't keep
   *  every subsequent request looping on 401. */
  onUnauthorized?: () => void;
  /**
   * This app's platform + version, sent as `X-Client-OS` /
   * `X-Client-Version` on every request.
   *
   * Injected rather than read here because `react-native` and `expo-constants`
   * cannot load in the Node vitest lane that every data-layer test runs in, and
   * `data/api.ts` must stay importable there. The app root resolves it once at
   * startup (see `app/_layout.tsx`); web does the same through
   * `ApiClientOptions.identity` in packages/core/api/client.ts.
   *
   * Left unset, the headers honestly report "unknown" — see
   * `lib/client-identity.ts` for why that beats a plausible-looking default.
   */
  identity?: ClientIdentitySource;
}

class ApiClient {
  private token: string | null = null;
  private options: ApiClientOptions = {};
  private directUploadPut: DirectUploadPutTransport = defaultDirectUploadPut;
  private directUploadSizeProbe: DirectUploadSizeProbe =
    defaultDirectUploadSizeProbe;

  setDirectUploadPutTransport(transport: DirectUploadPutTransport | null) {
    this.directUploadPut = transport ?? defaultDirectUploadPut;
  }

  setDirectUploadSizeProbe(probe: DirectUploadSizeProbe | null) {
    this.directUploadSizeProbe = probe ?? defaultDirectUploadSizeProbe;
  }

  setToken(token: string | null) {
    this.token = token;
  }

  /**
   * Whether requests currently carry a credential.
   *
   * The `onUnauthorized` hook needs this to tell two very different 401s
   * apart. A 401 on a request that DID carry a token means the session is
   * gone. A 401 on one that carried nothing means the request was anonymous —
   * `/api/auth/refresh` runs at every cold start (before any token exists on a
   * fresh install) and `/api/share-links/{code}` is public on purpose — and
   * treating that as a session ending signs the user out and navigates to
   * /login for no reason. That is exactly what ejected a signed-out visitor
   * from the share-link landing page.
   */
  hasToken(): boolean {
    return this.token !== null && this.token !== "";
  }

  setOptions(options: ApiClientOptions) {
    this.options = { ...this.options, ...options };
  }

  /** Point the app at a different Multica server at runtime. Persists the
   *  override before making it effective — the underlying fetch chain
   *  re-reads `getApiBaseUrl()` per request, and the realtime socket rebuilds
   *  on the change notification. Rejects with a validation error on a
   *  non-http(s) / hostless URL. */
  async setBaseUrl(url: string): Promise<void> {
    await setApiBaseUrl(url);
  }

  private async fetch<T>(
    path: string,
    init: RequestInit & {
      signal?: AbortSignal;
      /** Per-attempt timeout ceiling in ms (defaults to endpoint policy / FETCH_TIMEOUT_MS). */
      timeoutMs?: number;
      /** Automatic transport retries for idempotent GET/HEAD requests on
       *  transient status-0 timeout / dead-socket failures. */
      retries?: number;
    } = {},
  ): Promise<T> {
    const {
      timeoutMs: explicitTimeoutMs,
      retries: explicitRetries,
      ...fetchInit
    } = init;
    const method = (fetchInit.method ?? "GET").toUpperCase();
    const policy = resilientGetPolicy(path, method);
    const timeoutMs = explicitTimeoutMs ?? policy.timeoutMs;
    const maxRetries =
      method === "GET" || method === "HEAD"
        ? Math.max(0, explicitRetries ?? policy.retries)
        : 0;

    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.fetchOnce<T>(path, fetchInit, timeoutMs);
      } catch (err) {
        lastErr = err;
        const canRetry =
          attempt < maxRetries &&
          !fetchInit.signal?.aborted &&
          err instanceof ApiError &&
          err.status === 0;
        if (!canRetry) throw err;
        console.warn(`[api] ↻ RETRY ${attempt + 1}/${maxRetries} ${path}`, {
          reason: err.message,
        });
        await sleepWithSignal(400 * (attempt + 1), fetchInit.signal);
      }
    }
    throw lastErr;
  }

  private async fetchOnce<T>(
    path: string,
    init: RequestInit & { signal?: AbortSignal },
    timeoutMs: number,
  ): Promise<T> {
    const rid = createRequestId();
    const start = Date.now();
    const method = init.method ?? "GET";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...clientIdentityHeaders(this.options.identity ?? {}),
      "X-Request-ID": rid,
      ...((init.headers as Record<string, string>) ?? {}),
    };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    // Captured before the request so the 401 handler can tell "this session
    // expired" from "this request was anonymous" — see the `!res.ok` block.
    const sentCredential = !!this.token;
    // Backend middleware (server/internal/middleware/workspace.go) resolves
    // slug → ws UUID and gates membership. Mirrors packages/core/api/client.ts.
    const slug = getCurrentSlug();
    if (slug && !headers["X-Workspace-Slug"]) {
      headers["X-Workspace-Slug"] = slug;
    }

    // Timeout + caller-signal forwarding.
    //
    // Hermes does NOT support AbortSignal.timeout() or AbortSignal.any() —
    // see facebook/react-native#42042 and livekit#4014. So we manually
    // compose a single controller that aborts on:
    //   (a) caller-side signal (TQ cancelling a stale/inactive query, etc),
    //   (b) timeoutMs ceiling (defends against suspended network tasks or
    //       half-open NAT sockets that never resolve).
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const callerSignal = init.signal;
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort(callerSignal.reason);
      else callerSignal.addEventListener("abort", onCallerAbort);
    }

    console.log(`[api] → ${method} ${path}`, { rid });

    const cleanup = () => {
      clearTimeout(timeoutId);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    };

    let res: Response;
    try {
      res = await fetch(`${getApiBaseUrl()}${path}`, {
        ...init,
        signal: controller.signal,
        headers,
      });
    } catch (err) {
      cleanup();
      // Re-throw with a clearer message if this was our own timeout abort.
      if (
        (timedOut || (err instanceof Error && err.name === "AbortError")) &&
        !callerSignal?.aborted
      ) {
        const duration = Date.now() - start;
        console.warn(`[api] ← TIMEOUT ${path}`, {
          rid,
          duration: `${duration}ms`,
        });
        throw new ApiError(
          `Request timed out after ${timeoutMs}ms`,
          0,
          undefined,
        );
      }
      // A caller-side abort is a deliberate cancellation, not a failure —
      // propagate it untouched so query cancellation keeps its semantics.
      if (callerSignal?.aborted) throw err;
      // Everything else here is RN's fetch rejecting before any response
      // existed (offline, DNS failure, TLS refusal, unreachable host).
      // Normalise it to status 0 so callers get one shape for "the request
      // never reached a server", matching the timeout above and letting
      // lib/auth-error classify it as a connection failure.
      console.warn(`[api] ← NETWORK FAIL ${path}`, {
        rid,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new ApiError("Network request failed", 0, undefined);
    }
    const duration = Date.now() - start;

    try {
      if (!res.ok) {
        if (res.status === 401 && sentCredential) {
          this.options.onUnauthorized?.();
        }

        let body: unknown;
        try {
          body = await res.json();
        } catch {
          body = undefined;
        }
        const bodyRecord =
          body && typeof body === "object" ? (body as Record<string, unknown>) : null;
        const message =
          (bodyRecord && typeof bodyRecord.message === "string"
            ? bodyRecord.message
            : null) ??
          (bodyRecord && typeof bodyRecord.error === "string" ? bodyRecord.error : null) ??
          (res.statusText ? `${res.status} ${res.statusText}` : `HTTP ${res.status}`);

        const retryAfterMs = parseRetryAfterMs(
          res.headers?.get?.("Retry-After") ?? null,
        );

        const level = res.status === 404 ? "warn" : "error";
        console[level](`[api] ← ${res.status} ${path}`, {
          rid,
          duration: `${duration}ms`,
          error: message,
        });

        throw new ApiError(message, res.status, body, retryAfterMs);
      }

      console.log(`[api] ← ${res.status} ${path}`, {
        rid,
        duration: `${duration}ms`,
      });

      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (
        (timedOut || (err instanceof Error && err.name === "AbortError")) &&
        !callerSignal?.aborted
      ) {
        throw new ApiError(
          `Request timed out after ${timeoutMs}ms`,
          0,
          undefined,
        );
      }
      if (callerSignal?.aborted) throw err;
      throw err;
    } finally {
      cleanup();
    }
  }

  /**
   * Read-side helper: GET + zod parse + fallback in one call. Collapses
   * the boilerplate that every list/detail endpoint repeats:
   *
   *   const raw = await this.fetch<unknown>(path, { signal: opts?.signal });
   *   return parseWithFallback(raw, Schema, FALLBACK, { endpoint: "name" });
   *
   * Always uses GET (no method arg) — write endpoints that need parsing
   * still go through `this.fetch` + `parseWithFallback` directly because
   * they carry a body and care about method semantics. Use
   * `fetchValidatedWith` for those (PATCH / PUT / POST).
   *
   * The `endpoint` label defaults to the request path — override only when
   * the path has dynamic segments and you want stable telemetry labels.
   */
  private async fetchValidated<T>(
    path: string,
    schema: ZodType,
    fallback: T,
    opts?: { signal?: AbortSignal; endpoint?: string },
  ): Promise<T> {
    const raw = await this.fetch<unknown>(path, { signal: opts?.signal });
    return parseWithFallback(raw, schema, fallback, {
      endpoint: opts?.endpoint ?? path,
    });
  }

  /** Same as fetchValidated but supports any HTTP method + body. Used by
   *  PATCH/PUT/POST endpoints whose response we still want to validate
   *  (e.g. updateMe returns User, updateNotificationPreferences returns
   *  NotificationPreferenceResponse). */
  private async fetchValidatedWith<T>(
    path: string,
    schema: ZodType,
    fallback: T,
    init: RequestInit,
    opts?: { signal?: AbortSignal; endpoint?: string },
  ): Promise<T> {
    // `opts.signal` wins if both are passed, but absent opts.signal does
    // NOT clear init.signal — important because forgetting `?? init.signal`
    // would silently strip a caller's abort signal when they used the
    // RequestInit shape but no opts.
    const raw = await this.fetch<unknown>(path, {
      ...init,
      signal: opts?.signal ?? init.signal ?? undefined,
    });
    return parseWithFallback(raw, schema, fallback, {
      endpoint: opts?.endpoint ?? `${init.method ?? "GET"} ${path}`,
    });
  }

  // --- Auth ---
  async sendCode(email: string): Promise<void> {
    await this.fetch<void>("/auth/send-code", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  /**
   * `POST /api/auth/refresh` — sliding session renewal (MYS-2538).
   *
   * The server holds the policy: it answers `renewed` and how long until the
   * next check is worth doing. `renewed: false` is a normal answer (the session
   * is not inside its renewal window yet), not an error.
   *
   * Parsed with a fail-closed fallback: an unreadable body means "nothing was
   * renewed", so the caller keeps the session it has. A fallback that claimed
   * renewal would swap a working token for nothing.
   */
  async refreshSession(opts?: { signal?: AbortSignal }): Promise<RefreshSessionResponse> {
    return this.fetchValidatedWith(
      "/api/auth/refresh",
      RefreshSessionResponseSchema,
      EMPTY_REFRESH_SESSION_RESPONSE,
      { method: "POST" },
      { signal: opts?.signal, endpoint: "refreshSession" },
    );
  }

  async verifyCode(email: string, code: string): Promise<LoginResponse> {
    return this.fetch<LoginResponse>("/auth/verify-code", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
  }

  /**
   * Second step of sign-in when `verifyCode` rejected with 403
   * `two_factor_required`. Rejects malformed answers instead of signing in as
   * an empty user.
   */
  async verifyTwoFactorLogin(
    data: { challenge: string } & TwoFactorVerification,
  ): Promise<LoginResponse> {
    const raw = await this.fetch<unknown>("/auth/two-factor", {
      method: "POST",
      body: JSON.stringify(data),
    });
    const parsed = TwoFactorLoginResponseSchema.safeParse(raw);
    if (!parsed.success || !parsed.data.user.id) {
      throw new Error("Invalid sign-in response");
    }
    return parsed.data as LoginResponse;
  }

  // --- Two-step verification settings (`/api/me/two-factor/*`, MUL-11964) ---

  async getTwoFactorStatus(opts?: {
    signal?: AbortSignal;
  }): Promise<TwoFactorStatus> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>("/api/me/two-factor", {
        signal: opts?.signal,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return TWO_FACTOR_UNAVAILABLE;
      }
      throw err;
    }
    return parseWithFallback(raw, TwoFactorStatusSchema, TWO_FACTOR_UNAVAILABLE, {
      endpoint: "GET /api/me/two-factor",
    });
  }

  async sendTwoFactorEmailCode(): Promise<void> {
    await this.fetch<unknown>("/api/me/two-factor/email-code", {
      method: "POST",
    });
  }

  async setupTwoFactorTotp(
    authorization: TwoFactorSetupAuthorization,
  ): Promise<TwoFactorTotpSetup> {
    const raw = await this.fetch<unknown>("/api/me/two-factor/totp/setup", {
      method: "POST",
      body: JSON.stringify(twoFactorSetupBody(authorization)),
    });
    const parsed = TwoFactorTotpSetupSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Invalid two-step verification setup response");
    }
    return parsed.data;
  }

  async confirmTwoFactorTotp(code: string): Promise<string[]> {
    const raw = await this.fetch<unknown>("/api/me/two-factor/totp/confirm", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    const parsed = TwoFactorNewRecoveryCodesSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Invalid recovery codes response");
    }
    return parsed.data.recovery_codes;
  }

  async removeTwoFactorTotp(
    proof: TwoFactorVerification,
  ): Promise<TwoFactorStatus | null> {
    const raw = await this.fetch<unknown>("/api/me/two-factor/totp/remove", {
      method: "POST",
      body: JSON.stringify(proof),
    });
    const parsed = TwoFactorStatusSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async renameTwoFactorPasskey(
    id: string,
    name: string,
  ): Promise<TwoFactorPasskey> {
    const raw = await this.fetch<unknown>(
      `/api/me/two-factor/passkeys/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ name }),
      },
    );
    const parsed = TwoFactorPasskeySchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Invalid passkey response");
    }
    return parsed.data;
  }

  async removeTwoFactorPasskey(
    id: string,
    proof: TwoFactorVerification,
  ): Promise<TwoFactorStatus | null> {
    const raw = await this.fetch<unknown>(
      `/api/me/two-factor/passkeys/${encodeURIComponent(id)}/remove`,
      {
        method: "POST",
        body: JSON.stringify(proof),
      },
    );
    const parsed = TwoFactorStatusSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async regenerateTwoFactorRecoveryCodes(
    data: TwoFactorVerification,
  ): Promise<string[]> {
    const raw = await this.fetch<unknown>("/api/me/two-factor/recovery-codes", {
      method: "POST",
      body: JSON.stringify(data),
    });
    const parsed = TwoFactorRecoveryCodesSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Invalid recovery codes response");
    }
    return parsed.data.recovery_codes;
  }

  async disableTwoFactor(
    data: TwoFactorVerification,
  ): Promise<TwoFactorStatus> {
    const raw = await this.fetch<unknown>("/api/me/two-factor/disable", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, TwoFactorStatusSchema, TWO_FACTOR_TURNED_OFF, {
      endpoint: "POST /api/me/two-factor/disable",
    });
  }

  // --- Self-service account deletion (`/api/me/deletion/*`, MUL-10578) ---

  async getAccountDeletionPreflight(opts?: {
    signal?: AbortSignal;
  }): Promise<AccountDeletionPreflight> {
    return this.fetchValidated(
      "/api/me/deletion/preflight",
      AccountDeletionPreflightSchema,
      EMPTY_ACCOUNT_DELETION_PREFLIGHT,
      { signal: opts?.signal, endpoint: "GET /api/me/deletion/preflight" },
    );
  }

  async sendAccountDeletionCode(email: string): Promise<void> {
    await this.fetch<unknown>("/api/me/deletion/code", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async deleteAccount(data: {
    email: string;
    code: string;
    workspace_ids_to_delete: string[];
  }): Promise<void> {
    await this.fetch<unknown>("/api/me/deletion", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async getMe(opts?: { signal?: AbortSignal }): Promise<User> {
    return this.fetchValidated(
      "/api/me",
      UserSchema,
      EMPTY_USER,
      { ...opts, endpoint: "getMe" },
    );
  }

  // PATCH /api/me — name, avatar_url, language, profile_description, timezone,
  // git_name, git_email. Server returns the updated user; we parse so a
  // partial drift doesn't bleed into the auth store.
  async updateMe(data: UpdateMeRequest): Promise<User> {
    return this.fetchValidatedWith(
      "/api/me",
      UserSchema,
      EMPTY_USER,
      { method: "PATCH", body: JSON.stringify(data) },
      { endpoint: "updateMe" },
    );
  }

  /** Personal GitHub OAuth connect URL (`GET /api/me/github/connect`). */
  async getMyGitHubConnectURL(options?: {
    desktop?: boolean;
  }): Promise<GitHubConnectResponse> {
    const query = options?.desktop ? "?desktop=1" : "";
    return this.fetchValidated(
      `/api/me/github/connect${query}`,
      GitHubConnectResponseSchema,
      EMPTY_GITHUB_CONNECT_RESPONSE,
      { endpoint: "GET /api/me/github/connect" },
    );
  }

  /** Disconnect personal GitHub identity (`DELETE /api/me/github`). */
  async disconnectMyGitHub(): Promise<User> {
    return this.fetchValidatedWith(
      "/api/me/github",
      UserSchema,
      EMPTY_USER,
      { method: "DELETE" },
      { endpoint: "DELETE /api/me/github" },
    );
  }

  /**
   * Mint a one-time code for `multica login --remote` bound to the CLI's
   * 43-char base64url PKCE S256 challenge (`POST /api/cli-login-code`).
   */
  async createCliLoginCode(codeChallenge: string): Promise<CliLoginCodeResponse> {
    return this.fetchValidatedWith(
      "/api/cli-login-code",
      CliLoginCodeResponseSchema,
      EMPTY_CLI_LOGIN_CODE_RESPONSE,
      {
        method: "POST",
        body: JSON.stringify({ code_challenge: codeChallenge }),
      },
      { endpoint: "POST /api/cli-login-code" },
    );
  }

  // POST /api/me/onboarding/complete — flips the user's `onboarded_at`.
  // Mirrors web client.ts:692 (parseWithFallback so the returned user is
  // validated before it's written into the auth store). `completion_path`
  // is a free-form string: the server treats unknown paths as the
  // "unknown" analytics bucket (onboarding.go validCompletionPaths), so
  // mobile can report "mobile_onboarding" without a core-types change.
  async markOnboardingComplete(payload?: {
    completion_path?: string;
    workspace_id?: string;
  }): Promise<User> {
    const raw = await this.fetch<unknown>("/api/me/onboarding/complete", {
      method: "POST",
      body: payload ? JSON.stringify(payload) : undefined,
    });
    return parseWithFallback(raw, UserSchema, EMPTY_USER, {
      endpoint: "markOnboardingComplete",
    });
  }

  // --- Notification preferences ---
  async getNotificationPreferences(
    opts?: { signal?: AbortSignal },
  ): Promise<NotificationPreferenceResponse> {
    return this.fetchValidated(
      "/api/notification-preferences",
      NotificationPreferenceResponseSchema,
      EMPTY_NOTIFICATION_PREFERENCES,
      { ...opts, endpoint: "getNotificationPreferences" },
    );
  }

  async updateNotificationPreferences(
    preferences: NotificationPreferences,
    workspaceSlug?: string,
  ): Promise<NotificationPreferenceResponse> {
    return this.fetchValidatedWith(
      "/api/notification-preferences",
      NotificationPreferenceResponseSchema,
      EMPTY_NOTIFICATION_PREFERENCES,
      {
        method: "PATCH",
        headers: workspaceSlug
          ? { "X-Workspace-Slug": workspaceSlug }
          : undefined,
        body: JSON.stringify({ preferences }),
      },
      { endpoint: "updateNotificationPreferences" },
    );
  }

  /** Answer the one-time auto-archive question for every workspace where it is
   *  pending (`POST /api/notification-preferences/auto-archive-prompt`). */
  async resolveAutoArchivePrompt(
    preferences: NotificationPreferences,
  ): Promise<NotificationPreferenceResponse> {
    return this.fetchValidatedWith(
      "/api/notification-preferences/auto-archive-prompt",
      NotificationPreferenceResponseSchema,
      EMPTY_NOTIFICATION_PREFERENCES,
      {
        method: "POST",
        body: JSON.stringify({ preferences }),
      },
      { endpoint: "POST /api/notification-preferences/auto-archive-prompt" },
    );
  }

  // --- Workspaces ---
  async listWorkspaces(opts?: {
    signal?: AbortSignal;
  }): Promise<Workspace[]> {
    const raw = await this.fetch<unknown>("/api/workspaces", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, WorkspaceListSchema, EMPTY_WORKSPACE_LIST, {
      endpoint: "listWorkspaces",
    });
  }

  // POST /api/workspaces — create a workspace (web client.ts:2253).
  // Follows the write-endpoint rule below: raw fetch, no fallback — a 400
  // (bad slug / reserved slug) or 409 (slug conflict) surfaces to the
  // caller's error path, which owns the form feedback.
  async createWorkspace(data: {
    name: string;
    slug: string;
    description?: string;
  }): Promise<Workspace> {
    return this.fetch<Workspace>("/api/workspaces", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  // Workspace read/write endpoints — all mirror packages/core/api/client.ts
  // (getWorkspace: client.ts:2258, updateWorkspace: 2260, leaveWorkspace:
  // 2472, deleteWorkspace: 2509). The write endpoints follow the write-endpoint
  // rule (raw fetch — a malformed response surfaces naturally so the caller's
  // error path owns the feedback). `name` is trimmed by the server and an
  // empty one returns 400.
  async getWorkspace(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Workspace> {
    return this.fetch<Workspace>(`/api/workspaces/${workspaceId}`, {
      signal: opts?.signal,
    });
  }

  async updateWorkspace(
    workspaceId: string,
    data: UpdateWorkspaceRequest,
  ): Promise<Workspace> {
    return this.fetch<Workspace>(`/api/workspaces/${workspaceId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async leaveWorkspace(workspaceId: string): Promise<void> {
    await this.fetch<void>(`/api/workspaces/${workspaceId}/leave`, {
      method: "POST",
    });
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await this.fetch<void>(`/api/workspaces/${workspaceId}`, {
      method: "DELETE",
    });
  }

  async setWorkspacePinned(
    workspaceId: string,
    pinned: boolean,
  ): Promise<{ pinned_at: string | null }> {
    const raw = await this.fetch<unknown>(`/api/workspaces/${workspaceId}/pin`, {
      method: "PUT",
      body: JSON.stringify({ pinned }),
    });
    return parseWithFallback(
      raw,
      WorkspacePinnedResponseSchema,
      { pinned_at: null },
      { endpoint: "PUT /api/workspaces/:id/pin" },
    );
  }

  // --- Inbox ---
  async listInbox(opts?: {
    signal?: AbortSignal;
    fresh?: boolean;
  }): Promise<InboxItem[]> {
    const path = opts?.fresh ? "/api/inbox?fresh=1" : "/api/inbox";
    const raw = await this.fetch<unknown>(path, {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, InboxListSchema, EMPTY_INBOX_LIST, {
      endpoint: "listInbox",
    });
  }

  async markInboxRead(id: string): Promise<InboxItem> {
    return this.fetch<InboxItem>(`/api/inbox/${id}/read`, { method: "POST" });
  }

  async markInboxUnread(id: string): Promise<InboxItem> {
    return this.fetch<InboxItem>(`/api/inbox/${id}/unread`, { method: "POST" });
  }

  // --- Snooze (MUL-9333) ---
  //
  // `id` is a NOTIFICATION id in all three methods, never an issue id. The
  // endpoints hang off the notification the user is looking at; the server
  // resolves the issue from it, which is why every response names the issue.

  /**
   * The viewer's snoozed issues, soonest back first.
   *
   * Schema-guarded like the other inbox reads: a drift renders the empty
   * Snoozed view instead of taking the inbox page down. Note that this is the
   * one inbox read whose fallback ("nothing snoozed") is also a plausible
   * truth, so a parse failure here is quiet by design — the entries are still
   * in the main list until the server stops sending them.
   */
  async listSnoozedInbox(opts?: {
    signal?: AbortSignal;
  }): Promise<SnoozedInboxIssue[]> {
    const raw = await this.fetch<unknown>("/api/inbox/snoozed", {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      SnoozedInboxListSchema,
      EMPTY_SNOOZED_INBOX,
      { endpoint: "listSnoozedInbox" },
    );
  }

  /** Snooze the item's issue until `until`, an ISO time. */
  async snoozeInbox(
    id: string,
    until: string,
  ): Promise<{ issue_id: string; snoozed_until: string | null }> {
    const raw = await this.fetch<unknown>(`/api/inbox/${id}/snooze`, {
      method: "POST",
      body: JSON.stringify({ until }),
    });
    return parseWithFallback(raw, SnoozeInboxResponseSchema, { issue_id: "", snoozed_until: null }, {
      endpoint: "snoozeInbox",
    });
  }

  /**
   * End the snooze on the item's issue.
   *
   * `read` restores the notification as read: undoing a snooze puts back the
   * state it had, and calling this without it would mark as unread something
   * the user had already read.
   */
  async unsnoozeInbox(
    id: string,
    options: { read?: boolean; discard?: boolean } = {},
  ): Promise<{ issue_id: string; count?: number; discarded?: number }> {
    const body: { read: boolean; discard?: boolean } = {
      read: options.read ?? false,
    };
    if (options.discard) body.discard = true;
    const raw = await this.fetch<unknown>(`/api/inbox/${id}/unsnooze`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return parseWithFallback(
      raw,
      UnsnoozeInboxResponseSchema,
      { issue_id: "", count: 0, discarded: 0 },
      { endpoint: "unsnoozeInbox" },
    );
  }

  /**
   * Snooze any visible issue until `until` (RFC 3339), creating a standalone
   * `issue_snoozed` reminder if the caller has no active inbox rows on it
   * (MUL-11141). Fallback forces `created: false` so parse drift never causes
   * Undo to discard real notifications.
   */
  async snoozeInboxIssue(
    issueId: string,
    until: string,
  ): Promise<SnoozeInboxIssueResponse> {
    const raw = await this.fetch<unknown>(
      `/api/inbox/issues/${encodeURIComponent(issueId)}/snooze`,
      {
        method: "POST",
        body: JSON.stringify({ until }),
      },
    );
    return parseWithFallback(
      raw,
      SnoozeInboxIssueSchema,
      {
        issue_id: issueId,
        item_id: "",
        snoozed_until: until,
        count: 0,
        created: false,
      },
      { endpoint: "POST /api/inbox/issues/{issueId}/snooze" },
    );
  }

  /**
   * End or discard the caller's snooze on an issue by issue ID (MUL-11141).
   */
  async unsnoozeInboxIssue(
    issueId: string,
    options: { read?: boolean; readItemId?: string; discard?: boolean } = {},
  ): Promise<UnsnoozeInboxIssueResponse> {
    const body: { read?: boolean; read_item_id?: string; discard?: boolean } =
      {};
    if (options.read) body.read = true;
    if (options.readItemId) body.read_item_id = options.readItemId;
    if (options.discard) body.discard = true;
    const raw = await this.fetch<unknown>(
      `/api/inbox/issues/${encodeURIComponent(issueId)}/unsnooze`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    return parseWithFallback(
      raw,
      UnsnoozeInboxIssueSchema,
      { issue_id: issueId, count: 0, discarded: 0 },
      { endpoint: "POST /api/inbox/issues/{issueId}/unsnooze" },
    );
  }

  /**
   * Workspace-wide active wakeup summaries (`GET /api/issue-wakeup-summaries`).
   */
  async listIssueWakeupSummaries(opts?: {
    signal?: AbortSignal;
  }): Promise<IssueWakeupSummaryRow[]> {
    return this.fetchValidated(
      "/api/issue-wakeup-summaries",
      IssueWakeupSummaryListSchema,
      EMPTY_ISSUE_WAKEUP_SUMMARY_LIST,
      { ...opts, endpoint: "GET /api/issue-wakeup-summaries" },
    );
  }

  /**
   * Rules the platform paused on open issues (`GET /api/issue-wakeup-paused`).
   */
  async listPausedWakeups(opts?: {
    signal?: AbortSignal;
  }): Promise<PausedWakeup[]> {
    return this.fetchValidated(
      "/api/issue-wakeup-paused",
      PausedWakeupListSchema,
      EMPTY_PAUSED_WAKEUP_LIST,
      { ...opts, endpoint: "GET /api/issue-wakeup-paused" },
    );
  }

  /**
   * Active one-shot continuation waiting summaries across the workspace
   * (`GET /api/issue-waiting-summaries`). Returns `null` on 404 for rolling
   * deploy compatibility with older servers.
   */
  async listIssueWaitingSummaries(opts?: {
    signal?: AbortSignal;
  }): Promise<IssueWaitingSummaryRow[] | null> {
    try {
      const raw = await this.fetch<unknown>("/api/issue-waiting-summaries", {
        signal: opts?.signal,
      });
      const parsed = parseWithFallback<IssueWaitingSummaryRow[] | null>(
        raw,
        IssueWaitingSummaryListSchema,
        null,
        { endpoint: "GET /api/issue-waiting-summaries" },
      );
      if (!parsed) {
        throw new Error("Could not load waiting summaries");
      }
      return parsed;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Issue IDs the current member is subscribed to in this workspace
   * (`GET /api/issues/subscribed`).
   */
  async listSubscribedIssueIds(opts?: {
    signal?: AbortSignal;
  }): Promise<string[]> {
    const raw = await this.fetch<unknown>("/api/issues/subscribed", {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      SubscribedIssueIdsSchema,
      EMPTY_SUBSCRIBED_ISSUE_IDS,
      { endpoint: "GET /api/issues/subscribed" },
    );
  }

  // Cross-workspace unread summary — account-level, not workspace-scoped:
  // one entry per workspace the user belongs to that has unread items. Backs
  // the workspace-switcher dot for workspaces OTHER than the active one.
  // Mirrors web's api.getInboxUnreadSummary (packages/core/api/client.ts:2177).
  // Schema-guarded like listInbox: a contract drift hides the dot instead of
  // taking down every screen that renders the workspace shell.
  async getInboxUnreadSummary(opts?: {
    signal?: AbortSignal;
    fresh?: boolean;
  }): Promise<InboxWorkspaceUnread[]> {
    const path = opts?.fresh
      ? "/api/inbox/unread-summary?fresh=1"
      : "/api/inbox/unread-summary";
    const raw = await this.fetch<unknown>(path, {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      InboxUnreadSummarySchema,
      EMPTY_INBOX_UNREAD_SUMMARY,
      { endpoint: "getInboxUnreadSummary" },
    );
  }

  // Archived notifications, backing the inbox's "Archived" sub-view. Capped
  // server-side (no pagination in v1). Schema-guarded like listInbox so a
  // contract drift renders an empty archive instead of taking the inbox down
  // with it — note the endpoint label used by parseWithFallback's warning.
  //
  // The archive view no longer reads this; `listArchivedInboxPage` below does,
  // because this endpoint's `LIMIT` bounds the response and the archive grows
  // without end — see that method. Kept because the shared `inboxBucketOptions`
  // (the notification detail screen) still resolves the archived bucket
  // through it, and because a capped read is the right shape for a single-row
  // lookup that only needs "is this notification archived".
  async listArchivedInbox(opts?: {
    signal?: AbortSignal;
  }): Promise<InboxItem[]> {
    const raw = await this.fetch<unknown>("/api/inbox/archived", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, InboxListSchema, EMPTY_INBOX_LIST, {
      endpoint: "listArchivedInbox",
    });
  }

  /**
   * Filter selection → query string, shared by the paged list and the facets
   * count so the numbers and the rows they describe can never come from
   * different questions.
   *
   * Value order is sorted before joining, matching web's `archivedInboxParams`
   * exactly. That is not cosmetic: the server echoes nothing back and the
   * client keys its cache on the params it sent, so an unsorted join would
   * make the same selection two different cache entries depending on click
   * order — two requests, two spinners, for one answer.
   *
   * Absent dimensions are omitted rather than sent empty, again like web:
   * `statuses=` and no `statuses` mean the same thing server-side, but only
   * one of them is a stable, minimal URL.
   */
  private archivedInboxParams(filters: ArchivedInboxFilters): string {
    const params = new URLSearchParams();
    if (filters.statuses.length) {
      params.set("statuses", [...filters.statuses].sort().join(","));
    }
    if (filters.priorities.length) {
      params.set("priorities", [...filters.priorities].sort().join(","));
    }
    if (filters.actors.length) {
      params.set("actors", [...filters.actors].sort().join(","));
    }
    if (filters.unreadOnly) params.set("unread_only", "true");
    return params.toString();
  }

  /**
   * One page of the archived inbox, newest-first, cursor-paged.
   *
   * This is the archive's real read path, replacing the capped
   * `/api/inbox/archived` for the list. That endpoint's query carries a
   * server-side `LIMIT`, so past its bound the client cannot reach the rest of
   * the archive at all — and because archiving is issue-level but notifications
   * keep arriving, the unreachable fraction only grows. Here `limit` bounds one
   * page and `next_cursor` walks to the end.
   *
   * Throws rather than falling back to an empty page on a malformed response.
   * That is the opposite of `listArchivedInbox` above, and deliberately so: an
   * empty list is a legitimate archive state, so a silent fallback here would
   * render "no archived notifications" over a full one — reinstating exactly
   * the silent truncation this endpoint exists to remove. Throwing routes it to
   * the list's error state, which says so and offers a retry.
   */
  async listArchivedInboxPage(
    filters: ArchivedInboxFilters,
    options: {
      cursor?: string | null;
      /**
       * Resolve ONE group directly instead of walking the cursor chain. The
       * server narrows to `issue_id = group_id`, or to the row's own id when
       * the notification has no issue (`ListArchivedInboxPage`'s
       * `sqlc.narg(group_id)` clause), so this answers "where is THIS
       * notification" from anywhere in the archive — which a cursor page
       * cannot, because it only ever describes the newest N groups.
       *
       * Only ever set with a canonical UUID: the handler runs the value
       * through `parseUUIDOrBadRequest` and answers 400 otherwise, so a
       * caller passing "" or a slug would turn a deep link into a guaranteed
       * failure. The query layer gates on the UUID and never reaches here.
       */
      groupId?: string | null;
      signal?: AbortSignal;
    } = {},
  ): Promise<ArchivedInboxPage> {
    const params = new URLSearchParams(this.archivedInboxParams(filters));
    params.set("limit", String(ARCHIVED_INBOX_PAGE_SIZE));
    // Only on a continuation: `cursor=` (empty) is not the same request as no
    // cursor, and the first page is defined by the latter.
    if (options.cursor) params.set("cursor", options.cursor);
    if (options.groupId) params.set("group_id", options.groupId);
    const raw = await this.fetch<unknown>(
      `/api/inbox/archived/page?${params.toString()}`,
      { signal: options.signal },
    );
    // Validated strictly, fallback null, then thrown on: `parseWithFallback`
    // logs the drift (so the console says what actually arrived) and the throw
    // carries it to the query's error state.
    const page = parseWithFallback<ArchivedInboxPage | null>(
      raw,
      ArchivedInboxPageSchema,
      null,
      { endpoint: "listArchivedInboxPage" },
    );
    if (!page) throw new Error("Invalid archived inbox page response");
    return page;
  }

  /**
   * Facet counts for the filter menu, computed over the CURRENT selection.
   *
   * Every count is "how many rows would selecting this value reveal", so it
   * respects the other active dimensions and ignores its own. Same strict
   * parse-and-throw as the page: the menu renders these numbers next to the
   * checkboxes, and a menu showing 0 beside every option would read as "your
   * archive is empty" rather than "the counts failed to load".
   */
  async getArchivedInboxFacets(
    filters: ArchivedInboxFilters,
    opts?: { signal?: AbortSignal },
  ): Promise<ArchivedInboxFacets> {
    const query = this.archivedInboxParams(filters);
    const raw = await this.fetch<unknown>(
      `/api/inbox/archived/facets${query ? `?${query}` : ""}`,
      { signal: opts?.signal },
    );
    const facets = parseWithFallback<ArchivedInboxFacets | null>(
      raw,
      ArchivedInboxFacetsSchema,
      null,
      { endpoint: "getArchivedInboxFacets" },
    );
    if (!facets) throw new Error("Invalid archived inbox facets response");
    return facets;
  }

  // Archive endpoints — write surface. Match web's surface in
  // packages/core/api/client.ts:981-1003. No parseWithFallback (mirrors
  // markInboxRead above and the project write endpoints): a malformed
  // archive response should surface naturally so the optimistic patch
  // rolls back.
  async archiveInbox(id: string): Promise<InboxItem> {
    return this.fetch<InboxItem>(`/api/inbox/${id}/archive`, { method: "POST" });
  }

  async unarchiveInbox(id: string): Promise<InboxItem> {
    return this.fetch<InboxItem>(`/api/inbox/${id}/unarchive`, {
      method: "POST",
    });
  }

  async deleteInbox(id: string): Promise<{ count: number | null }> {
    const raw = await this.fetch<unknown>(
      `/api/inbox/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    return parseWithFallback<{ count: number | null }>(
      raw,
      InboxDeleteSchema,
      { count: null },
      { endpoint: "DELETE /api/inbox/{id}" },
    );
  }

  async markIssueInboxRead(issueId: string): Promise<{ count: number | null }> {
    const raw = await this.fetch<unknown>(
      `/api/inbox/issues/${encodeURIComponent(issueId)}/read`,
      { method: "POST" },
    );
    return parseWithFallback<{ count: number | null }>(
      raw,
      InboxReadSchema,
      { count: null },
      { endpoint: "POST /api/inbox/issues/{id}/read" },
    );
  }

  async markAllInboxRead(): Promise<{ count: number }> {
    return this.fetch<{ count: number }>("/api/inbox/mark-all-read", {
      method: "POST",
    });
  }

  async archiveAllInbox(): Promise<{ count: number }> {
    return this.fetch<{ count: number }>("/api/inbox/archive-all", {
      method: "POST",
    });
  }

  async archiveAllReadInbox(): Promise<{ count: number }> {
    return this.fetch<{ count: number }>("/api/inbox/archive-all-read", {
      method: "POST",
    });
  }

  async archiveCompletedInbox(): Promise<{ count: number }> {
    return this.fetch<{ count: number }>("/api/inbox/archive-completed", {
      method: "POST",
    });
  }

  // Per-actor assignment frequency for the signed-in user — the assignee
  // picker's usage sort. Mirrors packages/core/api/client.ts:1107
  // (`getAssigneeFrequency`). Read endpoint: schema + fallback, so a drifted
  // row degrades to "no frequency" instead of taking the sheet down.
  async getAssigneeFrequency(opts?: {
    signal?: AbortSignal;
  }): Promise<AssigneeFrequencyEntry[]> {
    const raw = await this.fetch<unknown>("/api/assignee-frequency", {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      AssigneeFrequencyListSchema,
      EMPTY_ASSIGNEE_FREQUENCY_LIST,
      { endpoint: "getAssigneeFrequency" },
    );
  }

  // --- Members & Agents (for actor name/avatar lookup) ---
  //
  // Member and invitation READS advertise `workspace-guests-v1`
  // (`lib/guest-capability.ts`). Without it the server omits guest rows by
  // design, so a guest was invisible on the phone: not in the list, not
  // manageable. The token is only on these two reads — it says "this client can
  // render a guest role", which no other endpoint gates on.
  async listMembers(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<MemberWithUser[]> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/members`,
      {
        signal: opts?.signal,
        headers: { "X-Client-Capabilities": clientCapabilitiesHeader() },
      },
    );
    return parseWithFallback(raw, MemberListSchema, EMPTY_MEMBER_LIST, {
      endpoint: "listMembers",
    });
  }

  // Workspace member write endpoints — mirror
  // packages/core/api/client.ts:2449-2467. Write endpoints follow the
  // write-endpoint rule (raw fetch — a malformed response surfaces
  // naturally so the caller's error path owns the feedback).
  async updateMemberRole(
    workspaceId: string,
    memberId: string,
    data: UpdateMemberRequest,
  ): Promise<MemberWithUser> {
    return this.fetch<MemberWithUser>(
      `/api/workspaces/${workspaceId}/members/${memberId}`,
      { method: "PATCH", body: JSON.stringify(data) },
    );
  }

  async removeMember(
    workspaceId: string,
    memberId: string,
  ): Promise<void> {
    await this.fetch<void>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
      method: "DELETE",
    });
  }

  /**
   * Replace the projects a guest can see (iteration 309).
   *
   * Mirrors `setMemberProjects` in packages/core/api/client.ts and
   * `PUT /api/workspaces/{id}/members/{memberId}/projects`
   * (`server/internal/handler/guest.go:509`). The endpoint is guest-only — it
   * answers 400 "only a guest's projects are set here" for any other role — and
   * rejects an empty list, so callers validate with `lib/guest-projects.ts`
   * first.
   *
   * Returns the updated member, whose `project_ids` is authoritative for the
   * response (the server sets it after publishing the WS event, so the event
   * deliberately carries none).
   */
  async setMemberProjects(
    workspaceId: string,
    memberId: string,
    projectIds: string[],
  ): Promise<MemberWithUser> {
    return this.fetch<MemberWithUser>(
      `/api/workspaces/${workspaceId}/members/${memberId}/projects`,
      { method: "PUT", body: JSON.stringify({ project_ids: projectIds }) },
    );
  }

  async inviteMember(
    workspaceId: string,
    data: CreateMemberRequest,
  ): Promise<Invitation> {
    return this.fetch<Invitation>(`/api/workspaces/${workspaceId}/members`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  // Workspace invitation reads/writes — mirror
  // packages/core/api/client.ts:2483-2490. The list is the pending-invitation
  // feed for the members page; reads parse with a drift-safe schema.
  async listWorkspaceInvitations(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Invitation[]> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/invitations`,
      {
        signal: opts?.signal,
        headers: { "X-Client-Capabilities": clientCapabilitiesHeader() },
      },
    );
    return parseWithFallback(raw, InvitationListSchema, EMPTY_INVITATION_LIST, {
      endpoint: "listWorkspaceInvitations",
    });
  }

  async revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/invitations/${invitationId}`,
      { method: "DELETE" },
    );
  }

  // My pending invitations + accept/decline — mirror
  // packages/core/api/client.ts:2486-2506. These are the global (non-workspace)
  // endpoints backing the "accept invitation" flow: the invite landing page and
  // the pending-invitation feed on the workspace selector. Reads parse with a
  // drift-safe schema, writes use the mobile write-endpoint rule.
  async listMyInvitations(opts?: {
    signal?: AbortSignal;
  }): Promise<Invitation[]> {
    const raw = await this.fetch<unknown>("/api/invitations", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, InvitationListSchema, EMPTY_INVITATION_LIST, {
      endpoint: "listMyInvitations",
    });
  }

  async getInvitation(
    invitationId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Invitation> {
    const raw = await this.fetch<unknown>(
      `/api/invitations/${invitationId}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, InvitationSchema, EMPTY_INVITATION, {
      endpoint: "getInvitation",
    });
  }

  async acceptInvitation(invitationId: string): Promise<MemberWithUser> {
    return this.fetch<MemberWithUser>(
      `/api/invitations/${invitationId}/accept`,
      { method: "POST" },
    );
  }

  async declineInvitation(invitationId: string): Promise<void> {
    await this.fetch<void>(`/api/invitations/${invitationId}/decline`, {
      method: "POST",
    });
  }

  // ── Workspace share links (iteration 305) ────────────────────────────────
  //
  // Five endpoints, mirroring `share_link.go` on the server. Two rules shape
  // every one of them:
  //
  //   1. **Reads parse with a drift-safe schema; writes go raw.** Same rule as
  //      the rest of this file. The three read paths degrade to an empty list
  //      rather than taking out the members page.
  //   2. **`getShareLinkInfo` must work before login.** It is the only
  //      unauthenticated call in this file: a recipient opening the link on a
  //      fresh install has no token yet, yet must see "you're invited to X"
  //      *before* being asked to sign in. Handing it the build-time default
  //      host is also why it takes no workspace context — the code alone
  //      identifies the workspace.

  /**
   * `GET /api/workspaces/{id}/share-links` — admin-only.
   *
   * The server enforces the role (`RequireWorkspaceRoleFromURL`); the UI gates
   * the request itself so a plain member never fires a 403 on page load.
   */
  async listShareLinks(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ShareLink[]> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/share-links`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, ShareLinkListSchema, EMPTY_SHARE_LINK_LIST, {
      endpoint: "listShareLinks",
    });
  }

  /**
   * `POST /api/workspaces/{id}/share-links` — admin-only.
   *
   * **This deactivates the workspace's previous link inside the same
   * transaction** (share_link.go's `DeactivateWorkspaceShareLinks` plus the
   * partial unique index on `WHERE is_active`). So the caller must RE-READ the
   * list rather than push the new row into its cache: the old row is now dead
   * on the server, and a locally-appended new one would leave a list showing
   * two links that both look live when only one is.
   *
   * Write endpoint per the mobile rule: raw fetch, so a refusal reaches the
   * dialog's own error path instead of being swallowed by a fallback.
   */
  async createShareLink(
    workspaceId: string,
    data: CreateShareLinkRequest,
  ): Promise<ShareLink> {
    return this.fetch<ShareLink>(`/api/workspaces/${workspaceId}/share-links`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  /**
   * `DELETE /api/workspaces/{id}/share-links/{linkId}` — admin-only, 204.
   *
   * Idempotent on the server (it is a plain UPDATE of a row already scoped by
   * workspace), so a second revoke of a link another admin just killed is a
   * success, not an error.
   */
  async revokeShareLink(
    workspaceId: string,
    linkId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/share-links/${linkId}`,
      { method: "DELETE" },
    );
  }

  /**
   * `GET /api/share-links/{code}` — PUBLIC, no auth.
   *
   * Mounted outside the authenticated group precisely so a not-yet-signed-in
   * visitor can preview what they were invited to. It returns the workspace
   * name/slug, the inviter's display name and the granted role — no ids, no
   * email.
   *
   * Two consequences the landing page depends on:
   *
   *   - A 404 here means "invalid or expired", and that is the ONLY failure
   *     this call can produce that the page should report. It must not be
   *     conflated with "not logged in" — the request carries no credential in
   *     the first place, so a 401 here would be the server's mistake, not the
   *     user's. (`fetch` still fires `onUnauthorized` on a 401; that hook is
   *     idempotent and the landing page re-reads the preview on return, so a
   *     spurious sign-out cannot strand the visitor on a dead screen.)
   *   - The response has no workspace id, by design. Navigation after a
   *     successful join uses `joinByShareLink`'s own `workspace_slug`, never
   *     this preview.
   */
  async getShareLinkInfo(
    code: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ShareLinkInfo> {
    const raw = await this.fetch<unknown>(
      `/api/share-links/${encodeURIComponent(code)}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ShareLinkInfoSchema,
      EMPTY_SHARE_LINK_INFO,
      { endpoint: "getShareLinkInfo" },
    );
  }

  /**
   * `POST /api/share-links/join` — authenticated, no workspace context.
   *
   * `code` goes in the BODY, not the path: this route sits in the user-scoped
   * group (router.go:2188), alongside `/api/invitations`, because the caller
   * has no membership yet and therefore no workspace to scope the request to.
   *
   * Answers 409 `you are already a member of this workspace` — which the
   * landing page treats as success (see `classifyShareLinkJoinError`) — plus
   * `member_limit_reached` / `seat_capacity_full` / `seat_capacity_unavailable`
   * for the three capacity refusals.
   */
  async joinByShareLink(code: string): Promise<JoinShareLinkResult> {
    const raw = await this.fetch<unknown>("/api/share-links/join", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    return parseWithFallback(
      raw,
      JoinShareLinkResultSchema,
      EMPTY_JOIN_SHARE_LINK_RESULT,
      { endpoint: "joinByShareLink" },
    );
  }

  async listAgents(opts?: {
    signal?: AbortSignal;
    includeArchived?: boolean;
  }): Promise<Agent[]> {
    const qs = opts?.includeArchived ? "?include_archived=true" : "";
    const raw = await this.fetch<unknown>(`/api/agents${qs}`, {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, AgentListSchema, EMPTY_AGENT_LIST, {
      endpoint: "listAgents",
    });
  }

  // GET /api/agents/{id} — mirrors packages/core/api/client.ts:1222. The agent
  // LIST filters out agents the caller may not see (`memberAllowedToViewAgent`,
  // agent.go:921-931), so a private agent belonging to somebody else is simply
  // absent from it — indistinguishable from a deleted one. This endpoint is the
  // only way to tell those apart: the server answers 403 for a private agent
  // the caller is not in `allowed_principals` for, and 404 for one that really
  // does not exist. The server's own comment names that contract
  // (handler/agent.go:964-968: "The 403 lets the front-end render an explicit
  // 'no access' placeholder instead of a 404 — see agent-detail-page.tsx").
  //
  // `parseWithFallback` per the house read-side discipline, and the fallback is
  // safe here because the probe's caller branches on the thrown STATUS, never
  // on the returned value: a 403 arrives as an `ApiError` from `fetch` before
  // any parsing, so schema drift can never manufacture a permission verdict —
  // it degrades to EMPTY_AGENT (id === ""), which the caller does not read.
  async getAgent(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Agent> {
    const raw = await this.fetch<unknown>(`/api/agents/${id}`, {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, AgentSchema, EMPTY_AGENT, {
      endpoint: "getAgent",
    });
  }

  // POST /api/agents — mirrors packages/core/api/client.ts:1226. Write
  // endpoint per the mobile write-endpoint rule (raw fetch — a malformed
  // response surfaces naturally so the create form's error path owns the
  // feedback; the returned id drives navigation to the detail screen). The
  // server answers 409 on a duplicate name, 400 on >255-char description or
  // a missing runtime — the form classifies these (duplicate → name field,
  // others → form-level alert).
  async createAgent(data: CreateAgentRequest): Promise<Agent> {
    return this.fetch<Agent>("/api/agents", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async suggestAgentAvatar(opts?: {
    signal?: AbortSignal;
  }): Promise<string | null> {
    const path = "/api/agent-avatars/suggestion";
    try {
      const raw = await this.fetch<unknown>(path, { signal: opts?.signal });
      return (
        parseWithFallback<{ avatar_url: string } | null>(
          raw,
          AgentAvatarSuggestionSchema,
          null,
          { endpoint: path },
        )?.avatar_url ?? null
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  async batchUpdateAgentEnv(
    data: BatchUpdateAgentEnvRequest,
  ): Promise<BatchUpdateAgentEnvResponse> {
    const raw = await this.fetch<unknown>("/api/agents/env/batch", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(
      raw,
      BatchUpdateAgentEnvResponseSchema,
      UNCONFIRMED_BATCH_AGENT_ENV,
      { endpoint: "POST /api/agents/env/batch" },
    );
  }

  // PUT /api/agents/{id} — mirrors packages/core/api/client.ts:1341. Write
  // endpoint per the mobile write-endpoint rule (raw fetch; a malformed
  // response surfaces naturally so the edit form owns error feedback). The
  // server answers 400 on a >255-char description / bad thinking token and
  // 403 when a non-owner tries to change access fields (the edit form omits
  // those for non-owners).
  async updateAgent(id: string, data: UpdateAgentRequest): Promise<Agent> {
    return this.fetch<Agent>(`/api/agents/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  async archiveAgent(id: string): Promise<Agent> {
    return this.fetch<Agent>(`/api/agents/${id}/archive`, { method: "POST" });
  }

  async restoreAgent(id: string): Promise<Agent> {
    return this.fetch<Agent>(`/api/agents/${id}/restore`, { method: "POST" });
  }

  // GET /api/agents/{id}/env — the dedicated env endpoint (MUL-2600). Unlike
  // web, mobile never auto-fetches this on mount: every call writes an
  // `agent_env_revealed` audit row server-side, so the reveal is intentional
  // (the env screen gates it behind a Reveal action).
  async getAgentEnv(id: string): Promise<AgentEnvResponse> {
    const raw = await this.fetch<unknown>(`/api/agents/${id}/env`);
    return parseWithFallback(raw, AgentEnvSchema, EMPTY_AGENT_ENV, {
      endpoint: "getAgentEnv",
    });
  }

  // PUT /api/agents/{id}/env — wholesale custom_env replace. Values equal to
  // "****" are preserved server-side (the sentinel guard), so a masked map
  // round-trip can never clobber real secrets.
  async updateAgentEnv(
    id: string,
    data: UpdateAgentEnvRequest,
  ): Promise<AgentEnvResponse> {
    const raw = await this.fetch<unknown>(`/api/agents/${id}/env`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, AgentEnvSchema, EMPTY_AGENT_ENV, {
      endpoint: "updateAgentEnv",
    });
  }

  // PUT /api/agents/{id}/skills — wholesale skill replace for the edit form.
  async setAgentSkills(
    agentId: string,
    data: SetAgentSkillsRequest,
  ): Promise<void> {
    await this.fetch<void>(`/api/agents/${agentId}/skills`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  // POST /api/agents/{id}/skills/add — incremental attach (server upserts
  // with ON CONFLICT DO NOTHING), mirrors core client.addAgentSkills.
  async addAgentSkills(
    agentId: string,
    data: SetAgentSkillsRequest,
  ): Promise<void> {
    await this.fetch<void>(`/api/agents/${agentId}/skills/add`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async removeAgentSkill(agentId: string, skillId: string): Promise<void> {
    await this.fetch<void>(`/api/agents/${agentId}/skills/${skillId}`, {
      method: "DELETE",
    });
  }

  async setAgentSkillEnabled(
    agentId: string,
    skillId: string,
    enabled: boolean,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/agents/${agentId}/skills/${skillId}/enabled`,
      { method: "PUT", body: JSON.stringify({ enabled }) },
    );
  }

  async setAgentRuntimeSkillEnabled(
    agentId: string,
    data: SetAgentRuntimeSkillEnabledRequest,
  ): Promise<void> {
    await this.fetch<void>(`/api/agents/${agentId}/runtime-skills/enabled`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  // Runtime local-skill discovery (web core runtimes/local-skills.ts port):
  // POST kicks off a daemon request, then poll GET until it leaves
  // pending/running. Old daemons claim one queued request per heartbeat
  // (~15s), so the budget must cover queue wait plus discovery time.
  async initiateListLocalSkills(
    runtimeId: string,
  ): Promise<RuntimeLocalSkillListRequest> {
    return this.fetch<RuntimeLocalSkillListRequest>(
      `/api/runtimes/${runtimeId}/local-skills`,
      { method: "POST" },
    );
  }

  async getListLocalSkillsResult(
    runtimeId: string,
    requestId: string,
  ): Promise<RuntimeLocalSkillListRequest> {
    return this.fetch<RuntimeLocalSkillListRequest>(
      `/api/runtimes/${runtimeId}/local-skills/${requestId}`,
    );
  }

  // Runtime local-skill IMPORT (web core runtimes/local-skills.ts:56-93).
  // Same POST-then-poll shape as discovery, but a much longer budget: old
  // daemons pop one queued import per heartbeat (~15s), so a batch's tail can
  // wait minutes before it is even claimed. The server-side invariant is that
  // this budget must exceed runtimeLocalSkillPendingTimeout +
  // runtimeLocalSkillRunningTimeout.
  async initiateImportLocalSkill(
    runtimeId: string,
    data: CreateRuntimeLocalSkillImportRequest,
  ): Promise<RuntimeLocalSkillImportRequest> {
    return this.fetch<RuntimeLocalSkillImportRequest>(
      `/api/runtimes/${runtimeId}/local-skills/import`,
      { method: "POST", body: JSON.stringify(data) },
    );
  }

  async getImportLocalSkillResult(
    runtimeId: string,
    requestId: string,
  ): Promise<RuntimeLocalSkillImportRequest> {
    return this.fetch<RuntimeLocalSkillImportRequest>(
      `/api/runtimes/${runtimeId}/local-skills/import/${requestId}`,
    );
  }

  // POST /api/agents/mika — mirrors packages/core/api/client.ts:1242. Only a
  // runtime and a language are sent: name, description, avatar, permissions,
  // and the system instruction layer are server constants, so a client cannot
  // mint an agent that would claim them. The server is also the idempotency
  // boundary — calling twice yields the same agent.
  async createMikaAgent(
    data: {
      runtime_id: string;
      language: MikaOnboardingLanguage;
      /** Empty means "whatever the runtime defaults to". */
      model?: string;
      /** Label for the onboarding conversation, used only if this call is the
       *  one that creates it. */
      session_title?: string;
    },
    workspaceSlug?: string,
  ): Promise<MikaBootstrapResponse> {
    const raw = await this.fetch<unknown>("/api/agents/mika", {
      method: "POST",
      headers: workspaceSlug ? { "X-Workspace-Slug": workspaceSlug } : undefined,
      body: JSON.stringify(data),
    });
    // Fallback is an agent with NO onboarding session, and the caller treats
    // that as the retry signal — same contract web's flow has. An empty
    // agent with a synthesized session id would let a broken response look
    // like a created conversation.
    return parseWithFallback(raw, MikaBootstrapResponseSchema, EMPTY_MIKA_BOOTSTRAP, {
      endpoint: "POST /api/agents/mika",
    });
  }

  // POST /api/chat/sessions/:id/onboarding — writes Mika's opening turn.
  // Idempotent: only the first request reports `started`. `started: false`
  // from a malformed response is honest (the flow retries), which is why the
  // fallback is that rather than a fabricated message id.
  async startMikaOnboarding(
    sessionId: string,
    data: { language: MikaOnboardingLanguage },
    workspaceSlug?: string,
  ): Promise<StartMikaOnboardingResponse> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/onboarding`,
      {
        method: "POST",
        headers: workspaceSlug
          ? { "X-Workspace-Slug": workspaceSlug }
          : undefined,
        body: JSON.stringify(data),
      },
    );
    return parseWithFallback(
      raw,
      StartMikaOnboardingResponseSchema,
      { started: false },
      { endpoint: "POST /api/chat/sessions/:id/onboarding" },
    );
  }

  // Agent-builders: creation conversations (web Creation Studio). Mirrors
  // packages/core/api/client.ts:1262-1339. The first POST creates the hidden
  // carrier session; GET lists the caller's unfinished ones (404 on an older
  // backend degrades to no drafts, matching listChatDraftRestores); PUT saves
  // the arrived-at configuration; PATCH rebinds the live conversation's
  // execution runtime.
  async createAgentBuilderSession(data: {
    runtime_id: string;
    model?: string;
  }): Promise<AgentBuilderSession> {
    const raw = await this.fetch<unknown>("/api/agent-builder/sessions", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(
      raw,
      AgentBuilderSessionSchema,
      EMPTY_AGENT_BUILDER_SESSION,
      { endpoint: "POST /api/agent-builder/sessions" },
    );
  }

  async listAgentBuilderSessions(): Promise<AgentBuilderSessionSummary[]> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>("/api/agent-builder/sessions");
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return [];
      throw err;
    }
    return parseWithFallback(
      raw,
      AgentBuilderSessionListSchema,
      EMPTY_AGENT_BUILDER_SESSION_LIST,
      { endpoint: "GET /api/agent-builder/sessions" },
    ).sessions;
  }

  async saveAgentBuilderDraft(
    sessionId: string,
    draft: StoredAgentDraft,
  ): Promise<void> {
    await this.fetch(`/api/agent-builder/sessions/${sessionId}/draft`, {
      method: "PUT",
      body: JSON.stringify({ draft }),
    });
  }

  async switchAgentBuilderRuntime(
    sessionId: string,
    data: { runtime_id: string },
  ): Promise<AgentBuilderRuntimeSwitch> {
    const raw = await this.fetch<unknown>(
      `/api/agent-builder/sessions/${sessionId}/runtime`,
      { method: "PATCH", body: JSON.stringify(data) },
    );
    return parseWithFallback(
      raw,
      AgentBuilderRuntimeSwitchSchema,
      agentBuilderRuntimeSwitchFallback(data.runtime_id),
      { endpoint: "PATCH /api/agent-builder/sessions/:id/runtime" },
    );
  }

  // Workspace runtimes — feeds the presence dot's availability dimension
  // (runtime.status + last_seen_at). Backend route registered in
  // server/cmd/server/router.go:514 (GET /api/runtimes).
  async listRuntimes(opts?: { signal?: AbortSignal }): Promise<RuntimeDevice[]> {
    const raw = await this.fetch<unknown>("/api/runtimes", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, RuntimeListSchema, EMPTY_RUNTIME_LIST, {
      endpoint: "listRuntimes",
    });
  }

  /**
   * Workspace-wide runtime rate limits (`GET /api/runtimes/rate-limits`).
   * Gracefully degrades to `{ rate_limits: {} }` on older servers (404).
   */
  async listRuntimeRateLimits(opts?: {
    signal?: AbortSignal;
  }): Promise<WorkspaceRuntimeRateLimitsResponse> {
    try {
      const raw = await this.fetch<unknown>("/api/runtimes/rate-limits", {
        signal: opts?.signal,
      });
      return parseWithFallback(
        raw,
        WorkspaceRuntimeRateLimitsResponseSchema,
        EMPTY_WORKSPACE_RUNTIME_RATE_LIMITS,
        { endpoint: "GET /api/runtimes/rate-limits" },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return EMPTY_WORKSPACE_RUNTIME_RATE_LIMITS;
      }
      throw err;
    }
  }

  /**
   * Per-runtime rate limits (`GET /api/runtimes/:id/rate-limits`).
   * Gracefully degrades to `{ rate_limits: null }` on older servers (404).
   */
  async getRuntimeRateLimits(
    runtimeId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<RuntimeRateLimitsResponse> {
    try {
      const raw = await this.fetch<unknown>(
        `/api/runtimes/${runtimeId}/rate-limits`,
        { signal: opts?.signal },
      );
      return parseWithFallback(
        raw,
        RuntimeRateLimitsResponseSchema,
        EMPTY_RUNTIME_RATE_LIMITS,
        { endpoint: "GET /api/runtimes/:id/rate-limits" },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return EMPTY_RUNTIME_RATE_LIMITS;
      }
      throw err;
    }
  }

  // Runtime model discovery (iteration-121 agent-create model picker).
  // Mirrors packages/core/api/client.ts initiateListModels/getListModelsResult:
  // POST kicks the daemon (heartbeat piggyback), GET /:requestId polls the
  // record; the state machine itself lives in lib/runtime-models-poll.ts.
  // A drift response degrades to the MALFORMED record (status "failed"),
  // which the form surfaces as discovery-failure + manual entry instead of a
  // fabricated empty catalog.
  async initiateListModels(
    runtimeId: string,
  ): Promise<RuntimeModelListRequest> {
    const raw = await this.fetch<unknown>(`/api/runtimes/${runtimeId}/models`, {
      method: "POST",
    });
    return parseWithFallback<RuntimeModelListRequest>(
      raw,
      RuntimeModelListRequestSchema,
      { ...MALFORMED_RUNTIME_MODEL_LIST_REQUEST, runtime_id: runtimeId },
      { endpoint: "POST /api/runtimes/{id}/models" },
    );
  }

  async getListModelsResult(
    runtimeId: string,
    requestId: string,
  ): Promise<RuntimeModelListRequest> {
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${runtimeId}/models/${requestId}`,
    );
    return parseWithFallback<RuntimeModelListRequest>(
      raw,
      RuntimeModelListRequestSchema,
      {
        ...MALFORMED_RUNTIME_MODEL_LIST_REQUEST,
        id: requestId,
        runtime_id: runtimeId,
      },
      { endpoint: "GET /api/runtimes/{id}/models/{requestId}" },
    );
  }

  // Runtime-level usage rollups (iteration-93 runtime detail usage section).
  // Mirrors web packages/core/api/client.ts getRuntimeUsage /
  // getRuntimeUsageByAgent: `tz` drives the calendar-day boundary of the trend
  // chart, `days` windows the report; both are part of the URL params.
  async getRuntimeUsage(
    runtimeId: string,
    params?: { days?: number; tz?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<RuntimeUsage[]> {
    const search = new URLSearchParams();
    if (params?.days) search.set("days", String(params.days));
    if (params?.tz) search.set("tz", params.tz);
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${runtimeId}/usage?${search}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, RuntimeUsageListSchema, EMPTY_RUNTIME_USAGE, {
      endpoint: "GET /api/runtimes/:id/usage",
    });
  }

  async getRuntimeUsageByAgent(
    runtimeId: string,
    params?: { days?: number; tz?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<RuntimeUsageByAgent[]> {
    const search = new URLSearchParams();
    if (params?.days) search.set("days", String(params.days));
    if (params?.tz) search.set("tz", params.tz);
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${runtimeId}/usage/by-agent?${search}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, RuntimeUsageByAgentListSchema, EMPTY_RUNTIME_USAGE_BY_AGENT, {
      endpoint: "GET /api/runtimes/:id/usage/by-agent",
    });
  }

  // Daemon self-update & CLI restart flow (iteration-83, expanded iter333) —
  // mirrors web packages/core/api/client.ts initiateUpdate / getUpdateResult /
  // getActiveUpdate / cancelUpdate / runtimeRestart / ensureRuntimeCLITool.
  async initiateUpdate(
    runtimeId: string,
    targetVersion: string,
  ): Promise<RuntimeUpdate> {
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/update`,
      {
        method: "POST",
        body: JSON.stringify({
          target_version: targetVersion,
          queue_when_busy: true,
        }),
      },
    );
    return parseWithFallback(
      raw,
      RuntimeUpdateSchema,
      failedRuntimeUpdate(runtimeId, "Initiate update failed"),
      { endpoint: `POST /api/runtimes/{id}/update` },
    );
  }

  async getUpdateResult(
    runtimeId: string,
    updateId: string,
  ): Promise<RuntimeUpdate> {
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/update/${encodeURIComponent(updateId)}`,
    );
    return parseWithFallback(
      raw,
      RuntimeUpdateSchema,
      failedRuntimeUpdate(runtimeId, "Get update result failed"),
      { endpoint: `GET /api/runtimes/{id}/update/{update_id}` },
    );
  }

  /** The machine's unfinished update, started through any of its runtimes. */
  async getActiveUpdate(runtimeId: string): Promise<RuntimeUpdate | null> {
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/update`,
    );
    return parseWithFallback(
      raw,
      ActiveRuntimeUpdateResponseSchema,
      { update: null },
      { endpoint: "GET /api/runtimes/:id/update" },
    ).update;
  }

  async cancelUpdate(
    runtimeId: string,
    updateId: string,
  ): Promise<RuntimeUpdate> {
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/update/${encodeURIComponent(updateId)}/cancel`,
      { method: "POST" },
    );
    return parseWithFallback(
      raw,
      RuntimeUpdateSchema,
      failedRuntimeUpdate(runtimeId, "Cancel update failed"),
      { endpoint: "POST /api/runtimes/:id/update/:updateId/cancel" },
    );
  }

  async runtimeRestart(
    runtimeId: string,
    action?: { instance_id: string; previous_id: string } | { cancel: string },
  ): Promise<RuntimeRestart | null> {
    const cancel =
      action && "cancel" in action
        ? "/" + encodeURIComponent(action.cancel) + "/cancel"
        : "";
    const raw = await this.fetch<unknown>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/restart${cancel}`,
      action
        ? { method: "POST", body: cancel ? undefined : JSON.stringify(action) }
        : undefined,
    );
    return parseWithFallback<RuntimeRestart | null>(
      raw,
      RuntimeRestartSchema,
      null,
      { endpoint: "/api/runtimes/:id/restart" },
    );
  }

  async ensureRuntimeCLITool(
    runtimeId: string,
    tool: string = "lark-cli",
  ): Promise<{ status: string }> {
    return this.fetch<{ status: string }>(
      `/api/runtimes/${encodeURIComponent(runtimeId)}/cli-tools/${encodeURIComponent(tool)}/ensure`,
      { method: "POST" },
    );
  }

  // Runtime management (iteration-51) — mirror packages/core/api/client.ts
  // updateRuntime/deleteRuntime/unbindAgentsAndDeleteRuntime. The strict
  // DELETE refuses with a structured 409 (`code: "runtime_has_active_agents"`)
  // when active agents are bound; the UI then opens the confirmation flow and
  // calls unbindAgentsAndDeleteRuntime with the user-confirmed agent set.
  async updateRuntime(
    runtimeId: string,
    patch: {
      visibility?: "private" | "public";
      /**
       * Members granted access while the runtime stays private (MUL-8185).
       * Sent explicitly — including as `[]` — because the server reads an
       * explicit visibility with no grant list as "clear the grants". Sending
       * a non-empty list with `visibility: "public"` is a 400.
       */
      shared_with?: string[];
      /** Empty string clears the custom name (server reverts to default). */
      custom_name?: string;
      /** Apply custom_name to every runtime on the same machine. */
      apply_to_machine?: boolean;
    },
  ): Promise<RuntimeDevice> {
    return this.fetch<RuntimeDevice>(`/api/runtimes/${runtimeId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  /**
   * Confirmed counterpart to a restricting PATCH (MUL-8185). The PATCH returns
   * a structured 409 when teammates still have agents bound or runs in flight;
   * the caller shows that plan, then submits its exact agent/task id sets here.
   * The server rechecks both sets in one transaction, so a stale plan is
   * refused again rather than applied partly.
   */
  async revokeRuntimeWorkspaceAccess(
    runtimeId: string,
    expectedNonownerAgentIds: string[],
    expectedTaskIds: string[],
    sharedWith?: string[],
  ): Promise<void> {
    await this.fetch<void>(`/api/runtimes/${runtimeId}/revoke-workspace-access`, {
      method: "POST",
      body: JSON.stringify({
        expected_nonowner_agent_ids: expectedNonownerAgentIds,
        expected_task_ids: expectedTaskIds,
        ...(sharedWith !== undefined ? { shared_with: sharedWith } : {}),
      }),
    });
  }

  async deleteRuntime(runtimeId: string): Promise<void> {
    await this.fetch<void>(`/api/runtimes/${runtimeId}`, { method: "DELETE" });
  }

  async unbindAgentsAndDeleteRuntime(
    runtimeId: string,
    expectedActiveAgentIds: string[],
  ): Promise<{
    status: string;
    agents_unbound?: number;
    agents_archived?: number;
    tasks_cancelled: number;
    autopilots_paused?: number;
  }> {
    return this.fetch<{
      status: string;
      agents_unbound?: number;
      agents_archived?: number;
      tasks_cancelled: number;
      autopilots_paused?: number;
    }>(`/api/runtimes/${runtimeId}/unbind-agents-and-delete`, {
      method: "POST",
      body: JSON.stringify({ expected_active_agent_ids: expectedActiveAgentIds }),
    });
  }

  // Cloud runtime nodes (iteration-82, A2.2) — proxy to multica-cloud;
  // mirrors packages/core/api/client.ts listCloudRuntimeNodes..deleteCloudRuntimeNode.
  // The routes are registered in server/cmd/server/router.go and return 503
  // ("cloud runtime is not configured") when the hosting instance has no
  // fleet adapter — the UI degrades to an explanatory card in that case.
  async listCloudRuntimeNodes(params?: {
    limit?: number;
    offset?: number;
  }): Promise<CloudRuntimeNode[]> {
    const search = new URLSearchParams();
    if (params?.limit !== undefined) search.set("limit", String(params.limit));
    if (params?.offset !== undefined)
      search.set("offset", String(params.offset));
    const query = search.toString();
    const raw = await this.fetch<unknown>(
      `/api/cloud-runtime/nodes${query ? `?${query}` : ""}`,
      { signal: undefined },
    );
    return parseWithFallback(
      raw,
      CloudRuntimeNodeListSchema,
      EMPTY_CLOUD_RUNTIME_NODE_LIST,
      { endpoint: "GET /api/cloud-runtime/nodes" },
    );
  }

  async createCloudRuntimeNode(
    data: CreateCloudRuntimeNodeRequest,
  ): Promise<CloudRuntimeNode> {
    const raw = await this.fetch<unknown>("/api/cloud-runtime/nodes", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(
      raw,
      CloudRuntimeNodeSchema,
      EMPTY_CLOUD_RUNTIME_NODE,
      { endpoint: "POST /api/cloud-runtime/nodes" },
    );
  }

  async deleteCloudRuntimeNode(instanceId: string): Promise<void> {
    await this.fetch<void>("/api/cloud-runtime/nodes", {
      method: "DELETE",
      body: JSON.stringify({ instance_id: instanceId }),
    });
  }

  // Custom runtime profiles (iteration-82, A2.3) — workspace-scoped CRUD;
  // mirrors packages/core/api/client.ts listRuntimeProfiles..deleteRuntimeProfile.
  async listRuntimeProfiles(wsId: string): Promise<RuntimeProfile[]> {
    const raw = await this.fetch<{ runtime_profiles?: RuntimeProfile[] }>(
      `/api/workspaces/${wsId}/runtime-profiles`,
      { signal: undefined },
    );
    return parseWithFallback(
      raw.runtime_profiles,
      RuntimeProfileListSchema,
      EMPTY_RUNTIME_PROFILE_LIST,
      { endpoint: "GET /api/workspaces/:id/runtime-profiles" },
    );
  }

  async createRuntimeProfile(
    wsId: string,
    body: CreateRuntimeProfileRequest,
  ): Promise<RuntimeProfile> {
    return this.fetch<RuntimeProfile>(
      `/api/workspaces/${wsId}/runtime-profiles`,
      { method: "POST", body: JSON.stringify(body) },
    );
  }

  async updateRuntimeProfile(
    wsId: string,
    profileId: string,
    patch: UpdateRuntimeProfileRequest,
  ): Promise<RuntimeProfile> {
    return this.fetch<RuntimeProfile>(
      `/api/workspaces/${wsId}/runtime-profiles/${profileId}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
  }

  async deleteRuntimeProfile(wsId: string, profileId: string): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${wsId}/runtime-profiles/${profileId}`,
      { method: "DELETE" },
    );
  }

  // Workspace quick actions (iteration-52) — workspace-level issue presets.
  // Mirrors packages/core/api/client.ts listQuickActions..deleteQuickAction.
  // Schemas + fallbacks come from @multica/core/api/schemas; a drift response
  // degrades to an empty catalog so the page never crashes.
  async listQuickActions(opts?: {
    includeArchived?: boolean;
  }): Promise<ListQuickActionsResponse> {
    const suffix = opts?.includeArchived ? "?include_archived=true" : "";
    const raw = await this.fetch<unknown>(`/api/quick-actions${suffix}`);
    return parseWithFallback(
      raw,
      ListQuickActionsResponseSchema,
      EMPTY_LIST_QUICK_ACTIONS_RESPONSE,
      { endpoint: "listQuickActions" },
    );
  }

  async createQuickAction(
    data: CreateQuickActionRequest,
  ): Promise<QuickAction> {
    const raw = await this.fetch<unknown>("/api/quick-actions", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, QuickActionSchema, EMPTY_QUICK_ACTION, {
      endpoint: "createQuickAction",
    });
  }

  async updateQuickAction(
    id: string,
    data: UpdateQuickActionRequest,
  ): Promise<QuickAction> {
    const raw = await this.fetch<unknown>(`/api/quick-actions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, QuickActionSchema, EMPTY_QUICK_ACTION, {
      endpoint: "updateQuickAction",
    });
  }

  async deleteQuickAction(id: string): Promise<void> {
    await this.fetch<void>(`/api/quick-actions/${id}`, { method: "DELETE" });
  }

  // Run a quick action against one issue (MYS-680). The response is a Comment
  // carrying `trigger_outcomes` — the same shape POST /comments returns — so
  // callers reuse one result handler and inherit queued/coalesced/deferred/
  // blocked. Mirrors packages/core/api/client.ts runQuickAction; CommentSchema
  // is `.loose()` so the server's trigger_outcomes pass through untouched.
  async runQuickAction(
    issueId: string,
    quickActionId: string,
  ): Promise<Comment> {
    const raw = await this.fetch<unknown>(
      `/api/issues/${issueId}/quick-actions/${quickActionId}/run`,
      { method: "POST" },
    );
    return parseWithFallback(raw, CommentSchema, EMPTY_COMMENT, {
      endpoint: "POST /api/issues/{id}/quick-actions/{quickActionId}/run",
    });
  }

  // What a quick action WOULD post, without posting it (MYS-681). Backs the
  // composer `/` menu so the user sees the server-rendered body first and can
  // edit before sending. Empty result means "insert nothing" — callers must
  // not treat it as a cleared label. Mirrors packages/core/api/client.ts
  // renderQuickAction.
  async renderQuickAction(
    issueId: string,
    quickActionId: string,
  ): Promise<string> {
    const raw = await this.fetch<unknown>(
      `/api/issues/${issueId}/quick-actions/${quickActionId}/render`,
      { method: "POST" },
    );
    const parsed = parseWithFallback(
      raw,
      QuickActionRenderSchema,
      { content: "" },
      { endpoint: "POST /api/issues/{id}/quick-actions/{quickActionId}/render" },
    );
    return parsed.content;
  }

  // GitHub integration (iteration-52) — installation list, repository browser
  // and connect-URL minting. Mirrors packages/core/api/client.ts:3673-3724;
  // response schemas + fallbacks from @multica/core/api/schemas.
  async listGitHubInstallations(
    workspaceId: string,
  ): Promise<ListGitHubInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/github/installations`,
    );
    return parseWithFallback(
      raw,
      ListGitHubInstallationsResponseSchema,
      EMPTY_LIST_GITHUB_INSTALLATIONS_RESPONSE,
      { endpoint: "listGitHubInstallations" },
    );
  }

  async listGitHubInstallationRepositories(
    workspaceId: string,
    installationId: string,
    params: { page?: number; per_page?: number; signal?: AbortSignal } = {},
  ): Promise<ListGitHubRepositoriesResponse> {
    const search = new URLSearchParams();
    if (params.page !== undefined) search.set("page", String(params.page));
    if (params.per_page !== undefined)
      search.set("per_page", String(params.per_page));
    const suffix = search.size > 0 ? `?${search.toString()}` : "";
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/github/installations/${installationId}/repositories${suffix}`,
      { signal: params.signal },
    );
    return parseWithFallback(
      raw,
      ListGitHubRepositoriesResponseSchema,
      EMPTY_LIST_GITHUB_REPOSITORIES_RESPONSE,
      { endpoint: "listGitHubInstallationRepositories" },
    );
  }

  async getGitHubConnectURL(
    workspaceId: string,
    returnTo?: "github" | "repositories",
  ): Promise<GitHubConnectResponse> {
    const search = new URLSearchParams();
    if (returnTo) search.set("return_to", returnTo);
    const suffix = search.size > 0 ? `?${search.toString()}` : "";
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/github/connect${suffix}`,
    );
    return parseWithFallback(
      raw,
      GitHubConnectResponseSchema,
      EMPTY_GITHUB_CONNECT_RESPONSE,
      { endpoint: "getGitHubConnectURL" },
    );
  }

  /** Revoke a GitHub App installation — mirrors web's
   *  `api.deleteGitHubInstallation` (packages/core/api/client.ts:3723). */
  async deleteGitHubInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/github/installations/${installationId}`,
      { method: "DELETE" },
    );
  }

  // VCS integration (iteration-59) — self-hosted Git providers (Forgejo /
  // Gitea / GitLab). Mirrors packages/core/api/client.ts:3741-3770. Unlike
  // GitHub there is no App/installation model: each workspace stores a
  // token-based connection to a provider instance. Secrets never return on
  // the list; the one-time webhook secret arrives exactly once on connect /
  // rotate. The list shares the endpoints used by web's
  // packages/views/settings/components/vcs-tab.tsx.
  async listVCSConnections(workspaceId: string): Promise<ListVCSConnectionsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/vcs/connections`,
    );
    return parseWithFallback(
      raw,
      ListVCSConnectionsResponseSchema,
      EMPTY_LIST_VCS_CONNECTIONS_RESPONSE,
      { endpoint: "listVCSConnections" },
    );
  }

  async connectVCS(
    workspaceId: string,
    body: ConnectVCSRequest,
  ): Promise<ConnectVCSResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/vcs/connections`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return parseWithFallback(
      raw,
      ConnectVCSResponseSchema,
      ConnectVCSResponseSchema.parse({}),
      { endpoint: "connectVCS" },
    );
  }

  async deleteVCSConnection(workspaceId: string, connectionId: string): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/vcs/connections/${connectionId}`,
      { method: "DELETE" },
    );
  }

  async rotateVCSWebhook(
    workspaceId: string,
    connectionId: string,
  ): Promise<ConnectVCSResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/vcs/connections/${connectionId}/rotate-webhook`,
      { method: "POST" },
    );
    return parseWithFallback(
      raw,
      ConnectVCSResponseSchema,
      ConnectVCSResponseSchema.parse({}),
      { endpoint: "rotateVCSWebhook" },
    );
  }

  // External-channel per-agent installations (iteration-98 / A14) — Lark /
  // Slack / DingTalk / WeCom. Mirrors packages/core/api/client.ts:3770-3850
  // and web's agent Integrations tab (packages/views/agents/components/tabs/
  // integrations-tab.tsx). Each GET returns `{ installations[], configured,
  // install_supported? }`; the UI filters installations down to the current
  // agent via data/queries/integrations.ts channelState.
  async listLarkInstallations(
    workspaceId: string,
  ): Promise<ListLarkInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/lark/installations`,
    );
    return parseWithFallback(
      raw,
      ListLarkInstallationsResponseSchema,
      EMPTY_LIST_LARK_INSTALLATIONS_RESPONSE,
      { endpoint: "listLarkInstallations" },
    );
  }

  async listSlackInstallations(
    workspaceId: string,
  ): Promise<ListSlackInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/slack/installations`,
    );
    return parseWithFallback(
      raw,
      ListSlackInstallationsResponseSchema,
      EMPTY_LIST_SLACK_INSTALLATIONS_RESPONSE,
      { endpoint: "listSlackInstallations" },
    );
  }

  async listDingTalkInstallations(
    workspaceId: string,
  ): Promise<ListDingTalkInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/dingtalk/installations`,
    );
    return parseWithFallback(
      raw,
      ListDingTalkInstallationsResponseSchema,
      EMPTY_LIST_DINGTALK_INSTALLATIONS_RESPONSE,
      { endpoint: "listDingTalkInstallations" },
    );
  }

  async listWecomInstallations(
    workspaceId: string,
  ): Promise<ListWecomInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/wecom/installations`,
    );
    return parseWithFallback(
      raw,
      ListWecomInstallationsResponseSchema,
      EMPTY_LIST_WECOM_INSTALLATIONS_RESPONSE,
      { endpoint: "listWecomInstallations" },
    );
  }

  // Write half of the per-agent channel bindings (iteration 170): the four
  // bind paths + their disconnects. Mirrors packages/core/api/client.ts
  // 3775-3998 one-for-one, so a call that works from web works from here.
  //
  // Lark binds through a device flow (begin → poll → success) rather than a
  // token paste, so its two reads are separate calls; the other three are
  // bring-your-own-app, where the admin pastes credentials they created in
  // the vendor console and the server validates + persists them.

  /** Open a Lark device-flow session against the chosen cloud. `region` is
   *  required rather than defaulted because the backend POSTs `begin` to
   *  accounts.feishu.cn or accounts.larksuite.com accordingly — defaulting
   *  would silently hand a Lark user a Feishu QR (client.ts:3780-3788). */
  async beginLarkInstall(
    workspaceId: string,
    agentId: string,
    region: "feishu" | "lark",
  ): Promise<BeginLarkInstallResponse> {
    const search = new URLSearchParams({ agent_id: agentId, region });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/lark/install/begin?${search.toString()}`,
      { method: "POST" },
    );
    return parseWithFallback(
      raw,
      BeginLarkInstallResponseSchema,
      EMPTY_BEGIN_LARK_INSTALL_RESPONSE,
      { endpoint: "beginLarkInstall" },
    );
  }

  async getLarkInstallStatus(
    workspaceId: string,
    sessionId: string,
  ): Promise<LarkInstallStatusResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/lark/install/${sessionId}/status`,
    );
    return parseWithFallback(
      raw,
      LarkInstallStatusResponseSchema,
      EMPTY_LARK_INSTALL_STATUS_RESPONSE,
      { endpoint: "getLarkInstallStatus" },
    );
  }

  async deleteLarkInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/lark/installations/${installationId}`,
      { method: "DELETE" },
    );
  }

  async registerSlackBYO(
    workspaceId: string,
    agentId: string,
    body: RegisterSlackBYORequest,
  ): Promise<SlackInstallation> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/slack/install/byo?${search.toString()}`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return parseWithFallback(raw, SlackInstallationSchema, EMPTY_SLACK_INSTALLATION, {
      endpoint: "registerSlackBYO",
    });
  }

  async deleteSlackInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/slack/installations/${installationId}`,
      { method: "DELETE" },
    );
  }

  async registerDingTalkBYO(
    workspaceId: string,
    agentId: string,
    body: RegisterDingTalkBYORequest,
  ): Promise<DingTalkInstallation> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/dingtalk/install/byo?${search.toString()}`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return parseWithFallback(
      raw,
      DingTalkInstallationSchema,
      EMPTY_DINGTALK_INSTALLATION,
      { endpoint: "registerDingTalkBYO" },
    );
  }

  async deleteDingTalkInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/dingtalk/installations/${installationId}`,
      { method: "DELETE" },
    );
  }

  // ── DingTalk observed-group inventory ────────────────────────────────
  //
  // Read-only since MUL-6426 retired mutable group routing: an inbound group
  // message always targets the installation's own agent, so there is no
  // "reassign this group" call any more. What remains is the inventory of
  // groups each bot has been @mentioned in, plus "forget" (drop the
  // observation, keep every message).
  //
  // Two scopes, because the server authorizes them differently even though the
  // body shape is identical:
  //   * workspace — owners/admins get everything, members only the bots of
  //     Agents they can already open;
  //   * agent     — the Agent detail gate itself, so the phone never has to
  //     re-derive visibility client-side.

  /** Workspace-level inventory. `activity: "inactive"` pages observations older
   *  than the server's 90-day window and REQUIRES `installationId`. */
  async listDingTalkGroups(
    workspaceId: string,
    params: ListDingTalkGroupsParams = {},
  ): Promise<ListDingTalkGroupsResponse> {
    const search = dingTalkGroupSearch(params);
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/workspaces/${workspaceId}/dingtalk/groups${search}`,
      );
    } catch (error) {
      // An installed client can be newer than the server it points at. A
      // backend predating group discovery 404s this additive endpoint, and the
      // first admin-only version answered 403 to members; both mean "this
      // client cannot use the workspace inventory", which is the same answer as
      // "no groups". Every other failure stays visible — a 500 must not read as
      // an empty inventory.
      if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
        return EMPTY_LIST_DINGTALK_GROUPS_RESPONSE;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      ListDingTalkGroupsResponseSchema,
      EMPTY_LIST_DINGTALK_GROUPS_RESPONSE,
      { endpoint: "listDingTalkGroups" },
    );
  }

  /** Agent-scoped inventory. Only a 404 degrades to empty here: this endpoint
   *  is gated by the Agent's own view permission, so a 403 is a REAL
   *  authorization answer the caller must see rather than a version-skew
   *  artifact (matching core's `listAgentDingTalkGroups`). */
  async listAgentDingTalkGroups(
    agentId: string,
    params: ListDingTalkGroupsParams = {},
  ): Promise<ListDingTalkGroupsResponse> {
    const search = dingTalkGroupSearch(params);
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/agents/${agentId}/dingtalk/groups${search}`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_LIST_DINGTALK_GROUPS_RESPONSE;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      ListDingTalkGroupsResponseSchema,
      EMPTY_LIST_DINGTALK_GROUPS_RESPONSE,
      { endpoint: "listAgentDingTalkGroups" },
    );
  }

  /** Remove one observation from the inventory. Owner/admin only (the router
   *  enforces it); nothing in DingTalk is deleted and a later @mention makes the
   *  group reappear. 204 on success. */
  async forgetDingTalkGroup(
    workspaceId: string,
    installationId: string,
    conversationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/dingtalk/installations/${installationId}/groups/${encodeURIComponent(conversationId)}`,
      { method: "DELETE" },
    );
  }

  async registerWecomBYO(
    workspaceId: string,
    agentId: string,
    body: RegisterWecomBYORequest,
  ): Promise<WecomInstallation> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/wecom/install/byo?${search.toString()}`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return parseWithFallback(raw, WecomInstallationSchema, EMPTY_WECOM_INSTALLATION, {
      endpoint: "registerWecomBYO",
    });
  }

  async deleteWecomInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/wecom/installations/${installationId}`,
      { method: "DELETE" },
    );
  }

  // WeCom QR scan-code install (v0.17.4-myswy.1) — mirrors
  // `packages/core/api/client.ts:beginWecomInstall` / `getWecomInstallStatus`.
  async beginWecomInstall(
    workspaceId: string,
    agentId: string,
    idempotencyKey: string,
  ): Promise<BeginWecomInstallResponse> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/wecom/install/begin?${search.toString()}`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      },
    );
    return parseWithFallback(
      raw,
      BeginWecomInstallResponseSchema,
      MALFORMED_BEGIN_WECOM_INSTALL_RESPONSE,
      { endpoint: "POST /api/workspaces/:id/wecom/install/begin" },
    );
  }

  async getWecomInstallStatus(
    workspaceId: string,
    sessionId: string,
  ): Promise<WecomInstallStatusResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/wecom/install/${encodeURIComponent(sessionId)}`,
    );
    return parseWithFallback(
      raw,
      WecomInstallStatusResponseSchema,
      MALFORMED_WECOM_INSTALL_STATUS_RESPONSE,
      { endpoint: "GET /api/workspaces/:id/wecom/install/:sessionId" },
    );
  }

  // WeChat (Weixin iLink QR login) — mirrors `packages/core/api/client.ts`.
  async listWeixinInstallations(
    workspaceId: string,
  ): Promise<ListWeixinInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/weixin/installations`,
    );
    return parseWithFallback(
      raw,
      ListWeixinInstallationsResponseSchema,
      EMPTY_LIST_WEIXIN_INSTALLATIONS_RESPONSE,
      { endpoint: "GET /api/workspaces/:id/weixin/installations" },
    );
  }

  async beginWeixinLogin(
    workspaceId: string,
    agentId: string,
  ): Promise<WeixinLogin> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/weixin/logins?${search.toString()}`,
      { method: "POST" },
    );
    return parseWithFallback(raw, WeixinLoginSchema, INVALID_WEIXIN_LOGIN, {
      endpoint: "POST /api/workspaces/:id/weixin/logins",
    });
  }

  async pollWeixinLogin(
    workspaceId: string,
    loginId: string,
    verifyCode = "",
    signal?: AbortSignal,
  ): Promise<WeixinLogin> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/weixin/logins/${encodeURIComponent(loginId)}/poll`,
      {
        method: "POST",
        body: JSON.stringify({ verify_code: verifyCode }),
        signal,
      },
    );
    return parseWithFallback(raw, WeixinLoginSchema, INVALID_WEIXIN_LOGIN, {
      endpoint: "POST /api/workspaces/:id/weixin/logins/:loginId/poll",
    });
  }

  async cancelWeixinLogin(
    workspaceId: string,
    loginId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/weixin/logins/${encodeURIComponent(loginId)}`,
      { method: "DELETE" },
    );
  }

  async deleteWeixinInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/weixin/installations/${encodeURIComponent(installationId)}`,
      { method: "DELETE" },
    );
  }

  // Telegram BYO Bot — mirrors `packages/core/api/client.ts`.
  async listTelegramInstallations(
    workspaceId: string,
  ): Promise<ListTelegramInstallationsResponse> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/telegram/installations`,
    );
    return parseWithFallback(
      raw,
      ListTelegramInstallationsResponseSchema,
      EMPTY_LIST_TELEGRAM_INSTALLATIONS_RESPONSE,
      { endpoint: "GET /api/workspaces/:id/telegram/installations" },
    );
  }

  async registerTelegramBot(
    workspaceId: string,
    agentId: string,
    body: RegisterTelegramRequest,
  ): Promise<TelegramInstallation> {
    const search = new URLSearchParams({ agent_id: agentId });
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/telegram/install?${search.toString()}`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return parseWithFallback(
      raw,
      TelegramInstallationSchema,
      EMPTY_TELEGRAM_INSTALLATION,
      { endpoint: "POST /api/workspaces/:id/telegram/install" },
    );
  }

  async deleteTelegramInstallation(
    workspaceId: string,
    installationId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/telegram/installations/${encodeURIComponent(installationId)}`,
      { method: "DELETE" },
    );
  }

  // 5-channel IM human account binding token redemption (v0.17.4-myswy.2).
  // HTTP status codes carry user-facing semantics: 410 expired/invalid,
  // 409 already bound, 403 not a workspace member.
  async redeemLarkBindingToken(
    token: string,
  ): Promise<RedeemLarkBindingTokenResponse> {
    const raw = await this.fetch<unknown>("/api/lark/binding/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return parseWithFallback(
      raw,
      RedeemLarkBindingTokenResponseSchema,
      EMPTY_REDEEM_LARK_BINDING_TOKEN_RESPONSE,
      { endpoint: "POST /api/lark/binding/redeem" },
    );
  }

  async redeemSlackBindingToken(
    token: string,
  ): Promise<RedeemSlackBindingTokenResponse> {
    const raw = await this.fetch<unknown>("/api/slack/binding/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return parseWithFallback(
      raw,
      RedeemSlackBindingTokenResponseSchema,
      EMPTY_REDEEM_SLACK_BINDING_TOKEN_RESPONSE,
      { endpoint: "POST /api/slack/binding/redeem" },
    );
  }

  async redeemDingTalkBindingToken(
    token: string,
  ): Promise<RedeemDingTalkBindingTokenResponse> {
    const raw = await this.fetch<unknown>("/api/dingtalk/binding/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return parseWithFallback(
      raw,
      RedeemDingTalkBindingTokenResponseSchema,
      EMPTY_REDEEM_DINGTALK_BINDING_TOKEN_RESPONSE,
      { endpoint: "POST /api/dingtalk/binding/redeem" },
    );
  }

  async redeemWecomBindingToken(
    token: string,
  ): Promise<RedeemWecomBindingTokenResponse> {
    const raw = await this.fetch<unknown>("/api/wecom/binding/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return parseWithFallback(
      raw,
      RedeemWecomBindingTokenResponseSchema,
      EMPTY_REDEEM_WECOM_BINDING_TOKEN_RESPONSE,
      { endpoint: "POST /api/wecom/binding/redeem" },
    );
  }

  async redeemTelegramBindingToken(
    token: string,
  ): Promise<RedeemTelegramBindingTokenResponse> {
    const raw = await this.fetch<unknown>("/api/telegram/binding/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    return parseWithFallback(
      raw,
      RedeemTelegramBindingTokenResponseSchema,
      EMPTY_REDEEM_TELEGRAM_BINDING_TOKEN_RESPONSE,
      { endpoint: "POST /api/telegram/binding/redeem" },
    );
  }

  // Saved issue views (iteration-65) — server-backed filter snapshots with
  // display defaults, mirroring packages/core/api/client.ts:3331-3405 and
  // web's view-bar (packages/views/issues/components/view-bar.tsx). `query`
  // is the nine-dimension filter snapshot, `display` the viewMode / sort /
  // grouping initial state; both are opaque JSON to the server — the client
  // owns the interpretation contract. Listed per (scope_type, scope_id): the
  // workspace Issues page asks workspace scope, My Issues asks my scope.
  async listIssueViews(params: {
    scope_type: string;
    scope_id?: string | null;
  }): Promise<IssueView[]> {
    const qs = new URLSearchParams({ scope_type: params.scope_type });
    if (params.scope_id) qs.set("scope_id", params.scope_id);
    const raw = await this.fetch<unknown>(`/api/issue-views?${qs.toString()}`);
    return parseWithFallback(raw, IssueViewListSchema, [], {
      endpoint: "listIssueViews",
    });
  }

  async createIssueView(data: CreateIssueViewRequest): Promise<IssueView | null> {
    const raw = await this.fetch<unknown>("/api/issue-views", {
      method: "POST",
      body: JSON.stringify(data),
    });
    // null fallback: a create that succeeded but returned an unparsable body
    // must not crash the dialog — callers refetch the list (web's client
    // contract handles the same way).
    return parseWithFallback(raw, IssueViewSchema.nullable(), null, {
      endpoint: "createIssueView",
    });
  }

  async updateIssueView(
    id: string,
    data: {
      name?: string;
      visibility?: "private" | "workspace";
      scope_variant?: string | null;
      query?: Record<string, unknown>;
      display?: Record<string, unknown>;
      expected_revision: number;
    },
  ): Promise<IssueView | null> {
    const raw = await this.fetch<unknown>(`/api/issue-views/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, IssueViewSchema.nullable(), null, {
      endpoint: "updateIssueView",
    });
  }

  async getIssueView(id: string): Promise<IssueView | null> {
    const raw = await this.fetch<unknown>(`/api/issue-views/${id}`);
    return parseWithFallback(raw, IssueViewSchema.nullable(), null, {
      endpoint: "getIssueView",
    });
  }

  async deleteIssueView(id: string): Promise<void> {
    await this.fetch<void>(`/api/issue-views/${id}`, { method: "DELETE" });
  }

  async getIssueViewPreference(params: {
    scope_type: string;
    scope_id?: string | null;
  }): Promise<IssueViewPreference> {
    const qs = new URLSearchParams({ scope_type: params.scope_type });
    if (params.scope_id) qs.set("scope_id", params.scope_id);
    const raw = await this.fetch<unknown>(
      `/api/issue-view-preferences?${qs.toString()}`,
    );
    return parseWithFallback(raw, IssueViewPreferenceSchema, EMPTY_ISSUE_VIEW_PREFERENCE, {
      endpoint: "getIssueViewPreference",
    });
  }

  async putIssueViewPreference(data: {
    scope_type: string;
    scope_id?: string | null;
    prefs: { hidden: string[]; order: string[] };
  }): Promise<void> {
    await this.fetch<void>("/api/issue-view-preferences", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  // -------------------------------------------------------------------------
  // Workspace subscriptions (iteration-67 Billing) — the server resolves the
  // workspace from the X-Workspace-Slug header, so no caller names one.
  // Mirrors packages/core/api/client.ts:1577-1680 and `packages/core/billing/*`.
  //
  // Two distinct failure paths, both of which a caller must render as
  // "unavailable" and neither of which may look like Free:
  //
  //   - non-2xx throws ApiError from `fetch` (React Query sees `isError`);
  //   - a 2xx body that does not match the contract returns null here.
  // -------------------------------------------------------------------------

  async getWorkspaceSubscriptionEntitlements(): Promise<WorkspaceSubscriptionEntitlements | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/entitlements");
    return parseWithFallback(raw, WorkspaceSubscriptionEntitlementsSchema, null, {
      endpoint: "GET /api/cloud-subscriptions/entitlements",
    });
  }

  async getWorkspaceSubscriptionSummary(): Promise<WorkspaceSubscriptionSummary | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/summary");
    return parseWithFallback(raw, WorkspaceSubscriptionSummarySchema, null, {
      endpoint: "GET /api/cloud-subscriptions/summary",
    });
  }

  async getWorkspaceSubscriptionPrices(): Promise<WorkspaceSubscriptionPrices | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/prices");
    return parseWithFallback(raw, WorkspaceSubscriptionPricesSchema, null, {
      endpoint: "GET /api/cloud-subscriptions/prices",
    });
  }

  async createWorkspaceSubscriptionCheckout(
    data: CreateWorkspaceSubscriptionCheckoutRequest,
  ): Promise<CreateWorkspaceSubscriptionCheckoutResponse | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/checkout-sessions", {
      method: "POST",
      body: JSON.stringify({
        interval: data.interval,
        idempotency_key: data.idempotencyKey,
        ...(data.customerEmail ? { customer_email: data.customerEmail } : {}),
      }),
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": data.idempotencyKey,
      },
    });
    return parseWithFallback(
      raw,
      CreateWorkspaceSubscriptionCheckoutResponseSchema,
      null,
      { endpoint: "POST /api/cloud-subscriptions/checkout-sessions" },
    );
  }

  async reconcileWorkspaceSubscriptionSeats(): Promise<WorkspaceSubscriptionSeatReconcileResult | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/seats/reconcile", {
      method: "POST",
    });
    return parseWithFallback(
      raw,
      WorkspaceSubscriptionSeatReconcileResultSchema,
      null,
      { endpoint: "POST /api/cloud-subscriptions/seats/reconcile" },
    );
  }

  async createWorkspaceSubscriptionPortal(
    idempotencyKey: string,
  ): Promise<CreateWorkspaceSubscriptionPortalResponse | null> {
    const raw = await this.fetch<unknown>("/api/cloud-subscriptions/portal-sessions", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    });
    return parseWithFallback(
      raw,
      CreateWorkspaceSubscriptionPortalResponseSchema,
      null,
      { endpoint: "POST /api/cloud-subscriptions/portal-sessions" },
    );
  }

  // Workspace usage rollups — mirror packages/core/dashboard queries. Workspace
  // is resolved by the X-Workspace-Slug header (fetch adds it); the 30s
  // in-flight cap applies like every other route. Parsing degrades a drift
  // response to [] so a changed backend never crashes the page. `tz` is the
  // viewer's zone (iteration 169) — the server slices each day bucket on it,
  // so omitting it silently answers a different question than web's page.
  async getDashboardUsageDaily(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardUsageDaily[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/usage/daily",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardUsageDailyListSchema,
      [],
      { endpoint: "getDashboardUsageDaily" },
    );
  }

  async getDashboardUsageByAgent(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardUsageByAgent[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/usage/by-agent",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardUsageByAgentListSchema,
      [],
      { endpoint: "getDashboardUsageByAgent" },
    );
  }

  async getDashboardUsageBySquad(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardUsageBySquad[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/usage/by-squad",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardUsageBySquadListSchema,
      EMPTY_DASHBOARD_USAGE_BY_SQUAD,
      { endpoint: "getDashboardUsageBySquad" },
    );
  }

  // Dashboard failure rollups (iteration-44 Errors tab) — mirror
  // packages/core/api/client.ts getDashboardFailuresDaily/ByAgent/BySquad.
  async getDashboardFailuresDaily(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardFailureDaily[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/failures/daily",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardFailureDailyListSchema,
      EMPTY_DASHBOARD_FAILURE_DAILY,
      { endpoint: "getDashboardFailuresDaily" },
    );
  }

  async getDashboardFailuresByAgent(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardFailureByAgent[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/failures/by-agent",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardFailureByAgentListSchema,
      EMPTY_DASHBOARD_FAILURE_BY_AGENT,
      { endpoint: "getDashboardFailuresByAgent" },
    );
  }

  async getDashboardFailuresBySquad(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardFailureBySquad[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/failures/by-squad",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardFailureBySquadListSchema,
      EMPTY_DASHBOARD_FAILURE_BY_SQUAD,
      { endpoint: "getDashboardFailuresBySquad" },
    );
  }

  // Dashboard run-time rollups (iteration-45 Time/Tasks dimension) — mirror
  // packages/core/api/client.ts getDashboardAgentRunTime / SquadRunTime / RunTimeDaily.
  async getDashboardAgentRunTime(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardAgentRunTime[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/agent-runtime",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardAgentRunTimeListSchema,
      EMPTY_DASHBOARD_AGENT_RUN_TIME,
      { endpoint: "getDashboardAgentRunTime" },
    );
  }

  async getDashboardSquadRunTime(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardSquadRunTime[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/squad-runtime",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardSquadRunTimeListSchema,
      EMPTY_DASHBOARD_SQUAD_RUN_TIME,
      { endpoint: "getDashboardSquadRunTime" },
    );
  }

  async getDashboardRunTimeDaily(
    days: number,
    projectId: string | null,
    tz: string,
    opts?: { signal?: AbortSignal; squadId?: string | null },
  ): Promise<DashboardRunTimeDaily[]> {
    const raw = await this.fetch<unknown>(
      dashboardRollupUrl(
        "/api/dashboard/runtime/daily",
        days,
        projectId,
        tz,
        opts?.squadId,
      ),
      {
        signal: opts?.signal,
      },
    );
    return parseWithFallback(
      raw,
      DashboardRunTimeDailyListSchema,
      EMPTY_DASHBOARD_RUN_TIME_DAILY,
      { endpoint: "getDashboardRunTimeDaily" },
    );
  }

  // Workspace-wide active agent tasks + each agent's most recent terminal —
  // feeds the workload dimension of presence (currently unused in the mobile
  // dot; reserved for the P1 long-press peek sheet). Listed here now so the
  // realtime invalidation path can be wired in one PR. Backend route at
  // server/cmd/server/router.go:539 (GET /api/agent-task-snapshot).
  async listAgentTaskSnapshot(
    opts?: { signal?: AbortSignal },
  ): Promise<AgentTask[]> {
    const raw = await this.fetch<unknown>("/api/agent-task-snapshot", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, AgentTaskListSchema, EMPTY_AGENT_TASK_LIST, {
      endpoint: "listAgentTaskSnapshot",
    });
  }

  // Privacy-safe workspace projection of "which agents are working on issues
  // right now" (web parity: core/api/client.ts:2085-2090). One row per
  // user-authored agent holding ≥1 RUNNING issue task, each carrying the
  // distinct issue ids its running tasks reference.
  //
  // Three narrowings, and the server rejects combining them:
  //   - `type` + `mineRelation` — the workspace-wide read (the Issues list
  //     header chip), optionally restricted to the caller's own relation.
  //   - `parentIssueId` — one issue's DIRECT children, which is how the
  //     sub-issues header on issue detail reads the same source. Verified
  //     against the deployment: `?type=issue&parent=<uuid>` answers a list,
  //     and a non-uuid parent answers 400, so the parameter is genuinely
  //     parsed rather than ignored.
  // Scope, parent, and project are mutually exclusive server-side (passing
  // more than one ⇒ 400), so the caller passes at most one — same rule as
  // web's client (`packages/core/api/client.ts:4351`).
  async getWorkspaceWorkingAgents(
    type?: WorkspaceWorkingAgentType,
    mineRelation?: WorkspaceWorkingAgentMineRelation,
    parentIssueId?: string,
    projectId?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<WorkspaceWorkingAgent[]> {
    const search = new URLSearchParams();
    if (type) search.set("type", type);
    if (mineRelation) {
      search.set("scope", "mine");
      search.set("relation", mineRelation);
    } else if (parentIssueId) {
      search.set("parent", parentIssueId);
    } else if (projectId) {
      search.set("project", projectId);
    }
    const query = search.toString();
    const raw = await this.fetch<unknown>(
      `/api/working-agents${query ? `?${query}` : ""}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      WorkspaceWorkingAgentListSchema,
      EMPTY_WORKSPACE_WORKING_AGENT_LIST,
      { endpoint: "getWorkspaceWorkingAgents" },
    );
  }

  // Workspace-wide per-agent daily activity for the last 30 days, anchored on
  // completed_at. One fetch backs the 30d panel + sparkline of every agent's
  // activity section (web parity: getWorkspaceAgentActivity30d).
  async getWorkspaceAgentActivity30d(
    opts?: { signal?: AbortSignal },
  ): Promise<AgentActivityBucket[]> {
    const raw = await this.fetch<unknown>("/api/agent-activity-30d", {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      AgentActivityBucketListSchema,
      EMPTY_AGENT_ACTIVITY_BUCKET_LIST,
      { endpoint: "getWorkspaceAgentActivity30d" },
    );
  }

  // Workspace-wide 30-day run count per agent — the number the agents list
  // sorts on when ordered by RUNS, and the one web's RUNS column shows
  // (web parity: getWorkspaceAgentRunCounts, core/api/client.ts:2102).
  async getWorkspaceAgentRunCounts(opts?: {
    signal?: AbortSignal;
  }): Promise<AgentRunCount[]> {
    const raw = await this.fetch<unknown>("/api/agent-run-counts", {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      AgentRunCountListSchema,
      EMPTY_AGENT_RUN_COUNT_LIST,
      { endpoint: "getWorkspaceAgentRunCounts" },
    );
  }

  /** Full task history for one agent (GET /api/agents/:id/tasks) — the
   *  web Agent-activity "Recent work" list source. Mirrors web
   *  `api.listAgentTasks` (packages/core/api/client.ts). Backend route at
   *  server/cmd/server/router.go:1602. */
  async listAgentTasks(
    agentId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<AgentTask[]> {
    const raw = await this.fetch<unknown>(`/api/agents/${agentId}/tasks`, {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, AgentTaskListSchema, EMPTY_AGENT_TASK_LIST, {
      endpoint: "listAgentTasks",
    });
  }

  // POST /api/agents/{id}/cancel-tasks — mirrors web `api.cancelAgentTasks`
  // (packages/core/api/client.ts:1385). The server answers 403 when the caller
  // can't manage the agent and marks rows cancelled instantly, but child
  // processes may take ~5s to fully halt (agent.go:cancelAgentTasksResponse).
  async cancelAgentTasks(agentId: string): Promise<CancelAgentTasksResponse> {
    const raw = await this.fetch<unknown>(
      `/api/agents/${agentId}/cancel-tasks`,
      { method: "POST" },
    );
    return parseWithFallback(
      raw,
      CancelAgentTasksResponseSchema,
      EMPTY_CANCEL_AGENT_TASKS_RESPONSE,
      { endpoint: "cancelAgentTasks" },
    );
  }

  async listSquads(opts?: { signal?: AbortSignal }): Promise<Squad[]> {
    const raw = await this.fetch<unknown>("/api/squads", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, SquadListSchema, EMPTY_SQUAD_LIST, {
      endpoint: "listSquads",
    });
  }

  /**
   * Squad IDs behind the viewer's "my agents" relation (`GET /api/squads/involved`).
   * Fail-closed: throws on malformed body so callers never silently hide squad
   * rows under the filter (mirrors web `client.ts:7049`).
   */
  async listInvolvedSquadIds(opts?: { signal?: AbortSignal }): Promise<string[]> {
    const raw = await this.fetch<unknown>("/api/squads/involved", {
      signal: opts?.signal,
    });
    const parsed = parseWithFallback<{ squad_ids: string[] } | null>(
      raw,
      InvolvedSquadIdsSchema,
      null,
      { endpoint: "GET /api/squads/involved" },
    );
    if (!parsed) {
      throw new Error("GET /api/squads/involved returned a malformed body");
    }
    return parsed.squad_ids;
  }

  // --- Squad write / detail endpoints — mirror
  // packages/core/api/client.ts:3438-3496. Reads parse with drift-safe
  // schemas; writes follow the write-endpoint rule (raw fetch — a malformed
  // response surfaces naturally so the caller's error path owns feedback).
  async getSquad(id: string): Promise<Squad> {
    const raw = await this.fetch<unknown>(`/api/squads/${id}`);
    return parseWithFallback(raw, SquadSchema, EMPTY_SQUAD, {
      endpoint: "getSquad",
    });
  }

  async createSquad(data: CreateSquadRequest): Promise<Squad> {
    const raw = await this.fetch<unknown>("/api/squads", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, SquadSchema, EMPTY_SQUAD, {
      endpoint: "createSquad",
    });
  }

  async updateSquad(
    id: string,
    data: UpdateSquadRequest,
  ): Promise<Squad> {
    const raw = await this.fetch<unknown>(`/api/squads/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, SquadSchema, EMPTY_SQUAD, {
      endpoint: "updateSquad",
    });
  }

  async deleteSquad(id: string): Promise<void> {
    await this.fetch<void>(`/api/squads/${id}`, { method: "DELETE" });
  }

  async listSquadMembers(squadId: string): Promise<SquadMember[]> {
    const raw = await this.fetch<unknown>(`/api/squads/${squadId}/members`);
    return parseWithFallback(raw, SquadMemberListSchema, EMPTY_SQUAD_MEMBER_LIST, {
      endpoint: "listSquadMembers",
    });
  }

  async addSquadMember(
    squadId: string,
    data: AddSquadMemberRequest,
  ): Promise<SquadMember> {
    return this.fetch<SquadMember>(`/api/squads/${squadId}/members`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async removeSquadMember(
    squadId: string,
    data: RemoveSquadMemberRequest,
  ): Promise<void> {
    await this.fetch<void>(`/api/squads/${squadId}/members`, {
      method: "DELETE",
      body: JSON.stringify(data),
    });
  }

  async updateSquadMemberRole(
    squadId: string,
    data: UpdateSquadMemberRoleRequest,
  ): Promise<SquadMember> {
    return this.fetch<SquadMember>(`/api/squads/${squadId}/members/role`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  async getSquadMemberStatus(
    squadId: string,
  ): Promise<SquadMemberStatusListResponse> {
    const raw = await this.fetch<unknown>(`/api/squads/${squadId}/members/status`);
    return parseWithFallback(
      raw,
      SquadMemberStatusListResponseSchema,
      EMPTY_SQUAD_MEMBER_STATUS_LIST,
      { endpoint: "getSquadMemberStatus" },
    );
  }

  /** Rendered per-member squad run briefs (`GET /api/squads/:id/briefs`). */
  async getSquadBriefs(squadId: string): Promise<SquadBriefsResponse> {
    const raw = await this.fetch<unknown>(`/api/squads/${squadId}/briefs`);
    return parseWithFallback(raw, SquadBriefsResponseSchema, EMPTY_SQUAD_BRIEFS, {
      endpoint: "GET /api/squads/:id/briefs",
    });
  }

  async getSquadExportPreview(
    squadId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<SquadExportPreview> {
    const raw = await this.fetch<unknown>(
      `/api/squads/${squadId}/export-preview`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      SquadExportPreviewSchema,
      EMPTY_SQUAD_EXPORT_PREVIEW,
      { endpoint: "GET /api/squads/:id/export-preview" },
    );
  }

  /**
   * Exports a portable `.squad` ZIP archive (`POST /api/squads/:id/export`),
   * writes it to `Paths.cache`, and returns the local URI + server filename
   * for system sharing or cross-workspace import handoff.
   */
  async exportSquad(
    squadId: string,
    body?: ExportSquadRequest,
  ): Promise<{ uri: string; filename: string; sizeBytes: number }> {
    const path = `/api/squads/${squadId}/export`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body ?? {}),
    });

    if (!res.ok) {
      let errBody: unknown;
      try {
        errBody = await res.json();
      } catch {
        errBody = undefined;
      }
      const rec =
        errBody && typeof errBody === "object"
          ? (errBody as Record<string, unknown>)
          : null;
      const message =
        (rec && typeof rec.message === "string" ? rec.message : null) ??
        (rec && typeof rec.error === "string" ? rec.error : null) ??
        `Export failed: ${res.status}`;
      throw new ApiError(message, res.status, errBody);
    }

    const disposition = res.headers.get("content-disposition") ?? "";
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const rawName = match?.[1] ? decodeURIComponent(match[1].trim()) : "squad.squad";
    const safeName = sanitizeBasename(rawName) || "squad.squad";
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const file = new File(Paths.cache, safeName);
    file.write(bytes);
    return { uri: file.uri, filename: safeName, sizeBytes: bytes.byteLength };
  }

  // --- Issues ---
  async listIssues(
    params: ListIssuesParams = {},
    opts?: { signal?: AbortSignal },
  ): Promise<ListIssuesResponse> {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      if (Array.isArray(v)) {
        // Backend parses comma-separated lists (server/internal/handler/issue.go
        // uses strings.Split on a single query value). Match web's serialization
        // in packages/core/api/client.ts:781-782 — repeated keys would silently
        // collapse to the first value only.
        //
        // `ids` is the one list whose EMPTY form is meaningful: presence means
        // "restrict to these", so `ids=` must reach the wire as an empty window
        // (server reads `Has("ids")`, issue.go:1136). Every other list keeps
        // the `length > 0` guard — an empty `statuses=` would be a malformed
        // facet rather than a restriction. Same rule as web client.ts:770.
        if (v.length > 0 || k === "ids") {
          // Actor filters are `{type, id}` objects — serialize each as
          // `type:id` (server parseActorFilterList, issue.go:1435). Match web
          // client.ts:756-761 exactly: this is NOT `String(v)` which would
          // produce "[object Object]".
          if (k === "assignee_filters" || k === "creator_filters") {
            search.set(
              k,
              v
                .map(
                  (f) =>
                    `${(f as { type: string }).type}:${(f as { id: string }).id}`,
                )
                .join(","),
            );
          } else {
            search.set(k, v.map(String).join(","));
          }
        }
      } else if (k === "sort_by") {
        // Server reads `sort` / `direction` (issue.go:990/1026); the API
        // client type uses sort_by / sort_direction. Map like web
        // client.ts:783-784.
        search.set("sort", String(v));
      } else if (k === "sort_direction") {
        search.set("direction", String(v));
      } else if (typeof v === "object") {
        // Structured params (custom-property bag `properties`, metadata jsonb)
        // are serialized as their JSON literal — the server's
        // parsePropertiesFilterParam / parseMetadataFilterParam expect a
        // JSON-encoded query value (server/property.go:894).
        search.set(k, JSON.stringify(v));
      } else {
        search.set(k, String(v));
      }
    }
    const qs = search.toString();
    // An `ids` facet can carry hundreds of UUIDs (the agents-working filter
    // sends the live running-issue set) — enough to blow the ~8 KB request-line
    // cap of common reverse proxies. Route those windows through the POST twin,
    // which takes the SAME key/value pairs as a JSON body and rebuilds the
    // query string server-side (issues.go `QueryIssues` → `ListIssues`), so the
    // two transports cannot drift. Mirrors web's client.ts:791-800, which
    // routes on the same condition.
    if (params.ids) {
      const raw = await this.fetch<unknown>("/api/issues/query", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(search)),
        signal: opts?.signal,
      });
      return parseWithFallback(
        raw,
        ListIssuesResponseSchema,
        EMPTY_LIST_ISSUES_RESPONSE,
        { endpoint: "POST /api/issues/query" },
      );
    }
    const raw = await this.fetch<unknown>(
      `/api/issues${qs ? `?${qs}` : ""}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, ListIssuesResponseSchema, EMPTY_LIST_ISSUES_RESPONSE, {
      endpoint: "GET /api/issues",
    });
  }

  /**
   * Batch-resolve a set of issue ids to their full rows (MYS-2156). The
   * swimlane's parent grouping needs one row per distinct parent it names, and
   * resolving those one id at a time was an N-request fan-out whose size grows
   * with the number of distinct parents in the filtered window.
   *
   * Transport is the list endpoint's `ids` facet, NOT
   * `GET /api/issues/children?parent_ids=…`: that endpoint returns the CHILDREN
   * of the given parents, so labelling a lane from it would print a child's
   * identifier/title where the parent's belongs. `ids` returns the named issues
   * themselves (probed against mu.zztweb.top 2026-10-14: 4 parents → 4 rows,
   * exact id match, `identifier` + `title` present).
   *
   * `ids` goes out through `listIssues`, so it inherits that method's POST
   * `/api/issues/query` routing (the id list can exceed a request line) and its
   * per-response `parseWithFallback` — schema drift in one chunk degrades that
   * chunk to empty instead of failing the batch.
   *
   * The chunk size is {@link ISSUES_BY_IDS_CHUNK_SIZE}, whose value is set by
   * the server's `limit` clamp rather than by choice: `ListIssues` clamps
   * `limit` to 100 (server/internal/handler/issue.go:945), so ONE request can
   * return at most 100 rows no matter what is asked for. Chunking at that cap
   * is what keeps the request count at `ceil(N/100)` instead of silently
   * dropping every id past the first 100.
   */
  async listIssuesByIds(
    ids: readonly string[],
    opts?: { signal?: AbortSignal },
  ): Promise<Issue[]> {
    // Dedupe here as well as at the key: a caller that passes the same id twice
    // would otherwise spend a slot of the server's 100-row budget on a
    // duplicate and drop a real row off the end.
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];

    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += ISSUES_BY_IDS_CHUNK_SIZE) {
      chunks.push(unique.slice(i, i + ISSUES_BY_IDS_CHUNK_SIZE));
    }

    // Chunks are independent, so they run in parallel. A chunk that fails
    // outright is treated as "resolved nothing" rather than failing the batch:
    // that reproduces the per-id fan-out's blast radius, where one failed
    // request left the OTHER parents resolved and only its own children
    // orphaned.
    const responses = await Promise.all(
      chunks.map((chunk) =>
        this.listIssues(
          { ids: chunk, limit: ISSUES_BY_IDS_CHUNK_SIZE },
          { signal: opts?.signal },
        ).catch(() => EMPTY_LIST_ISSUES_RESPONSE),
      ),
    );

    const byId = new Map<string, Issue>();
    for (const response of responses) {
      for (const issue of response.issues) byId.set(issue.id, issue);
    }
    return [...byId.values()];
  }

  /**
   * Server-side grouping for the issue Table: one descriptor per group with
   * the count over the COMPLETE result set, not just the window the client
   * has paged in (see `lib/issue-table-group-counts.ts`). Same contract as
   * web's `client.listIssueTableGroups`.
   */
  async listIssueTableGroups(
    request: IssueTableGroupsRequest,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueTableGroupsResponse> {
    return this.fetchValidatedWith(
      "/api/issues/table/groups",
      IssueTableGroupsResponseSchema,
      EMPTY_ISSUE_TABLE_GROUPS_RESPONSE,
      { method: "POST", body: JSON.stringify(request) },
      { ...opts, endpoint: "POST /api/issues/table/groups" },
    );
  }

  /**
   * Disjunctive facet counts for the issue filter panel: one `key → count`
   * list per requested dimension, each counted with that dimension's OWN
   * filter dropped (`server/internal/handler/issue_table_facets.go`), so a
   * count answers "how many issues would I see if I turned this option on".
   * Drives the same "N issues" badges web renders — see
   * `lib/issue-facet-counts.ts`. Same contract as web's
   * `client.listIssueTableFacets`.
   */
  async listIssueTableFacets(
    request: IssueTableFacetsRequest,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueTableFacetsResponse> {
    return this.fetchValidatedWith(
      "/api/issues/table/facets",
      IssueTableFacetsResponseSchema,
      EMPTY_ISSUE_TABLE_FACETS_RESPONSE,
      { method: "POST", body: JSON.stringify(request) },
      { ...opts, endpoint: "POST /api/issues/table/facets" },
    );
  }

  /**
   * Server-cursor pages of the Table's flat result set. The Table's "Export
   * all" walks this instead of the client's loaded window: one page is up to
   * `page.limit` rows (the server rejects >100), and `next_cursor` advances.
   * Same contract as web's `client.listIssueTableRows`
   * (`packages/core/api/client.ts:860`), which is what web's `exportTableIssues`
   * already uses.
   *
   * The fallback is the schema's EMPTY response, whose `query_fingerprint` is
   * empty — that sentinel is exactly what `collectIssueTableExportRows`
   * (`lib/issue-table-export-server.ts`) refuses to treat as a real page, so a
   * drifted response fails the export closed rather than producing a short
   * file that looks complete.
   */
  async listIssueTableRows(
    request: IssueTableRowsRequest,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueTableRowsResponse> {
    return this.fetchValidatedWith(
      "/api/issues/table/rows",
      IssueTableRowsResponseSchema,
      EMPTY_ISSUE_TABLE_ROWS_RESPONSE,
      { method: "POST", body: JSON.stringify(request) },
      { ...opts, endpoint: "POST /api/issues/table/rows" },
    );
  }

  /** Workspace-wide issue search. Backend `GET /api/issues/search` with
   *  workspace resolved by the `X-Workspace-Slug` middleware (same as
   *  `listIssues`). Caller passes its own `AbortController.signal` so the
   *  search modal can cancel an in-flight request when the user types
   *  again — see app/(app)/[workspace]/search.tsx. */
  async searchIssues(
    params: { q: string; limit?: number; include_closed?: boolean; offset?: number },
    opts?: { signal?: AbortSignal },
  ): Promise<SearchIssuesResponse> {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      search.set(k, String(v));
    }
    const raw = await this.fetch<unknown>(
      `/api/issues/search?${search.toString()}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(raw, SearchIssuesResponseSchema, EMPTY_SEARCH_ISSUES_RESPONSE, {
      endpoint: "GET /api/issues/search",
    });
  }

  async getIssue(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Issue> {
    return this.fetchValidated(
      `/api/issues/${id}`,
      IssueSchema,
      EMPTY_ISSUE_FALLBACK,
      { ...opts, endpoint: "getIssue" },
    );
  }

  // Write endpoint — mirrors POST /api/issues
  // (server/cmd/server/router.go:320, server/internal/handler/issue.go
  // CreateIssue). Mobile sends only the fields the form fills in; backend
  // applies its own defaults for anything omitted.
  async createIssue(body: CreateIssueRequest): Promise<Issue> {
    return this.fetch<Issue>("/api/issues", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Agent-mode issue creation — mirrors
  // packages/core/api/client.ts:quickCreateIssue and POST
  // /api/issues/quick-create (server/internal/handler/issue.go
  // QuickCreateIssue). The user types natural language + picks an actor
  // (agent or squad); the server validates the actor's reachability,
  // enqueues a quick-create task and returns 202 `{task_id}` immediately.
  // The agent authors the issue in the background; success and failure
  // surface as inbox notifications. Exactly one of agent_id/squad_id is
  // required; the rest are optional and omitted when unset.
  async quickCreateIssue(body: {
    agent_id?: string;
    squad_id?: string;
    prompt: string;
    priority?: IssuePriority;
    due_date?: string;
    project_id?: string | null;
    parent_issue_id?: string | null;
    attachment_ids?: string[];
  }): Promise<{ task_id: string }> {
    return this.fetch("/api/issues/quick-create", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Timeline returns the full ASC entry list in one shot — server-side
  // pagination was dropped in #2322 (p99 ~30 entries per issue, cursors
  // were pure overhead and split reply threads at page boundaries).
  // Call WITHOUT pagination params: the legacy `limit/before/after/around`
  // path returns the old wrapped shape for back-compat, which mobile must
  // NOT trigger. See server/internal/handler/activity.go:60-69.
  async listTimeline(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<TimelineEntry[]> {
    const raw = await this.fetch<unknown>(`/api/issues/${issueId}/timeline`, {
      signal: opts?.signal,
    });
    const fast = parseTimelineEntriesFast(raw);
    if (fast !== null) return fast;
    return parseWithFallback(raw, TimelineEntriesSchema, EMPTY_TIMELINE_ENTRIES, {
      endpoint: "GET /api/issues/:id/timeline",
    });
  }

  // GET /api/issues/:id/attachments — list of file attachments hooked to
  // the issue (or its comments). Mobile uses this to resolve `mc://file/<id>`
  // markdown image URIs to their `download_url` HTTPS endpoint; without it,
  // iOS image loader doesn't understand the mc: scheme and renders broken.
  async listAttachments(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Attachment[]> {
    return this.fetchValidated(
      `/api/issues/${issueId}/attachments`,
      AttachmentListSchema,
      EMPTY_ATTACHMENT_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/attachments" },
    );
  }

  // Active tasks for an issue (status in queued/dispatched/running). Returns
  // the inner `tasks` array directly — handler wraps it in `{ tasks: [] }`
  // (server/internal/handler/daemon.go:1866) so the response object survives
  // future field additions without breaking the cache shape.
  async listActiveTasksForIssue(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<AgentTask[]> {
    const parsed = await this.fetchValidated(
      `/api/issues/${issueId}/active-task`,
      ActiveTasksResponseSchema,
      EMPTY_ACTIVE_TASKS_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/active-task" },
    );
    return parsed.tasks;
  }

  // ---- Issue subscriptions ------------------------------------------------
  // Subscribers pay attention to an issue's updates (status/milestone changes
  // and direct deliveries) and are the notice surface for issue activity.
  // Mirrors packages/core/api/client.ts semantics; subscribe/unsubscribe
  // answer the *resulting* state so callers can flip a toggle without a
  // follow-up fetch.

  async listIssueSubscribers(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueSubscriber[]> {
    return this.fetchValidated(
      `/api/issues/${issueId}/subscribers`,
      IssueSubscriberListSchema,
      EMPTY_ISSUE_SUBSCRIBER_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/subscribers" },
    );
  }

  async subscribeIssue(
    issueId: string,
    userId?: string,
    userType?: string,
  ): Promise<SubscribeStatusResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/subscribe`,
      SubscribeStatusSchema,
      { subscribed: false },
      { method: "POST", body: JSON.stringify(subscriberTarget(userId, userType)) },
      { endpoint: "POST /api/issues/:id/subscribe" },
    );
  }

  async unsubscribeIssue(
    issueId: string,
    userId?: string,
    userType?: string,
  ): Promise<SubscribeStatusResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/unsubscribe`,
      SubscribeStatusSchema,
      { subscribed: false },
      { method: "POST", body: JSON.stringify(subscriberTarget(userId, userType)) },
      { endpoint: "POST /api/issues/:id/unsubscribe" },
    );
  }

  async unsubscribeIssueSubtree(
    issueId: string,
  ): Promise<SubscribeStatusResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/unsubscribe/subtree`,
      SubscribeStatusSchema,
      { subscribed: false },
      { method: "POST" },
      { endpoint: "POST /api/issues/:id/unsubscribe/subtree" },
    );
  }

  /**
   * Reverses the caller's own issue unsubscribe, restoring the subscription
   * with its original reason (or inherited project subscription).
   */
  async undoUnsubscribeFromIssue(issueId: string): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/unsubscribe/undo`,
      { method: "POST" },
    );
  }

  // ---- Issue wakeups (MYS-2023 reads, MYS-2031 writes) --------------------
  // The endpoints and their envelope shapes mirror web's
  // (packages/core/api/client.ts:1313-1389) verbatim.
  //
  // The three READS degrade to an empty list on a broken payload rather than
  // throwing: a wakeup section is an addition to the issue page, and a server
  // that renames a field must not take the page down with it.
  //
  // The WRITES do the opposite on purpose — there is no fallback and no
  // `parseWithFallback` anywhere below. A read that degrades shows an empty
  // section, which is visibly wrong; a write that degrades would report a
  // rule as stopped/enabled/woken/deleted when the server never applied it,
  // and the user would find out from the next run. So every one of them
  // rethrows, including the 409 the caller uses to decide whether to refresh.

  async listIssueWakeups(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueWakeup[]> {
    return this.fetchValidated(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups`,
      IssueWakeupListSchema,
      EMPTY_ISSUE_WAKEUP_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/wakeups" },
    );
  }

  async listIssueSystemWakeups(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<SystemWakeup[]> {
    return this.fetchValidated(
      `/api/issues/${encodeURIComponent(issueId)}/system-wakeups`,
      SystemWakeupListSchema,
      EMPTY_SYSTEM_WAKEUP_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/system-wakeups" },
    );
  }

  async listIssueWakeupRuns(
    issueId: string,
    wakeupId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<WakeupRun[]> {
    return this.fetchValidated(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/runs`,
      WakeupRunListSchema,
      EMPTY_WAKEUP_RUN_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/wakeups/:wakeupId/runs" },
    );
  }

  /**
   * Bring a rule into existence (MYS-2040).
   *
   * The tenth wakeup method, and the only one that is not "read a rule" or
   * "write to a rule that is already there" — the nine before it could act on
   * rules but never create one, which is exactly the hole the phone had.
   *
   * No `fetchValidated*`, no fallback, same as every other wakeup write: a read
   * that degrades shows an empty section, which is visibly wrong, while a create
   * that degraded would report a rule the server never made.
   *
   * The endpoint answers 201 with the created rule
   * (`issue_wakeup.go:231-235`), and this returns void anyway — web's does too,
   * and the mutation's `onSettled` invalidates the caches the section renders
   * from. Reading the body would mean a second schema for the full rule just to
   * ignore it, and the refetch is what makes the new row show the server's own
   * id and `next_fire_at` either way.
   *
   * The body is built by `lib/wakeup-draft.ts`'s `buildWakeupInput`, which is
   * where the server's own input rules live on this side of the wire.
   */
  async createIssueWakeup(
    issueId: string,
    input: IssueWakeupInput,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups`,
      { method: "POST", body: JSON.stringify(input) },
    );
  }

  /** Turn a rule back on. `revision` is the optimistic-concurrency fence the
   *  server compares (`issue_wakeup.go:388`) — a stale one is a 409, never a
   *  silent overwrite. `rearm` is mandatory for a one-shot that already fired
   *  ("consumed one-shot requires explicit rearm"); `at` sets a new time and
   *  is accepted only by an `at` rule. */
  async enableIssueWakeup(
    issueId: string,
    wakeupId: string,
    input: { revision: number; at?: string; rearm?: boolean },
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/enable`,
      { method: "POST", body: JSON.stringify(input) },
    );
  }

  /** Stop a rule. No revision and no body: the disable endpoint takes neither,
   *  which is what keeps a row with an unreadable revision stoppable. */
  async disableIssueWakeup(
    issueId: string,
    wakeupId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/disable`,
      { method: "POST" },
    );
  }

  /** Undoes a cancel/disable the person just made; server checks revision. */
  async restoreIssueWakeup(
    issueId: string,
    wakeupId: string,
    input: { revision: number },
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/restore`,
      { method: "POST", body: JSON.stringify(input) },
    );
  }

  /** "Wake now" — one run of the rule, as if it fired. */
  async triggerIssueWakeup(
    issueId: string,
    wakeupId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/trigger`,
      { method: "POST" },
    );
  }

  /** Delete a rule. Runs that have not started are withdrawn server-side. */
  async deleteIssueWakeup(
    issueId: string,
    wakeupId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}`,
      { method: "DELETE" },
    );
  }

  /**
   * Rewrite a rule's prompt.
   *
   * `expected_instruction` is a second fence beside the revision, and the
   * server compares BOTH (`issue_wakeup.go:325`). Sending only the revision
   * would let an editor that loaded before someone else's edit overwrite it in
   * the window where revisions still match.
   */
  async editIssueWakeupInstruction(
    issueId: string,
    wakeupId: string,
    input: {
      instruction: string;
      expected_instruction: string;
      revision: number;
    },
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${encodeURIComponent(issueId)}/wakeups/${encodeURIComponent(wakeupId)}/instruction`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
  }

  /**
   * Turn the platform's child-done rule on/off for one issue, and set its
   * prompt. An omitted field keeps its value server-side, so the toggle path
   * sends `enabled` alone and does not blank the instruction.
   *
   * Returns the issue's whole rule list — the endpoint answers with it, and
   * parsing it means the caller can refresh from the response.
   */
  async updateIssueSystemWakeup(
    issueId: string,
    rule: SystemWakeup["rule"],
    input: { enabled?: boolean; instruction?: string },
  ): Promise<SystemWakeup[]> {
    return this.fetchValidatedWith(
      `/api/issues/${encodeURIComponent(issueId)}/system-wakeups/${encodeURIComponent(rule)}`,
      SystemWakeupListSchema,
      EMPTY_SYSTEM_WAKEUP_LIST,
      { method: "PUT", body: JSON.stringify(input) },
      { endpoint: "PUT /api/issues/:id/system-wakeups/:rule" },
    );
  }

  // ---- Workspace wakeups (MYS-2043) ---------------------------------------
  // The issue's rules live above; these three are the WORKSPACE's two other
  // wakeup surfaces, both of which had no mobile caller before this round:
  // the cross-issue rule table (web's 自动化 → 任务唤醒 tab) and the platform
  // rule's workspace default (web's 设置 → 唤醒 tab).
  //
  // All three are workspace-scoped and name no workspace in their path: the
  // server resolves the workspace from `X-Workspace-Slug`, which `fetch()`
  // already attaches (see its header block), and answers
  // `400 workspace_id or workspace_slug is required` without it
  // (`middleware/workspace.go:204`). Passing an id in the query string too
  // would be a second source of truth for the same fact.

  /**
   * One page of the workspace-wide rule table.
   *
   * Degrades to an empty page on a broken payload, like the other wakeup
   * READS: the table is a whole screen made of rows, and a server that renames
   * a field should show "nothing here" rather than take the screen down. The
   * fallback's `counts` are all zero for the same reason the real ones come
   * from the server — this client never derives a scope inventory it was not
   * given.
   */
  async listWorkspaceWakeups(
    filters: WorkspaceWakeupFilters,
    opts?: { signal?: AbortSignal },
  ): Promise<WorkspaceWakeupPage> {
    const query = new URLSearchParams(
      Object.entries(filters).map(([key, value]) => [key, String(value)]),
    );
    return this.fetchValidated(
      `/api/issue-wakeups?${query}`,
      WorkspaceWakeupPageSchema,
      EMPTY_WORKSPACE_WAKEUP_PAGE,
      { ...opts, endpoint: "GET /api/issue-wakeups" },
    );
  }

  /** The platform rule's workspace default, for Settings. Degrades to an empty
   *  list; the tab then shows its load-error line rather than a phantom rule. */
  async listWorkspaceSystemWakeups(opts?: {
    signal?: AbortSignal;
  }): Promise<WorkspaceSystemWakeup[]> {
    return this.fetchValidated(
      "/api/system-wakeups",
      WorkspaceSystemWakeupListSchema,
      EMPTY_WORKSPACE_SYSTEM_WAKEUP_LIST,
      { ...opts, endpoint: "GET /api/system-wakeups" },
    );
  }

  /**
   * Change the workspace default. An omitted field keeps its value, so the
   * switch sends `enabled` alone and the instruction survives.
   *
   * Throws on failure, like every wakeup WRITE: the endpoint is owner/admin
   * only (`issue_system_wakeup.go:305-308`, 403 otherwise) and a write that
   * degraded would report a default the server never stored while every issue
   * that follows it keeps the old one. Returns the workspace's rule list — the
   * endpoint answers with it.
   */
  async updateWorkspaceSystemWakeup(
    rule: WorkspaceSystemWakeup["rule"],
    input: { enabled?: boolean; instruction?: string },
  ): Promise<WorkspaceSystemWakeup[]> {
    return this.fetchValidatedWith(
      `/api/system-wakeups/${encodeURIComponent(rule)}`,
      WorkspaceSystemWakeupListSchema,
      EMPTY_WORKSPACE_SYSTEM_WAKEUP_LIST,
      { method: "PUT", body: JSON.stringify(input) },
      { endpoint: "PUT /api/system-wakeups/:rule" },
    );
  }

  // Re-run the agent execution for an issue. `taskId` targets the SPECIFIC
  // past run's agent — without it the server falls back to the issue's
  // current assignee, which can fire the wrong agent on runs whose assignee
  // has since been displaced (web execution-log-section.tsx:471).
  async rerunIssue(
    issueId: string,
    taskId?: string,
  ): Promise<AgentTask> {
    return this.fetch(
      `/api/issues/${issueId}/rerun`,
      {
        method: "POST",
        body: JSON.stringify(taskId ? { task_id: taskId } : {}),
      },
    );
  }

  /** Retry delivering a failed supplement comment to a running task. */
  async retryTaskSupplement(
    issueId: string,
    taskId: string,
    commentId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/issues/${issueId}/tasks/${taskId}/supplements/${commentId}/retry`,
      { method: "POST" },
    );
  }

  /** Reassign a queued issue task to another agent (`POST /api/tasks/:id/reassign`). */
  async reassignTask(
    taskId: string,
    agentId: string,
  ): Promise<ReassignTaskResponse> {
    const raw = await this.fetch<unknown>(`/api/tasks/${taskId}/reassign`, {
      method: "POST",
      body: JSON.stringify({ agent_id: agentId }),
    });
    const parsed = parseWithFallback<ReassignTaskResponse | null>(
      raw,
      ReassignTaskResponseSchema,
      null,
      { endpoint: "POST /api/tasks/:taskId/reassign" },
    );
    if (!parsed) throw new Error("Invalid task reassignment response");
    return parsed;
  }

  /** Retry a failed quick-create task using its captured source context. */
  async retrySourceContextQuickCreate(taskId: string): Promise<AgentTask> {
    const raw = await this.fetch<unknown>(
      `/api/tasks/${encodeURIComponent(taskId)}/retry-source-context`,
      { method: "POST" },
    );
    const task = parseWithFallback<AgentTask | null>(
      raw,
      AgentTaskSchema,
      null,
      { endpoint: "POST /api/tasks/:id/retry-source-context" },
    );
    if (!task) throw new Error("Invalid source-context retry response");
    return task;
  }

  // All tasks (any status) for an issue — drives the "Runs" history section.
  // Path is `/task-runs` (server/cmd/server/router.go:353), NOT `/tasks` —
  // the latter doesn't exist on this scope.
  async listTasksByIssue(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<AgentTask[]> {
    return this.fetchValidated(
      `/api/issues/${issueId}/task-runs`,
      AgentTaskListSchema,
      EMPTY_AGENT_TASK_LIST,
      { ...opts, endpoint: "GET /api/issues/:id/task-runs" },
    );
  }

  // GET /api/issues/:id/children — direct sub-issues of a parent. Returns the
  // inner `issues` array (handler wraps it in `{ issues: Issue[] }`, core
  // client.ts:995). The sub-issue section reads this to render the parent's
  // children list with title + status + stage grouping.
  async listChildIssues(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Issue[]> {
    const parsed = await this.fetchValidated(
      `/api/issues/${issueId}/children`,
      ChildIssuesResponseSchema,
      EMPTY_CHILD_ISSUES_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/children" },
    );
    return parsed.issues;
  }

  // GET /api/issues/:id/tree — full visible parent-child tree containing the
  // requested issue (up to 20 levels / 1000 nodes). Older servers without this
  // route respond 404, which `this.fetch` surfaces as ApiError(404) so the
  // modal can show an explicit upgrade/unsupported fallback instead of a
  // generic failure.
  async getIssueTree(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueTreeResponse> {
    return this.fetchValidated(
      `/api/issues/${encodeURIComponent(issueId)}/tree`,
      IssueTreeResponseSchema,
      EMPTY_ISSUE_TREE_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/tree" },
    );
  }

  // GET /api/issues/:id/duplicates — both sides of an issue's duplicate
  // relation (MUL-7349): the original it duplicates, and the issues marked as
  // duplicates of it. Mirrors web's `listIssueDuplicates`
  // (packages/core/api/client.ts:1560), including the fallback to "no
  // relation": the endpoint is a read that only decorates the issue page, and
  // a drifted envelope must hide two sections rather than blank the page.
  async listIssueDuplicates(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueDuplicates> {
    return this.fetchValidated(
      `/api/issues/${issueId}/duplicates`,
      IssueDuplicatesResponseSchema,
      EMPTY_ISSUE_DUPLICATES_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/duplicates" },
    );
  }

  /** Workspace-wide linked PR summaries grouped client-side by `issue_id`
   *  (`GET /api/issues/pull-requests`). Mirrors web `client.ts:7483`. */
  async listIssuePullRequestSummaries(opts?: {
    signal?: AbortSignal;
  }): Promise<IssuePullRequestSummariesResponse> {
    return this.fetchValidated(
      "/api/issues/pull-requests",
      IssuePullRequestSummariesResponseSchema,
      EMPTY_ISSUE_PULL_REQUEST_SUMMARIES_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/pull-requests" },
    );
  }

  // GET /api/issues/:id/pull-requests — GitHub PRs linked to the issue plus
  // server-computed auto_complete & auto_link decisions. Mirrors web's
  // `api.listIssuePullRequests` (packages/core/api/client.ts:7477).
  async listIssuePullRequests(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssuePullRequestsResponse> {
    return this.fetchValidated(
      `/api/issues/${issueId}/pull-requests`,
      IssuePullRequestsResponseSchema,
      EMPTY_ISSUE_PULL_REQUESTS_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/pull-requests" },
    );
  }

  /** Link a PR the workspace already mirrors, by pasted URL or by id (undo). */
  async linkIssuePullRequest(
    issueId: string,
    body: { url: string } | { pull_request_id: string },
  ): Promise<IssuePullRequestsResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/pull-requests`,
      IssuePullRequestsResponseSchema,
      EMPTY_ISSUE_PULL_REQUESTS_RESPONSE,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
      { endpoint: "POST /api/issues/:id/pull-requests" },
    );
  }

  /** Remove a PR from an issue; later webhooks will not link it again. */
  async unlinkIssuePullRequest(
    issueId: string,
    pullRequestId: string,
  ): Promise<IssuePullRequestsResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/pull-requests/${pullRequestId}`,
      IssuePullRequestsResponseSchema,
      EMPTY_ISSUE_PULL_REQUESTS_RESPONSE,
      { method: "DELETE" },
      { endpoint: "DELETE /api/issues/:id/pull-requests/:prId" },
    );
  }

  /** Turn PR auto-complete off (or back on) for one issue. */
  async setIssuePRAutoComplete(
    issueId: string,
    disabled: boolean,
  ): Promise<IssuePullRequestsResponse> {
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/pr-auto-complete`,
      IssuePullRequestsResponseSchema,
      EMPTY_ISSUE_PULL_REQUESTS_RESPONSE,
      {
        method: "PUT",
        body: JSON.stringify({ disabled }),
      },
      { endpoint: "PUT /api/issues/:id/pr-auto-complete" },
    );
  }

  // --- Issue unread marks (`GET /api/issues/unread`, POST read/unread) ---

  /** Every unread mark across all pages; stops on null or repeated cursor. */
  async listIssueUnread(opts?: {
    signal?: AbortSignal;
  }): Promise<IssueUnread[]> {
    const items: IssueUnread[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const query: string = cursor
        ? `?cursor=${encodeURIComponent(cursor)}`
        : "";
      const raw: unknown = await this.fetch<unknown>(
        `/api/issues/unread${query}`,
        { signal: opts?.signal },
      );
      const page: { items: IssueUnread[]; next_cursor: string | null } =
        parseWithFallback(raw, IssueUnreadPageSchema, EMPTY_ISSUE_UNREAD_PAGE, {
          endpoint: "GET /api/issues/unread",
        });
      items.push(...page.items);
      const next: string | null = page.next_cursor;
      if (!next || next === cursor || seenCursors.has(next)) {
        cursor = null;
      } else {
        seenCursors.add(next);
        cursor = next;
      }
    } while (cursor);
    return items;
  }

  async markIssueRead(issueId: string): Promise<void> {
    await this.fetch(`/api/issues/${issueId}/read`, { method: "POST" });
  }

  async markIssueUnread(issueId: string): Promise<void> {
    await this.fetch(`/api/issues/${issueId}/unread`, { method: "POST" });
  }

  // ── Issue environments (MYS-2980) ────────────────────────────────────────
  // The servers and desktop apps this issue's runs left running, plus the four
  // commands the section can send a machine. Mirrors web's
  // `packages/core/api/client.ts:5718-5765` one endpoint at a time.
  //
  // Both read paths parse through the SHARED core schema + empty fallback: a
  // failed parse leaves the section empty (which hides it) rather than
  // rendering half a row, and keeps mobile's decode identical to web's.

  /** Environments the issue's runs started — live rows plus recently ended. */
  async listIssueEnvironments(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueEnvironmentsResponse> {
    return this.fetchValidated(
      `/api/issues/${issueId}/environments`,
      IssueEnvironmentsResponseSchema,
      EMPTY_ISSUE_ENVIRONMENTS_RESPONSE,
      { ...opts, endpoint: "GET /api/issues/:id/environments" },
    );
  }

  /** Ask the row's machine to stop it. Resolves once the command is queued —
   *  the machine acts later, and the polled list shows it pending until then. */
  async stopIssueEnvironment(
    issueId: string,
    environmentId: string,
  ): Promise<IssueEnvironmentCommand> {
    return this.issueEnvironmentCommand(
      `/api/issues/${issueId}/environments/${environmentId}/stop`,
      "stop",
    );
  }

  /** Ask the machine to start it again from the same code. */
  async restartIssueEnvironment(
    issueId: string,
    environmentId: string,
  ): Promise<IssueEnvironmentCommand> {
    return this.issueEnvironmentCommand(
      `/api/issues/${issueId}/environments/${environmentId}/restart`,
      "restart",
    );
  }

  /** Ask the machine for the end of its log; poll the command until it has
   *  an `output`. */
  async readIssueEnvironmentLogs(
    issueId: string,
    environmentId: string,
  ): Promise<IssueEnvironmentCommand> {
    return this.issueEnvironmentCommand(
      `/api/issues/${issueId}/environments/${environmentId}/logs`,
      "logs",
    );
  }

  /** Start an environment the latest run on a machine declared. */
  async startIssueEnvironment(
    issueId: string,
    body: StartIssueEnvironmentRequest,
  ): Promise<IssueEnvironmentCommand> {
    return this.issueEnvironmentCommand(
      `/api/issues/${issueId}/environments/start`,
      "start",
      body,
    );
  }

  /** One command's current state — the poll target for a log read. */
  async getIssueEnvironmentCommand(
    issueId: string,
    commandId: string,
  ): Promise<IssueEnvironmentCommand> {
    return this.issueEnvironmentCommand(
      `/api/issues/${issueId}/environment-commands/${commandId}`,
      "logs",
    );
  }

  private async issueEnvironmentCommand(
    path: string,
    action: IssueEnvironmentCommand["action"],
    body?: unknown,
  ): Promise<IssueEnvironmentCommand> {
    // The fallback carries the action that was asked for, so a malformed
    // answer reads as "that action failed" rather than as some other command's
    // result — the caller shows `error` and stops polling.
    const fallback: IssueEnvironmentCommand = {
      ...EMPTY_ISSUE_ENVIRONMENT_COMMAND,
      action,
      created_at: new Date().toISOString(),
    };
    const raw = await this.fetch<unknown>(path, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return parseWithFallback(
      raw,
      IssueEnvironmentCommandSchema,
      fallback,
      { endpoint: `${body === undefined ? "GET" : "POST"} ${path.replace(/[0-9a-f-]{36}/g, ":id")}` },
    );
  }

  /** Workspace-wide parent→(done/total) child progress map — drives the
   *  nested-progress ring on sub-issue rows (MYS-493). Mirrors web's
   *  `api.getChildIssueProgress` (packages/core/api/client.ts:1013): GET
   *  /api/issues/child-progress, workspace resolved by the
   *  `X-Workspace-Slug` header. Returns a flat entry list; the query
   *  layer keys it by parent_issue_id. */
  async getChildIssueProgress(): Promise<{
    progress: { parent_issue_id: string; total: number; done: number }[];
  }> {
    return this.fetch<{
      progress: { parent_issue_id: string; total: number; done: number }[];
    }>("/api/issues/child-progress");
  }

  async createComment(
    issueId: string,
    content: string,
    opts?: {
      parentId?: string;
      type?: string;
      attachmentIds?: string[];
      suppressAgentIds?: string[];
      steerTaskIds?: string[];
    },
  ): Promise<Comment> {
    // Body shape mirrors backend `CreateCommentRequest`
    // (server/internal/handler/comment.go:165). `parent_id` is sent only
    // when present so top-level comments don't carry an explicit null.
    // `type` defaults to "comment" matching web client.ts:686.
    //
    // `steer_task_ids` (iteration 298) is the web-parity half of run steering:
    // the listed RUNNING turns take this comment at their next step instead of
    // the recipient starting a follow-up run. Omitted when empty so a
    // deployment that predates the field never sees an unknown key — and so
    // the ordinary "just post a comment" path stays byte-identical to what
    // this client sent before.
    return this.fetchValidatedWith(
      `/api/issues/${issueId}/comments`,
      CommentSchema,
      EMPTY_COMMENT,
      {
        method: "POST",
        body: JSON.stringify({
          content,
          type: opts?.type ?? "comment",
          ...(opts?.parentId ? { parent_id: opts.parentId } : {}),
          ...(opts?.attachmentIds ? { attachment_ids: opts.attachmentIds } : {}),
          ...(opts?.suppressAgentIds
            ? { suppress_agent_ids: opts.suppressAgentIds }
            : {}),
          ...(opts?.steerTaskIds?.length
            ? { steer_task_ids: opts.steerTaskIds }
            : {}),
        }),
      },
      { endpoint: "createComment" },
    );
  }

  // POST /api/issues/:id/comments/trigger-preview — dry-run the comment's
  // mentions against the live enqueue rules so the composer can show "who
  // will start" chips before sending (MUL-4525 §2). Mirrors web
  // packages/core/api/client.ts:previewCommentTriggers. `editing_comment_id`
  // excludes the editing comment from self-trigger re-evaluation.
  async previewCommentTriggers(
    issueId: string,
    content: string,
    opts?: { parentId?: string; editingCommentId?: string },
  ): Promise<CommentTriggerPreview> {
    const raw = await this.fetch<unknown>(`/api/issues/${issueId}/comments/trigger-preview`, {
      method: "POST",
      body: JSON.stringify({
        content,
        ...(opts?.parentId ? { parent_id: opts.parentId } : {}),
        ...(opts?.editingCommentId
          ? { editing_comment_id: opts.editingCommentId }
          : {}),
      }),
    });
    return parseWithFallback(raw, CommentTriggerPreviewSchema, EMPTY_COMMENT_TRIGGER_PREVIEW, {
      endpoint: "previewCommentTriggers",
    });
  }

  // POST /api/issues/preview-trigger — dry-run the unified run-enqueue
  // predicate for a prospective issue write (create / single assign). Returns
  // the runs that WOULD start; no side effect. Mobile's create form consults
  // this for its "will start working" caption instead of re-implementing the
  // rule (web parity: packages/core/api/client.ts:1083 `previewIssueTrigger`,
  // MUL-3375). The assign path deliberately does NOT call it — after MUL-5010
  // the run-confirm dialog does no pre-flight prediction.
  async previewIssueTrigger(
    params: IssueTriggerPreviewParams,
  ): Promise<IssueTriggerPreview> {
    const raw = await this.fetch<unknown>("/api/issues/preview-trigger", {
      method: "POST",
      body: JSON.stringify({
        ...(params.issueIds?.length ? { issue_ids: params.issueIds } : {}),
        ...(params.isCreate ? { is_create: true } : {}),
        ...(params.assigneeType ? { assignee_type: params.assigneeType } : {}),
        ...(params.assigneeId ? { assignee_id: params.assigneeId } : {}),
        ...(params.status ? { status: params.status } : {}),
      }),
    });
    return parseWithFallback(
      raw,
      IssueTriggerPreviewSchema,
      EMPTY_ISSUE_TRIGGER_PREVIEW,
      { endpoint: "previewIssueTrigger" },
    );
  }

  // GET /api/comments/:id/sub-issue-preview — what turning this comment into a
  // sub-issue would carry (MYS-2137). Mirrors web's
  // packages/core/api/client.ts:getCommentSubIssuePreview.
  //
  // Reads through `parseWithFallback` like every other mobile read, but the
  // fallback is deliberately NOT a "usable empty preview": its `capture_token`
  // is `""`, and the confirm surface refuses to write without one. A drifted
  // read therefore fails closed — the member is told the preview could not be
  // loaded, rather than creating a child whose context was never shown.
  //
  // No `enabled`-style guard here: the caller owns whether to ask (the confirm
  // route mounts only when a comment was picked).
  async getCommentSubIssuePreview(
    commentId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<CommentSubIssuePreview> {
    const raw = await this.fetch<unknown>(
      `/api/comments/${commentId}/sub-issue-preview`,
      opts?.signal ? { signal: opts.signal } : undefined,
    );
    return parseWithFallback(
      raw,
      CommentSubIssuePreviewSchema,
      EMPTY_COMMENT_SUB_ISSUE_PREVIEW,
      { endpoint: "getCommentSubIssuePreview" },
    );
  }

  // POST /api/comments/:id/sub-issues — open a task from a comment (MYS-2137).
  //
  // Two modes, and they return DIFFERENT shapes, so the response is typed as a
  // union the caller must narrow rather than one shape with optional halves:
  //
  //   - `manual`: the server creates the issue synchronously and returns it, so
  //     the caller can navigate straight to it.
  //   - `agent`: the server enqueues a quick-create task and returns
  //     `{task_id}` — the issue does not exist yet, so there is nothing to
  //     navigate to and the caller reports "queued" instead.
  //
  // `capture_token` from the preview is REQUIRED on both: it is what the server
  // compares against the live source, and it answers 409
  // `source_context_changed` when they disagree. That refusal is classified
  // separately from a generic failure by `lib/source-context.ts` — it is the
  // one outcome the member can act on (refresh and retry).
  //
  // NOT parsed through `parseWithFallback`: a create that the server accepted
  // must not be reported to the member as an empty issue. `manual` reuses the
  // core `IssueSchema` so a drifted payload throws (the same choice
  // `createIssue` makes), and `agent` accepts any object carrying a `task_id`.
  async createCommentSubIssue(
    commentId: string,
    body:
      | { mode: "manual"; capture_token: string; issue: CommentSubIssueManualIssue }
      | { mode: "agent"; capture_token: string; quick_create: CommentSubIssueQuickCreate },
  ): Promise<{ mode: "manual"; issue: Issue } | { mode: "agent"; task_id: string }> {
    const raw = await this.fetch<unknown>(`/api/comments/${commentId}/sub-issues`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (body.mode === "agent") {
      const taskId = (raw as { task_id?: unknown } | null)?.task_id;
      if (typeof taskId !== "string" || taskId.length === 0) {
        throw new ApiError(
          "POST /api/comments/:id/sub-issues (agent) returned no task_id",
          200,
          raw,
        );
      }
      return { mode: "agent", task_id: taskId };
    }
    const parsed = IssueSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        "POST /api/comments/:id/sub-issues returned a malformed issue",
        200,
        raw,
      );
    }
    return { mode: "manual", issue: parsed.data as Issue };
  }

  // PUT /api/comments/:id — content edit (+ optional attachment swap).
  //
  // `contentBase` / `expectedRevision` are the two optimistic-concurrency gate
  // fields (MYS-2132). The server treats EITHER of them as "this is a strict
  // edit" and then refuses the write with 409 `revision_conflict` if the comment
  // moved on — without them the same edit is accepted and silently overwrites
  // whatever landed in between (server/internal/handler/comment.go:
  // `strictContentEdit := req.ContentBase != nil || req.ExpectedRevision != nil`).
  //
  // Both are optional and neither is sent when undefined, matching
  // packages/core/api/client.ts:1708. That is not merely parity: `attachment_ids`
  // is dropped from the body when undefined on purpose (an omitted key means
  // "keep the existing set", whereas `[]` means "remove them all"), so the same
  // "undefined means omit" rule has to hold for these or a caller that passes no
  // gate would start sending `null` and trip the positive-integer check.
  async updateComment(
    commentId: string,
    content: string,
    attachmentIds?: string[],
    suppressAgentIds?: string[],
    contentBase?: string,
    expectedRevision?: number,
  ): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}`,
      CommentSchema,
      EMPTY_COMMENT,
      {
        method: "PUT",
        body: JSON.stringify({
          content,
          ...(attachmentIds ? { attachment_ids: attachmentIds } : {}),
          ...(suppressAgentIds ? { suppress_agent_ids: suppressAgentIds } : {}),
          ...(contentBase !== undefined ? { content_base: contentBase } : {}),
          ...(expectedRevision !== undefined
            ? { expected_revision: expectedRevision }
            : {}),
        }),
      },
      { endpoint: "updateComment" },
    );
  }

  // DELETE /api/comments/:id — 204 No Content on success; this.fetch
  // already short-circuits 204 → undefined.
  //
  // `keepReplies` selects the `/keep-replies` route, which servers from
  // #8296 onward also mount (`server/cmd/server/router.go`, same handler).
  // It is the only route that PROMISES the replies survive: on an older
  // server the path is unrouted and the request fails, instead of deleting
  // the replies the caller told the user would stay. Callers pass the value
  // they derived from `comment_delete_keep_replies_supported`.
  async deleteComment(
    commentId: string,
    opts: { keepReplies?: boolean } = {},
  ): Promise<void> {
    const path = opts.keepReplies
      ? `/api/comments/${commentId}/keep-replies`
      : `/api/comments/${commentId}`;
    await this.fetch<void>(path, { method: "DELETE" });
  }

  /**
   * Answer an agent question card (MUL-7067). The server records the first
   * valid answer and posts it as the member's reply under the question; a
   * question that already closed rejects with 409 carrying the latest
   * `question` snapshot.
   */
  async answerCommentQuestion(
    commentId: string,
    answers: AgentQuestionAnswerItem[],
    note?: string,
    annotations?: AgentQuestionAnnotation[],
  ): Promise<{ question: Comment; answer: Comment; agent_started: boolean }> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/question-answer`,
      AnswerCommentQuestionResponseSchema,
      EMPTY_ANSWER_COMMENT_QUESTION_RESPONSE,
      {
        method: "POST",
        body: JSON.stringify({
          answers,
          ...(annotations?.length ? { annotations } : {}),
          ...(note ? { note } : {}),
        }),
      },
      { endpoint: "POST /api/comments/:id/question-answer" },
    );
  }

  /**
   * Dismiss an agent question card without answering it (MUL-11760). Returns
   * the closed question comment; posts no reply and starts no agent.
   */
  async dismissCommentQuestion(commentId: string): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/question-dismiss`,
      CommentSchema,
      EMPTY_COMMENT,
      { method: "POST" },
      { endpoint: "POST /api/comments/:id/question-dismiss" },
    );
  }

  // POST /api/comments/:id/resolve — marks the thread root resolved; only
  // meaningful for root comments. Backend mirrors web semantics.
  async resolveComment(commentId: string): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/resolve`,
      CommentSchema,
      EMPTY_COMMENT,
      { method: "POST" },
      { endpoint: "resolveComment" },
    );
  }

  // DELETE /api/comments/:id/resolve — un-resolves the thread.
  async unresolveComment(commentId: string): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/resolve`,
      CommentSchema,
      EMPTY_COMMENT,
      { method: "DELETE" },
      { endpoint: "unresolveComment" },
    );
  }

  // POST /api/comments/:id/pin — pins the comment to the top of the timeline.
  async pinComment(commentId: string): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/pin`,
      CommentSchema,
      EMPTY_COMMENT,
      { method: "POST" },
      { endpoint: "pinComment" },
    );
  }

  // DELETE /api/comments/:id/pin — unpins the comment.
  async unpinComment(commentId: string): Promise<Comment> {
    return this.fetchValidatedWith(
      `/api/comments/${commentId}/pin`,
      CommentSchema,
      EMPTY_COMMENT,
      { method: "DELETE" },
      { endpoint: "unpinComment" },
    );
  }

  // --- Reactions ---
  // Comment reactions: POST/DELETE /api/comments/{id}/reactions
  // Issue reactions:   POST/DELETE /api/issues/{id}/reactions
  // Mirror surface from packages/core/api/client.ts:541-573.
  async addReaction(commentId: string, emoji: string): Promise<Reaction> {
    return this.fetch<Reaction>(`/api/comments/${commentId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  }

  async removeReaction(commentId: string, emoji: string): Promise<void> {
    await this.fetch<void>(`/api/comments/${commentId}/reactions`, {
      method: "DELETE",
      body: JSON.stringify({ emoji }),
    });
  }

  async addIssueReaction(
    issueId: string,
    emoji: string,
  ): Promise<IssueReaction> {
    return this.fetch<IssueReaction>(`/api/issues/${issueId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  }

  async removeIssueReaction(issueId: string, emoji: string): Promise<void> {
    await this.fetch<void>(`/api/issues/${issueId}/reactions`, {
      method: "DELETE",
      body: JSON.stringify({ emoji }),
    });
  }

  // --- Issue update ---
  // Write endpoint — the mutation surface handles errors via rollback, so
  // we let bad responses surface naturally (no parseWithFallback).
  // Method is PUT to match backend router (server/cmd/server/router.go:327)
  // and web client (packages/core/api/client.ts:465).
  async updateIssue(id: string, body: UpdateIssueRequest): Promise<Issue> {
    return this.fetch<Issue>(`/api/issues/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  // --- Issue move (drag/drop) ---
  // The canonical position is derived server-side from the workspace-scoped
  // neighbours in `before_id` / `after_id`; the `position` the client puts in
  // its optimistic patch is provisional only. Web routes drags here through
  // `useUpdateIssue`'s `move_intent` (packages/core/issues/mutations.ts:78-82);
  // mobile's board does the same, so the two clients cannot disagree about
  // what a drop means. POST to match packages/core/api/client.ts:987.
  async moveIssue(id: string, body: MoveIssueRequest): Promise<Issue> {
    return this.fetch<Issue>(`/api/issues/${id}/move`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Backend returns 204 No Content on success
  // (server/internal/handler/issue.go DeleteIssue). this.fetch already
  // short-circuits 204 → undefined (api.ts:270), so no body parsing needed.
  async deleteIssue(id: string): Promise<void> {
    await this.fetch<void>(`/api/issues/${id}`, { method: "DELETE" });
  }

  // Batch writes — mirror packages/core/api/client.ts (POST
  // /api/issues/batch-update|batch-delete). Responses are counts
  // (`{ updated: N }` / `{ deleted: N }`), and that count is the only signal
  // distinguishing a full write from a partial one (both handlers skip
  // per-issue failures and report what they committed). A response the client
  // cannot read yields `null`, not `0` — see the schema note.
  async batchUpdateIssues(
    issueIds: string[],
    updates: UpdateIssueRequest,
  ): Promise<BatchUpdateResult> {
    return this.fetchValidatedWith(
      "/api/issues/batch-update",
      BatchUpdateResultSchema,
      UNREAD_BATCH_UPDATE_RESULT,
      {
        method: "POST",
        body: JSON.stringify({ issue_ids: issueIds, updates }),
      },
      { endpoint: "POST /api/issues/batch-update" },
    );
  }

  async batchDeleteIssues(
    issueIds: string[],
  ): Promise<BatchDeleteResult> {
    return this.fetchValidatedWith(
      "/api/issues/batch-delete",
      BatchDeleteResultSchema,
      UNREAD_BATCH_DELETE_RESULT,
      {
        method: "POST",
        body: JSON.stringify({ issue_ids: issueIds }),
      },
      { endpoint: "POST /api/issues/batch-delete" },
    );
  }

  // --- Labels ---
  // resourceType scopes the catalog (server defaults to `issue` when absent):
  // `listLabels` without a resourceType keeps the legacy workspace-issue list
  // (issue pickers / labels page), while `{ resourceType: "skill" }` fetch the
  // skill catalog for the skill detail labels picker (mirrors web
  // `api.listLabels(resourceType)`). See server handler/label.go
  // `parseLabelResourceType`.
  async listLabels(opts?: {
    signal?: AbortSignal;
    resourceType?: LabelResourceType;
  }): Promise<ListLabelsResponse> {
    const qs = opts?.resourceType ? `?resource_type=${opts.resourceType}` : "";
    const raw = await this.fetch<unknown>(`/api/labels${qs}`, {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      ListLabelsResponseSchema,
      EMPTY_LIST_LABELS_RESPONSE,
      { endpoint: "GET /api/labels" },
    );
  }

  // --- Labels on resources (agent/skill) ---
  // Mirrors packages/core/api/client.ts listLabelsForResource /
  // attachLabelToResource / detachLabelFromResource against
  // `/api/{agents|skills}/{id}/labels`. Agent labels are removed from the
  // product (MUL-5600) but the endpoints still exist and the skill side is
  // live — drive them through the same helpers.
  private resourceLabelsBase(resourceType: LabelResourceType, resourceId: string): string {
    const plural = resourceType === "agent" ? "agents" : "skills";
    return `/api/${plural}/${resourceId}/labels`;
  }

  async listLabelsForResource(
    resourceType: LabelResourceType,
    resourceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ResourceLabelsResponse> {
    const raw = await this.fetch<unknown>(this.resourceLabelsBase(resourceType, resourceId), {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      ResourceLabelsResponseSchema,
      EMPTY_RESOURCE_LABELS_RESPONSE,
      { endpoint: `GET /api/${resourceType === "agent" ? "agents" : "skills"}/{id}/labels` },
    );
  }

  async attachLabelToResource(
    resourceType: LabelResourceType,
    resourceId: string,
    labelId: string,
  ): Promise<ResourceLabelsResponse> {
    const raw = await this.fetch<unknown>(this.resourceLabelsBase(resourceType, resourceId), {
      method: "POST",
      body: JSON.stringify({ label_id: labelId }),
    });
    return parseWithFallback(
      raw,
      ResourceLabelsResponseSchema,
      EMPTY_RESOURCE_LABELS_RESPONSE,
      { endpoint: `POST /api/${resourceType === "agent" ? "agents" : "skills"}/{id}/labels` },
    );
  }

  async detachLabelFromResource(
    resourceType: LabelResourceType,
    resourceId: string,
    labelId: string,
  ): Promise<ResourceLabelsResponse> {
    const raw = await this.fetch<unknown>(
      `${this.resourceLabelsBase(resourceType, resourceId)}/${labelId}`,
      { method: "DELETE" },
    );
    return parseWithFallback(
      raw,
      ResourceLabelsResponseSchema,
      EMPTY_RESOURCE_LABELS_RESPONSE,
      { endpoint: `DELETE /api/${resourceType === "agent" ? "agents" : "skills"}/{id}/labels/{labelId}` },
    );
  }

  // Create a new label and return it. Response is consumed by the
  // create-and-attach flow in label picker, so raw `this.fetch<Label>` is
  // used — same convention as createProject (cache rollback on failure is
  // preferable to a parseWithFallback fallback that would mask server errors).
  async createLabel(body: CreateLabelRequest): Promise<Label> {
    return this.fetch<Label>("/api/labels", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Get a single label by id. Drift defense via LabelSchema + EMPTY_LABEL
  // fallback — mirrors getSquad for this read-only endpoint.
  async getLabel(id: string): Promise<Label> {
    const raw = await this.fetch<unknown>(`/api/labels/${id}`);
    return parseWithFallback(raw, LabelSchema, EMPTY_LABEL, {
      endpoint: "GET /api/labels/{id}",
    });
  }

  // Update label fields (PUT). parseWithFallback to LabelSchema — the
  // authoritative response then patches the flattened Label[] list cache in
  // useUpdateLabel.onSuccess.
  async updateLabel(id: string, body: UpdateLabelRequest): Promise<Label> {
    const raw = await this.fetch<unknown>(`/api/labels/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return parseWithFallback(raw, LabelSchema, EMPTY_LABEL, {
      endpoint: "PUT /api/labels/{id}",
    });
  }

  // Backend returns 204 No Content on success; this.fetch already
  // short-circuits 204 → undefined, so no body parsing needed.
  async deleteLabel(id: string): Promise<void> {
    await this.fetch<void>(`/api/labels/${id}`, { method: "DELETE" });
  }

  // --- Custom issue properties ---
  // Workspace property-definition catalog (MUL-4463). Active definitions by
  // default; includeArchived=true surfaces archived ones for the management
  // page. A backend predating custom properties 404s here — treat it as an
  // empty catalog (empty property UI) rather than an error, same convention
  // as web's core client.
  async listProperties(opts?: {
    includeArchived?: boolean;
    signal?: AbortSignal;
  }): Promise<ListPropertiesResponse> {
    const suffix = opts?.includeArchived ? "?include_archived=true" : "";
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(`/api/properties${suffix}`, {
        signal: opts?.signal,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_LIST_PROPERTIES_RESPONSE;
      }
      throw error;
    }
    return parseWithFallback(raw, ListPropertiesResponseSchema, EMPTY_LIST_PROPERTIES_RESPONSE, {
      endpoint: "GET /api/properties",
    });
  }

  // Create a property definition. Raw fetch (same convention as createLabel):
  // the returned definition is consumed directly, and a parseWithFallback
  // fallback would mask server validation errors.
  async createProperty(body: CreatePropertyRequest): Promise<IssueProperty> {
    return this.fetch<IssueProperty>("/api/properties", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Rename / re-option / archive a definition. PATCH with drift defense to
  // IssuePropertySchema — the authoritative response replaces the row in the
  // management-page list cache.
  async updateProperty(id: string, body: UpdatePropertyRequest): Promise<IssueProperty> {
    const raw = await this.fetch<unknown>(`/api/properties/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    return parseWithFallback(raw, IssuePropertySchema, EMPTY_ISSUE_PROPERTY, {
      endpoint: "PATCH /api/properties/{id}",
    });
  }

  // --- Issue status catalog (MUL-6243) ---
  // Workspace status catalog CRUD. Reads are open to any workspace member;
  // the writes are owner/admin only and return 403 otherwise (mirrors web
  // packages/core/api/client.ts).

  // Active statuses by default; includeArchived=true surfaces retired ones
  // for the management page. A backend predating this endpoint 404s here —
  // treat it as an EMPTY catalog (built-in 7 statuses still render via the
  // built-in fallback paths), never as an error, scanning a 404 like
  // listProperties does.
  async listIssueStatuses(opts?: {
    includeArchived?: boolean;
    signal?: AbortSignal;
  }): Promise<ListIssueStatusesResponse> {
    const suffix = opts?.includeArchived ? "?include_archived=true" : "";
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(`/api/issue-statuses${suffix}`, {
        signal: opts?.signal,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_LIST_ISSUE_STATUSES_RESPONSE;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      ListIssueStatusesResponseSchema,
      EMPTY_LIST_ISSUE_STATUSES_RESPONSE,
      { endpoint: "GET /api/issue-statuses" },
    );
  }

  /**
   * Workspace workflows (MUL-7420) — `GET /api/issue-workflows`.
   *
   * Deliberately NOT wrapped in a fallback-to-empty `catch`, unlike
   * `listIssueStatuses` above. A 404 there means "this backend predates the
   * endpoint", and an empty catalog is then the truth. Here an empty list
   * means "no workflow limits any status", which is a *claim about what the
   * user may do* — and a network failure would make that claim falsely, on
   * every status control in the app. The query layer keeps the failure
   * distinct instead (`data/queries/workflows.ts`).
   *
   * A 404 is still mapped to "no workflows": that is the one case where the
   * server really is telling us the concept does not exist.
   */
  async listIssueWorkflows(opts?: {
    signal?: AbortSignal;
  }): Promise<ListIssueWorkflowsResponse> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>("/api/issue-workflows", {
        signal: opts?.signal,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_LIST_ISSUE_WORKFLOWS_RESPONSE;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      ListIssueWorkflowsResponseSchema,
      EMPTY_LIST_ISSUE_WORKFLOWS_RESPONSE,
      { endpoint: "GET /api/issue-workflows" },
    );
  }

  /**
   * What switching a project to `workflowId` would do to its issues —
   * `POST /api/projects/{id}/workflow` with `dry_run: true` (MUL-7420).
   *
   * Deliberately its own call rather than a query: it is a POST the server
   * answers without writing, it is read once immediately before the write it
   * previews, and caching it would let a stale plan describe a project that
   * moved under it. Upstream does the same (`api.dryRunProjectWorkflow`).
   *
   * `workflowId: null` previews "back to the workspace Default", which is a
   * real question — Default lists the whole catalog, so almost nothing needs
   * mapping, but the plan still reports how many issues are on archived
   * statuses Default no longer accepts.
   */
  async dryRunProjectWorkflow(
    projectId: string,
    workflowId: string | null,
    opts?: { signal?: AbortSignal },
  ): Promise<IssueWorkflowDryRunResponse> {
    const raw = await this.fetch<unknown>(`/api/projects/${projectId}/workflow`, {
      method: "POST",
      body: JSON.stringify({ workflow_id: workflowId, dry_run: true }),
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      IssueWorkflowDryRunResponseSchema,
      EMPTY_ISSUE_WORKFLOW_DRY_RUN,
      { endpoint: "POST /api/projects/{id}/workflow (dry run)" },
    );
  }

  /**
   * What moving an issue to `status` — or into project `projectId` — would do
   * under its project's workflow (MUL-7420, MYS-2743).
   *
   * Writes nothing. An empty `status` is OMITTED rather than sent: the project
   * -move form has no status to name, and the server reads a present-but-empty
   * one as a real request. Upstream omits it the same way
   * (`api.previewWorkflowHandoff`).
   *
   * Two DIFFERENT failures reach this method, and only one of them is caught
   * here. Say which is which, because collapsing them re-opens the silent
   * reassign this endpoint exists to end:
   *
   *   - The REQUEST fails (network error, 4xx/5xx): `this.fetch` rejects, no
   *     fallback is involved, and the caller's query goes to `failed`. The
   *     dialog refuses to confirm on that state, which is where the safety
   *     lives — `data/queries/workflow-handoff.ts` keeps it distinct.
   *   - The request SUCCEEDS but the body does not match the schema (field
   *     drift): `parseWithFallback` below returns `EMPTY_WORKFLOW_HANDOFF_PREVIEW`,
   *     i.e. "no handoff", and the caller applies the move without asking.
   *
   * The second case is NOT a divergence from web: upstream does the identical
   * `parseWithFallback(raw, …, EMPTY_WORKFLOW_HANDOFF_PREVIEW)` at
   * `packages/core/api/client.ts:4659`. It is recorded here because a reader
   * who assumes "this endpoint never degrades" would build on a protection
   * that is not there — this repo has mistaken "could not read" for "there is
   * nothing" three times (iterations 251, 254, 256). The drift path is pinned
   * by `data/api-workflow-handoff.test.ts` ("degrades a drifted body exactly
   * as web does"), so the behaviour cannot change unnoticed in either
   * direction.
   */
  async previewWorkflowHandoff(
    issueId: string,
    status: string,
    projectId?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<WorkflowHandoffPreview> {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (projectId) query.set("project_id", projectId);
    const raw = await this.fetch<unknown>(
      `/api/issues/${issueId}/workflow-handoff?${query.toString()}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      WorkflowHandoffPreviewSchema,
      EMPTY_WORKFLOW_HANDOFF_PREVIEW,
      { endpoint: "GET /api/issues/{id}/workflow-handoff" },
    );
  }

  /**
   * Switches a project's workflow, moving the issues on statuses the target
   * does not list into `status_mapping`'s destinations in the same
   * transaction (MUL-7420).
   *
   * Raw `this.fetch`, like every write here: a drifted body must not be read
   * as success. The server's 409 (`workflow_status_mapping_required`) carries
   * the plan naming every status it still needs, so the error is more
   * informative than any fallback could be — `lib/workflow-mapping-refusal.ts`
   * reads it.
   *
   * `workflow_id: null` switches back to Default. It is NOT "leave unchanged";
   * see `lib/project-workflow.ts:projectWorkflowIdFor`.
   */
  async setProjectWorkflow(
    projectId: string,
    body: SetProjectWorkflowRequest,
  ): Promise<void> {
    await this.fetch<unknown>(`/api/projects/${projectId}/workflow`, {
      method: "POST",
      body: JSON.stringify({ ...body, dry_run: false }),
    });
  }

  /**
   * Saves one column's handoff — `PUT
   * /api/issue-workflows/{id}/handoffs/{status}` (MUL-7420, MYS-2889
   * follow-up).
   *
   * `handler: { type: "none" }` clears the handoff. With `copyForProjectId` the
   * workflow is NOT touched: the change lands on a copy that this project then
   * switches to, and the copy is what comes back. That is why the response is
   * parsed and returned rather than discarded — it is the only way the caller
   * learns whether it edited the workflow in place or created a row it has
   * never seen. Upstream reads it for the same reason and patches the cached
   * list with it (`packages/core/issue-workflows/mutations.ts:96`).
   *
   * `statusKey` is percent-encoded: a custom status key is a workspace-defined
   * slug and is not guaranteed to be URL-safe. Upstream encodes it identically.
   *
   * Admin- or owner-only. A 403 reaches the caller as an `ApiError` and is
   * reported through the shared write-failure channel — it is NOT folded into a
   * fallback, because a refused write must not look like a saved one.
   */
  async setWorkflowHandoff(
    workflowId: string,
    statusKey: string,
    body: SetWorkflowHandoffRequest,
    copyForProjectId?: string,
  ): Promise<IssueWorkflow> {
    const payload = copyForProjectId
      ? { ...body, copy_for_project_id: copyForProjectId }
      : body;
    const raw = await this.fetch<unknown>(
      `/api/issue-workflows/${workflowId}/handoffs/${encodeURIComponent(statusKey)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    );
    return parseWithFallback(raw, IssueWorkflowSchema, EMPTY_ISSUE_WORKFLOW, {
      endpoint: "PUT /api/issue-workflows/{id}/handoffs/{status}",
    });
  }

  // ── Managing workflows (iteration 294, MUL-7420) ──────────────────────────
  //
  // Create / update / dry-run / delete, mirroring upstream's
  // `packages/core/api/client.ts:4627-4676`. Any member creates; only a
  // workflow's owner and workspace admins update or delete — the server
  // enforces both (`canEditIssueWorkflow`), so these methods never pre-judge
  // and a 403 reaches the caller as an ApiError.

  /**
   * Creates a workflow — `POST /api/issue-workflows`.
   *
   * The body is parsed and RETURNED rather than discarded: the editor opens the
   * created workflow straight afterwards (`onOpen({id: created.id})` upstream),
   * so a drifted body has to be recognisable as one. `EMPTY_ISSUE_WORKFLOW`'s
   * empty id is that signal, and the caller refuses to navigate on it — landing
   * on `/workflows/` would render a not-found screen for a workflow that was in
   * fact created.
   *
   * A 409 `workflow_name_taken` and a 403 `status_create_forbidden` both reach
   * the caller unchanged: they are the two refusals the form has specific copy
   * for, and a fallback would erase them.
   */
  async createIssueWorkflow(data: IssueWorkflowWriteRequest): Promise<IssueWorkflow> {
    const raw = await this.fetch<unknown>("/api/issue-workflows", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, IssueWorkflowSchema, EMPTY_ISSUE_WORKFLOW, {
      endpoint: "POST /api/issue-workflows",
    });
  }

  /**
   * Saves a workflow edit — `PATCH /api/issue-workflows/{id}`.
   *
   * `dry_run: false` is sent explicitly: the same endpoint answers a dry run,
   * and the server's `DryRun bool` defaults to false only because the field is
   * absent — spelling it out keeps the two calls from looking interchangeable
   * at a call site.
   *
   * When the edit removes statuses that issues of the workflow's projects still
   * use, the server answers `409 workflow_status_mapping_required` with a plan;
   * resend with `status_mapping`. {@link dryRunIssueWorkflowUpdate} fetches that
   * plan up front so the user is asked before, not after.
   */
  async updateIssueWorkflow(
    id: string,
    data: IssueWorkflowWriteRequest,
  ): Promise<IssueWorkflow> {
    const raw = await this.fetch<unknown>(`/api/issue-workflows/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...data, dry_run: false }),
    });
    return parseWithFallback(raw, IssueWorkflowSchema, EMPTY_ISSUE_WORKFLOW, {
      endpoint: "PATCH /api/issue-workflows/{id}",
    });
  }

  /**
   * What an edit WOULD move, without writing — `PATCH
   * /api/issue-workflows/{id}` with `dry_run: true`.
   *
   * The plan's `required` rows are the statuses whose issues have nowhere to go
   * under the edited workflow, each with a count and a suggested destination.
   * The dialog built from them is the same shape as a project switch's
   * (`components/project/workflow-mapping-dialog.tsx`), which is why the two
   * share `lib/project-workflow.ts`'s mapping helpers.
   *
   * Never throws on a drifted body — it falls back to "nothing would move",
   * and the write that follows either succeeds or is refused with the real
   * plan. That direction is deliberate: a preview failure must not block the
   * save, because the server's own refusal is strictly more informative than
   * anything this client can invent.
   */
  async dryRunIssueWorkflowUpdate(
    id: string,
    data: IssueWorkflowWriteRequest,
  ): Promise<IssueWorkflowDryRunResponse> {
    const raw = await this.fetch<unknown>(`/api/issue-workflows/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ ...data, dry_run: true }),
    });
    return parseWithFallback(
      raw,
      IssueWorkflowDryRunResponseSchema,
      EMPTY_ISSUE_WORKFLOW_DRY_RUN,
      { endpoint: "PATCH /api/issue-workflows/{id} (dry run)" },
    );
  }

  /**
   * Deletes a workflow — `DELETE /api/issue-workflows/{id}`.
   *
   * Answers `204`, so there is no body to parse and no fallback to pick. Two
   * refusals are expected rather than exceptional and both are predictable from
   * the cached list, which is why the UI blocks them first
   * (`lib/workflow-editor.ts:deleteBlocked`): `400 workflow_is_default` and
   * `409 workflow_in_use` with `project_count`.
   */
  async deleteIssueWorkflow(id: string): Promise<void> {
    await this.fetch<unknown>(`/api/issue-workflows/${id}`, { method: "DELETE" });
  }

  /**
   * Renders the brief a column's handler would receive, from an UNSAVED handoff
   * — `POST /api/issue-workflows/{id}/brief` (MUL-7420).
   *
   * Saves nothing: the editor can preview the instructions it has not committed.
   * `project_id` names the project the preview is for, which is what resolves a
   * `project_lead` handler to a concrete person.
   *
   * Raw `this.fetch`, no fallback: a preview that could not be rendered must say
   * so. Substituting an empty brief would print "this handler is told nothing",
   * which is a claim about the workflow rather than about the read — the failure
   * mode this repo has fixed repeatedly (iterations 251/254/256).
   */
  async previewWorkflowBrief(
    workflowId: string,
    body: SetWorkflowHandoffRequest & { status_key: string; project_id?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<string> {
    const raw = await this.fetch<unknown>(
      `/api/issue-workflows/${workflowId}/brief`,
      { method: "POST", body: JSON.stringify(body), signal: opts?.signal },
    );
    return parseWithFallback(raw, IssueWorkflowBriefPreviewSchema, { brief: "" }, {
      endpoint: "POST /api/issue-workflows/{id}/brief",
    }).brief;
  }

  // Create a custom status. Raw this.fetch (same convention as createLabel):
  // a parseWithFallback fallback would mask server validation errors, and a
  // flag-gated backend's 403 must surface as a real error.
  async createIssueStatus(
    body: CreateIssueStatusRequest,
  ): Promise<IssueStatusEntry> {
    return this.fetch<IssueStatusEntry>("/api/issue-statuses", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Update name/description/color/position. PATCH with drift defense to
  // IssueStatusEntrySchema — the authoritative response patches the cached
  // catalog rows.
  async updateIssueStatus(
    id: string,
    body: UpdateIssueStatusRequest,
  ): Promise<IssueStatusEntry> {
    const raw = await this.fetch<unknown>(`/api/issue-statuses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    return parseWithFallback(raw, IssueStatusEntrySchema, EMPTY_ISSUE_STATUS_ENTRY, {
      endpoint: "PATCH /api/issue-statuses/{id}",
    });
  }

  // Rewrites one category's custom-status order in a single server-side
  // statement. Not expressible as a sequence of updates: a row rejected
  // mid-sequence would leave earlier rows already reordered.
  async reorderIssueStatuses(
    category: IssueStatusCategory,
    ids: string[],
  ): Promise<ListIssueStatusesResponse> {
    const raw = await this.fetch<unknown>(`/api/issue-statuses/reorder`, {
      method: "PATCH",
      body: JSON.stringify({ category, ids }),
    });
    return parseWithFallback(
      raw,
      ListIssueStatusesResponseSchema,
      EMPTY_LIST_ISSUE_STATUSES_RESPONSE,
      { endpoint: "PATCH /api/issue-statuses/reorder" },
    );
  }

  // Archives a custom status, retiring it from future assignment. Issues
  // already on it keep it and keep behaving as their category prescribes;
  // built-in statuses return 403.
  async archiveIssueStatus(id: string): Promise<IssueStatusEntry> {
    const raw = await this.fetch<unknown>(`/api/issue-statuses/${id}`, {
      method: "DELETE",
    });
    return parseWithFallback(raw, IssueStatusEntrySchema, EMPTY_ISSUE_STATUS_ENTRY, {
      endpoint: "DELETE /api/issue-statuses/{id}",
    });
  }

  // Set one property value on an issue. The response is the full
  // post-mutation value bag, letting callers reconcile the whole set.
  async setIssueProperty(
    issueId: string,
    propertyId: string,
    value: IssuePropertyValue,
  ): Promise<IssuePropertiesResponse> {
    const raw = await this.fetch<unknown>(
      `/api/issues/${issueId}/properties/${propertyId}`,
      { method: "PUT", body: JSON.stringify({ value }) },
    );
    return parseWithFallback(raw, IssuePropertiesResponseSchema, EMPTY_ISSUE_PROPERTIES_RESPONSE, {
      endpoint: "PUT /api/issues/{id}/properties/{propertyId}",
    });
  }

  // Remove a property value from an issue. Returns the remaining value bag.
  async unsetIssueProperty(
    issueId: string,
    propertyId: string,
  ): Promise<IssuePropertiesResponse> {
    const raw = await this.fetch<unknown>(
      `/api/issues/${issueId}/properties/${propertyId}`,
      { method: "DELETE" },
    );
    return parseWithFallback(raw, IssuePropertiesResponseSchema, EMPTY_ISSUE_PROPERTIES_RESPONSE, {
      endpoint: "DELETE /api/issues/{id}/properties/{propertyId}",
    });
  }

  // --- Skills ---
  // List endpoint returns a bare `SkillSummary[]` (no `content`/`files`
  // bodies). Drift defense via SkillListSchema; the fallback empties the
  // list instead of crashing the page, same as listLabels.
  async listSkills(opts?: {
    signal?: AbortSignal;
  }): Promise<SkillSummary[]> {
    const raw = await this.fetch<unknown>("/api/skills", {
      signal: opts?.signal,
    });
    return parseWithFallback(raw, SkillListSchema, EMPTY_SKILL_LIST, {
      endpoint: "GET /api/skills",
    });
  }

  // Full skill: `content` + `files[]` included. Drift defense mirrors
  // getLabel for this read-only endpoint.
  async getSkill(id: string): Promise<Skill> {
    const raw = await this.fetch<unknown>(`/api/skills/${id}`);
    return parseWithFallback(raw, SkillSchema, EMPTY_SKILL, {
      endpoint: "GET /api/skills/{id}",
    });
  }

  async createSkill(body: CreateSkillRequest): Promise<Skill> {
    return this.fetch<Skill>("/api/skills", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  // Imports a published skill from a URL (ClawHub / Skills.sh / GitHub).
  // The server does the fetching and the source detection; the client only
  // supplies a non-empty URL (web api.importSkill).
  async importSkill(data: { url: string }): Promise<Skill> {
    const raw = await this.fetch<unknown>("/api/skills/import", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return parseWithFallback(raw, SkillSchema, EMPTY_SKILL, {
      endpoint: "POST /api/skills/import",
    });
  }

  /**
   * Imports a skill from a local `.skill` / `.zip` archive via multipart
   * `POST /api/skills/import`. Never sets `Content-Type` so RN/fetch emits
   * the multipart boundary. Mirrors web `api.importSkillArchive`
   * (`packages/core/api/client.ts:5316`) including `remapSkillImportError`
   * and `skillFromImportResult`.
   */
  async importSkillArchive(
    file: { uri: string; name: string; type?: string },
    onConflict?: "fail" | "overwrite" | "rename" | "skip",
    options?: { workspaceSlug?: string; signal?: AbortSignal },
  ): Promise<Skill> {
    const rid = createRequestId();
    const start = Date.now();
    const path = "/api/skills/import";

    const headers: Record<string, string> = {
      ...clientIdentityHeaders(this.options.identity ?? {}),
      "X-Request-ID": rid,
    };
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = options?.workspaceSlug ?? getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    const formData = new FormData();
    formData.append(
      "file",
      {
        uri: file.uri,
        name: file.name || "skill.zip",
        type: file.type || "application/zip",
      } as never,
    );
    if (onConflict) formData.append("on_conflict", onConflict);

    console.log(`[api] → POST ${path} (archive)`, {
      rid,
      filename: file.name,
      onConflict,
    });

    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "POST",
      headers,
      body: formData,
      signal: options?.signal,
    });
    const duration = Date.now() - start;

    if (!res.ok) {
      if (res.status === 401) this.options.onUnauthorized?.();
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        body = undefined;
      }
      const rawMessage =
        body && typeof body === "object"
          ? ("reason" in body && typeof (body as { reason?: unknown }).reason === "string" && (body as { reason: string }).reason) ||
            ("error" in body && typeof (body as { error?: unknown }).error === "string" && (body as { error: string }).error) ||
            ("message" in body && typeof (body as { message?: unknown }).message === "string" && (body as { message: string }).message) ||
            `Import failed: ${res.status}`
          : `Import failed: ${res.status}`;
      console.error(`[api] ← ${res.status} ${path} (archive)`, {
        rid,
        duration: `${duration}ms`,
        error: rawMessage,
      });
      throw remapSkillImportError(new ApiError(rawMessage, res.status, body));
    }

    console.log(`[api] ← ${res.status} ${path} (archive)`, {
      rid,
      duration: `${duration}ms`,
    });

    const raw = (await res.json()) as unknown;
    return skillFromImportResult(raw, "POST /api/skills/import");
  }

  async updateSkill(id: string, body: UpdateSkillRequest): Promise<Skill> {
    const raw = await this.fetch<unknown>(`/api/skills/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return parseWithFallback(raw, SkillSchema, EMPTY_SKILL, {
      endpoint: "PUT /api/skills/{id}",
    });
  }

  // 204 No Content on success, same as deleteLabel.
  async deleteSkill(id: string): Promise<void> {
    await this.fetch<void>(`/api/skills/${id}`, { method: "DELETE" });
  }

  // Re-downloads the skill from its stored config.origin source, replacing
  // name/description/content/files in place while preserving the skill id and
  // its agent bindings (web api.refreshSkill, POST /api/skills/:id/refresh).
  async refreshSkill(id: string): Promise<Skill> {
    const raw = await this.fetch<unknown>(`/api/skills/${id}/refresh`, {
      method: "POST",
    });
    return parseWithFallback(raw, SkillSchema, EMPTY_SKILL, {
      endpoint: "POST /api/skills/{id}/refresh",
    });
  }

  async listSkillVersions(skillId: string): Promise<SkillVersionSummary[]> {
    const raw = await this.fetch<unknown>(`/api/skills/${skillId}/versions`);
    return parseWithFallback(
      raw,
      SkillVersionSummaryListSchema,
      EMPTY_SKILL_VERSION_SUMMARY_LIST,
      { endpoint: "GET /api/skills/:id/versions" },
    );
  }

  async getSkillVersion(
    skillId: string,
    version: number,
  ): Promise<SkillVersion> {
    const raw = await this.fetch<unknown>(
      `/api/skills/${skillId}/versions/${version}`,
    );
    return parseWithFallback(raw, SkillVersionSchema, EMPTY_SKILL_VERSION, {
      endpoint: "GET /api/skills/:id/versions/:version",
    });
  }

  async restoreSkillVersion(skillId: string, version: number): Promise<Skill> {
    const raw = await this.fetch<unknown>(
      `/api/skills/${skillId}/versions/${version}/restore`,
      { method: "POST" },
    );
    return parseWithFallback(raw, SkillSchema, EMPTY_SKILL, {
      endpoint: "POST /api/skills/:id/versions/:version/restore",
    });
  }

  // --- Workspace MCP server library + agent assignments (GH #6062) ---
  // Semantics mirror packages/core/api/client.ts — identity + transport only
  // round-trip (config is write-only), and every agent-scoped write returns
  // the resulting assignment list so the client reconciles from the server.

  // The workspace's MCP server library. Member-visible: this is what an agent
  // owner picks from on the agent's own MCP tab.
  async listWorkspaceMcpServers(workspaceId: string): Promise<WorkspaceMcpServer[]> {
    const raw = await this.fetch<unknown>(`/api/workspaces/${workspaceId}/mcp-servers`);
    return parseWithFallback(raw, WorkspaceMcpServerListSchema, EMPTY_WORKSPACE_MCP_SERVER_LIST, {
      endpoint: "GET /api/workspaces/{id}/mcp-servers",
    });
  }

  // Adds a server to the library. It is assigned to NO agent — an agent gets
  // it only through addAgentMcpServer.
  async createWorkspaceMcpServer(
    workspaceId: string,
    name: string,
    config: Record<string, unknown>,
  ): Promise<WorkspaceMcpServer> {
    const raw = await this.fetch<unknown>(`/api/workspaces/${workspaceId}/mcp-servers`, {
      method: "POST",
      body: JSON.stringify({ name, config }),
    });
    return parseWithFallback(raw, WorkspaceMcpServerSchema, EMPTY_WORKSPACE_MCP_SERVER, {
      endpoint: "POST /api/workspaces/{id}/mcp-servers",
    });
  }

  // Renames a library entry, replaces its configuration, or both. Agents keep
  // their assignment across a rename because assignments key off the id.
  async updateWorkspaceMcpServer(
    workspaceId: string,
    serverId: string,
    update: { name?: string; config?: Record<string, unknown> },
  ): Promise<WorkspaceMcpServer> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/mcp-servers/${encodeURIComponent(serverId)}`,
      { method: "PUT", body: JSON.stringify(update) },
    );
    return parseWithFallback(raw, WorkspaceMcpServerSchema, EMPTY_WORKSPACE_MCP_SERVER, {
      endpoint: "PUT /api/workspaces/{id}/mcp-servers/{serverId}",
    });
  }

  // Removes a library entry and every assignment to it.
  async deleteWorkspaceMcpServer(workspaceId: string, serverId: string): Promise<void> {
    await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/mcp-servers/${encodeURIComponent(serverId)}`,
      { method: "DELETE" },
    );
  }

  // The workspace MCP servers assigned to this agent, with their toggles.
  async listAgentMcpServers(agentId: string): Promise<WorkspaceMcpServer[]> {
    const raw = await this.fetch<unknown>(`/api/agents/${agentId}/mcp-servers`);
    return parseWithFallback(raw, WorkspaceMcpServerListSchema, EMPTY_WORKSPACE_MCP_SERVER_LIST, {
      endpoint: "GET /api/agents/{id}/mcp-servers",
    });
  }

  // Gives one workspace server to this agent. Every write returns the
  // resulting assignment list, so the client never has to guess the state.
  async addAgentMcpServer(agentId: string, serverId: string): Promise<WorkspaceMcpServer[]> {
    const raw = await this.fetch<unknown>(`/api/agents/${agentId}/mcp-servers`, {
      method: "POST",
      body: JSON.stringify({ server_id: serverId }),
    });
    return parseWithFallback(raw, WorkspaceMcpServerListSchema, EMPTY_WORKSPACE_MCP_SERVER_LIST, {
      endpoint: "POST /api/agents/{id}/mcp-servers",
    });
  }

  async setAgentMcpServerEnabled(
    agentId: string,
    serverId: string,
    enabled: boolean,
  ): Promise<WorkspaceMcpServer[]> {
    const raw = await this.fetch<unknown>(
      `/api/agents/${agentId}/mcp-servers/${encodeURIComponent(serverId)}/enabled`,
      { method: "PUT", body: JSON.stringify({ enabled }) },
    );
    return parseWithFallback(raw, WorkspaceMcpServerListSchema, EMPTY_WORKSPACE_MCP_SERVER_LIST, {
      endpoint: "PUT /api/agents/{id}/mcp-servers/{serverId}/enabled",
    });
  }

  async removeAgentMcpServer(agentId: string, serverId: string): Promise<WorkspaceMcpServer[]> {
    const raw = await this.fetch<unknown>(
      `/api/agents/${agentId}/mcp-servers/${encodeURIComponent(serverId)}`,
      { method: "DELETE" },
    );
    return parseWithFallback(raw, WorkspaceMcpServerListSchema, EMPTY_WORKSPACE_MCP_SERVER_LIST, {
      endpoint: "DELETE /api/agents/{id}/mcp-servers/{serverId}",
    });
  }

  async attachLabel(
    issueId: string,
    labelId: string,
  ): Promise<IssueLabelsResponse> {
    return this.fetch<IssueLabelsResponse>(
      `/api/issues/${issueId}/labels`,
      {
        method: "POST",
        body: JSON.stringify({ label_id: labelId }),
      },
    );
  }

  async detachLabel(
    issueId: string,
    labelId: string,
  ): Promise<IssueLabelsResponse> {
    return this.fetch<IssueLabelsResponse>(
      `/api/issues/${issueId}/labels/${labelId}`,
      { method: "DELETE" },
    );
  }

  // --- Projects ---
  async listProjects(opts?: {
    signal?: AbortSignal;
    /**
     * Include archived projects. Defaults to FALSE, matching the server's own
     * default (`project_list.go`: archived projects are opt-in so agents
     * resolving a project by name only see ones that still accept work).
     *
     * The project-list query (`data/queries/projects.ts`) passes `true`: that
     * cache doubles as the id → project lookup for issue rows, breadcrumbs and
     * filter chips, and an issue sitting in an archived project still needs its
     * project's name. Only the projects BROWSER filters archived rows out — via
     * `inProjectScope`, not by hiding them from the fetch.
     */
    include_archived?: boolean;
  }): Promise<ListProjectsResponse> {
    const search = new URLSearchParams();
    if (opts?.include_archived) search.set("include_archived", "true");
    const qs = search.toString();
    const raw = await this.fetch<unknown>(
      `/api/projects${qs ? `?${qs}` : ""}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ListProjectsResponseSchema,
      EMPTY_LIST_PROJECTS_RESPONSE,
      { endpoint: "GET /api/projects" },
    );
  }

  /** Workspace-wide project search. See `searchIssues` for the signal
   *  contract. */
  async searchProjects(
    params: { q: string; limit?: number; include_closed?: boolean; offset?: number },
    opts?: { signal?: AbortSignal },
  ): Promise<SearchProjectsResponse> {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      search.set(k, String(v));
    }
    const raw = await this.fetch<unknown>(
      `/api/projects/search?${search.toString()}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      SearchProjectsResponseSchema,
      EMPTY_SEARCH_PROJECTS_RESPONSE,
      { endpoint: "GET /api/projects/search" },
    );
  }

  async getProject(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Project> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}`, {
      signal: opts?.signal,
    });
    // Drift-safe parse — UI checks `data.id === ""` to render the
    // "project not found / shape drifted" error state instead of a
    // half-populated detail page.
    return parseWithFallback(raw, ProjectSchema, EMPTY_PROJECT, {
      endpoint: "GET /api/projects/:id",
    });
  }

  // Write endpoints — no parseWithFallback (mirrors updateIssue:430). A
  // malformed write response surfaces as an error so the optimistic
  // patch rolls back; pretending the write succeeded with empty data
  // would silently desync caches.
  async createProject(body: CreateProjectRequest): Promise<Project> {
    return this.fetch<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async updateProject(
    id: string,
    body: UpdateProjectRequest,
  ): Promise<Project> {
    return this.fetch<Project>(`/api/projects/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async deleteProject(id: string): Promise<void> {
    await this.fetch<void>(`/api/projects/${id}`, { method: "DELETE" });
  }

  // --- Archive / restore (MUL-8861, v0.13) ---
  //
  // Archive is not delete: the project stays readable and every issue in it
  // keeps its project, but it leaves the default lists and pickers and stops
  // accepting new issues (the server answers 409 `project_archived`). Restore
  // only clears the flag — the autopilots the archive paused do NOT resume, so
  // the copy must never promise "restore everything".
  //
  // Both writes return the project body; archive additionally carries
  // `paused_autopilot_ids` so the caller can say what stopped. Parsed rather
  // than cast for the same reason as every other read: a response shape change
  // must not reach the cache as a half-built project.
  async archiveProject(id: string): Promise<ArchiveProjectResponse> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/archive`, {
      method: "POST",
    });
    return parseWithFallback(
      raw,
      ArchiveProjectResponseSchema,
      { ...EMPTY_PROJECT, paused_autopilot_ids: [] },
      { endpoint: "POST /api/projects/:id/archive" },
    );
  }

  async restoreProject(id: string): Promise<Project> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/restore`, {
      method: "POST",
    });
    return parseWithFallback(raw, ProjectSchema, EMPTY_PROJECT, {
      endpoint: "POST /api/projects/:id/restore",
    });
  }

  // --- Owner private-project recovery (v0.17.4-myswy.2) ---
  async listPrivateProjectsForOwner(opts?: {
    signal?: AbortSignal;
  }): Promise<ListPrivateProjectsResponse> {
    return this.fetchValidated(
      "/api/projects/private",
      ListPrivateProjectsResponseSchema,
      EMPTY_LIST_PRIVATE_PROJECTS_RESPONSE,
      { ...opts, endpoint: "GET /api/projects/private" },
    );
  }

  async joinPrivateProject(id: string): Promise<Project> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/join`, {
      method: "POST",
    });
    return parseWithFallback(raw, ProjectSchema, EMPTY_PROJECT, {
      endpoint: "POST /api/projects/:id/join",
    });
  }

  // --- Project Workbench: proactive check-in & context compact (MUL-11612 / MUL-11913) ---

  async getProjectCheckin(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ProjectCheckinStatus> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/checkin`, {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      ProjectCheckinStatusSchema,
      EMPTY_PROJECT_CHECKIN_STATUS,
      { endpoint: "GET /api/projects/:id/checkin" },
    );
  }

  async runProjectCheckin(id: string): Promise<ProjectCheckinStatus> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/checkin/run`, {
      method: "POST",
    });
    return parseWithFallback(
      raw,
      ProjectCheckinStatusSchema,
      EMPTY_PROJECT_CHECKIN_STATUS,
      { endpoint: "POST /api/projects/:id/checkin/run" },
    );
  }

  async compactProjectChat(id: string): Promise<CompactProjectChatResponse> {
    const raw = await this.fetch<unknown>(`/api/projects/${id}/chat/compact`, {
      method: "POST",
    });
    return parseWithFallback(
      raw,
      CompactProjectChatResponseSchema,
      EMPTY_COMPACT_PROJECT_CHAT_RESPONSE,
      { endpoint: "POST /api/projects/:id/chat/compact" },
    );
  }

  // --- Project subscription (iteration 303) ---
  //
  // "Watch every issue in this project." Three endpoints, one shape; all three
  // answer the RESULTING state (`{subscribed}`), never "ok", so a caller can
  // render the new direction without a follow-up read.
  //
  // PUT vs DELETE are idempotent SETTERS, not two halves of a toggle
  // (`server/internal/handler/project_subscriber.go:57-90`). The caller picks
  // the verb from the state it WANTS; deriving it from "the opposite of what I
  // last read" would send a PUT for someone already subscribed whenever the
  // read was stale — harmless server-side, but the UI would then be showing a
  // confirmation for a change that never happened.
  //
  // THE READS DEGRADE, THE WRITES DO NOT. A read whose body cannot be parsed
  // returns the `false` fallback so the page still renders; the caller must
  // treat that as UNKNOWN rather than "not subscribed" (see
  // `lib/project-subscription-known.ts` — rendering it as unsubscribed invites
  // a pointless PUT). A write whose body cannot be parsed throws instead:
  // reporting "subscribed" when the server refused would be a lie the user acts
  // on.
  async getProjectSubscription(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ProjectSubscription> {
    return this.fetchValidated(
      `/api/projects/${id}/subscription`,
      ProjectSubscriptionSchema,
      EMPTY_PROJECT_SUBSCRIPTION,
      { ...opts, endpoint: "GET /api/projects/:id/subscription" },
    );
  }

  /**
   * Set the subscription to `subscribed` — `PUT` when true, `DELETE` when
   * false. The verb carries the desired END STATE, which is what makes a
   * retry safe and a concurrent writer harmless.
   */
  async setProjectSubscription(
    id: string,
    subscribed: boolean,
  ): Promise<ProjectSubscription> {
    const method = subscribed ? "PUT" : "DELETE";
    const endpoint = `${method} /api/projects/:id/subscription`;
    const raw = await this.fetch<unknown>(`/api/projects/${id}/subscription`, {
      method,
    });
    const parsed = ProjectSubscriptionSchema.safeParse(raw);
    if (!parsed.success) {
      console.error(`[api] ← shape mismatch ${endpoint}`, {
        issues: parsed.error.issues,
      });
      throw new ApiError(
        "Project subscription response invalid",
        0,
        raw,
      );
    }
    // The server echoes the resulting state; if it disagrees with the verb we
    // sent, the verb did not take. Surface that instead of painting a success
    // the user would stop watching for.
    if (parsed.data.subscribed !== subscribed) {
      throw new ApiError(
        subscribed
          ? "Project subscription was not applied"
          : "Project unsubscription was not applied",
        0,
        raw,
      );
    }
    return parsed.data;
  }

  /**
   * `GET /api/projects/{id}/progress` — the summary (also carried inline on
   * the project itself) plus the weekly history, the forecast and the
   * assignee / label breakdown (iteration 304).
   *
   * Read-shaped, so it degrades through `parseWithFallback`: a drifted body
   * yields `EMPTY_PROJECT_PROGRESS_DETAIL` and the panel renders the summary
   * from `project.progress` alone instead of failing the whole screen. The
   * empty fallback's `forecast: null` is also what the panel reads as "no
   * prediction available", which is the honest answer for a body we could not
   * parse.
   */
  async getProjectProgress(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ProjectProgressDetail> {
    return this.fetchValidated(
      `/api/projects/${id}/progress`,
      ProjectProgressDetailSchema,
      EMPTY_PROJECT_PROGRESS_DETAIL,
      { ...opts, endpoint: "GET /api/projects/:id/progress" },
    );
  }

  /**
   * `GET /api/projects/{id}/activity?before=<cursor>&limit=<n>` — one page of
   * the project's issue activity, newest first (iteration 304).
   *
   * `before` is the previous page's `next_cursor`, echoed verbatim. It is a
   * CURSOR, not an offset: paging by offset skips or repeats rows as soon as
   * something new lands at the head of the feed, which is exactly what happens
   * while a user is scrolling this list.
   */
  async listProjectActivity(
    id: string,
    params: { before?: string; limit?: number } = {},
    opts?: { signal?: AbortSignal },
  ): Promise<ProjectActivityPage> {
    const search = new URLSearchParams();
    if (params.before) search.set("before", params.before);
    if (params.limit) search.set("limit", String(params.limit));
    const qs = search.toString();
    return this.fetchValidated(
      `/api/projects/${id}/activity${qs ? `?${qs}` : ""}`,
      ProjectActivityPageSchema,
      EMPTY_PROJECT_ACTIVITY_PAGE,
      { ...opts, endpoint: "GET /api/projects/:id/activity" },
    );
  }

  // --- Project members (MUL-8472, private projects) ---
  //
  // Three separate endpoints on purpose: visibility is a whole-list replace
  // (`PUT /api/projects/{id}` with the complete `member_ids`), while add and
  // remove touch one row each. Folding add/remove into the PUT would write a
  // stale list over members another client added in between.
  //
  // Reads go through parseWithFallback like every other list read; writes do
  // not (mirrors updateProject: a malformed write response must surface as an
  // error so the caller can roll back rather than believe it succeeded).
  async listProjectMembers(
    projectId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ListProjectMembersResponse> {
    const raw = await this.fetch<unknown>(`/api/projects/${projectId}/members`, {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      ListProjectMembersResponseSchema,
      EMPTY_LIST_PROJECT_MEMBERS_RESPONSE,
      { endpoint: "GET /api/projects/:id/members" },
    );
  }

  async addProjectMembers(
    projectId: string,
    userIds: string[],
  ): Promise<ListProjectMembersResponse> {
    return this.fetch<ListProjectMembersResponse>(
      `/api/projects/${projectId}/members`,
      { method: "POST", body: JSON.stringify({ user_ids: userIds }) },
    );
  }

  async removeProjectMember(projectId: string, userId: string): Promise<void> {
    await this.fetch<void>(`/api/projects/${projectId}/members/${userId}`, {
      method: "DELETE",
    });
  }

  // --- Project resources ---
  async listProjectResources(
    projectId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ListProjectResourcesResponse> {
    const raw = await this.fetch<unknown>(
      `/api/projects/${projectId}/resources`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ListProjectResourcesResponseSchema,
      EMPTY_LIST_PROJECT_RESOURCES_RESPONSE,
      { endpoint: "GET /api/projects/:id/resources" },
    );
  }

  async createProjectResource(
    projectId: string,
    body: CreateProjectResourceRequest,
  ): Promise<ProjectResource> {
    return this.fetch<ProjectResource>(
      `/api/projects/${projectId}/resources`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async deleteProjectResource(
    projectId: string,
    resourceId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/projects/${projectId}/resources/${resourceId}`,
      { method: "DELETE" },
    );
  }

  /**
   * Edit a mounted resource. Only the fields present in `data` change — the
   * server replaces a supplied `resource_ref` wholesale rather than
   * deep-merging it (server/internal/handler/project_resource.go:60), so a
   * caller editing one ref field must spread the rest of the ref in.
   *
   * Mirrors packages/core/api/client.ts:3062 updateProjectResource.
   */
  async updateProjectResource(
    projectId: string,
    resourceId: string,
    data: UpdateProjectResourceRequest,
  ): Promise<ProjectResource> {
    return this.fetch<ProjectResource>(
      `/api/projects/${projectId}/resources/${resourceId}`,
      { method: "PUT", body: JSON.stringify(data) },
    );
  }

  // --- Chat ---
  // Mirrors the surface area of packages/core/api/client.ts chat methods.
  // v1 omits getChatSession + updateChatSession (rename) — see the v1 cut
  // list in /Users/qingnaiyuan/.claude/plans/plan-velvety-puddle.md.

  async listChatSessions(
    opts?: { signal?: AbortSignal; status?: string },
  ): Promise<ChatSession[]> {
    // `status=all` (web parity) is the ONLY call the app makes — the session
    // sheet splits the flat cache into history / archived views locally, so
    // the server must return the full list (active + archived). Leaving the
    // query defaulted silently drops archived sessions and the Archived view.
    const query = opts?.status ? `?status=${opts.status}` : "";
    const raw = await this.fetch<unknown>(`/api/chat/sessions${query}`, {
      signal: opts?.signal,
    });
    return parseWithFallback(
      raw,
      ChatSessionListSchema,
      EMPTY_CHAT_SESSION_LIST,
      { endpoint: "GET /api/chat/sessions" },
    );
  }

  async createChatSession(
    data: { agent_id: string; title?: string },
  ): Promise<ChatSession> {
    // Strict parse — a malformed create response derails the optimistic
    // burst (we need the new session id to seed caches). Fallback would
    // be worse than the throw.
    const raw = await this.fetch<unknown>("/api/chat/sessions", {
      method: "POST",
      body: JSON.stringify(data),
    });
    const parsed = ChatSessionSchema.safeParse(raw);
    if (!parsed.success) {
      console.error("[api] ← shape mismatch POST /api/chat/sessions", {
        issues: parsed.error.issues,
      });
      throw new ApiError("Create chat session response invalid", 0, raw);
    }
    return parsed.data;
  }

  async deleteChatSession(id: string): Promise<void> {
    await this.fetch<void>(`/api/chat/sessions/${id}`, { method: "DELETE" });
  }

  /** PATCH /api/chat/sessions/:id — rename a session (title) or rebind its
   *  durable project context (`project_id`, null clears it). Same union shape
   *  as web's packages/core/api/client.ts updateChatSession; the project arm
   *  backs the composer's clearable project chip. Restored for MYS-409 after
   *  the v1 cut dropped the method. */
  async updateChatSession(
    id: string,
    data: { title: string } | { project_id: string | null },
  ): Promise<ChatSession> {
    return this.fetch<ChatSession>(`/api/chat/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  /** PATCH /api/chat/sessions/:id/pin — pin/unpin a session so it sorts
   *  above unpinned ones. Mirrors packages/core/api/client.ts
   *  setChatSessionPinned. */
  async setChatSessionPinned(
    id: string,
    pinned: boolean,
  ): Promise<ChatSession> {
    return this.fetch<ChatSession>(`/api/chat/sessions/${id}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pinned }),
    });
  }

  /** PATCH /api/chat/sessions/:id/archive — retires a builder conversation
   *  once its agent exists (archived = read-only + dropped from the drafts
   *  list; the conversation stays as the record of how the agent was
   *  designed). Mirrors packages/core/api/client.ts:2734. */
  async setChatSessionArchived(
    id: string,
    archived: boolean,
  ): Promise<ChatSession> {
    return this.fetch<ChatSession>(`/api/chat/sessions/${id}/archive`, {
      method: "PATCH",
      body: JSON.stringify({ archived }),
    });
  }

  async listChatMessages(
    sessionId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ChatMessage[]> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/messages`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ChatMessageListSchema,
      EMPTY_CHAT_MESSAGE_LIST,
      { endpoint: "GET /api/chat/sessions/:id/messages" },
    );
  }

  /**
   * One window of a session's history, newest-first cursor pagination.
   *
   * Mirrors `listChatMessagesPage` in packages/core/api/client.ts:2764-2798,
   * including the deployment-order fallback: a backend deployed before this
   * route existed 404s, and only the *initial* (cursorless) page may fall
   * back to the legacy full-list endpoint — the legacy endpoint returns every
   * message at once, so that page reports `has_more: false` and there is no
   * follow-up request to translate. A 404 on a cursor request is an
   * unexpected state and propagates rather than re-serving the whole list.
   */
  async listChatMessagesPage(
    sessionId: string,
    opts?: {
      before?: ChatMessagesCursor | null;
      limit?: number;
      signal?: AbortSignal;
    },
  ): Promise<ChatMessagesPage> {
    const limit = opts?.limit ?? CHAT_MESSAGES_PAGE_LIMIT;
    const query = new URLSearchParams({ limit: String(limit) });
    if (opts?.before) {
      query.set("before_created_at", opts.before.created_at);
      query.set("before_id", opts.before.id);
    }
    try {
      const raw = await this.fetch<unknown>(
        `/api/chat/sessions/${sessionId}/messages/page?${query.toString()}`,
        { signal: opts?.signal },
      );
      return parseWithFallback(
        raw,
        ChatMessagesPageSchema,
        EMPTY_CHAT_MESSAGES_PAGE,
        { endpoint: "GET /api/chat/sessions/:id/messages/page" },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && !opts?.before) {
        const messages = await this.listChatMessages(sessionId, {
          signal: opts?.signal,
        });
        return { messages, limit, has_more: false, next_cursor: null };
      }
      throw err;
    }
  }

  async sendChatMessage(
    sessionId: string,
    content: string,
    opts?: {
      attachmentIds?: string[];
      queue?: boolean;
      quotedMessageId?: string;
    },
  ): Promise<SendChatMessageResponse> {
    // Strict parse — we need task_id + created_at to anchor the optimistic
    // WorkLog timer. `steer: opts?.queue !== true` mirrors upstream v0.17.4:
    // by default a message during an active turn steers into it unless the
    // user/caller explicitly queued it for the next turn.
    const body: {
      content: string;
      attachment_ids?: string[];
      steer: boolean;
      quoted_message_id?: string;
    } = {
      content,
      steer: opts?.queue !== true,
    };
    if (opts?.attachmentIds && opts.attachmentIds.length > 0) {
      body.attachment_ids = opts.attachmentIds;
    }
    if (opts?.quotedMessageId && opts.quotedMessageId.trim().length > 0) {
      body.quoted_message_id = opts.quotedMessageId;
    }
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/messages`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    const parsed = SendChatMessageResponseSchema.safeParse(raw);
    if (!parsed.success) {
      console.error("[api] ← shape mismatch POST /api/chat/sessions/:id/messages", {
        issues: parsed.error.issues,
      });
      throw new ApiError("Send message response invalid", 0, raw);
    }
    return parsed.data;
  }

  async getPendingChatTask(
    sessionId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ChatPendingTask> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/pending-task`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ChatPendingTaskSchema,
      EMPTY_CHAT_PENDING_TASK,
      { endpoint: "GET /api/chat/sessions/:id/pending-task" },
    );
  }

  async markChatSessionRead(sessionId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/read`,
      { method: "POST" },
    );
  }

  /** Unread Lead Agent reply state across the workspace's projects (`GET /api/chat/project-activity`). */
  async getProjectChatActivity(
    sessionId?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ProjectChatActivity[]> {
    const query = sessionId
      ? `?session=${encodeURIComponent(sessionId)}`
      : "";
    const raw = await this.fetch<unknown>(
      `/api/chat/project-activity${query}`,
      { signal: opts?.signal },
    );
    return parseWithFallback(
      raw,
      ProjectChatActivitySchema,
      EMPTY_PROJECT_CHAT_ACTIVITY,
      { endpoint: "GET /api/chat/project-activity" },
    );
  }

  /** Advance a project main chat's read cursor through a persisted assistant message. */
  async readProjectReply(sessionId: string, messageId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${encodeURIComponent(sessionId)}/read?through=${encodeURIComponent(messageId)}`,
      { method: "POST" },
    );
  }

  /**
   * Explicit "refresh" of a turn's follow-up suggestions — re-runs the
   * daemon's suggestion pass for the latest assistant reply
   * (`server/cmd/server/router.go:1755` → `chat.go:1040`).
   *
   * The server answers 202 and delivers the refreshed pills later over
   * `chat:quick_actions`; there is nothing to return. It refuses with 409
   * when the named turn is no longer the latest (a newer reply arrived) or
   * when a turn is still running, and 503 when the deployment has no
   * suggestion layer — the caller rolls its optimistic marker back on any of
   * them rather than pretending the refresh happened.
   *
   * Mirrors `regenerateChatQuickActions` in packages/core/api/client.ts:2707.
   */
  async regenerateChatQuickActions(
    sessionId: string,
    messageId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/quick-actions/regenerate`,
      {
        method: "POST",
        body: JSON.stringify({ message_id: messageId }),
      },
    );
  }

  /** Aggregate of in-flight chat tasks for the current user in this workspace
   *  (GET /api/chat/pending-tasks) — the IM session list's "typing…" indicator.
   *  Mirrors web `api.listPendingChatTasks` in packages/core/api/client.ts. */
  async listPendingChatTasks(
    opts?: { signal?: AbortSignal },
  ): Promise<PendingChatTasksResponse> {
    return this.fetchValidated(
      "/api/chat/pending-tasks",
      PendingChatTasksSchema,
      EMPTY_PENDING_CHAT_TASKS,
      { ...opts, endpoint: "GET /api/chat/pending-tasks" },
    );
  }

  /**
   * Pending deferred-cancellation draft restores for a session.
   *
   * The server only defers the empty-transcript judgment for a client that
   * declared `chat-draft-restore-v1` (see `cancelTaskById`), so this endpoint is
   * the second half of that contract: the deleted prompt is durable here and
   * the creator's client is the only reader. A 404 means the backend predates
   * the endpoint — "nothing pending", so an older server never errors the
   * composer. Mirrors web `listChatDraftRestores` in
   * packages/core/api/client.ts.
   */
  async listChatDraftRestores(
    sessionId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ChatDraftRestoresResponse> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/chat/sessions/${sessionId}/draft-restores`,
        { signal: opts?.signal },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return { restores: [] };
      throw err;
    }
    return parseWithFallback(
      raw,
      ChatDraftRestoresResponseSchema,
      EMPTY_CHAT_DRAFT_RESTORES,
      { endpoint: "GET /api/chat/sessions/{id}/draft-restores" },
    );
  }

  /** Consume one applied draft restore. Idempotent — deleting an
   *  already-consumed row is still a 204, which is what lets a lost consume be
   *  retried until it lands. Mirrors web `consumeChatDraftRestore`. */
  async consumeChatDraftRestore(
    sessionId: string,
    restoreId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/draft-restores/${restoreId}`,
      { method: "DELETE" },
    );
  }

  /**
   * Cancel a chat task and return the server's verdict.
   *
   * Declares `chat-draft-restore-v1`, which switches the server from the legacy
   * synchronous branch to the deferred one for a started task with no assistant
   * output yet (`server/internal/service/task.go` CancelTaskWithResult): the
   * prompt moves to a durable restore row instead of being deleted outright and
   * handed back only in this response. Both shapes are still read here —
   * a task that had already produced output, or a queued-only cancel, settles
   * synchronously and returns `cancelled_chat_message` regardless of the
   * capability — so the caller never has to know which branch ran.
   *
   * The body is parsed rather than discarded: on the synchronous branch it is
   * the ONLY copy of the user's prompt, and dropping it is exactly how the
   * mobile app used to lose it.
   */
  async cancelTaskById(
    taskId: string,
    options?: { queuedAction?: "edit" | "remove"; sessionId?: string },
  ): Promise<CancelTaskResponse> {
    const params = new URLSearchParams();
    if (options?.queuedAction) {
      if (!options.sessionId) {
        throw new Error("sessionId is required for queued-only cancellation");
      }
      params.set("expected_status", "queued");
      params.set("chat_session_id", options.sessionId);
      params.set("queue_action", options.queuedAction);
    }
    const query = params.size > 0 ? `?${params}` : "";
    const raw = await this.fetch<unknown>(`/api/tasks/${taskId}/cancel${query}`, {
      method: "POST",
      headers: {
        "X-Client-Capabilities": CHAT_DRAFT_RESTORE_CAPABILITY,
      },
    });
    return parseWithFallback(
      raw,
      CancelTaskResponseSchema,
      EMPTY_CANCEL_TASK_RESPONSE,
      { endpoint: "POST /api/tasks/{id}/cancel" },
    );
  }

  /** Steer — 把排队中的任务提升为立即发送（web `prioritizeQueuedChatTask`，
   *  packages/core/api/client.ts:2859）。 */
  async prioritizeQueuedChatTask(
    sessionId: string,
    taskId: string,
  ): Promise<PrioritizeQueuedChatTaskResponse> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/queued-tasks/${taskId}/prioritize`,
      { method: "POST" },
    );
    return parseWithFallback(
      raw,
      PrioritizeQueuedChatTaskResponseSchema,
      EMPTY_PRIORITIZE_QUEUED_CHAT_TASK_RESPONSE,
      {
        endpoint:
          "POST /api/chat/sessions/:id/queued-tasks/:taskId/prioritize",
      },
    );
  }

  /** 就地修改排队消息正文而不覆盖 Composer 草稿（web `updateQueuedChatTask`，MUL-11734）。 */
  async updateQueuedChatTask(
    sessionId: string,
    taskId: string,
    content: string,
  ): Promise<ChatQueuedTask> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/queued-tasks/${taskId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ content }),
      },
    );
    return parseWithFallback(
      raw,
      ChatQueuedTaskSchema,
      EMPTY_CHAT_QUEUED_TASK,
      { endpoint: "PATCH /api/chat/sessions/:id/queued-tasks/:taskId" },
    );
  }

  /** 按 task_ids 顺序调整排队任务顺序（web `reorderQueuedChatTasks`，MUL-11734）。 */
  async reorderQueuedChatTasks(
    sessionId: string,
    taskIds: string[],
  ): Promise<ReorderQueuedChatTasksResponse> {
    const raw = await this.fetch<unknown>(
      `/api/chat/sessions/${sessionId}/queued-tasks/reorder`,
      {
        method: "POST",
        body: JSON.stringify({ task_ids: taskIds }),
      },
    );
    return parseWithFallback(
      raw,
      ReorderQueuedChatTasksResponseSchema,
      EMPTY_REORDER_QUEUED_CHAT_TASKS_RESPONSE,
      { endpoint: "POST /api/chat/sessions/:id/queued-tasks/reorder" },
    );
  }

  /** 清空会话当前排队任务（web `clearQueuedChatTasks`，client.ts:2872）。 */
  async clearQueuedChatTasks(sessionId: string): Promise<void> {
    await this.fetch<void>(`/api/chat/sessions/${sessionId}/queued-tasks`, {
      method: "DELETE",
    });
  }

  // --- Chat Wakeups (v0.17.4) ---

  /** 列出当前聊天会话的定时跟进 / 条件唤醒；旧服务端 404 降级为空数组。 */
  async listChatSessionWakeups(
    sessionId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ChatWakeup[]> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/chat/sessions/${sessionId}/wakeups`,
        { signal: opts?.signal },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return [];
      throw err;
    }
    return parseWithFallback(
      raw,
      ChatWakeupListSchema,
      EMPTY_CHAT_WAKEUP_LIST,
      { endpoint: "GET /api/chat/sessions/:id/wakeups" },
    );
  }

  /** 列出当前用户在工作区内所有对话的唤醒；旧服务端 404 降级为空数组。 */
  async listMyChatWakeups(opts?: { signal?: AbortSignal }): Promise<ChatWakeup[]> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>("/api/chat/my-wakeups", {
        signal: opts?.signal,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return [];
      throw err;
    }
    return parseWithFallback(
      raw,
      ChatWakeupListSchema,
      EMPTY_CHAT_WAKEUP_LIST,
      { endpoint: "GET /api/chat/my-wakeups" },
    );
  }

  /** 调整活跃唤醒的触发时机 / 周期 / 截止时间。 */
  async rescheduleChatWakeup(
    sessionId: string,
    wakeupId: string,
    timing: ChatWakeupTiming,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/wakeups/${wakeupId}`,
      {
        method: "PATCH",
        body: JSON.stringify(timing),
      },
    );
  }

  /** 取消活跃唤醒。 */
  async cancelChatWakeup(sessionId: string, wakeupId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/wakeups/${wakeupId}/cancel`,
      { method: "POST" },
    );
  }

  /** 在允许窗口内撤销刚刚取消的唤醒。 */
  async restoreChatWakeup(sessionId: string, wakeupId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/wakeups/${wakeupId}/restore`,
      { method: "POST" },
    );
  }

  /** 重试报告轮次失败的唤醒。 */
  async retryChatWakeup(sessionId: string, wakeupId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/wakeups/${wakeupId}/retry`,
      { method: "POST" },
    );
  }

  /** 立即触发活跃唤醒。 */
  async fireChatWakeup(sessionId: string, wakeupId: string): Promise<void> {
    await this.fetch<void>(
      `/api/chat/sessions/${sessionId}/wakeups/${wakeupId}/fire`,
      { method: "POST" },
    );
  }

  // --- Chat Pinned Agents (v0.17.4) ---

  /** 列出当前用户在工作区内置顶的快捷聊天智能体；旧服务端 404 降级为空数组。 */
  async listChatPinnedAgents(
    opts?: { signal?: AbortSignal },
  ): Promise<ChatPinnedAgent[]> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>("/api/chat/pinned-agents", {
        signal: opts?.signal,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return [];
      throw err;
    }
    return parseWithFallback(
      raw,
      ChatPinnedAgentListSchema,
      EMPTY_CHAT_PINNED_AGENT_LIST,
      { endpoint: "GET /api/chat/pinned-agents" },
    );
  }

  /** 置顶智能体到聊天快捷栏。 */
  async pinChatAgent(agentId: string): Promise<ChatPinnedAgent> {
    const raw = await this.fetch<unknown>("/api/chat/pinned-agents", {
      method: "POST",
      body: JSON.stringify({ agent_id: agentId }),
    });
    return parseWithFallback(
      raw,
      ChatPinnedAgentSchema,
      EMPTY_CHAT_PINNED_AGENT,
      { endpoint: "POST /api/chat/pinned-agents" },
    );
  }

  /** 取消置顶智能体。 */
  async unpinChatAgent(agentId: string): Promise<void> {
    await this.fetch<void>(`/api/chat/pinned-agents/${agentId}`, {
      method: "DELETE",
    });
  }

  /** Live execution timeline for a task — used by the chat screen to
   *  render the "thinking → tool_use → tool_result → final text" trace
   *  beneath an in-flight assistant bubble. `task:message` WS events
   *  append to the same cache key in real time (see
   *  use-chat-session-realtime.ts). */
  async listTaskMessages(
    taskId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<TaskMessagePayload[]> {
    return this.fetchValidated(
      `/api/tasks/${taskId}/messages`,
      TaskMessageListSchema,
      EMPTY_TASK_MESSAGE_LIST,
      { ...opts, endpoint: "GET /api/tasks/:id/messages" },
    );
  }

  /** Per-run context receipt (`GET /api/tasks/:id/context-receipt`, MUL-9013). */
  async getTaskContextReceipt(
    taskId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<TaskContextReceiptResponse> {
    return this.fetchValidated(
      `/api/tasks/${taskId}/context-receipt`,
      TaskContextReceiptResponseSchema,
      EMPTY_TASK_CONTEXT_RECEIPT_RESPONSE,
      { ...opts, endpoint: "GET /api/tasks/:id/context-receipt" },
    );
  }

  /** Per-run token usage breakdown (`GET /api/tasks/:id/usage`). */
  async getTaskUsage(
    taskId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<TaskUsage[]> {
    const res = await this.fetchValidated(
      `/api/tasks/${taskId}/usage`,
      TaskUsageResponseSchema,
      EMPTY_TASK_USAGE_RESPONSE,
      { ...opts, endpoint: "GET /api/tasks/:id/usage" },
    );
    return res.usage;
  }

  /** Permanently purge persisted transcript messages (`DELETE /api/tasks/:id/messages`). */
  async purgeTaskTranscript(taskId: string): Promise<TaskTranscriptPurge> {
    const raw = await this.fetch<unknown>(`/api/tasks/${taskId}/messages`, {
      method: "DELETE",
    });
    return parseWithFallback(
      raw,
      TaskTranscriptPurgeSchema,
      EMPTY_TASK_TRANSCRIPT_PURGE,
      { endpoint: "DELETE /api/tasks/:id/messages" },
    );
  }

  // --- Autopilots ---
  //
  // Mirror packages/core/api/client.ts:3499-3560. List/detail/runs are
  // workspace-scoped via the X-Workspace-Slug header (fetch adds it); runs
  // and the list parse through core schemas (drift defense), detail through
  // the mobile-local AutopilotDetailSchema.

  async listAutopilots(
    params?: { status?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<ListAutopilotsResponse> {
    const search = new URLSearchParams();
    if (params?.status) search.set("status", params.status);
    const qs = search.toString();
    return this.fetchValidated(
      `/api/autopilots${qs ? `?${qs}` : ""}`,
      ListAutopilotsResponseSchema,
      EMPTY_LIST_AUTOPILOTS_RESPONSE as ListAutopilotsResponse,
      { ...opts, endpoint: "GET /api/autopilots" },
    );
  }

  async getAutopilot(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<GetAutopilotResponse> {
    const parsed = await this.fetchValidated(
      `/api/autopilots/${id}`,
      AutopilotDetailSchema,
      // Fallback shape matches what the detail screen reads before data
      // lands; triggers default to [] so "no triggers" renders, not a crash.
      EMPTY_AUTOPILOT_DETAIL,
      { ...opts, endpoint: "GET /api/autopilots/:id" },
    );
    return parsed as unknown as GetAutopilotResponse;
  }

  // PATCH response is not consumed by the UI (optimistic patch + invalidate
  // on settle), so a raw fetch follows the write-endpoint rule — a malformed
  // response surfaces naturally and rolls the optimistic patch back.
  async updateAutopilot(
    id: string,
    data: UpdateAutopilotRequest,
  ): Promise<Autopilot> {
    return this.fetch<Autopilot>(`/api/autopilots/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  // Grant/revoke explicit write access. Mirror
  // packages/core/api/client.ts:3536-3546. Both return the full updated
  // collaborator list — parsed through the drift-safe schema so a stray
  // payload degrades to an empty list instead of a crash (the detail invalidate
  // on settle is authoritative anyway).
  async grantAutopilotAccess(
    id: string,
    userId: string,
  ): Promise<AutopilotCollaboratorsResponse> {
    return this.fetchValidatedWith(
      `/api/autopilots/${id}/collaborators`,
      AutopilotCollaboratorsResponseSchema,
      EMPTY_AUTOPILOT_COLLABORATORS as unknown as AutopilotCollaboratorsResponse,
      { method: "POST", body: JSON.stringify({ user_id: userId }) },
      { endpoint: "POST /api/autopilots/:id/collaborators" },
    );
  }

  async revokeAutopilotAccess(
    id: string,
    userId: string,
  ): Promise<AutopilotCollaboratorsResponse> {
    return this.fetchValidatedWith(
      `/api/autopilots/${id}/collaborators/${userId}`,
      AutopilotCollaboratorsResponseSchema,
      EMPTY_AUTOPILOT_COLLABORATORS as unknown as AutopilotCollaboratorsResponse,
      { method: "DELETE" },
      { endpoint: "DELETE /api/autopilots/:id/collaborators/:userId" },
    );
  }

  // Webhook deliveries — mirror packages/core/api/client.ts:3614-3668. List
  // is slim (no raw_body / selected_headers / response_body); detail returns
  // the full row. Both parse through a lenient schema so an unknown server
  // status degrades to a generic row instead of dropping the list.
  async listAutopilotDeliveries(
    autopilotId: string,
    params?: { limit?: number; offset?: number },
    opts?: { signal?: AbortSignal },
  ): Promise<ListWebhookDeliveriesResponse> {
    const search = new URLSearchParams();
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.offset) search.set("offset", String(params.offset));
    const qs = search.toString();
    return this.fetchValidated(
      `/api/autopilots/${autopilotId}/deliveries${qs ? `?${qs}` : ""}`,
      ListWebhookDeliveriesResponseSchema,
      EMPTY_LIST_WEBHOOK_DELIVERIES_RESPONSE as unknown as ListWebhookDeliveriesResponse,
      { ...opts, endpoint: "GET /api/autopilots/:id/deliveries" },
    );
  }

  async getAutopilotDelivery(
    autopilotId: string,
    deliveryId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<WebhookDelivery> {
    return this.fetchValidatedWith(
      `/api/autopilots/${autopilotId}/deliveries/${deliveryId}`,
      WebhookDeliverySchema,
      {
        ...FALLBACK_WEBHOOK_DELIVERY,
        id: deliveryId,
        autopilot_id: autopilotId,
      },
      { signal: opts?.signal },
      { endpoint: "GET /api/autopilots/:id/deliveries/:deliveryId" },
    );
  }

  // Replay creates a NEW delivery row referencing the original via
  // `replayed_from_delivery_id`. The server is the source of truth on
  // replayability (400 for signature-invalid / rejected) — the UI keeps the
  // button disabled for those rows, but errors surface naturally.
  async replayAutopilotDelivery(
    autopilotId: string,
    deliveryId: string,
  ): Promise<WebhookDelivery> {
    return this.fetchValidatedWith(
      `/api/autopilots/${autopilotId}/deliveries/${deliveryId}/replay`,
      WebhookDeliverySchema,
      {
        ...FALLBACK_WEBHOOK_DELIVERY,
        autopilot_id: autopilotId,
        replayed_from_delivery_id: deliveryId,
      },
      { method: "POST" },
      { endpoint: "POST /api/autopilots/:id/deliveries/:deliveryId/replay" },
    );
  }

  async listAutopilotRuns(
    id: string,
    params?: { limit?: number; offset?: number },
    opts?: { signal?: AbortSignal },
  ): Promise<ListAutopilotRunsResponse> {
    const search = new URLSearchParams();
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.offset) search.set("offset", String(params.offset));
    const qs = search.toString();
    return this.fetchValidated(
      `/api/autopilots/${id}/runs${qs ? `?${qs}` : ""}`,
      ListAutopilotRunsResponseSchema,
      EMPTY_LIST_AUTOPILOT_RUNS_RESPONSE,
      { ...opts, endpoint: "GET /api/autopilots/:id/runs" },
    );
  }

  // Returns a single run including its full trigger_payload. List responses
  // omit trigger_payload to keep them small (a webhook envelope can be up
  // to 256 KiB × limit rows), so the run-detail view fetches on demand.
  async getAutopilotRun(
    autopilotId: string,
    runId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<AutopilotRun> {
    return this.fetchValidatedWith(
      `/api/autopilots/${autopilotId}/runs/${runId}`,
      AutopilotRunSchema,
      FALLBACK_AUTOPILOT_RUN,
      { method: "GET" },
      { ...opts, endpoint: "GET /api/autopilots/:id/runs/:runId" },
    );
  }

  // Manual "run now" returns 200 even when admission blocks the run (status
  // skipped/failed) — the UI branches on status/reason_code to avoid a
  // false-success toast (MUL-4525), so the response must be schema-parsed.
  async triggerAutopilot(id: string): Promise<AutopilotRun> {
    return this.fetchValidatedWith(
      `/api/autopilots/${id}/trigger`,
      AutopilotRunSchema,
      FALLBACK_AUTOPILOT_RUN,
      { method: "POST" },
      { endpoint: "POST /api/autopilots/:id/trigger" },
    );
  }

  // Create/delete/trigger/rotate endpoints — mirror
  // packages/core/api/client.ts:3528-3631. Write endpoints follow the
  // write-endpoint rule (raw fetch — a malformed response surfaces
  // naturally). createAutopilot's response id drives the follow-up trigger
  // create, so it's captured raw like core.
  async createAutopilot(
    data: CreateAutopilotRequest,
  ): Promise<Autopilot> {
    return this.fetch<Autopilot>("/api/autopilots", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  async deleteAutopilot(id: string): Promise<void> {
    await this.fetch<void>(`/api/autopilots/${id}`, { method: "DELETE" });
  }

  // Trigger create/update responses are not consumed by the UI (the detail
  // query refetch on settle is authoritative) — raw fetch per the
  // write-endpoint rule.
  async createAutopilotTrigger(
    autopilotId: string,
    data: CreateAutopilotTriggerRequest,
  ): Promise<AutopilotTrigger> {
    return this.fetch<AutopilotTrigger>(
      `/api/autopilots/${autopilotId}/triggers`,
      { method: "POST", body: JSON.stringify(data) },
    );
  }

  async updateAutopilotTrigger(
    autopilotId: string,
    triggerId: string,
    data: UpdateAutopilotTriggerRequest,
  ): Promise<AutopilotTrigger> {
    return this.fetch<AutopilotTrigger>(
      `/api/autopilots/${autopilotId}/triggers/${triggerId}`,
      { method: "PATCH", body: JSON.stringify(data) },
    );
  }

  async deleteAutopilotTrigger(
    autopilotId: string,
    triggerId: string,
  ): Promise<void> {
    await this.fetch<void>(
      `/api/autopilots/${autopilotId}/triggers/${triggerId}`,
      { method: "DELETE" },
    );
  }

  // Rotate returns the updated trigger carrying the NEW webhook token/url,
  // which the UI surfaces to the user right after rotation — parse it
  // through the mobile-local trigger schema so a drifted body degrades to
  // a generic row (id === "" detectable) instead of a crash.
  async rotateAutopilotWebhookToken(
    autopilotId: string,
    triggerId: string,
  ): Promise<AutopilotTrigger> {
    return this.fetchValidatedWith(
      `/api/autopilots/${autopilotId}/triggers/${triggerId}/rotate-webhook-token`,
      AutopilotTriggerSchema,
      EMPTY_AUTOPILOT_TRIGGER,
      { method: "POST" },
      {
        endpoint:
          "POST /api/autopilots/:id/triggers/:triggerId/rotate-webhook-token",
      },
    );
  }

  // Schedule-form pre-validation. The server answers with 400 for a
  // rejected cron expression / timezone — callers surface the classified
  // rejection (invalid_cron vs invalid_timezone) before the trigger POST.
  async cronPreview(
    params: { expr: string; tz: string },
  ): Promise<CronPreviewResponse> {
    const search = new URLSearchParams();
    search.set("expr", params.expr);
    search.set("tz", params.tz);
    return this.fetchValidated(
      `/api/autopilots/cron-preview?${search}`,
      CronPreviewResponseSchema,
      EMPTY_CRON_PREVIEW_RESPONSE,
      { endpoint: "GET /api/autopilots/cron-preview" },
    );
  }

  // --- Pins ---
  //
  // Pin metadata only — title / status / icon for each row come from
  // `issueDetailOptions` / `projectDetailOptions` on the consumer side.
  // Endpoints mirror packages/core/api/client.ts:1551-1572.

  async listPins(opts?: { signal?: AbortSignal }): Promise<PinnedItem[]> {
    // `include=view` is the server's capability opt-in (pin.go:69-76): view
    // pins are WITHHELD from clients that do not declare they understand the
    // type, because a client that mis-classifies one as an issue fetches its
    // detail, 404s, and permanently unpins it. Mobile now parses and renders
    // `view` pins, so it must ask for them — without this the pin exists on
    // the server but is invisible in the app, which is how the pinned list
    // silently lost every view pin. Mirrors web client.ts:3417.
    return this.fetchValidated(
      "/api/pins?include=view",
      PinListSchema,
      EMPTY_PIN_LIST,
      { ...opts, endpoint: "listPins" },
    );
  }

  async createPin(data: {
    item_type: PinnedItemType;
    item_id: string;
  }): Promise<PinnedItem> {
    return this.fetchValidatedWith(
      "/api/pins",
      PinnedItemSchema,
      // Mirror EMPTY_PIN_LIST element shape — onSuccess uses the returned
      // pin's id/position so a stub with empty id is detectable downstream.
      {
        id: "",
        workspace_id: "",
        user_id: "",
        item_type: data.item_type,
        item_id: data.item_id,
        position: 0,
        created_at: "",
      },
      { method: "POST", body: JSON.stringify(data) },
      { endpoint: "createPin" },
    );
  }

  async deletePin(itemType: PinnedItemType, itemId: string): Promise<void> {
    await this.fetch<void>(`/api/pins/${itemType}/${itemId}`, {
      method: "DELETE",
    });
  }

  async reorderPins(data: ReorderPinsRequest): Promise<void> {
    await this.fetch<void>("/api/pins/reorder", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  // --- File Upload ---

  /**
   * Multipart-stream a file to `/api/upload-file`. Mirrors the web
   * implementation in `packages/core/api/client.ts:uploadFile` but with the
   * RN-shaped `FileAsset` instead of a browser `File`. The fetch FormData
   * polyfill recognises `{ uri, name, type }` and reads the file off disk.
   *
   * `opts.issueId` / `opts.commentId` link the attachment record. Pass
   * `issueId` when uploading from a comment composer / reply input; leave
   * both empty when uploading from a not-yet-created issue (the attachment
   * is hooked to the issue once it's created — same flow as web).
   *
   * Does NOT use `this.fetch` because:
   *   - FormData must not have a `Content-Type` header preset (the browser /
   *     RN fetch needs to set the multipart boundary itself).
   *   - `this.fetch` hard-codes `application/json`.
   *
   * So we re-implement the auth + slug + logging shell inline.
   */
  /**
   * Uploads an attachment via presigned direct upload (`presign → PUT →
   * complete`), automatically falling back to legacy multipart
   * `/api/upload-file` ONLY when the server explicitly declines direct-upload
   * capability (404 / 405 / 501 `attachment_presign_unsupported`) or when a
   * virtual URI has unknown byte size before any bytes leave the device.
   */
  async uploadFile(
    asset: FileAsset,
    opts?: { issueId?: string; commentId?: string; chatSessionId?: string },
    signal?: AbortSignal,
  ): Promise<Attachment> {
    try {
      return await this.uploadFileDirect(asset, opts, signal);
    } catch (err) {
      if (!(err instanceof DirectUploadUnavailableError)) throw err;
      console.log("[api] direct upload unavailable; using multipart endpoint", {
        reason: err.message,
      });
    }
    return this.uploadFileMultipart(asset, opts, signal);
  }

  private async uploadFileDirect(
    asset: FileAsset,
    opts: { issueId?: string; commentId?: string; chatSessionId?: string } | undefined,
    signal: AbortSignal | undefined,
  ): Promise<Attachment> {
    const sizeBytes = resolveUploadSizeBytes(asset.size, () =>
      this.directUploadSizeProbe(asset.uri),
    );
    if (sizeBytes === null) {
      throw new DirectUploadUnavailableError("file size unknown");
    }
    const presign = await this.presignAttachmentUpload(
      asset,
      sizeBytes,
      opts,
      signal,
    );
    await this.putAttachmentObject(presign, asset, sizeBytes, signal);
    return this.completeAttachmentUpload(presign.attachment_id, signal);
  }

  private async presignAttachmentUpload(
    asset: FileAsset,
    sizeBytes: number,
    opts: { issueId?: string; commentId?: string; chatSessionId?: string } | undefined,
    signal: AbortSignal | undefined,
  ): Promise<AttachmentPresignUpload> {
    const body: Record<string, unknown> = {
      filename: asset.name,
      content_type: asset.type || "application/octet-stream",
      size_bytes: sizeBytes,
    };
    if (opts?.issueId) body.issue_id = opts.issueId;
    if (opts?.commentId) body.comment_id = opts.commentId;
    if (opts?.chatSessionId) body.chat_session_id = opts.chatSessionId;

    const path = "/api/attachments/presign-upload";
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(path, {
        method: "POST",
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (directUploadFallsBack(err.status, err.body)) {
          throw new DirectUploadUnavailableError(`${err.status} from ${path}`);
        }
        throw err;
      }
      if (isAbortError(err) || signal?.aborted) throw err;
      if (err instanceof SyntaxError) {
        console.warn("[api] presigned upload response was not JSON");
        throw new Error("Malformed presigned upload response from the server");
      }
      throw err;
    }

    const validated = validatePresignUploadResponse(raw);
    if (!validated.ok) {
      console.warn("[api] malformed presigned upload response", {
        issues: validated.issues,
      });
      throw new Error(validated.message);
    }
    return validated.data;
  }

  /**
   * Streams the file directly to object storage without any Multica auth,
   * cookie, or workspace headers, and never logs or interpolates `upload_url`.
   */
  private async putAttachmentObject(
    presign: AttachmentPresignUpload,
    asset: FileAsset,
    sizeBytes: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const headers = filterPresignPutHeaders(presign.headers);
    const rid = createRequestId();
    const start = Date.now();
    console.log("[api] → PUT object storage", { rid, bytes: sizeBytes });

    let status: number;
    try {
      const result = await this.directUploadPut({
        uploadUrl: presign.upload_url,
        fileUri: asset.uri,
        headers,
        signal,
      });
      status = result.status;
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      console.error("[api] ← PUT object storage failed", {
        rid,
        duration: `${Date.now() - start}ms`,
      });
      throw new Error(
        "Upload to storage failed: the request could not be completed",
      );
    }

    if (status < 200 || status >= 300) {
      console.error(`[api] ← ${status} PUT object storage`, {
        rid,
        duration: `${Date.now() - start}ms`,
      });
      throw new Error(`Upload to storage failed: ${status}`);
    }
    console.log(`[api] ← ${status} PUT object storage`, {
      rid,
      duration: `${Date.now() - start}ms`,
    });
  }

  /**
   * Publishes the staged object. Idempotent: retries transport failures and
   * 5xx up to 3 times with linear backoff; 4xx fails immediately.
   */
  private async completeAttachmentUpload(
    attachmentId: string,
    signal: AbortSignal | undefined,
  ): Promise<Attachment> {
    const path = `/api/attachments/${encodeURIComponent(attachmentId)}/complete-upload`;
    let lastError: unknown;

    for (let attempt = 1; attempt <= COMPLETE_UPLOAD_ATTEMPTS; attempt += 1) {
      if (attempt > 1) {
        await delayAbortable(COMPLETE_UPLOAD_RETRY_MS * (attempt - 1), signal);
      }
      try {
        const raw = await this.fetch<unknown>(path, { method: "POST", signal });
        const parsed = AttachmentSchema.safeParse(raw);
        if (!parsed.success || !parsed.data.id) {
          throw new Error(
            "complete-upload response did not name the attachment",
          );
        }
        return parsed.data;
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) throw err;
        if (!isCompleteUploadRetryable(err)) throw err;
        lastError = err;
        console.warn("[api] complete-upload failed; retrying", {
          attempt,
          status: err instanceof ApiError ? err.status : "network",
        });
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Upload could not be completed");
  }

  /** Legacy whole-file-through-the-API multipart upload fallback. */
  private async uploadFileMultipart(
    asset: FileAsset,
    opts?: { issueId?: string; commentId?: string; chatSessionId?: string },
    signal?: AbortSignal,
  ): Promise<Attachment> {
    const rid = createRequestId();
    const start = Date.now();
    const path = "/api/upload-file";

    const headers: Record<string, string> = {
      // No Content-Type — let fetch set the multipart boundary.
      ...clientIdentityHeaders(this.options.identity ?? {}),
      "X-Request-ID": rid,
    };
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    const formData = new FormData();
    // RN's FormData accepts `{ uri, name, type }` as the file value.
    // `as never` quiets TS (the global FormData type expects `Blob | string`).
    formData.append(
      "file",
      { uri: asset.uri, name: asset.name, type: asset.type } as never,
    );
    if (opts?.issueId) formData.append("issue_id", opts.issueId);
    if (opts?.commentId) formData.append("comment_id", opts.commentId);
    if (opts?.chatSessionId) formData.append("chat_session_id", opts.chatSessionId);

    console.log(`[api] → POST ${path}`, { rid, filename: asset.name });

    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "POST",
      headers,
      body: formData,
      signal,
    });
    const duration = Date.now() - start;

    if (!res.ok) {
      if (res.status === 401) this.options.onUnauthorized?.();
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        body = undefined;
      }
      const message =
        (body && typeof body === "object" && "message" in body
          ? String((body as { message: unknown }).message)
          : null) ?? `Upload failed: ${res.status}`;
      console.error(`[api] ← ${res.status} ${path}`, {
        rid,
        duration: `${duration}ms`,
        error: message,
      });
      throw new ApiError(message, res.status, body);
    }

    console.log(`[api] ← ${res.status} ${path}`, {
      rid,
      duration: `${duration}ms`,
    });

    // Strict validation: parseWithFallback's silent-fallback pattern doesn't
    // fit here — an attachment without a `url` would be inserted into the
    // user's text as `![](undefined)`. Throw on shape mismatch so the
    // caller's Alert path fires instead of letting a broken link land in
    // the editor.
    const json: unknown = await res.json();
    const parsed = AttachmentSchema.safeParse(json);
    if (!parsed.success) {
      console.error(`[api] ← shape mismatch ${path}`, {
        rid,
        error: parsed.error.message,
      });
      throw new ApiError("Upload response invalid", res.status, json);
    }
    return parsed.data;
  }

  // --- File Download ---

  /**
   * Download an attachment to the app cache using the *current* session auth.
   *
   * Replaces the historic `Linking.openURL` handoff (MYS-270): opening the
   * signed `download_url` in the external browser sent no `Authorization`
   * header, so the server rejected it with `missing authorization`. This does
   * the GET in-app with `Bearer` + workspace slug attached and writes the bytes
   * to a cache file via expo-file-system, so the token never reaches a browser
   * tab or a log line.
   *
   * `rawUrl` may be server-relative (`/api/attachments/<id>/download`) or an
   * already-absolute presigned/CloudFront URL; relative paths are resolved
   * against the current runtime API base. The saved filename is derived from
   * `filename` and sanitized to a single safe cache basename.
   *
   * Throws `ApiError` on any failure (bad URL, non-2xx status — including the
   * 401 `missing authorization` the browser path used to hit — or a native
   * download error).
   */
  // --- Personal access tokens ---
  //
  // Account-level (not workspace-scoped), mirrors
  // packages/core/api/client.ts:2606-2619. The list is read through the
  // validated rail so a drifted row degrades to blank metadata instead of a
  // crash; create parses the response (it carries the full token, shown once
  // and never cached) and revoke is a raw DELETE.

  async listPersonalAccessTokens(
    opts?: { signal?: AbortSignal },
  ): Promise<PersonalAccessToken[]> {
    return this.fetchValidated(
      "/api/tokens",
      PersonalAccessTokenListSchema,
      [],
      { ...opts, endpoint: "GET /api/tokens" },
    );
  }

  async createPersonalAccessToken(
    data: CreatePersonalAccessTokenRequest,
  ): Promise<CreatePersonalAccessTokenResponse> {
    return this.fetchValidatedWith(
      "/api/tokens",
      CreatePersonalAccessTokenResponseSchema,
      { id: "", name: "", token_prefix: "", expires_at: null, last_used_at: null, created_at: "", token: "" },
      { method: "POST", body: JSON.stringify(data) },
      { endpoint: "POST /api/tokens" },
    );
  }

  async revokePersonalAccessToken(id: string): Promise<void> {
    await this.fetch<void>(
      `/api/tokens/${id}`,
      { method: "DELETE" },
    );
  }

  // --- Multica MCP OAuth 2.1 & Call Logs (v0.17.4-myswy.2) ---

  async getMcpOAuthClientInfo(
    params: {
      client_id: string;
      redirect_uri: string;
      resource?: string;
      scope?: string;
    },
    opts?: { signal?: AbortSignal },
  ): Promise<McpOAuthClientInfo> {
    const query = new URLSearchParams({
      client_id: params.client_id,
      redirect_uri: params.redirect_uri,
    });
    if (params.resource) query.set("resource", params.resource);
    if (params.scope) query.set("scope", params.scope);
    const raw = await this.fetch<unknown>(
      `/api/oauth/mcp/client?${query.toString()}`,
      { signal: opts?.signal },
    );
    const parsed = McpOAuthClientInfoSchema.safeParse(raw);
    if (!parsed.success || !parsed.data.client_id || !parsed.data.redirect_uri) {
      throw new Error("Malformed response from GET /api/oauth/mcp/client");
    }
    return parsed.data;
  }

  async authorizeMcpOAuth(
    data: AuthorizeMcpOAuthRequest,
  ): Promise<AuthorizeMcpOAuthResponse> {
    const raw = await this.fetch<unknown>("/api/oauth/mcp/authorize", {
      method: "POST",
      body: JSON.stringify(data),
    });
    const parsed = AuthorizeMcpOAuthResponseSchema.safeParse(raw);
    if (!parsed.success || !parsed.data.redirect_to) {
      throw new Error("Malformed response from POST /api/oauth/mcp/authorize");
    }
    return parsed.data;
  }

  async listMcpOAuthGrants(opts?: {
    signal?: AbortSignal;
  }): Promise<McpOAuthGrant[]> {
    return this.fetchValidated(
      "/api/oauth/mcp/grants",
      McpOAuthGrantListSchema,
      EMPTY_MCP_OAUTH_GRANT_LIST,
      { ...opts, endpoint: "GET /api/oauth/mcp/grants" },
    );
  }

  async revokeMcpOAuthGrant(id: string): Promise<void> {
    await this.fetch<void>(`/api/oauth/mcp/grants/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  async listMcpCallLogs(
    params?: ListMcpCallLogsParams,
    opts?: { signal?: AbortSignal },
  ): Promise<ListMcpCallLogsResponse> {
    const query = new URLSearchParams();
    if (params?.scope) query.set("scope", params.scope);
    if (params?.action && params.action !== "all") {
      query.set("action", params.action);
    }
    if (params?.status && params.status !== "all") {
      query.set("status", params.status);
    }
    if (params?.client) query.set("client", params.client);
    if (params?.comment_id) query.set("comment_id", params.comment_id);
    if (params?.before) query.set("before", params.before);
    if (params?.include_clients === false) {
      query.set("include_clients", "false");
    }
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    const path = qs ? `/api/mcp/logs?${qs}` : "/api/mcp/logs";
    return this.fetchValidated(
      path,
      ListMcpCallLogsResponseSchema,
      EMPTY_LIST_MCP_CALL_LOGS_RESPONSE,
      { ...opts, endpoint: "GET /api/mcp/logs" },
    );
  }

  /**
   * Body of an attachment through the /content proxy — the mobile twin of
   * core's getAttachmentTextContent (packages/core/api/client.ts:2974). Used
   * by the HTML attachment inline preview; 413 (too large) maps to
   * PreviewTooLargeError and 415 (type not whitelisted) to
   * PreviewUnsupportedError — typed twins of core's so UI can render the
   * specific fallback instead of generic failure.
   */
  async getAttachmentTextContent(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<{ text: string; originalContentType: string }> {
    const rid = createRequestId();
    const path = `/api/attachments/${id}/content`;
    const headers: Record<string, string> = {};
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    let res: Response;
    try {
      res = await fetch(`${getApiBaseUrl()}${path}`, {
        method: "GET",
        headers,
        signal: opts?.signal,
      });
    } catch (err) {
      console.warn(`[api] ← FAILED ${path}`, {
        rid,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new ApiError(
        err instanceof Error ? err.message : "Attachment content fetch failed",
        0,
      );
    }
    if (!res.ok) {
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        body = undefined;
      }
      // The server's error envelope is `{"error": "..."}` (writeError /
      // writeErrorCode in server/internal/handler/handler.go:467-477).
      // Reading only `message` left every failure rendering as a bare status
      // — "400 " with an empty statusText over HTTP/2 — so the handler's
      // actual sentence never reached the user. `message` is still checked
      // first for any endpoint that returns that shape instead.
      const bodyRecord =
        body && typeof body === "object" ? (body as Record<string, unknown>) : null;
      const message =
        (bodyRecord && typeof bodyRecord.message === "string"
          ? bodyRecord.message
          : null) ??
        (bodyRecord && typeof bodyRecord.error === "string" ? bodyRecord.error : null) ??
        (res.statusText ? `${res.status} ${res.statusText}` : `HTTP ${res.status}`);
      console.warn(`[api] ← ${res.status} ${path}`, { rid, error: message });
      if (res.status === 413) throw new PreviewTooLargeError();
      if (res.status === 415) throw new PreviewUnsupportedError();
      throw new ApiError(message, res.status, body);
    }
    return {
      text: await res.text(),
      originalContentType: res.headers.get("X-Original-Content-Type") ?? "",
    };
  }

  async downloadFile(rawUrl: string, filename: string): Promise<LocalDownload> {
    const absUrl = resolveAttachmentUrl(rawUrl);
    if (!absUrl) {
      throw new ApiError("Attachment download URL is unavailable", 0);
    }

    const headers: Record<string, string> = {};
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    const safeName = sanitizeBasename(filename) || "download";
    const start = Date.now();
    console.log(`[api] → GET ${absUrl}`, { rid: createRequestId() });

    try {
      const destination = new File(Paths.cache, safeName);
      const file = await File.downloadFileAsync(absUrl, destination, {
        headers,
        idempotent: true,
      });
      console.log(`[api] ← saved ${file.name}`, {
        duration: `${Date.now() - start}ms`,
      });
      return { uri: file.uri, name: safeName };
    } catch (err) {
      console.error(`[api] ← DOWNLOAD FAILED ${absUrl}`, {
        duration: `${Date.now() - start}ms`,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new ApiError(
        err instanceof Error ? err.message : "Attachment download failed",
        0,
      );
    }
  }

  /**
   * Fetches an authenticated binary attachment (e.g. `.docx`) into memory with
   * an upfront compressed-size ceiling so oversized archives fail fast with
   * `PreviewTooLargeError` before touching ZIP/DOCX parsing.
   */
  async getAttachmentBinary(
    rawUrl: string,
    opts?: { signal?: AbortSignal; maxBytes?: number },
  ): Promise<ArrayBuffer> {
    const absUrl = resolveAttachmentUrl(rawUrl);
    if (!absUrl) {
      throw new ApiError("Attachment download URL is unavailable", 0);
    }
    const maxBytes = opts?.maxBytes ?? 20 * 1024 * 1024;
    const headers: Record<string, string> = {};
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const slug = getCurrentSlug();
    if (slug) headers["X-Workspace-Slug"] = slug;

    const res = await fetch(absUrl, {
      method: "GET",
      headers,
      signal: opts?.signal,
    });
    if (!res.ok) {
      if (res.status === 413) throw new PreviewTooLargeError();
      if (res.status === 415) throw new PreviewUnsupportedError();
      throw new ApiError(`HTTP ${res.status}`, res.status);
    }
    const contentLength = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new PreviewTooLargeError();
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new PreviewTooLargeError();
    }
    return buffer;
  }

  /**
   * Progress-tracked, cancellable authenticated download — the download
   * manager's engine. `downloadFile` above keeps its fire-and-forget
   * semantics for callers that only need the bytes; this variant wraps
   * `expo-file-system/legacy`'s `createDownloadResumable` so the caller can
   * render progress and abort mid-flight.
   *
   * Returns `null` when `rawUrl` can't be resolved to an absolute URL (same
   * gate as `downloadFile`). `onProgress` fires with the byte counters the
   * native stack reports (`-1` expected when the server sends no
   * Content-Length). The returned `cancel()` aborts the native task; the
   * `done` promise then rejects with `DownloadCancelledError` — never an
   * `ApiError`, so history records the cancel as its own state.
   */
  createDownloadTask(
    rawUrl: string,
    filename: string,
    onProgress?: (data: {
      totalBytesWritten: number;
      totalBytesExpectedToWrite: number;
    }) => void,
    opts?: { authenticated?: boolean; cacheKey?: string },
  ): { done: Promise<LocalDownload>; cancel: () => void } | null {
    const absUrl = resolveAttachmentUrl(rawUrl);
    if (!absUrl) return null;

    const headers: Record<string, string> = {};
    if (opts?.authenticated !== false) {
      if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
      const slug = getCurrentSlug();
      if (slug) headers["X-Workspace-Slug"] = slug;
    }

    const safeName = sanitizeBasename(filename) || "download";
    const directory = opts?.cacheKey
      ? new Directory(Paths.cache, downloadCacheDirectoryName(opts.cacheKey))
      : undefined;
    const destination = new File(directory ?? Paths.cache, safeName).uri;
    const cleanup = () => {
      try {
        if (directory?.exists) directory.delete();
      } catch {
        // Download failure is more useful than a cache cleanup failure.
      }
    };
    const start = Date.now();
    console.log(`[api] → GET ${absUrl}`, { rid: createRequestId() });

    let resumable: ReturnType<typeof LegacyFileSystem.createDownloadResumable>;
    let transfer: ReturnType<typeof resumable.downloadAsync>;
    try {
      directory?.create({ idempotent: true });
      resumable = LegacyFileSystem.createDownloadResumable(
        absUrl,
        destination,
        { headers },
        (data) => onProgress?.(data),
      );
      transfer = resumable.downloadAsync();
    } catch (err) {
      cleanup();
      throw err;
    }
    let cancelled = false;

    const done = transfer
      .then((result) => {
        // `undefined` is the native contract for an aborted task.
        if (cancelled || !result) throw new DownloadCancelledError();
        // The native resumable downloader writes the response body verbatim,
        // so a non-2xx reply (e.g. 401/404 JSON) would otherwise be saved as
        // a "successful" file and handed to the share/installer sheet — the
        // corrupt-40-byte-attachment bug. Surface the HTTP status instead.
        const status = (result as { status?: number }).status;
        if (status != null && (status < 200 || status >= 300)) {
          console.error(`[api] ← DOWNLOAD HTTP ${status} ${absUrl}`);
          throw new ApiError(`Failed to download (HTTP ${status})`, status);
        }
        console.log(`[api] ← saved ${result.uri}`, {
          duration: `${Date.now() - start}ms`,
        });
        return { uri: result.uri, name: safeName };
      })
      .catch((err: unknown) => {
        cleanup();
        if (err instanceof DownloadCancelledError) throw err;
        console.error(`[api] ← DOWNLOAD FAILED ${absUrl}`, {
          duration: `${Date.now() - start}ms`,
          error: err instanceof Error ? err.message : String(err),
        });
        throw new ApiError(
          err instanceof Error ? err.message : "Attachment download failed",
          0,
        );
      });

    return {
      done,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        void resumable.cancelAsync().catch(() => {
          // The task may already have settled; nothing left to abort.
        });
      },
    };
  }

  // App config (iteration-99) — mirrors packages/core/api/client.ts:2237.
  // Once loaded at boot by web into @multica/core/config; mobile fetches it
  // lazily to gate flag-controlled surfaces. Workspace-independent, so no
  // workspace id param (and the auth header, when present, is just extra
  // context the endpoint ignores).
  async getConfig(): Promise<AppConfigResponse> {
    const raw = await this.fetch<unknown>("/api/config");
    return parseWithFallback(raw, AppConfigSchema, EMPTY_APP_CONFIG, {
      endpoint: "getConfig",
    });
  }

  // Plugins (iteration-99) — workspace Plugin catalog + installations,
  // mirroring packages/core/api/client.ts:2267-2445. 404s mean an older
  // backend with no catalog; web collapses those to the empty shape so the
  // page can show the "not available" state instead of crashing.
  async listPluginCatalog(workspaceId: string): Promise<PluginCatalogResponse> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/workspaces/${workspaceId}/plugins/catalog`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_PLUGIN_CATALOG;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      PluginCatalogResponseSchema,
      EMPTY_PLUGIN_CATALOG,
      { endpoint: "listPluginCatalog" },
    );
  }

  async listPluginInstallations(
    workspaceId: string,
  ): Promise<PluginInstallationListResponse> {
    let raw: unknown;
    try {
      raw = await this.fetch<unknown>(
        `/api/workspaces/${workspaceId}/plugins`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return EMPTY_PLUGIN_INSTALLATION_LIST;
      }
      throw error;
    }
    return parseWithFallback(
      raw,
      PluginInstallationListResponseSchema,
      EMPTY_PLUGIN_INSTALLATION_LIST,
      { endpoint: "listPluginInstallations" },
    );
  }

  async installPlugin(
    workspaceId: string,
    request: PluginReleaseRequest,
  ): Promise<PluginInstallation> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/plugins/install`,
      { method: "POST", body: JSON.stringify(request) },
    );
    return parseWithFallback(
      raw,
      PluginInstallationSchema,
      EMPTY_PLUGIN_INSTALLATION,
      { endpoint: "installPlugin" },
    );
  }

  async upgradePlugin(
    workspaceId: string,
    installationId: string,
    request: PluginReleaseRequest,
  ): Promise<PluginInstallation> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/plugins/${installationId}/upgrade`,
      { method: "POST", body: JSON.stringify(request) },
    );
    return parseWithFallback(
      raw,
      PluginInstallationSchema,
      EMPTY_PLUGIN_INSTALLATION,
      { endpoint: "upgradePlugin" },
    );
  }

  async setPluginEnabled(
    workspaceId: string,
    installationId: string,
    enabled: boolean,
    binding: PluginBindingRequest,
  ): Promise<PluginInstallation> {
    const action = enabled ? "enable" : "disable";
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/plugins/${installationId}/${action}`,
      { method: "POST", body: JSON.stringify(binding) },
    );
    return parseWithFallback(
      raw,
      PluginInstallationSchema,
      EMPTY_PLUGIN_INSTALLATION,
      { endpoint: `setPluginEnabled(${action})` },
    );
  }

  async rollbackPlugin(
    workspaceId: string,
    installationId: string,
    version: string,
  ): Promise<PluginInstallation> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/plugins/${installationId}/rollback`,
      { method: "POST", body: JSON.stringify({ version }) },
    );
    return parseWithFallback(
      raw,
      PluginInstallationSchema,
      EMPTY_PLUGIN_INSTALLATION,
      { endpoint: "rollbackPlugin" },
    );
  }

  async uninstallPlugin(workspaceId: string, installationId: string): Promise<void> {
    await this.fetch<void>(
      `/api/workspaces/${workspaceId}/plugins/${installationId}`,
      { method: "DELETE" },
    );
  }

  // Feedback (iteration-100) — global help/feedback alignment, mirroring web
  // packages/core/api/client.ts createFeedback. Server rejects (429 rate
  // limit, "message is required", etc.) throw ApiError so the feedback page
  // can surface the reason and let the user retry.
  async createFeedback(
    input: CreateFeedbackInput,
  ): Promise<CreateFeedbackResponse> {
    const raw = await this.fetch<unknown>("/api/feedback", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return parseWithFallback(
      raw,
      CreateFeedbackResponseSchema,
      EMPTY_FEEDBACK_RESPONSE,
      { endpoint: "createFeedback" },
    );
  }

  // --- Workspace Docs (v0.17.4-myswy.1 parity) ---
  private parseDocStrict(raw: unknown, endpoint: string): Doc {
    const parsed = parseWithFallback<Doc | null>(raw, DocSchema, null, {
      endpoint,
    });
    if (!parsed) throw new Error(`Malformed response from ${endpoint}`);
    return parsed;
  }

  private async writeDocFolder(
    path: string,
    method: string,
    data: unknown,
  ): Promise<DocFolder> {
    const raw = await this.fetch<unknown>(path, {
      method,
      body: JSON.stringify(data),
    });
    const folder = parseWithFallback<DocFolder | null>(
      raw,
      DocFolderSchema,
      null,
      { endpoint: `${method} ${path}` },
    );
    if (!folder) throw new Error("Malformed folder response");
    return folder;
  }

  async listDocTree(opts?: { signal?: AbortSignal }): Promise<DocTree> {
    return this.fetchValidated(
      "/api/docs",
      DocTreeSchema,
      EMPTY_DOC_TREE,
      { signal: opts?.signal, endpoint: "GET /api/docs" },
    );
  }

  async searchDocs(
    params: { q: string; limit?: number; offset?: number },
    opts?: { signal?: AbortSignal },
  ): Promise<SearchDocsResponse> {
    const search = new URLSearchParams({ q: params.q });
    if (params.limit !== undefined) search.set("limit", String(params.limit));
    if (params.offset !== undefined) search.set("offset", String(params.offset));
    return this.fetchValidated(
      `/api/docs/search?${search}`,
      DocSearchResponseSchema,
      EMPTY_DOC_SEARCH_RESPONSE,
      { signal: opts?.signal, endpoint: "GET /api/docs/search" },
    );
  }

  async getDoc(id: string, opts?: { signal?: AbortSignal }): Promise<Doc> {
    const raw = await this.fetch<unknown>(`/api/docs/${id}`, {
      signal: opts?.signal,
    });
    return this.parseDocStrict(raw, "GET /api/docs/{id}");
  }

  async createDoc({ folderId, ...data }: CreateDocRequest): Promise<Doc> {
    const raw = await this.fetch<unknown>("/api/docs", {
      method: "POST",
      body: JSON.stringify({ ...data, folder_id: folderId }),
    });
    return this.parseDocStrict(raw, "POST /api/docs");
  }

  async updateDoc(
    id: string,
    { baseRevision, actionRef, ...data }: UpdateDocRequest,
  ): Promise<Doc> {
    const raw = await this.fetch<unknown>(`/api/docs/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        ...data,
        base_revision: baseRevision,
        ...(actionRef !== undefined ? { action_ref: actionRef } : {}),
      }),
    });
    return this.parseDocStrict(raw, "PATCH /api/docs/{id}");
  }

  async moveDoc(
    id: string,
    folderId: string | null,
    visibility?: DocVisibility,
  ): Promise<DocSummary> {
    const raw = await this.fetch<unknown>(`/api/docs/${id}/move`, {
      method: "POST",
      body: JSON.stringify({
        folder_id: folderId,
        ...(visibility ? { visibility } : {}),
      }),
    });
    const doc = parseWithFallback<DocSummary | null>(
      raw,
      DocSummarySchema,
      null,
      { endpoint: "POST /api/docs/{id}/move" },
    );
    if (!doc) throw new Error("Malformed document response");
    return doc;
  }

  async deleteDoc(id: string): Promise<void> {
    await this.fetch<void>(`/api/docs/${id}`, { method: "DELETE" });
  }

  createDocFolder({ parentId, title, visibility }: CreateDocFolderRequest) {
    return this.writeDocFolder("/api/doc-folders", "POST", {
      parent_id: parentId ?? null,
      title,
      ...(visibility ? { visibility } : {}),
    });
  }

  renameDocFolder(id: string, title: string) {
    return this.writeDocFolder(`/api/doc-folders/${id}`, "PATCH", { title });
  }

  moveDocFolder(
    id: string,
    parentId: string | null,
    visibility?: DocVisibility,
  ) {
    return this.writeDocFolder(`/api/doc-folders/${id}/move`, "POST", {
      parent_id: parentId,
      ...(visibility ? { visibility } : {}),
    });
  }

  async deleteDocFolder(id: string): Promise<void> {
    await this.fetch<void>(`/api/doc-folders/${id}`, { method: "DELETE" });
  }

  async reorderDocTree({
    kind,
    parentId,
    visibility,
    orderedIds,
  }: ReorderDocTreeRequest): Promise<void> {
    await this.fetch<void>("/api/docs/reorder", {
      method: "POST",
      body: JSON.stringify({
        kind,
        parent_id: parentId,
        ...(visibility ? { visibility } : {}),
        ordered_ids: orderedIds,
      }),
    });
  }

  async listDocComments(
    docId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<DocComment[]> {
    const res = await this.fetchValidated(
      `/api/docs/${docId}/comments`,
      DocCommentListSchema,
      EMPTY_DOC_COMMENT_LIST,
      { signal: opts?.signal, endpoint: "GET /api/docs/{id}/comments" },
    );
    return res.comments;
  }

  async createDocComment(
    docId: string,
    data: CreateDocCommentRequest,
  ): Promise<DocComment> {
    const raw = await this.fetch<unknown>(`/api/docs/${docId}/comments`, {
      method: "POST",
      body: JSON.stringify({
        content: data.content,
        ...(data.parentId ? { parent_id: data.parentId } : {}),
        ...(data.anchorQuote !== undefined
          ? {
              anchor_quote: data.anchorQuote,
              anchor_prefix: data.anchorPrefix ?? "",
              anchor_suffix: data.anchorSuffix ?? "",
            }
          : {}),
      }),
    });
    return DocCommentSchema.parse(raw);
  }

  async setDocCommentResolved(
    docId: string,
    commentId: string,
    resolved: boolean,
  ): Promise<DocComment> {
    const raw = await this.fetch<unknown>(
      `/api/docs/${docId}/comments/${commentId}/${resolved ? "resolve" : "reopen"}`,
      { method: "POST" },
    );
    return DocCommentSchema.parse(raw);
  }

  async deleteDocComment(docId: string, commentId: string): Promise<void> {
    await this.fetch<void>(`/api/docs/${docId}/comments/${commentId}`, {
      method: "DELETE",
    });
  }

  async listDocTaskRuns(
    docId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<DocTaskRun[]> {
    const res = await this.fetchValidated(
      `/api/docs/${docId}/task-runs`,
      DocTaskRunListSchema,
      EMPTY_DOC_TASK_RUN_LIST,
      { signal: opts?.signal, endpoint: "GET /api/docs/{id}/task-runs" },
    );
    return res.tasks;
  }

  async listDocVersions(
    id: string,
    opts?: { signal?: AbortSignal },
  ): Promise<DocVersion[]> {
    const res = await this.fetchValidated(
      `/api/docs/${id}/versions`,
      DocVersionListSchema,
      EMPTY_DOC_VERSION_LIST,
      { signal: opts?.signal, endpoint: "GET /api/docs/{id}/versions" },
    );
    return res.versions;
  }

  async getDocVersion(
    id: string,
    number: number,
    opts?: { signal?: AbortSignal },
  ): Promise<DocVersion | null> {
    return this.fetchValidated<DocVersion | null>(
      `/api/docs/${id}/versions/${number}`,
      DocVersionSchema,
      null,
      { signal: opts?.signal, endpoint: "GET /api/docs/{id}/versions/{number}" },
    );
  }

  // ── Connected Apps, Native Lark / Feishu CLI, App Requests & Quota ──────

  async listComposioToolkits(opts?: {
    signal?: AbortSignal;
  }): Promise<ComposioToolkit[]> {
    return this.fetchValidated(
      "/api/integrations/composio/toolkits",
      ComposioToolkitListSchema,
      [],
      { signal: opts?.signal, endpoint: "GET /api/integrations/composio/toolkits" },
    );
  }

  async deleteComposioConnection(connectionId: string): Promise<void> {
    await this.fetch<void>(
      `/api/integrations/composio/connections/${connectionId}`,
      { method: "DELETE" },
    );
  }

  async getPersonalAppImpact(
    connectionId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<PersonalAppImpact> {
    return this.fetchValidated(
      `/api/integrations/composio/connections/${connectionId}/impact`,
      PersonalAppImpactSchema,
      EMPTY_PERSONAL_APP_IMPACT,
      {
        signal: opts?.signal,
        endpoint: "GET /api/integrations/composio/connections/:id/impact",
      },
    );
  }

  async getAppsOverview(opts?: {
    signal?: AbortSignal;
  }): Promise<AppsOverview> {
    return this.fetchValidated(
      "/api/apps",
      AppsOverviewSchema,
      EMPTY_APPS_OVERVIEW,
      { signal: opts?.signal, endpoint: "GET /api/apps" },
    );
  }

  async listAppCatalog(
    view?: "all",
    opts?: { signal?: AbortSignal },
  ): Promise<AppCatalogResponse> {
    return this.fetchValidated(
      `/api/apps/catalog${view ? `?view=${view}` : ""}`,
      AppCatalogResponseSchema,
      EMPTY_APP_CATALOG,
      { signal: opts?.signal, endpoint: "GET /api/apps/catalog" },
    );
  }

  async connectApp(
    scope: AppAccountScope,
    toolkitSlug: string,
    opts?: string | { returnTo?: string; desktop?: boolean },
  ): Promise<ComposioConnectInitResponse> {
    const returnTo = typeof opts === "string" ? opts : opts?.returnTo;
    const desktop = typeof opts === "object" ? opts?.desktop : undefined;
    const raw = await this.fetch<unknown>(`/api/apps/${scope}/connect`, {
      method: "POST",
      body: JSON.stringify({
        toolkit_slug: toolkitSlug,
        ...(returnTo ? { return_to: returnTo } : {}),
        ...(desktop ? { desktop: true } : {}),
      }),
    });
    const parsed = AppConnectInitSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Malformed response from POST /api/apps/${scope}/connect`);
    }
    return parsed.data;
  }

  async disconnectTeamApp(connectionId: string): Promise<void> {
    await this.fetch<void>(`/api/apps/team/connections/${connectionId}`, {
      method: "DELETE",
    });
  }

  async getTeamAppImpact(
    toolkitSlug: string,
    opts?: { signal?: AbortSignal },
  ): Promise<TeamAppImpact> {
    return this.fetchValidated(
      `/api/apps/team/impact?toolkit_slug=${encodeURIComponent(toolkitSlug)}`,
      TeamAppImpactSchema,
      EMPTY_TEAM_APP_IMPACT,
      { signal: opts?.signal, endpoint: "GET /api/apps/team/impact" },
    );
  }

  async requestTeamApp(toolkitSlug: string, agentId?: string): Promise<void> {
    await this.fetch<void>("/api/apps/team/requests", {
      method: "POST",
      body: JSON.stringify({
        toolkit_slug: toolkitSlug,
        ...(agentId ? { agent_id: agentId } : {}),
      }),
    });
  }

  async dismissTeamAppRequests(toolkitSlug: string): Promise<void> {
    await this.fetch<void>(
      `/api/apps/team/requests?toolkit_slug=${encodeURIComponent(toolkitSlug)}`,
      { method: "DELETE" },
    );
  }

  async updateAppSettings(body: {
    catalog_mode: AppCatalogMode;
    allowed_toolkits?: string[];
  }): Promise<{ catalog_mode: AppCatalogMode; allowed_toolkits: string[] } | null> {
    return this.fetchValidatedWith(
      "/api/apps/settings",
      AppSettingsResponseSchema,
      null,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
      { endpoint: "PUT /api/apps/settings" },
    );
  }

  async updateAppRules(
    toolkitSlug: string,
    scope: AppAccountScope,
    rules: { action_class: AppActionClass; policy: AppActionPolicy }[],
  ): Promise<{ rules: AppRule[] } | null> {
    return this.fetchValidatedWith(
      `/api/apps/rules?toolkit_slug=${encodeURIComponent(toolkitSlug)}&scope=${scope}`,
      AppRulesResponseSchema,
      null,
      {
        method: "PUT",
        body: JSON.stringify({ rules }),
      },
      { endpoint: "PUT /api/apps/rules" },
    );
  }

  async listAppActivity(
    toolkitSlug: string,
    scope: AppAccountScope,
    opts?: { signal?: AbortSignal },
  ): Promise<{ calls: AppToolCall[] }> {
    return this.fetchValidated(
      `/api/apps/activity?toolkit_slug=${encodeURIComponent(toolkitSlug)}&scope=${scope}`,
      AppActivityResponseSchema,
      EMPTY_APP_ACTIVITY,
      { signal: opts?.signal, endpoint: "GET /api/apps/activity" },
    );
  }

  // Native Lark / Feishu CLI app connect flow (MUL-11014)
  async getLarkAppDomains(opts?: {
    signal?: AbortSignal;
  }): Promise<LarkDomainsResponse> {
    return this.fetchValidated(
      "/api/apps/lark/domains",
      LarkDomainsResponseSchema,
      EMPTY_LARK_DOMAINS_RESPONSE,
      { signal: opts?.signal, endpoint: "GET /api/apps/lark/domains" },
    );
  }

  async beginLarkAppRegister(
    scope: AppAccountScope,
    brand: "feishu" | "lark",
  ): Promise<LarkRegisterBeginResponse> {
    const raw = await this.fetch<unknown>("/api/apps/lark/register/begin", {
      method: "POST",
      body: JSON.stringify({ scope, brand }),
    });
    const parsed = LarkRegisterBeginResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Malformed response from POST /api/apps/lark/register/begin");
    }
    return parsed.data;
  }

  async pollLarkAppRegister(
    scope: AppAccountScope,
    sessionToken: string,
  ): Promise<LarkRegisterPollResponse> {
    const raw = await this.fetch<unknown>("/api/apps/lark/register/poll", {
      method: "POST",
      body: JSON.stringify({ scope, session_token: sessionToken }),
    });
    const parsed = LarkRegisterPollResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Malformed response from POST /api/apps/lark/register/poll");
    }
    return parsed.data;
  }

  async saveLarkManualApp(
    scope: AppAccountScope,
    brand: "feishu" | "lark",
    appId: string,
    appSecret: string,
  ): Promise<LarkManualAppResponse> {
    const raw = await this.fetch<unknown>("/api/apps/lark/manual-app", {
      method: "POST",
      body: JSON.stringify({
        scope,
        brand,
        app_id: appId,
        app_secret: appSecret,
      }),
    });
    const parsed = LarkManualAppResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Malformed response from POST /api/apps/lark/manual-app");
    }
    return parsed.data;
  }

  async beginLarkAppAuth(
    scope: AppAccountScope,
    options?: {
      domains?: string[];
      scopes?: string[];
      replaceScopes?: boolean;
    },
  ): Promise<LarkAuthBeginResponse> {
    const raw = await this.fetch<unknown>("/api/apps/lark/auth/begin", {
      method: "POST",
      body: JSON.stringify({
        scope,
        ...(options?.domains ? { domains: options.domains } : {}),
        ...(options?.scopes ? { scopes: options.scopes } : {}),
        ...(options?.replaceScopes ? { replace_scopes: true } : {}),
      }),
    });
    const parsed = LarkAuthBeginResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Malformed response from POST /api/apps/lark/auth/begin");
    }
    return parsed.data;
  }

  async pollLarkAppAuth(
    scope: AppAccountScope,
    sessionToken: string,
  ): Promise<LarkAuthPollResponse> {
    const raw = await this.fetch<unknown>("/api/apps/lark/auth/poll", {
      method: "POST",
      body: JSON.stringify({ scope, session_token: sessionToken }),
    });
    const parsed = LarkAuthPollResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("Malformed response from POST /api/apps/lark/auth/poll");
    }
    return parsed.data;
  }

  async listAgentApps(
    agentId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<{ apps: AgentApp[] }> {
    return this.fetchValidated(
      `/api/agents/${agentId}/apps`,
      AgentAppsResponseSchema,
      EMPTY_AGENT_APPS,
      { signal: opts?.signal, endpoint: "GET /api/agents/:id/apps" },
    );
  }

  async updateAgentApps(
    agentId: string,
    body: UpdateAgentAppsRequest,
  ): Promise<{ apps: AgentApp[] } | null> {
    return this.fetchValidatedWith(
      `/api/agents/${agentId}/apps`,
      AgentAppsResponseSchema,
      null,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
      { endpoint: "PUT /api/agents/:id/apps" },
    );
  }

  async listIssueAppCalls(
    issueId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<{ calls: IssueAppCall[] }> {
    return this.fetchValidated(
      `/api/app-calls?issue_id=${encodeURIComponent(issueId)}`,
      IssueAppCallsResponseSchema,
      EMPTY_ISSUE_APP_CALLS,
      { signal: opts?.signal, endpoint: "GET /api/app-calls" },
    );
  }

  async listAppRequests(
    params: { issueId?: string; chatSessionId?: string; before?: string } = {},
    opts?: { signal?: AbortSignal },
  ): Promise<AppRequestList> {
    const qs = new URLSearchParams();
    if (params.issueId) qs.set("issue_id", params.issueId);
    if (params.chatSessionId) qs.set("chat_session_id", params.chatSessionId);
    if (params.before) qs.set("before", params.before);
    const query = qs.toString();
    return this.fetchValidated(
      `/api/app-requests${query ? `?${query}` : ""}`,
      AppRequestListSchema,
      EMPTY_APP_REQUEST_LIST,
      { signal: opts?.signal, endpoint: "GET /api/app-requests" },
    );
  }

  async approveAppRequest(
    requestId: string,
    args?: Record<string, unknown>,
  ): Promise<AppRequest | null> {
    return this.fetchValidatedWith(
      `/api/app-requests/${requestId}/approve`,
      AppRequestSchema,
      null,
      {
        method: "POST",
        body: JSON.stringify(args ? { arguments: args } : {}),
      },
      { endpoint: "POST /api/app-requests/:id/approve" },
    );
  }

  async rejectAppRequest(
    requestId: string,
    reason?: string,
  ): Promise<AppRequest | null> {
    return this.fetchValidatedWith(
      `/api/app-requests/${requestId}/reject`,
      AppRequestSchema,
      null,
      {
        method: "POST",
        body: JSON.stringify(reason ? { reason } : {}),
      },
      { endpoint: "POST /api/app-requests/:id/reject" },
    );
  }

  async getAppCallUsage(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<AppCallUsage> {
    return this.fetchValidated(
      `/api/workspaces/${workspaceId}/app-call-usage`,
      AppCallUsageSchema,
      EMPTY_APP_CALL_USAGE,
      { signal: opts?.signal, endpoint: "GET /api/workspaces/:id/app-call-usage" },
    );
  }

  // Attachment storage usage & admin cleanup (MUL-9489 / MUL-11338).
  async getStorageUsage(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<StorageUsage> {
    return this.fetchValidated(
      `/api/workspaces/${workspaceId}/storage-usage`,
      StorageUsageSchema,
      EMPTY_STORAGE_USAGE,
      { signal: opts?.signal, endpoint: "GET /api/workspaces/:id/storage-usage" },
    );
  }

  async previewStorageCleanup(
    workspaceId: string,
    olderThanDays: readonly number[],
  ): Promise<StorageCleanupPreview> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/storage-cleanup/preview`,
      {
        method: "POST",
        body: JSON.stringify({ older_than_days: olderThanDays }),
      },
    );
    return parseWithFallback(
      raw,
      StorageCleanupPreviewSchema,
      EMPTY_STORAGE_CLEANUP_PREVIEW,
      { endpoint: "POST /api/workspaces/:id/storage-cleanup/preview" },
    );
  }

  async runStorageCleanup(
    workspaceId: string,
    run: { previewId: string; olderThanDays: number },
  ): Promise<StorageCleanupResult> {
    const raw = await this.fetch<unknown>(
      `/api/workspaces/${workspaceId}/storage-cleanup`,
      {
        method: "POST",
        body: JSON.stringify({
          preview_id: run.previewId,
          older_than_days: run.olderThanDays,
        }),
      },
    );
    return parseWithFallback(
      raw,
      StorageCleanupResultSchema,
      EMPTY_STORAGE_CLEANUP_RESULT,
      { endpoint: "POST /api/workspaces/:id/storage-cleanup" },
    );
  }

  async getWorkspaceFeatures(
    workspaceId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<WorkspaceFeatures> {
    return this.fetchValidated(
      `/api/workspaces/${workspaceId}/features`,
      WorkspaceFeaturesSchema,
      EMPTY_WORKSPACE_FEATURES,
      { signal: opts?.signal, endpoint: "GET /api/workspaces/:id/features" },
    );
  }
}

export { MAX_FILE_SIZE };

export const api = new ApiClient();
