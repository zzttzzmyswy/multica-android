/**
 * Chat session-switch sheet — presented as a formSheet by the parent Stack.
 * Reads the session list from the chat cache and writes the user's pick
 * through a shared "active session" store so the chat tab picks it up on
 * dismiss.
 *
 * Why a tiny dedicated store: the chat tab's `activeSessionId` used to live
 * as a `useState` inside `chat.tsx`, but now that session picking happens
 * on a separate route screen, we need a cross-screen channel. Same minimum
 * pattern as `useNewIssueDraftStore` for the new-issue form.
 *
 * IM-style list (MYS-449, aligned with web chat-thread-list.tsx): each row is
 * avatar + title + last-message preview + IM timestamp, an unread *count*
 * badge, and a "typing…" indicator for sessions with an in-flight task — which
 * downgrades to a static "waiting" when the agent is definitively offline, so a
 * queued task on a disconnected agent stops claiming to be typing. Two
 * views toggled locally: history (active chats + footer entry into the
 * archive) and archived (the ONLY place a chat can be hard-deleted — row menu → unarchive + delete, mirroring the web view).
 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { Agent, ChatSession } from "@multica/core/types";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import {
  chatPinnedAgentsOptions,
  chatSessionsOptions,
  pendingChatTasksOptions,
  splitChatSessions,
} from "@/data/queries/chat";
import { agentListAllOptions } from "@/data/queries/agents";
import { memberListOptions } from "@/data/queries/members";
import { useAuthStore } from "@/data/auth-store";
import { useChatSessionPickerStore } from "@/data/stores/chat-session-picker-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useChatSessionActions } from "@/components/chat/session-actions";
import { PinnedAgentsBar } from "@/components/chat/pinned-agents-bar";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import { deriveChatQueueState } from "@/lib/chat-queue-state";
import { canAssignAgent } from "@/lib/can-assign-agent";
import { isStoppedFailureReason } from "@/lib/chat-failure";
import {
  findLatestSessionForAgent,
  partitionPinnedAgents,
} from "@/lib/chat-pinned-agents";
import {
  formatChatTime,
  resolveSessionAgentName,
  toPreview,
  unreadBadgeText,
} from "@/lib/chat-thread-display";
import { cn } from "@/lib/utils";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { catalogRead } from "@/lib/catalog-read";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { CatalogStatus } from "@/components/catalog/catalog-status";

export default function ChatSessionsRoute() {
  const palette = useThemePalette();
  const { t } = useTranslation();
  // Subscribes, so a language switch re-renders the row timestamps below.
  const intlLocale = useIntlLocale();
  const muted = palette.mutedForeground;
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id);
  const sessionsRead = catalogRead(useQuery(chatSessionsOptions(wsId)));
  const sessions = sessionsRead.items;
  const { showActions, renameDialog } = useChatSessionActions();
  // agent_id → display name: unknown ids fall back to a placeholder
  // (MYS-335), and an empty session title falls back to the agent name.
  // Archived-inclusive, so a session whose agent was retired keeps its name
  // instead of degrading to the placeholder.
  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { data: pinnedAgents = [] } = useQuery(chatPinnedAgentsOptions(wsId));
  const memberRole = useMemo(
    () => members.find((m) => m.user_id === userId)?.role,
    [members, userId],
  );
  const pinnedAvailableAgents = useMemo(() => {
    const usable = agents.filter(
      (a) => !a.archived_at && canAssignAgent(a, userId, memberRole),
    );
    return partitionPinnedAgents(usable, pinnedAgents).pinned;
  }, [agents, userId, memberRole, pinnedAgents]);
  const agentNameById = new Map(agents.map((a) => [a.id, a.name]));
  const activeSessionId = useChatSessionPickerStore((s) => s.activeSessionId);
  const requestSelect = useChatSessionPickerStore((s) => s.requestSelect);
  const requestPickAgent = useChatSessionPickerStore((s) => s.requestPickAgent);

  const handleSelectPinnedAgent = (agent: Agent) => {
    const latest = findLatestSessionForAgent(sessions, agent.id);
    if (latest) {
      requestSelect(latest.id);
    } else {
      requestPickAgent(agent.id);
    }
    router.back();
  };

  // Flat cache split on `status` locally (web parity): active chats fill the
  // default history view, archived chats fill the archived view. Each bucket
  // sorted pinned-first then by activity.
  const { history: historySessions, archived: archivedSessions } =
    useMemo(() => splitChatSessions(sessions), [sessions]);

  // In-flight chat tasks — the per-row "typing…" indicator. Refreshed by the
  // listing-level realtime hook on task lifecycle events.
  const { data: pending } = useQuery(pendingChatTasksOptions(wsId));
  const pendingBySessionId = useMemo(
    () => new Map((pending?.tasks ?? []).map((task) => [task.chat_session_id, task])),
    [pending],
  );

  // Presence for every agent at once. The per-agent hook cannot be called from
  // `renderRow` (it is not a component), and this is the same shape web reads
  // (`presence.byAgent.get(agent.id)`) — one subscription instead of N.
  const { byAgent: presenceByAgent } = useWorkspacePresenceMap(wsId);

  // Which view is showing. Falls back to history when the archived list
  // drains (last chat unarchived / deleted) so we never strand the user on
  // an empty archive (web behaviour).
  const [view, setView] = useState<"history" | "archived">("history");
  useEffect(() => {
    if (view === "archived" && archivedSessions.length === 0) {
      setView("history");
    }
  }, [view, archivedSessions.length]);

  const openActions = (session: ChatSession) =>
    showActions(session, {
      archivedView: view === "archived",
      // Same aggregate the row's "typing…" indicator reads — the menu's
      // stop-instead-of-archive swap must never disagree with the preview.
      runningTask: pendingBySessionId.get(session.id) ?? null,
      onDeleted: (dead) => {
        // If we just deleted the active one, the chat tab clears its
        // local activeSessionId via the picker-store request.
        if (dead.id === activeSessionId) {
          requestSelect(null);
        }
      },
    });

  const renderRow = (session: ChatSession) => {
    const selected = session.id === activeSessionId;
    // Current session doesn't badge its own unread (web: `isCurrent ? 0`).
    const unread = selected ? 0 : (session.unread_count ?? 0);
    const isRunning = pendingBySessionId.has(session.id);
    const last = session.last_message ?? null;
    const timeText = last
      ? formatChatTime(last.created_at, new Date(), intlLocale)
      : formatChatTime(session.updated_at, new Date(), intlLocale);
    const titleText =
      session.title?.trim() ||
      (session.agent_id ? (agentNameById.get(session.agent_id) ?? "") : "") ||
      t("chat.untitled");
    // Per-row agent identity in the secondary line (web MUL-6264 / #7087):
    // resolved name before the status/preview, null when the agent is missing
    // or its name is blank so the existing preview is preserved.
    const agentName = resolveSessionAgentName(session.agent_id, agentNameById);

    // Second line: typing/waiting → failed → no_response hint → preview.
    // Only a definitively offline agent downgrades the indicator; presence that
    // is still loading keeps the optimistic "typing…" (see chat-queue-state.ts).
    const queueState = deriveChatQueueState(
      isRunning,
      session.agent_id
        ? presenceByAgent.get(session.agent_id)?.availability
        : undefined,
    );
    let preview: React.ReactNode;
    if (queueState === "waiting") {
      preview = (
        <View className="flex-row items-center gap-1.5">
          <Ionicons name="time-outline" size={12} color={muted} />
          <Text className="text-caption text-muted-foreground" numberOfLines={1}>
            {t("chat.list.waiting")}
          </Text>
        </View>
      );
    } else if (queueState === "typing") {
      preview = (
        <Text className="text-caption text-emerald-500" numberOfLines={1}>
          {t("chat.typing")}
        </Text>
      );
    } else if (last?.failure_reason) {
      preview = isStoppedFailureReason(last.failure_reason) ? (
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {t("chat.list.stopped")}
        </Text>
      ) : (
        <Text className="text-caption text-destructive" numberOfLines={1}>
          {t("chat.failedToSend")}
        </Text>
      );
    } else if (last?.message_kind === "no_response") {
      // A no_response turn stores a non-empty fallback as content; show a
      // localized hint instead (web MUL-4351 parity).
      preview = (
        <Text className="text-caption italic text-muted-foreground" numberOfLines={1}>
          {t("chat.noTextReply")}
        </Text>
      );
    } else if (last) {
      preview = (
        <Text
          className={cn(
            "text-caption",
            unread > 0 ? "text-foreground" : "text-muted-foreground",
          )}
          numberOfLines={1}
        >
          {last.role === "user" ? t("chat.youPrefix") : ""}
          {toPreview(last.content)}
        </Text>
      );
    } else {
      preview = (
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {t("chat.noMessagesYet")}
        </Text>
      );
    }

    return (
      <View
        key={session.id}
        className={cn(
          "mx-3 mb-1 flex-row items-center rounded-2xl border border-transparent",
          selected && "border-primary/30 bg-primary/5",
        )}
      >
        <Pressable
          onPress={() => {
            requestSelect(session.id);
            router.back();
          }}
          onLongPress={() => openActions(session)}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          className="min-h-12 min-w-0 flex-1 flex-row items-start gap-3 rounded-xl py-3 pl-3 pr-1 active:bg-secondary"
        >
          <View className="pt-0.5">
            <ActorAvatar type="agent" id={session.agent_id} size={36} showPresence />
          </View>
          <View className="min-w-0 flex-1">
            <View className="flex-row items-start gap-1.5">
              <Text
                className={cn(
                  "min-w-0 flex-1 text-body text-foreground",
                  selected || unread > 0 ? "font-semibold" : "font-medium",
                )}
                numberOfLines={2}
              >
                {titleText}
              </Text>
              {selected ? (
                <Ionicons name="checkmark-circle" size={16} color={palette.primary} />
              ) : null}
            </View>
            <View className="mt-0.5 flex-row items-center gap-1.5">
              {agentName ? (
                <>
                  <Text
                    className="max-w-[40%] shrink-0 text-caption font-medium text-muted-foreground"
                    numberOfLines={1}
                  >
                    {agentName}
                  </Text>
                  <Text className="shrink-0 text-caption text-muted-foreground">·</Text>
                </>
              ) : null}
              <View className="min-w-0 flex-1">{preview}</View>
            </View>
            <View className="mt-1.5 flex-row flex-wrap items-center gap-x-2 gap-y-1">
              <Text className="text-caption tabular-nums text-muted-foreground">
                {timeText}
              </Text>
              {session.pinned ? (
                <Text className="text-caption text-muted-foreground">
                  {t("chat.pinned")}
                </Text>
              ) : null}
              {unread > 0 ? (
                <View className="min-h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5">
                  <Text className="text-micro font-semibold text-primary-foreground">
                    {unreadBadgeText(unread)}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
        <Pressable
          onPress={() => openActions(session)}
          accessibilityRole="button"
          accessibilityLabel={`${t("a11y.sessionActions")}: ${titleText}`}
          className="size-12 shrink-0 items-center justify-center rounded-xl active:bg-secondary"
        >
          <Ionicons name="ellipsis-horizontal" size={19} color={muted} />
        </Pressable>
      </View>
    );
  };

  // Archived view: back header, then the archived rows. Hard delete lives
  // only here (via each row's action menu) — web parity.
  if (view === "archived") {
    return (
      <View className="flex-1">
        <View className="flex-row items-center gap-2 px-3 pb-2 pt-3">
          <Pressable
            onPress={() => setView("history")}
            className="size-12 items-center justify-center rounded-xl active:bg-secondary"
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons name="chevron-back" size={22} className="text-foreground" />
          </Pressable>
          <Text accessibilityRole="header" className="flex-1 text-title-sm font-semibold text-foreground">
            {t("chat.archivedTitle")}
          </Text>
          <Text className="text-body text-muted-foreground tabular-nums">
            {archivedSessions.length}
          </Text>
        </View>
        <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
          {archivedSessions.map(renderRow)}
        </ScrollView>
        {renameDialog}
      </View>
    );
  }

  // History (default) view: active rows + a footer entry into the archive.
  const archivedEntry =
    archivedSessions.length > 0 ? (
      <Pressable
        onPress={() => setView("archived")}
        accessibilityRole="button"
        className="mx-3 mb-3 mt-2 min-h-12 flex-row items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 active:bg-secondary"
      >
        <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
          <Ionicons name="archive-outline" size={16} className="text-muted-foreground" />
        </View>
        <Text className="flex-1 text-body font-medium text-muted-foreground">
          {t("chat.archivedTitle")}
        </Text>
        <Text className="text-body text-muted-foreground tabular-nums">
          {archivedSessions.length}
        </Text>
        <Ionicons name="chevron-forward" size={14} className="text-muted-foreground" />
      </Pressable>
    ) : null;

  return (
    <View className="flex-1">
      <View className="px-4 pt-4 pb-3">
        <Text accessibilityRole="header" className="text-title-sm font-semibold text-foreground">{t("chat.chats")}</Text>
      </View>
      {pinnedAvailableAgents.length > 0 ? (
        <PinnedAgentsBar
          agents={pinnedAvailableAgents}
          onSelectAgent={handleSelectPinnedAgent}
          className="pb-3"
        />
      ) : null}
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        {sessionsRead.state !== "ready" ? (
          <CatalogStatus
            state={sessionsRead.state}
            onRetry={sessionsRead.retry}
            emptyMessage={t("chat.noChatsYet")}
          />
        ) : historySessions.length === 0 ? (
          <View className="px-4 py-8">
            <Text className="text-body text-muted-foreground text-center">
              {t("chat.noChatsYet")}
            </Text>
          </View>
        ) : (
          historySessions.map(renderRow)
        )}
        {archivedEntry}
      </ScrollView>
      {renameDialog}
    </View>
  );
}