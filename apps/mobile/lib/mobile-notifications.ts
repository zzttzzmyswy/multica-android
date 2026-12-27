/**
 * Pure domain logic for Multica Mobile new-message notifications.
 *
 * Kept free of `react-native` so every channel classification, preference
 * gate, same-screen foreground suppression rule, markdown preview sanitizer,
 * and `multica://` deep-link builder is verified directly in Node vitest.
 */
import type {
  ChatDonePayload,
  ChatReplyNotificationPayload,
  InboxItem,
  NotificationPreferences,
} from "@multica/core/types";

/** Android NotificationChannel IDs — mirrored verbatim in Kotlin. */
export const NOTIFICATION_CHANNELS = {
  messages: "multica_messages",
  questions: "multica_questions",
  inbox: "multica_inbox",
  service: "multica_push_service",
} as const;

export type NotificationChannelId =
  (typeof NOTIFICATION_CHANNELS)[keyof typeof NOTIFICATION_CHANNELS];

export type NotificationKind = "chat_reply" | "inbox" | "project_chat";

export interface MobileNotificationPayload {
  /** Stable idempotency key shared across foreground WS, background FGS WS, and JobScheduler. */
  id: string;
  /** Android notification tag used to auto-cancel when the user opens that target in-app. */
  tag: string;
  channelId: NotificationChannelId;
  title: string;
  body: string;
  /** Subtext shown beside app name in Android notification header (e.g. workspace name). */
  subText?: string;
  /** `multica://...` URI opened when tapping the banner. */
  deepLink: string;
  /** High-priority heads-up banner vs default drawer notification. */
  highPriority: boolean;
  /** Event timestamp (epoch ms) for Android notification chronology. */
  timestampMs?: number;
}

export interface NotificationDeepLinkTarget {
  workspaceSlug: string;
  issueId?: string | null;
  chatSessionId?: string | null;
  projectId?: string | null;
}

/**
 * Build a `multica://` deep-link URI understood by Expo Router's `(app)/[workspace]` tree.
 * Group segments `(app)` and `(tabs)` are omitted from URLs.
 */
export function buildNotificationDeepLink(
  target: NotificationDeepLinkTarget,
): string {
  const slug = target.workspaceSlug.trim();
  if (!slug) return "multica://";
  const encodedSlug = encodeURIComponent(slug);
  if (target.projectId) {
    const base = `multica://${encodedSlug}/project/${encodeURIComponent(target.projectId)}`;
    return target.chatSessionId
      ? `${base}?chat=${encodeURIComponent(target.chatSessionId)}`
      : base;
  }
  if (target.chatSessionId) {
    return `multica://${encodedSlug}/chat?session=${encodeURIComponent(target.chatSessionId)}`;
  }
  if (target.issueId) {
    return `multica://${encodedSlug}/issue/${encodeURIComponent(target.issueId)}`;
  }
  return `multica://${encodedSlug}/inbox`;
}

export function notificationTagForIssue(issueId: string): string {
  return `issue:${issueId}`;
}

export function notificationTagForChatSession(sessionId: string): string {
  return `chat:${sessionId}`;
}

export function notificationTagForInboxItem(itemId: string): string {
  return `inbox:${itemId}`;
}

/**
 * Route high-attention items (chat replies, agent questions, @mentions,
 * action_required) to high-importance channels and routine updates to default.
 */
export function classifyNotificationChannel(input: {
  kind: NotificationKind;
  inboxType?: string | null;
  severity?: string | null;
}): { channelId: NotificationChannelId; highPriority: boolean } {
  if (input.kind === "chat_reply" || input.kind === "project_chat") {
    return { channelId: NOTIFICATION_CHANNELS.messages, highPriority: true };
  }
  if (
    input.inboxType === "agent_question" ||
    input.inboxType === "question_follow_up" ||
    input.inboxType === "mentioned" ||
    input.severity === "action_required"
  ) {
    return { channelId: NOTIFICATION_CHANNELS.questions, highPriority: true };
  }
  return { channelId: NOTIFICATION_CHANNELS.inbox, highPriority: false };
}

/**
 * Convert raw Markdown / multiline message text into a crisp single-paragraph
 * notification preview bounded to `maxChars` characters.
 */
export function sanitizeNotificationPreview(
  raw: string | null | undefined,
  maxChars = 180,
): string {
  if (!raw) return "";
  const cleaned = raw
    // Strip markdown images ![alt](url) -> [alt] or empty
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) =>
      alt.trim() ? `[${alt.trim()}]` : "",
    )
    // Strip markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Strip mention:// structured links if plain text leaked
    .replace(/mention:\/\/[^\s)]+/g, "")
    // Strip fenced code markers, heading/quote prefixes, and inline emphasis markers
    .replace(/```[\w-]*\s*/g, "")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[`*_~]/g, "")
    // Collapse whitespace/newlines
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export interface InboxDeliveryContext {
  item: InboxItem;
  preferences?: NotificationPreferences | null;
  deviceAlertsEnabled: boolean;
  foregroundAlertsEnabled: boolean;
  inForeground: boolean;
  /** Current Expo Router pathname, e.g. `/myswy-works/issue/abc` or `/myswy-works/inbox`. */
  currentPathname: string;
  activeWorkspaceSlug: string | null;
  sourceWorkspaceSlug: string | null;
}

/**
 * Decide whether an incoming `inbox:new` event should raise a native OS banner.
 * Mirrors Web `handleInboxNew` rules plus mobile same-screen suppression so the
 * user is alerted when on another screen/workspace/background without spamming
 * the exact issue they are already reading.
 */
export function shouldDeliverInboxNotification(
  ctx: InboxDeliveryContext,
): boolean {
  const { item, preferences } = ctx;
  if (!ctx.deviceAlertsEnabled) return false;
  if (!item?.id || item.read || item.archived) return false;
  if (preferences?.system_notifications === "muted") return false;
  // Routine agent claim transition — matches Web `handleInboxNew`.
  if (item.type === "status_changed" && item.details?.to === "in_progress") {
    return false;
  }
  // Waiting-on-CI transition — matches Web Multica 1.0 inbox rule.
  if (item.details?.request_waiting === "true") return false;

  if (!ctx.inForeground) return true;
  if (!ctx.foregroundAlertsEnabled) return false;

  const sameWorkspace =
    !ctx.sourceWorkspaceSlug ||
    ctx.sourceWorkspaceSlug === ctx.activeWorkspaceSlug;
  if (!sameWorkspace) return true;

  // Already reading this exact issue in foreground -> suppress duplicate banner.
  if (item.issue_id && ctx.currentPathname.endsWith(`/issue/${item.issue_id}`)) {
    return false;
  }
  // Already viewing the Inbox tab for this workspace -> suppress banner.
  if (
    ctx.currentPathname.endsWith("/inbox") ||
    ctx.currentPathname === `/${ctx.activeWorkspaceSlug ?? ""}`
  ) {
    return false;
  }
  return true;
}

export interface ChatReplyDeliveryContext {
  workspaceId: string;
  chatSessionId: string;
  messageId: string;
  preferences?: NotificationPreferences | null;
  deviceAlertsEnabled: boolean;
  foregroundAlertsEnabled: boolean;
  inForeground: boolean;
  currentPathname: string;
  activeWorkspaceSlug: string | null;
  sourceWorkspaceSlug: string | null;
  activeChatSessionId: string | null;
}

/**
 * Decide whether an incoming `chat:reply_notification` (or fallback `chat:done`)
 * should raise a native OS banner.
 */
export function shouldDeliverChatReplyNotification(
  ctx: ChatReplyDeliveryContext,
): boolean {
  if (!ctx.deviceAlertsEnabled) return false;
  if (!ctx.chatSessionId || !ctx.messageId) return false;
  if (ctx.preferences?.system_notifications === "muted") return false;
  if (ctx.preferences?.chat_replies === "muted") return false;

  if (!ctx.inForeground) return true;
  if (!ctx.foregroundAlertsEnabled) return false;

  const sameWorkspace =
    !ctx.sourceWorkspaceSlug ||
    ctx.sourceWorkspaceSlug === ctx.activeWorkspaceSlug;
  if (!sameWorkspace) return true;

  // Suppress only if currently on the Chat tab looking at this exact session.
  const onChatTab = ctx.currentPathname.endsWith("/chat");
  if (onChatTab && ctx.activeChatSessionId === ctx.chatSessionId) {
    return false;
  }
  return true;
}

export function buildInboxNotificationPayload(params: {
  item: InboxItem;
  sourceWorkspaceSlug: string;
  sourceWorkspaceName?: string;
  fallbackTitle: string;
  fallbackBody: string;
}): MobileNotificationPayload {
  const { item, sourceWorkspaceSlug, sourceWorkspaceName } = params;
  const { channelId, highPriority } = classifyNotificationChannel({
    kind: "inbox",
    inboxType: item.type,
    severity: item.severity,
  });
  const title = sanitizeNotificationPreview(item.title, 90) || params.fallbackTitle;
  const body = sanitizeNotificationPreview(item.body, 180) || params.fallbackBody;
  const timestampMs = item.created_at ? Date.parse(item.created_at) : undefined;
  return {
    id: `inbox:${item.id}`,
    tag: item.issue_id
      ? notificationTagForIssue(item.issue_id)
      : notificationTagForInboxItem(item.id),
    channelId,
    title,
    body,
    ...(sourceWorkspaceName ? { subText: sourceWorkspaceName } : {}),
    deepLink: buildNotificationDeepLink({
      workspaceSlug: sourceWorkspaceSlug,
      issueId: item.issue_id,
    }),
    highPriority,
    ...(Number.isFinite(timestampMs) ? { timestampMs } : {}),
  };
}

export function buildChatReplyNotificationPayload(params: {
  payload: ChatReplyNotificationPayload;
  sourceWorkspaceSlug: string;
  sourceWorkspaceName?: string;
  fallbackTitle: string;
  fallbackBody: string;
}): MobileNotificationPayload {
  const { payload, sourceWorkspaceSlug, sourceWorkspaceName } = params;
  const { channelId, highPriority } = classifyNotificationChannel({
    kind: "chat_reply",
  });
  const title = sanitizeNotificationPreview(payload.title, 90) || params.fallbackTitle;
  const body = sanitizeNotificationPreview(payload.body, 180) || params.fallbackBody;
  return {
    id: `chat:${payload.message_id}`,
    tag: notificationTagForChatSession(payload.chat_session_id),
    channelId,
    title,
    body,
    ...(sourceWorkspaceName ? { subText: sourceWorkspaceName } : {}),
    deepLink: buildNotificationDeepLink({
      workspaceSlug: sourceWorkspaceSlug,
      chatSessionId: payload.chat_session_id,
    }),
    highPriority,
    timestampMs: Date.now(),
  };
}

/**
 * Fallback builder when talking to an older server that emits `chat:done`
 * without a separate `chat:reply_notification` event. Shares the exact same
 * `id: "chat:<message_id>"` dedupe key so newer servers that emit BOTH never
 * produce duplicate banners.
 */
export function buildChatDoneFallbackNotificationPayload(params: {
  payload: ChatDonePayload;
  sourceWorkspaceSlug: string;
  sourceWorkspaceName?: string;
  fallbackTitle: string;
  fallbackBody: string;
}): MobileNotificationPayload | null {
  const { payload } = params;
  if (!payload.message_id || !payload.chat_session_id) return null;
  const kind: string | undefined = payload.message_kind;
  if (
    kind === "no_response" ||
    kind === "onboarding_kickoff" ||
    kind === "project_kickoff"
  ) {
    return null;
  }
  const title =
    sanitizeNotificationPreview(payload.notification?.title, 90) ||
    params.fallbackTitle;
  const body =
    sanitizeNotificationPreview(payload.content, 180) || params.fallbackBody;
  return {
    id: `chat:${payload.message_id}`,
    tag: notificationTagForChatSession(payload.chat_session_id),
    channelId: NOTIFICATION_CHANNELS.messages,
    title,
    body,
    ...(params.sourceWorkspaceName ? { subText: params.sourceWorkspaceName } : {}),
    deepLink: buildNotificationDeepLink({
      workspaceSlug: params.sourceWorkspaceSlug,
      chatSessionId: payload.chat_session_id,
    }),
    highPriority: true,
    timestampMs: payload.created_at ? Date.parse(payload.created_at) : Date.now(),
  };
}
