import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { InboxItem } from "@multica/core/types";
import {
  buildChatDoneFallbackNotificationPayload,
  buildChatReplyNotificationPayload,
  buildInboxNotificationPayload,
  buildNotificationDeepLink,
  classifyNotificationChannel,
  NOTIFICATION_CHANNELS,
  sanitizeNotificationPreview,
  shouldDeliverChatReplyNotification,
  shouldDeliverInboxNotification,
} from "./mobile-notifications";

const APP_ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(APP_ROOT, rel), "utf8");

function makeInboxItem(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "inbox-1",
    workspace_id: "ws-1",
    recipient_type: "member",
    recipient_id: "user-1",
    actor_type: "agent",
    actor_id: "agent-1",
    type: "new_comment",
    severity: "info",
    issue_id: "issue-42",
    title: "New comment on MYS-42",
    body: "Can you review **this PR**? [link](https://example.com)",
    issue_status: null,
    read: false,
    archived: false,
    created_at: "2026-12-26T12:00:00Z",
    details: null,
    ...overrides,
  };
}

describe("mobile-notifications domain logic", () => {
  it("builds accurate multica:// deep links for issues, chats, projects, and inbox", () => {
    expect(
      buildNotificationDeepLink({
        workspaceSlug: "myswy-works",
        issueId: "iss-1",
      }),
    ).toBe("multica://myswy-works/issue/iss-1");

    expect(
      buildNotificationDeepLink({
        workspaceSlug: "myswy-works",
        chatSessionId: "sess-9",
      }),
    ).toBe("multica://myswy-works/chat?session=sess-9");

    expect(
      buildNotificationDeepLink({
        workspaceSlug: "myswy-works",
        projectId: "proj-3",
        chatSessionId: "sess-9",
      }),
    ).toBe("multica://myswy-works/project/proj-3?chat=sess-9");

    expect(
      buildNotificationDeepLink({
        workspaceSlug: "myswy-works",
      }),
    ).toBe("multica://myswy-works/inbox");
  });

  it("classifies chat replies, agent questions/mentions, and routine inbox items into distinct channels", () => {
    expect(classifyNotificationChannel({ kind: "chat_reply" })).toEqual({
      channelId: NOTIFICATION_CHANNELS.messages,
      highPriority: true,
    });
    expect(
      classifyNotificationChannel({
        kind: "inbox",
        inboxType: "agent_question",
      }),
    ).toEqual({
      channelId: NOTIFICATION_CHANNELS.questions,
      highPriority: true,
    });
    expect(
      classifyNotificationChannel({
        kind: "inbox",
        inboxType: "mentioned",
      }),
    ).toEqual({
      channelId: NOTIFICATION_CHANNELS.questions,
      highPriority: true,
    });
    expect(
      classifyNotificationChannel({
        kind: "inbox",
        inboxType: "new_comment",
        severity: "action_required",
      }),
    ).toEqual({
      channelId: NOTIFICATION_CHANNELS.questions,
      highPriority: true,
    });
    expect(
      classifyNotificationChannel({
        kind: "inbox",
        inboxType: "new_comment",
        severity: "info",
      }),
    ).toEqual({
      channelId: NOTIFICATION_CHANNELS.inbox,
      highPriority: false,
    });
  });

  it("sanitizes Markdown and bounds long previews cleanly", () => {
    expect(
      sanitizeNotificationPreview(
        "## Title\nHello **world** `code` [PR #1](https://x.test) ![shot](https://x.test/a.png)",
      ),
    ).toBe("Title Hello world code PR #1 [shot]");

    const long = "a".repeat(250);
    const out = sanitizeNotificationPreview(long, 60);
    expect(out.length).toBe(60);
    expect(out.endsWith("…")).toBe(true);
  });

  it("applies inbox suppression rules (preferences, routine transitions, and same-screen foreground)", () => {
    const base = {
      item: makeInboxItem(),
      preferences: {},
      deviceAlertsEnabled: true,
      foregroundAlertsEnabled: true,
      inForeground: true,
      currentPathname: "/myswy-works/projects",
      activeWorkspaceSlug: "myswy-works",
      sourceWorkspaceSlug: "myswy-works",
    };

    // Foreground on another tab -> deliver!
    expect(shouldDeliverInboxNotification(base)).toBe(true);

    // Foreground on the exact same issue -> suppress!
    expect(
      shouldDeliverInboxNotification({
        ...base,
        currentPathname: "/myswy-works/issue/issue-42",
      }),
    ).toBe(false);

    // Foreground on Inbox tab of the same workspace -> suppress!
    expect(
      shouldDeliverInboxNotification({
        ...base,
        currentPathname: "/myswy-works/inbox",
      }),
    ).toBe(false);

    // Foreground on Inbox tab of a DIFFERENT workspace -> deliver!
    expect(
      shouldDeliverInboxNotification({
        ...base,
        currentPathname: "/other-ws/inbox",
        activeWorkspaceSlug: "other-ws",
        sourceWorkspaceSlug: "myswy-works",
      }),
    ).toBe(true);

    // Background -> deliver even if last pathname was that issue!
    expect(
      shouldDeliverInboxNotification({
        ...base,
        inForeground: false,
        currentPathname: "/myswy-works/issue/issue-42",
      }),
    ).toBe(true);

    // Routine status_changed -> in_progress suppressed (parity with web)
    expect(
      shouldDeliverInboxNotification({
        ...base,
        item: makeInboxItem({
          type: "status_changed",
          details: { to: "in_progress" },
        }),
      }),
    ).toBe(false);

    // Muted system_notifications suppresses delivery
    expect(
      shouldDeliverInboxNotification({
        ...base,
        preferences: { system_notifications: "muted" },
      }),
    ).toBe(false);
  });

  it("applies chat reply suppression rules and shares dedupe key between chat:reply_notification and chat:done", () => {
    const base = {
      workspaceId: "ws-1",
      chatSessionId: "sess-1",
      messageId: "msg-99",
      preferences: {},
      deviceAlertsEnabled: true,
      foregroundAlertsEnabled: true,
      inForeground: true,
      currentPathname: "/myswy-works/chat",
      activeWorkspaceSlug: "myswy-works",
      sourceWorkspaceSlug: "myswy-works",
      activeChatSessionId: "sess-1",
    };

    // Viewing the exact same chat session in foreground -> suppress
    expect(shouldDeliverChatReplyNotification(base)).toBe(false);

    // Viewing a DIFFERENT chat session -> deliver
    expect(
      shouldDeliverChatReplyNotification({
        ...base,
        activeChatSessionId: "sess-2",
      }),
    ).toBe(true);

    // Viewing another tab -> deliver
    expect(
      shouldDeliverChatReplyNotification({
        ...base,
        currentPathname: "/myswy-works/projects",
      }),
    ).toBe(true);

    // Muted chat_replies suppresses delivery
    expect(
      shouldDeliverChatReplyNotification({
        ...base,
        inForeground: false,
        preferences: { chat_replies: "muted" },
      }),
    ).toBe(false);

    const direct = buildChatReplyNotificationPayload({
      payload: {
        workspace_id: "ws-1",
        chat_session_id: "sess-1",
        message_id: "msg-99",
        title: "Agent replied",
        body: "All tests pass!",
      },
      sourceWorkspaceSlug: "myswy-works",
      sourceWorkspaceName: "MYSWY Works",
      fallbackTitle: "New chat reply",
      fallbackBody: "New message",
    });

    const fallback = buildChatDoneFallbackNotificationPayload({
      payload: {
        chat_session_id: "sess-1",
        task_id: "task-1",
        message_id: "msg-99",
        content: "All tests pass!",
        notification: { workspace_id: "ws-1", title: "Agent replied" },
      },
      sourceWorkspaceSlug: "myswy-works",
      sourceWorkspaceName: "MYSWY Works",
      fallbackTitle: "New chat reply",
      fallbackBody: "New message",
    });

    // Identical dedupe ID guarantees zero duplicates if both events arrive.
    expect(direct.id).toBe("chat:msg-99");
    expect(fallback?.id).toBe(direct.id);
    expect(direct.deepLink).toBe("multica://myswy-works/chat?session=sess-1");

    // Non-reply synthetic turns never trigger fallback notifications.
    expect(
      buildChatDoneFallbackNotificationPayload({
        payload: {
          chat_session_id: "sess-1",
          task_id: "task-2",
          message_id: "msg-100",
          message_kind: "no_response",
        },
        sourceWorkspaceSlug: "myswy-works",
        fallbackTitle: "New chat reply",
        fallbackBody: "New message",
      }),
    ).toBeNull();
  });

  it("builds structured inbox notification payloads with issue tag & sanitized preview", () => {
    const built = buildInboxNotificationPayload({
      item: makeInboxItem({ type: "agent_question" }),
      sourceWorkspaceSlug: "myswy-works",
      sourceWorkspaceName: "MYSWY Works",
      fallbackTitle: "Multica",
      fallbackBody: "New message",
    });
    expect(built.id).toBe("inbox:inbox-1");
    expect(built.tag).toBe("issue:issue-42");
    expect(built.channelId).toBe(NOTIFICATION_CHANNELS.questions);
    expect(built.highPriority).toBe(true);
    expect(built.body).toBe("Can you review this PR? link");
    expect(built.deepLink).toBe("multica://myswy-works/issue/issue-42");
  });

  it("wires notification lifecycle cleanly across workspace layout, logout, chat deep-link, settings, and app config", () => {
    expect(read("app/(app)/[workspace]/_layout.tsx")).toContain(
      "useMobileNotifications()",
    );
    expect(read("data/auth-store.ts")).toContain(
      "clearNativeNotificationSession()",
    );
    expect(read("app/(app)/[workspace]/(tabs)/chat.tsx")).toContain(
      "session: sessionParam",
    );
    expect(read("app/(app)/[workspace]/more/settings/notifications.tsx")).toContain(
      "chat_replies",
    );
    expect(read("app.config.ts")).toContain(
      "./plugins/with-android-notifications.js",
    );
  });
});
