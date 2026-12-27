/**
 * Global mobile new-message notification coordinator.
 *
 * Mounted inside `<RealtimeSubscriptions />` in `[workspace]/_layout.tsx`:
 *   1. Hydrates device notification settings and requests Android 13+
 *      `POST_NOTIFICATIONS` permission cleanly once per install.
 *   2. Synchronizes credentials, workspace map, notification preferences, and
 *      device toggles into the native Android `MulticaNotifications` engine
 *      (`MulticaRealtimePushService` + 15-min `MulticaNotificationJobService`).
 *   3. Tracks `AppState` so the native background OkHttp WebSocket and JS
 *      foreground `WSClient` hand off cleanly with zero duplicate sockets.
 *   4. Listens for foreground `inbox:new`, `chat:reply_notification`,
 *      `chat:done` (fallback), and `chat:project_activity` events, applying
 *      same-screen suppression and shared atomic dedupe.
 *   5. Seeds already-loaded unread IDs into native dedupe storage and cancels
 *      delivered banners when the user navigates to the matching issue/chat.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";
import { usePathname } from "expo-router";
import Constants from "expo-constants";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ChatDonePayload,
  ChatProjectActivityPayload,
  ChatReplyNotificationPayload,
  InboxNewPayload,
  NotificationPreferences,
  Workspace,
} from "@multica/core/types";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { getToken } from "@/data/secure-storage";
import {
  getApiBaseUrl,
  subscribeApiBaseUrl,
} from "@/data/server-config";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { notificationPreferenceOptions } from "@/data/queries/notification-preferences";
import { inboxListOptions } from "@/data/queries/inbox";
import { chatSessionsOptions } from "@/data/queries/chat";
import { useChatSessionPickerStore } from "@/data/stores/chat-session-picker-store";
import { useDeviceNotificationStore } from "@/data/stores/device-notification-store";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import { resolveAppVersion } from "@/lib/app-identity";
import { useTranslation } from "@/lib/i18n/react";
import {
  buildChatDoneFallbackNotificationPayload,
  buildChatReplyNotificationPayload,
  buildInboxNotificationPayload,
  buildNotificationDeepLink,
  NOTIFICATION_CHANNELS,
  notificationTagForChatSession,
  notificationTagForIssue,
  shouldDeliverChatReplyNotification,
  shouldDeliverInboxNotification,
} from "@/lib/mobile-notifications";
import {
  cancelNativeNotificationsByTag,
  configureNativeBackgroundSync,
  getNotificationPermissionStatus,
  isNativeNotificationsAvailable,
  markNativeNotificationIdsSeen,
  requestNotificationPermission,
  setNativeAppForegroundState,
  showNativeNotification,
} from "@/lib/native-notifications";

function resolveWorkspaceMeta(
  workspaces: readonly Workspace[],
  workspaceId: string | null | undefined,
  fallbackSlug: string | null,
): { slug: string; name?: string } {
  if (workspaceId) {
    const match = workspaces.find((w) => w.id === workspaceId);
    if (match) return { slug: match.slug, name: match.name };
  }
  if (fallbackSlug) {
    const match = workspaces.find((w) => w.slug === fallbackSlug);
    if (match) return { slug: match.slug, name: match.name };
    return { slug: fallbackSlug };
  }
  return { slug: "" };
}

export function useMobileNotifications() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const pathname = usePathname();

  const userId = useAuthStore((s) => s.user?.id ?? null);
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const activeChatSessionId = useChatSessionPickerStore(
    (s) => s.activeSessionId,
  );
  const apiBaseUrl = useSyncExternalStore(subscribeApiBaseUrl, getApiBaseUrl);

  const hydrated = useDeviceNotificationStore((s) => s.hydrated);
  const deviceAlertsEnabled = useDeviceNotificationStore(
    (s) => s.deviceAlertsEnabled,
  );
  const foregroundAlertsEnabled = useDeviceNotificationStore(
    (s) => s.foregroundAlertsEnabled,
  );
  const backgroundRealtimeEnabled = useDeviceNotificationStore(
    (s) => s.backgroundRealtimeEnabled,
  );
  const periodicSyncEnabled = useDeviceNotificationStore(
    (s) => s.periodicSyncEnabled,
  );
  const permissionPrompted = useDeviceNotificationStore(
    (s) => s.permissionPrompted,
  );

  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const { data: prefData } = useQuery(notificationPreferenceOptions(wsId));
  const { data: inboxItems } = useQuery({
    ...inboxListOptions(wsId),
    enabled: !!wsId && isNativeNotificationsAvailable(),
  });
  const { data: chatSessions } = useQuery({
    ...chatSessionsOptions(wsId),
    enabled: !!wsId && isNativeNotificationsAvailable(),
  });

  const preferences: NotificationPreferences = prefData?.preferences ?? {};

  // Mutable refs so WS handlers always read latest state without resubscribing.
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const wsSlugRef = useRef(wsSlug);
  wsSlugRef.current = wsSlug;
  const activeChatSessionRef = useRef(activeChatSessionId);
  activeChatSessionRef.current = activeChatSessionId;
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const devicePrefsRef = useRef({
    deviceAlertsEnabled,
    foregroundAlertsEnabled,
  });
  devicePrefsRef.current = {
    deviceAlertsEnabled,
    foregroundAlertsEnabled,
  };
  const inForegroundRef = useRef(AppState.currentState === "active");
  const tRef = useRef(t);
  tRef.current = t;

  // 1. Hydrate persisted per-device notification settings on mount.
  useEffect(() => {
    void useDeviceNotificationStore.getState().hydrate();
  }, []);

  // 2. Request Android 13+ notification permission cleanly once after login.
  useEffect(() => {
    if (Platform.OS !== "android" || !isNativeNotificationsAvailable()) return;
    if (!hydrated || !userId || permissionPrompted) return;
    let cancelled = false;
    void (async () => {
      const current = await getNotificationPermissionStatus();
      if (cancelled) return;
      if (current === "denied") {
        await requestNotificationPermission();
      }
      if (!cancelled) {
        useDeviceNotificationStore
          .getState()
          .update({ permissionPrompted: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, userId, permissionPrompted]);

  // 3. Hand off foreground/background state to native FGS socket immediately.
  useEffect(() => {
    if (!isNativeNotificationsAvailable()) return;
    const syncState = (status: AppStateStatus) => {
      const fg = status === "active";
      inForegroundRef.current = fg;
      setNativeAppForegroundState(fg);
    };
    syncState(AppState.currentState);
    const sub = AppState.addEventListener("change", syncState);
    return () => sub.remove();
  }, []);

  // 4. Sync session credentials + workspace map + preferences to Android native engine.
  useEffect(() => {
    if (!isNativeNotificationsAvailable() || !hydrated) return;
    if (!userId || !wsId || !wsSlug) return;
    let cancelled = false;
    void (async () => {
      const token = await getToken();
      if (cancelled || !token) return;
      await configureNativeBackgroundSync({
        apiBaseUrl,
        token,
        userId,
        activeWorkspaceId: wsId,
        activeWorkspaceSlug: wsSlug,
        workspaces: workspaces.map((w) => ({
          id: w.id,
          slug: w.slug,
          name: w.name,
        })),
        systemNotificationsMuted: preferences.system_notifications === "muted",
        chatRepliesMuted: preferences.chat_replies === "muted",
        deviceAlertsEnabled,
        backgroundRealtimeEnabled,
        periodicSyncEnabled,
        clientVersion: resolveAppVersion(Constants),
        serviceTitle: tRef.current("notif.serviceTitle"),
        serviceBodyConnected: tRef.current("notif.serviceConnected"),
        serviceBodyConnecting: tRef.current("notif.serviceConnecting"),
        fallbackInboxTitle: tRef.current("notif.fallbackInboxTitle"),
        fallbackChatTitle: tRef.current("notif.fallbackChatTitle"),
        fallbackNewMessageBody: tRef.current("notif.fallbackNewMessageBody"),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    userId,
    wsId,
    wsSlug,
    apiBaseUrl,
    workspaces,
    preferences.system_notifications,
    preferences.chat_replies,
    deviceAlertsEnabled,
    backgroundRealtimeEnabled,
    periodicSyncEnabled,
  ]);

  // 5. Seed existing inbox/chat IDs into native dedupe ring buffer so background
  //    polling never replays historical unread items.
  useEffect(() => {
    if (!isNativeNotificationsAvailable() || !inboxItems?.length) return;
    const ids = inboxItems.slice(0, 50).map((item) => `inbox:${item.id}`);
    markNativeNotificationIdsSeen(ids);
  }, [inboxItems]);

  useEffect(() => {
    if (!isNativeNotificationsAvailable() || !chatSessions?.length) return;
    const ids: string[] = [];
    for (const s of chatSessions.slice(0, 30)) {
      const stamp = s.last_message?.created_at || s.updated_at;
      if (stamp) {
        ids.push(`chat-session:${s.id}:${stamp}`);
      }
    }
    markNativeNotificationIdsSeen(ids);
  }, [chatSessions]);

  // 6. Auto-clear notifications for the issue/chat the user just opened.
  useEffect(() => {
    if (!isNativeNotificationsAvailable()) return;
    const issueMatch = pathname.match(/\/issue\/([^/?#]+)/);
    if (issueMatch?.[1]) {
      cancelNativeNotificationsByTag(notificationTagForIssue(issueMatch[1]));
    }
  }, [pathname]);

  useEffect(() => {
    if (!isNativeNotificationsAvailable()) return;
    if (pathname.endsWith("/chat") && activeChatSessionId) {
      cancelNativeNotificationsByTag(
        notificationTagForChatSession(activeChatSessionId),
      );
    }
  }, [pathname, activeChatSessionId]);

  // 7. Foreground real-time WebSocket listeners with smart suppression + dedupe.
  useWSSubscriptions(
    (ws, activeWsId) => {
      if (!isNativeNotificationsAvailable()) return [];

      const onInboxNew = (payload: InboxNewPayload) => {
        const item = payload?.item;
        if (!item) return;
        const meta = resolveWorkspaceMeta(
          workspacesRef.current,
          item.workspace_id,
          wsSlugRef.current,
        );
        const allow = shouldDeliverInboxNotification({
          item,
          preferences: prefsRef.current,
          deviceAlertsEnabled: devicePrefsRef.current.deviceAlertsEnabled,
          foregroundAlertsEnabled:
            devicePrefsRef.current.foregroundAlertsEnabled,
          inForeground: inForegroundRef.current,
          currentPathname: pathnameRef.current,
          activeWorkspaceSlug: wsSlugRef.current,
          sourceWorkspaceSlug: meta.slug || null,
        });
        if (!allow) {
          markNativeNotificationIdsSeen([`inbox:${item.id}`]);
          return;
        }
        void showNativeNotification(
          buildInboxNotificationPayload({
            item,
            sourceWorkspaceSlug: meta.slug || wsSlugRef.current || "",
            sourceWorkspaceName: meta.name,
            fallbackTitle: tRef.current("notif.fallbackInboxTitle"),
            fallbackBody: tRef.current("notif.fallbackNewMessageBody"),
          }),
        );
      };

      const onChatReply = (payload: ChatReplyNotificationPayload) => {
        if (!payload?.message_id || !payload?.chat_session_id) return;
        const meta = resolveWorkspaceMeta(
          workspacesRef.current,
          payload.workspace_id,
          wsSlugRef.current,
        );
        const allow = shouldDeliverChatReplyNotification({
          workspaceId: payload.workspace_id,
          chatSessionId: payload.chat_session_id,
          messageId: payload.message_id,
          preferences: prefsRef.current,
          deviceAlertsEnabled: devicePrefsRef.current.deviceAlertsEnabled,
          foregroundAlertsEnabled:
            devicePrefsRef.current.foregroundAlertsEnabled,
          inForeground: inForegroundRef.current,
          currentPathname: pathnameRef.current,
          activeWorkspaceSlug: wsSlugRef.current,
          sourceWorkspaceSlug: meta.slug || null,
          activeChatSessionId: activeChatSessionRef.current,
        });
        if (!allow) {
          markNativeNotificationIdsSeen([`chat:${payload.message_id}`]);
          return;
        }
        void showNativeNotification(
          buildChatReplyNotificationPayload({
            payload,
            sourceWorkspaceSlug: meta.slug || wsSlugRef.current || "",
            sourceWorkspaceName: meta.name,
            fallbackTitle: tRef.current("notif.fallbackChatTitle"),
            fallbackBody: tRef.current("notif.fallbackNewMessageBody"),
          }),
        );
      };

      const onChatDone = (payload: ChatDonePayload) => {
        if (!payload?.message_id || !payload?.chat_session_id) return;
        const sourceWsId = payload.notification?.workspace_id ?? activeWsId;
        const meta = resolveWorkspaceMeta(
          workspacesRef.current,
          sourceWsId,
          wsSlugRef.current,
        );
        const allow = shouldDeliverChatReplyNotification({
          workspaceId: sourceWsId,
          chatSessionId: payload.chat_session_id,
          messageId: payload.message_id,
          preferences: prefsRef.current,
          deviceAlertsEnabled: devicePrefsRef.current.deviceAlertsEnabled,
          foregroundAlertsEnabled:
            devicePrefsRef.current.foregroundAlertsEnabled,
          inForeground: inForegroundRef.current,
          currentPathname: pathnameRef.current,
          activeWorkspaceSlug: wsSlugRef.current,
          sourceWorkspaceSlug: meta.slug || null,
          activeChatSessionId: activeChatSessionRef.current,
        });
        if (!allow) {
          markNativeNotificationIdsSeen([`chat:${payload.message_id}`]);
          return;
        }
        const built = buildChatDoneFallbackNotificationPayload({
          payload,
          sourceWorkspaceSlug: meta.slug || wsSlugRef.current || "",
          sourceWorkspaceName: meta.name,
          fallbackTitle: tRef.current("notif.fallbackChatTitle"),
          fallbackBody: tRef.current("notif.fallbackNewMessageBody"),
        });
        if (built) {
          void showNativeNotification(built);
        }
      };

      const onProjectChatActivity = (payload: ChatProjectActivityPayload) => {
        if (!payload?.message_id || !payload?.chat_session_id) return;
        const meta = resolveWorkspaceMeta(
          workspacesRef.current,
          payload.workspace_id,
          wsSlugRef.current,
        );
        const allow = shouldDeliverChatReplyNotification({
          workspaceId: payload.workspace_id,
          chatSessionId: payload.chat_session_id,
          messageId: payload.message_id,
          preferences: prefsRef.current,
          deviceAlertsEnabled: devicePrefsRef.current.deviceAlertsEnabled,
          foregroundAlertsEnabled:
            devicePrefsRef.current.foregroundAlertsEnabled,
          inForeground: inForegroundRef.current,
          currentPathname: pathnameRef.current,
          activeWorkspaceSlug: wsSlugRef.current,
          sourceWorkspaceSlug: meta.slug || null,
          activeChatSessionId: activeChatSessionRef.current,
        });
        if (!allow) {
          markNativeNotificationIdsSeen([`chat:${payload.message_id}`]);
          return;
        }
        void showNativeNotification({
          id: `chat:${payload.message_id}`,
          tag: notificationTagForChatSession(payload.chat_session_id),
          channelId: NOTIFICATION_CHANNELS.messages,
          title: tRef.current("notif.fallbackChatTitle"),
          body: tRef.current("notif.fallbackNewMessageBody"),
          ...(meta.name ? { subText: meta.name } : {}),
          deepLink: buildNotificationDeepLink({
            workspaceSlug: meta.slug || wsSlugRef.current || "",
            chatSessionId: payload.chat_session_id,
          }),
          highPriority: true,
          timestampMs: Date.now(),
        });
      };

      return [
        ws.on("inbox:new", onInboxNew),
        ws.on("chat:reply_notification", onChatReply),
        ws.on("chat:done", onChatDone),
        ws.on("chat:project_activity", onProjectChatActivity),
      ];
    },
    [qc],
  );
}
