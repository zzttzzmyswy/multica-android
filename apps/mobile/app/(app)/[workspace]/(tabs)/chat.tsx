/**
 * Chat tab — single-screen IA.
 *
 * Layout:
 *   View ─ Header(center: ChatTitleButton, right: ChatSessionActions)
 *        ─ (NoAgentBanner?)
 *        ─ KeyboardStickyView ─ ChatMessageList
 *                                        ─ OfflineBanner
 *                                        ─ ChatComposer
 *
 * Keyboard: the composer sits in a `KeyboardStickyView` from
 * react-native-keyboard-controller (the app already mounts its
 * `KeyboardProvider` at root) that lifts it by the full IME height. For
 * that lift to land exactly on the keyboard top, the composer's resting
 * position must be the bottom of the screen's content area — which under
 * the bottom tab bar it is not (the bar occupies the gap), so the tab bar
 * is hidden while the keyboard is open via the Chat screen's
 * `tabBarHideOnKeyboard` option in (tabs)/_layout.tsx. With the bar gone
 * the composer lifts flush against the IME, matching the issue page.
 * RN's built-in KeyboardAvoidingView is unreliable on Android edge-to-edge
 * (adjustResize is ignored once the window opts out of decor-fitting);
 * `ChatComposer` passes `manageKeyboard={false}` so the composer does not
 * stack its own keyboard handling on top of the sticky view.
 * Session switching, agent selection, and session deletion all happen
 * inside this screen via Modal sheets — there is no `/chat/[id]` sub-route.
 *
 * State (all local, none in Zustand):
 *   - activeSessionId   — which session is being viewed (null = new chat blank)
 *   - selectedAgentId   — overrides currentSession.agent_id when set (used
 *                         when starting a new chat with a freshly-picked agent)
 *   - sessionSheetOpen  — bottom modal visibility
 *   - agentPickerOpen   — bottom modal visibility
 *
 * Side effects:
 *   - useChatSessionRealtime(activeSessionId) for per-record WS events
 *   - auto markRead when entering a session with has_unread
 *   - ensureSession dedupe ref for concurrent first-message sends
 *
 * Optimistic send burst mirrors web's chat-window.tsx send sequence
 * (packages/views/chat/components/chat-window.tsx ~262-345):
 *   seed messages → seed pendingTask → flip activeSessionId → POST →
 *   patch pendingTask with server task_id + created_at.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { router, useLocalSearchParams } from "expo-router";
import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Agent,
  ChatMessage,
  ChatPendingTask,
  ChatQueuedTask,
  ChatQuickAction,
  ChatQuotedMessage,
} from "@multica/core/types";
import {
  enqueuePendingChatTask,
  hideQueuedChatMessages,
  prioritizePendingChatTask,
  removePendingChatTask,
} from "@multica/core/chat/pending";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { agentListAllOptions } from "@/data/queries/agents";
import { memberListOptions } from "@/data/queries/members";
import { runtimeListOptions } from "@/data/queries/runtimes";
import {
  chatKeys,
  chatMessagesOptions,
  chatPinnedAgentsOptions,
  chatSessionsOptions,
  chatWakeupsOptions,
  loadOlderChatMessages,
  pendingChatTaskOptions,
  sortChatSessions,
  sessionActivityTime,
  taskMessagesOptions,
} from "@/data/queries/chat";
import {
  loadLastChatSessionId,
  saveLastChatSessionId,
} from "@/data/stores/chat-last-session-store";
import {
  useCreateChatSession,
  useMarkChatSessionRead,
  useRegenerateChatQuickActions,
} from "@/data/mutations/chat";
import { useRetryChatWakeup } from "@/data/mutations/chat-wakeups";
import {
  usePinChatAgent,
  useUnpinChatAgent,
} from "@/data/mutations/chat-pinned-agents";
import { EMPTY_CHAT_MESSAGES_PAGE_STATE } from "@/lib/chat-message-page";
import type { ChatQuickActionsPendingState } from "@/lib/chat-quick-actions";
import { useQuickActionsPendingTimeout } from "@/lib/use-quick-actions-pending-timeout";
import {
  DRAFT_NEW_SESSION,
  useChatDraftsStore,
} from "@/data/stores/chat-drafts-store";
import { useChatSessionPickerStore } from "@/data/stores/chat-session-picker-store";
import { useChatSessionRealtime } from "@/data/realtime/use-chat-session-realtime";
import {
  invalidatePendingTask,
  reconcileAcceptedChatSend,
  removeChatMessageFromCache,
} from "@/data/realtime/chat-ws-updaters";
import { useMobileRunningAgentReplyStore } from "@/data/stores/running-agent-reply-store";
import {
  chatFindCounter,
  findInChatMessages,
  stepChatFindIndex,
} from "@/lib/chat-session-find";
import { ChatFindBar } from "@/components/chat/chat-find-bar";
import { canAssignAgent } from "@/lib/can-assign-agent";
import { useWorkspaceAgentAvailability } from "@/lib/workspace-agent-availability";
import { didPendingTaskFinish, isPendingTaskActive } from "@/lib/chat-task-polling";
import { useAgentPresence } from "@/lib/use-agent-presence";
import {
  applyQueuedTasksReorder,
  applyQueuedTaskUpdate,
  queueEditDraftText,
  reconcileQueueCancellation,
  reorderQueuedTaskIds,
} from "@/lib/chat-queue";
import { clearChatQueue } from "@/lib/chat-queue-clear";
import { findRetryTargetForFailure } from "@/lib/chat-failure";
import {
  isQuotedMessageUnavailableError,
  loadOlderUntilMessageFound,
  toQuotedMessage,
} from "@/lib/chat-quote";
import {
  canManagePinnedAgents,
  findLatestSessionForAgent,
  partitionPinnedAgents,
} from "@/lib/chat-pinned-agents";
import { planCancelRestore } from "@/lib/chat-draft-restore";
import { useChatDraftRestore } from "@/lib/use-chat-draft-restore";
import { Header } from "@/components/ui/header";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { ChatTitleButton } from "@/components/chat/chat-title-button";
import { ChatSessionActions } from "@/components/chat/chat-session-actions";
import { useChatSessionActions } from "@/components/chat/session-actions";
import { ChatMessageList } from "@/components/chat/chat-message-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatQueue } from "@/components/chat/chat-queue";
import { ChatWakeupsStrip } from "@/components/chat/chat-wakeups-strip";
import { ChatAppRequests } from "@/components/apps/app-requests";
import { ChatWakeupsSheet } from "@/components/chat/chat-wakeups-sheet";
import { PinnedAgentsBar } from "@/components/chat/pinned-agents-bar";
import { AgentPickerSheet } from "@/components/chat/agent-picker-sheet";
import { NoAgentBanner } from "@/components/chat/no-agent-banner";
import { AgentsUnavailableBanner } from "@/components/chat/agents-unavailable-banner";
import { ArchivedAgentBanner } from "@/components/chat/archived-agent-banner";
import { OfflineBanner } from "@/components/chat/offline-banner";
import { RuntimeRequiredBanner } from "@/components/chat/runtime-required-banner";
import { useChatSelectStore } from "@/data/chat-select-store";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import {
  isAgentArchived,
  resolveSessionAgent,
} from "@/lib/chat-session-agent";
import { chatProjectContextUnsupported } from "@/lib/chat-project-context";
import { canCustomizeConversationStarters } from "@multica/core/agents";
import {
  FOCUS_CONVERSATION_STARTERS,
  canEditAgentOnMobile,
} from "@/lib/conversation-starters-mobile";
import { serverConfigOptions } from "@/data/queries/config";
import { useTranslation } from "@/lib/i18n/react";

export default function ChatTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  // Deep link from an agent's detail page ("Chat with this agent"). Web's
  // equivalent is `${paths.chat()}?agent=<id>` (`agent-detail-page.tsx:313`);
  // this tab had no param reader, so that link landed on a blank conversation
  // with whichever agent happened to sort first.
  const { agent: agentParam, session: sessionParam } = useLocalSearchParams<{
    agent?: string;
    session?: string;
  }>();
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const [wakeupsSheetOpen, setWakeupsSheetOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const [scrollToMessageId, setScrollToMessageId] = useState<string | null>(null);
  const [scrollToNonce, setScrollToNonce] = useState(0);
  const [quoteHighlightedId, setQuoteHighlightedId] = useState<string | null>(null);
  const [jumpingToQuote, setJumpingToQuote] = useState(false);
  const [composerExpandTrigger, setComposerExpandTrigger] = useState<string | null>(null);
  const quoteJumpAttemptRef = useRef(0);
  const quoteHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningAgentReply = useMobileRunningAgentReplyStore(
    (s) => s.runningAgentReply,
  );
  // Rename / pin / archive / delete menu — shares its action sheet + rename
  // dialog with the session-switch sheet (components/chat/session-actions).
  const { showActions: showSessionActions, renameDialog } =
    useChatSessionActions();

  // Bridge to the chat-sessions formSheet route. Mirror local
  // activeSessionId into the store so the picker can render the current
  // selection's check mark; consume the picker's one-shot select request
  // via useEffect.
  const setStoreActiveSessionId = useChatSessionPickerStore(
    (s) => s.setActiveSessionId,
  );
  const selectRequest = useChatSessionPickerStore((s) => s.selectRequest);
  const consumeSelect = useChatSessionPickerStore((s) => s.consumeSelect);
  const agentRequest = useChatSessionPickerStore((s) => s.agentRequest);
  const consumePickAgent = useChatSessionPickerStore((s) => s.consumePickAgent);
  useEffect(() => {
    setStoreActiveSessionId(activeSessionId);
  }, [activeSessionId, setStoreActiveSessionId]);

  // ── Server state ───────────────────────────────────────────────────────
  const { data: sessions = [] } = useQuery(chatSessionsOptions(wsId));
  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { data: runtimes = [] } = useQuery(runtimeListOptions(wsId));
  const { data: pinnedAgents = [] } = useQuery(chatPinnedAgentsOptions(wsId));

  // ── Auto-hydrate active session on first Chat tab entry ────────────────
  // Mobile-only deviation from web: web's chat-window opens to an empty
  // state when no `activeSessionId` is persisted; on a phone, picking
  // a session is 4 taps, so restore where the user left off. Prefer the
  // last-viewed session; if another conversation has newer activity, open
  // that most-recently-updated one instead (MYS-…). One-shot per workspace.
  const hydratedWsRef = useRef<string | null>(null);
  useEffect(() => {
    if (!wsId) return;
    if (hydratedWsRef.current === wsId) return;
    if (sessions.length === 0) {
      hydratedWsRef.current = wsId;
      return;
    }
    hydratedWsRef.current = wsId;
    void (async () => {
      const lastId = await loadLastChatSessionId();
      const sorted = sortChatSessions(sessions);
      const last = lastId ? (sessions.find((s) => s.id === lastId) ?? null) : null;
      // The last-viewed session wins unless a different session has newer
      // activity — then surface that one so the user sees the fresh turn.
      const open =
        last && sorted[0] && sessionActivityTime(sorted[0]) > sessionActivityTime(last)
          ? sorted[0].id
          : (last?.id ?? sorted[0].id);
      // Never clobber a session another surface already selected. This effect
      // awaits a SecureStore read, so a selection made while it was in flight
      // (the chat-sessions sheet, or the Mika bootstrap navigating here with
      // its brand-new session) lands first and must win — otherwise the
      // restore heuristic overwrites it with the previously-viewed chat.
      setActiveSessionId((current) => current ?? open);
    })();
  }, [wsId, sessions]);
  // Remember the session the user leaves open so the next launch restores it.
  useEffect(() => {
    if (activeSessionId) void saveLastChatSessionId(activeSessionId);
  }, [activeSessionId]);
  const { data: messages = [], isLoading: messagesLoading } = useQuery(
    chatMessagesOptions(activeSessionId),
  );
  const { data: pendingTask } = useQuery(
    pendingChatTaskOptions(activeSessionId),
  );
  const { data: wakeups = [] } = useQuery(chatWakeupsOptions(activeSessionId));
  const activeWakeupCount = useMemo(
    () => wakeups.filter((w) => w.status === "active").length,
    [wakeups],
  );

  // ── Windowed history (C1) ──────────────────────────────────────────────
  // The list opens on the newest page; the cursor state tells it whether
  // anything older exists and what to ask for next.
  const { data: messagesPageState } = useQuery({
    queryKey: chatKeys.messagesPage(activeSessionId ?? ""),
    // Client-only cache: written by `chatMessagesOptions`' queryFn and by
    // `loadOlderChatMessages`. Nothing to fetch on its own.
    queryFn: () => EMPTY_CHAT_MESSAGES_PAGE_STATE,
    enabled: false,
    staleTime: Infinity,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderLoadFailed, setOlderLoadFailed] = useState(false);
  const handleLoadOlder = useCallback(async () => {
    if (!activeSessionId) return;
    setLoadingOlder(true);
    setOlderLoadFailed(false);
    try {
      await loadOlderChatMessages(qc, activeSessionId);
    } catch {
      // The header row offers a retry; without this the scrollback would just
      // stop at the window edge with no explanation.
      setOlderLoadFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  }, [activeSessionId, qc]);

  // ── Follow-up suggestions (C3) ─────────────────────────────────────────
  const { data: quickActionsPending = null } = useQuery({
    queryKey: chatKeys.quickActionsPending(activeSessionId ?? ""),
    queryFn: (): ChatQuickActionsPendingState | null => null,
    enabled: false,
    staleTime: Infinity,
  });
  useQuickActionsPendingTimeout(activeSessionId, quickActionsPending);
  const regenerateQuickActions = useRegenerateChatQuickActions();
  const handleRegenerateQuickActions = useCallback(
    (message: ChatMessage) => {
      if (!activeSessionId) return;
      return regenerateQuickActions.mutateAsync({
        sessionId: activeSessionId,
        messageId: message.id,
      });
    },
    [activeSessionId, regenerateQuickActions],
  );
  // Stable ref — draft typing must not rebuild `visibleMessages` (a fresh
  // array reference would defeat ChatMessageList's memo and re-render every
  // bubble per keystroke). Rebuilds only when either input changes.
  const visibleMessages = useMemo(
    () => hideQueuedChatMessages(messages, pendingTask),
    [messages, pendingTask],
  );

  // In-session history search over loaded messages (never calls Agent-only /api/chat/history/search).
  const findMatches = useMemo(
    () => (findOpen ? findInChatMessages(visibleMessages, findQuery) : []),
    [findOpen, visibleMessages, findQuery],
  );
  const prevFindQueryRef = useRef(findQuery);
  useEffect(() => {
    if (!findOpen) return;
    if (prevFindQueryRef.current !== findQuery) {
      prevFindQueryRef.current = findQuery;
      setFindActiveIndex(findMatches.length > 0 ? findMatches.length - 1 : 0);
    } else if (findMatches.length > 0 && findActiveIndex >= findMatches.length) {
      setFindActiveIndex(findMatches.length - 1);
    }
  }, [findOpen, findQuery, findMatches.length, findActiveIndex]);

  const activeFindMatch =
    findOpen && findMatches.length > 0
      ? (findMatches[Math.min(Math.max(findActiveIndex, 0), findMatches.length - 1)] ?? null)
      : null;

  useEffect(() => {
    if (!findOpen || !activeFindMatch) return;
    setScrollToMessageId(activeFindMatch.messageId);
    setScrollToNonce((n) => n + 1);
  }, [findOpen, activeFindMatch]);

  const findCounterState = useMemo(
    () => chatFindCounter(findQuery, findMatches.length, findActiveIndex),
    [findQuery, findMatches.length, findActiveIndex],
  );

  const handleFindPrev = useCallback(() => {
    if (findMatches.length === 0) return;
    setFindActiveIndex((curr) => stepChatFindIndex(curr, findMatches.length, "prev"));
    setScrollToNonce((n) => n + 1);
  }, [findMatches.length]);

  const handleFindNext = useCallback(() => {
    if (findMatches.length === 0) return;
    setFindActiveIndex((curr) => stepChatFindIndex(curr, findMatches.length, "next"));
    setScrollToNonce((n) => n + 1);
  }, [findMatches.length]);

  const handleCloseFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery("");
    setFindActiveIndex(0);
    setScrollToMessageId(null);
  }, []);

  // When the in-flight task clears (the server finished the turn), refetch
  // the authoritative messages so the final reply renders even if the WS
  // terminal event never arrived. Without this, stale caches (staleTime:
  // Infinity) keep the "Thinking" pill up until the user sends another
  // message — the bug this fallback closes.
  const prevPendingTaskRef = useRef<ChatPendingTask | null | undefined>(
    pendingTask,
  );
  useEffect(() => {
    const prev = prevPendingTaskRef.current;
    prevPendingTaskRef.current = pendingTask;
    if (didPendingTaskFinish(prev, pendingTask) && activeSessionId) {
      qc.invalidateQueries({ queryKey: chatKeys.messages(activeSessionId) });
    }
  }, [pendingTask, activeSessionId, qc]);
  // Live execution trace for the in-flight task. `task:message` WS events
  // append rows to this same cache key via `appendTaskMessage`. WS is the
  // primary stream, but on flaky mobile networks events drop and the agent's
  // thinking / tool_use / tool_result trace never appears (web streams them).
  // While the task is active, poll the task-message endpoint every 2s so the
  // trace shows within a tick or two of the server writing rows; for historical
  // messages (taskMessageOptions callers in run-log / message-list) nothing
  // changes — this override lives only in the active-task query.
  const { data: liveTaskMessages = [] } = useQuery({
    ...taskMessagesOptions(pendingTask?.task_id),
    refetchInterval: isPendingTaskActive(pendingTask) ? 2_000 : false,
  });

  // ── Derived ────────────────────────────────────────────────────────────
  const memberRole = useMemo(
    () => members.find((m) => m.user_id === userId)?.role,
    [members, userId],
  );

  const availableAgents = useMemo(
    () =>
      agents.filter(
        (a) => !a.archived_at && canAssignAgent(a, userId, memberRole),
      ),
    [agents, userId, memberRole],
  );
  const canPinAgents = canManagePinnedAgents(memberRole);
  const { pinned: pinnedAvailableAgents } = useMemo(
    () => partitionPinnedAgents(availableAgents, pinnedAgents),
    [availableAgents, pinnedAgents],
  );
  const pinAgent = usePinChatAgent();
  const unpinAgent = useUnpinChatAgent();
  const retryWakeup = useRetryChatWakeup();

  const handleTogglePinAgent = useCallback(
    (agentId: string, currentlyPinned: boolean) => {
      if (!canPinAgents) return;
      if (currentlyPinned) {
        unpinAgent.mutate(agentId);
      } else {
        pinAgent.mutate(agentId);
      }
    },
    [canPinAgents, pinAgent, unpinAgent],
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  // Active agent: explicit selection wins; otherwise inherit from the
  // active session; otherwise pick the first available agent. The session
  // branch resolves from the archived-inclusive list (`agents`) — an archived
  // agent is filtered out of `availableAgents`, and inheriting from there
  // would silently drop the session's identity.
  const currentAgent: Agent | null = useMemo(() => {
    if (selectedAgentId) {
      return availableAgents.find((a) => a.id === selectedAgentId) ?? null;
    }
    if (activeSession) {
      return resolveSessionAgent(agents, activeSession.agent_id);
    }
    return availableAgents[0] ?? null;
  }, [selectedAgentId, availableAgents, activeSession, agents]);

  // Conversation starters (MUL-6629): whether THIS viewer gets offered a way
  // to edit the active agent's suggestions. Three independent reasons to stay
  // silent, all owned by `canCustomizeConversationStarters` — no agent or an
  // archived one, a backend that does not persist starters, or a viewer who
  // may not edit this agent. The config read fails closed, so an older server
  // simply never grows the affordance.
  const { data: serverConfig } = useQuery(serverConfigOptions());
  const canCustomizeStarters = canCustomizeConversationStarters(currentAgent, {
    conversationStartersSupported:
      serverConfig?.agent_conversation_starters_supported === true,
    canEditAgent: canEditAgentOnMobile({
      agent: currentAgent,
      currentUserId: userId,
      currentRole: memberRole,
    }),
  });
  const handleCustomizeStarters = useCallback(() => {
    if (!currentAgent || !wsSlug) return;
    router.push({
      pathname: "/[workspace]/more/agents/[id]/edit",
      params: {
        workspace: wsSlug,
        id: currentAgent.id,
        // Lands the form ON the starters block rather than at the top of a
        // long page — the whole point of the link is to reach that setting.
        focus: FOCUS_CONVERSATION_STARTERS,
      },
    });
  }, [currentAgent, wsSlug]);

  // Retired agent: the conversation is read-only history.
  const sessionAgentArchived = isAgentArchived(currentAgent);

  const {
    availability,
    retry: retryAvailability,
  } = useWorkspaceAgentAvailability();
  const presenceDetail = useAgentPresence(wsId, currentAgent?.id);
  const presenceAvailability =
    presenceDetail === "loading" ? undefined : presenceDetail.availability;
  const isArchived = activeSession?.status === "archived";
  const runtimeBound =
    currentAgent !== null && isAgentRuntimeBound(currentAgent);
  const sending = !!pendingTask?.task_id;

  // Soft capability gate behind the composer's project-context warning (web's
  // useChatProjectContextSupport): resolve the active agent's runtime row from
  // the warm cache. No agent / no bound runtime / row not cached → "cannot
  // tell" → no warning (a spurious warning is worse than a dropped
  // description).
  const sessionRuntime = useMemo(
    () =>
      currentAgent?.runtime_id
        ? (runtimes.find((r) => r.id === currentAgent.runtime_id) ?? null)
        : null,
    [runtimes, currentAgent?.runtime_id],
  );
  const projectContextUnsupported = chatProjectContextUnsupported(sessionRuntime);

  // ── Drafts ─────────────────────────────────────────────────────────────
  const draftKey = activeSessionId ?? DRAFT_NEW_SESSION;
  const draft = useChatDraftsStore((s) => s.drafts[draftKey] ?? "");
  const quotedMessage = useChatDraftsStore(
    (s) => s.quotedMessages[draftKey] ?? null,
  );
  const setDraft = useChatDraftsStore((s) => s.setDraft);
  const clearDraft = useChatDraftsStore((s) => s.clearDraft);
  const setQuotedMessage = useChatDraftsStore((s) => s.setQuotedMessage);
  const clearQuotedMessage = useChatDraftsStore((s) => s.clearQuotedMessage);
  const promoteNewDraft = useChatDraftsStore((s) => s.promoteNewDraft);

  // ── Cancelled-prompt restoration (#5219) ───────────────────────────────
  // Stop deletes the prompt the user just sent when the turn had produced no
  // output yet — on web the recovery is two complementary paths (synchronous
  // restore from the cancel response, plus a durable server row), and both are
  // wired here. The composer decides whether it is in a state to take the offer
  // (see `RestoreApplication`); the owner only decides whether to make it.
  const {
    restoreDraftRequest,
    application: restoreApplication,
    confirmRestoreApplied,
    enqueueLocalRestore,
    settleDurableRestore,
  } = useChatDraftRestore(activeSessionId);

  // ── Realtime ───────────────────────────────────────────────────────────
  useChatSessionRealtime(activeSessionId, () => {
    setActiveSessionId(null);
  });

  // Exit text-selection mode whenever the chat tab loses focus. Expo
  // Router bottom tabs stay mounted across tab switches, so a plain
  // useEffect cleanup wouldn't fire — useFocusEffect is the navigation-
  // aware equivalent.
  useFocusEffect(
    useCallback(() => () => useChatSelectStore.getState().clear(), []),
  );

  // Sessions can change without the tab blurring. Do not carry selection
  // mode (or its Done toolbar) into a different conversation.
  useEffect(() => {
    useChatSelectStore.getState().clear();
  }, [activeSessionId]);

  // Reset in-session search, wakeup sheet, and quote jump state on session switch.
  useEffect(() => {
    setFindOpen(false);
    setFindQuery("");
    setFindActiveIndex(0);
    setScrollToMessageId(null);
    setWakeupsSheetOpen(false);
    quoteJumpAttemptRef.current += 1;
    setJumpingToQuote(false);
    setQuoteHighlightedId(null);
    if (quoteHighlightTimerRef.current) {
      clearTimeout(quoteHighlightTimerRef.current);
      quoteHighlightTimerRef.current = null;
    }
  }, [activeSessionId]);

  useEffect(() => {
    return () => {
      if (quoteHighlightTimerRef.current) {
        clearTimeout(quoteHighlightTimerRef.current);
      }
    };
  }, []);

  // ── Auto markRead while viewing a session with unread state ──────────
  const isFocused = useIsFocused();
  const markRead = useMarkChatSessionRead();
  useEffect(() => {
    if (!isFocused) return;
    if (!activeSessionId) return;
    if (!activeSession?.has_unread) return;
    markRead.mutate(activeSessionId);
  }, [isFocused, activeSessionId, activeSession?.has_unread, markRead]);

  // ── Mutations ──────────────────────────────────────────────────────────
  const createSession = useCreateChatSession();

  // ── Send burst ─────────────────────────────────────────────────────────
  const sessionPromiseRef = useRef<Promise<string | null> | null>(null);

  const ensureSession = useCallback(
    async (titleSeed: string): Promise<string | null> => {
      if (activeSessionId) return activeSessionId;
      if (!currentAgent) return null;
      if (sessionPromiseRef.current) return sessionPromiseRef.current;

      const promise = (async () => {
        try {
          const session = await createSession.mutateAsync({
            agent_id: currentAgent.id,
            title: titleSeed.slice(0, 50),
          });
          return session.id;
        } finally {
          sessionPromiseRef.current = null;
        }
      })();
      sessionPromiseRef.current = promise;
      return promise;
    },
    [activeSessionId, currentAgent, createSession],
  );

  const handleSend = useCallback(
    async (
      content: string,
      attachmentIds: string[] = [],
      options: {
        clearDraft?: boolean;
        queue?: boolean;
        quotedMessage?: ChatQuotedMessage | null;
      } = {},
    ) => {
      if (!currentAgent) return;
      if (sessionAgentArchived) return;
      if (!runtimeBound) {
        Alert.alert(
          t("chat.runtimeRequired"),
          t("chat.bindRuntime"),
        );
        return;
      }

      const isNewSession = !activeSessionId;
      const sessionId = await ensureSession(content);
      if (!sessionId) return;

      const effectiveQuote =
        options.quotedMessage !== undefined
          ? options.quotedMessage
          : quotedMessage;

      const sentAt = new Date().toISOString();
      const optimistic: ChatMessage = {
        id: `optimistic-${Date.now()}`,
        chat_session_id: sessionId,
        role: "user",
        content,
        task_id: null,
        created_at: sentAt,
        ...(effectiveQuote ? { quoted_message: effectiveQuote } : {}),
      };
      const optimisticTaskId = `optimistic-${optimistic.id}`;
      qc.setQueryData<ChatMessage[]>(chatKeys.messages(sessionId), (old) =>
        old ? [...old, optimistic] : [optimistic],
      );
      qc.setQueryData<ChatPendingTask>(
        chatKeys.pendingTask(sessionId),
        (old) =>
          enqueuePendingChatTask(
            old,
            {
              task_id: optimisticTaskId,
              status: "queued",
              created_at: sentAt,
              message_id: optimistic.id,
              content,
              ...(effectiveQuote ? { quoted_message: effectiveQuote } : {}),
            },
            Boolean(old?.task_id),
          ),
      );
      if (isNewSession) {
        promoteNewDraft(sessionId);
        setActiveSessionId(sessionId);
      }

      try {
        const result = await api.sendChatMessage(sessionId, content, {
          attachmentIds: attachmentIds.length > 0 ? attachmentIds : undefined,
          queue: options.queue,
          quotedMessageId: effectiveQuote?.id,
        });
        reconcileAcceptedChatSend(qc, {
          chat_session_id: sessionId,
          optimistic_message_id: optimistic.id,
          optimistic_task_id: optimisticTaskId,
          content,
          quoted_message: effectiveQuote ?? undefined,
          result,
        });
        if (options.clearDraft !== false) {
          clearDraft(sessionId);
          clearQuotedMessage(sessionId);
        }
      } catch (err) {
        qc.setQueryData<ChatMessage[]>(chatKeys.messages(sessionId), (old) =>
          old ? old.filter((m) => m.id !== optimistic.id) : old,
        );
        qc.setQueryData<ChatPendingTask>(
          chatKeys.pendingTask(sessionId),
          (old) => removePendingChatTask(old, optimisticTaskId),
        );
        if (isQuotedMessageUnavailableError(err)) {
          Alert.alert(
            t("chat.quote.sendFailedTitle"),
            t("chat.quote.sendFailedToast"),
            [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("chat.quote.clearAndResend"),
                onPress: () => {
                  clearQuotedMessage(sessionId);
                  clearQuotedMessage(draftKey);
                  void handleSend(content, attachmentIds, {
                    ...options,
                    quotedMessage: null,
                  }).catch(() => {});
                },
              },
            ],
          );
        }
        throw err;
      }
    },
    [
      activeSessionId,
      currentAgent,
      runtimeBound,
      sessionAgentArchived,
      ensureSession,
      quotedMessage,
      qc,
      promoteNewDraft,
      clearDraft,
      clearQuotedMessage,
      draftKey,
      t,
    ],
  );

  // ── Quick-action follow-up (stable ref — feeds FlashList cells) ──────
  const handleQuickAction = useCallback(
    (action: ChatQuickAction) =>
      handleSend(action.prompt, [], { clearDraft: false, quotedMessage: null }),
    [handleSend],
  );

  // ── Quote reply + jump to original ─────────────────────────────────────
  const handleQuoteMessage = useCallback(
    (message: ChatMessage) => {
      setQuotedMessage(draftKey, toQuotedMessage(message));
      setComposerExpandTrigger(`quote:${message.id}:${Date.now()}`);
    },
    [draftKey, setQuotedMessage],
  );

  const handleClearQuotedMessage = useCallback(() => {
    clearQuotedMessage(draftKey);
  }, [draftKey, clearQuotedMessage]);

  const handleJumpToQuotedMessage = useCallback(
    async (messageId: string) => {
      if (!activeSessionId) return;
      const attempt = ++quoteJumpAttemptRef.current;
      const sessionId = activeSessionId;
      // Pause autoscroll-to-bottom before loading older pages so the list
      // does not bounce back to the tail while history prepends.
      setJumpingToQuote(true);
      try {
        const found = await loadOlderUntilMessageFound({
          messageId,
          getMessages: () =>
            qc.getQueryData<ChatMessage[]>(chatKeys.messages(sessionId)) ?? [],
          hasMore: () =>
            (
              qc.getQueryData<typeof EMPTY_CHAT_MESSAGES_PAGE_STATE>(
                chatKeys.messagesPage(sessionId),
              ) ?? EMPTY_CHAT_MESSAGES_PAGE_STATE
            ).hasMore,
          loadOlder: () => loadOlderChatMessages(qc, sessionId),
          isAborted: () => quoteJumpAttemptRef.current !== attempt,
        });
        if (quoteJumpAttemptRef.current !== attempt) return;
        if (!found) {
          Alert.alert(t("chat.quote.unavailable"));
          return;
        }
        setScrollToMessageId(messageId);
        setScrollToNonce((n) => n + 1);
        setQuoteHighlightedId(messageId);
        if (quoteHighlightTimerRef.current) {
          clearTimeout(quoteHighlightTimerRef.current);
        }
        quoteHighlightTimerRef.current = setTimeout(() => {
          setQuoteHighlightedId((curr) => (curr === messageId ? null : curr));
        }, 2_400);
      } finally {
        if (quoteJumpAttemptRef.current === attempt) {
          setJumpingToQuote(false);
        }
      }
    },
    [activeSessionId, qc, t],
  );

  // ── Three-tier failure recovery callbacks ──────────────────────────────
  const handleRetryFailedMessage = useCallback(
    async (failedMessage: ChatMessage) => {
      if (!activeSessionId) return;
      const target = findRetryTargetForFailure(messages, failedMessage);
      if (!target) return;
      if (target.kind === "wakeup") {
        await retryWakeup.mutateAsync({
          sessionId: activeSessionId,
          wakeupId: target.wakeupId,
        });
        return;
      }
      const quoted = target.quotedMessageId
        ? { id: target.quotedMessageId }
        : null;
      await handleSend(target.content, target.attachmentIds, {
        clearDraft: false,
        quotedMessage: quoted,
      });
    },
    [activeSessionId, messages, retryWakeup, handleSend],
  );

  const handleOpenAgentSettings = useCallback(
    (agentId: string) => {
      if (!wsSlug) return;
      router.push({
        pathname: "/[workspace]/more/agents/[id]",
        params: { workspace: wsSlug, id: agentId },
      });
    },
    [wsSlug],
  );

  const handleStartNewChatWithCurrentAgent = useCallback(() => {
    if (currentAgent) {
      setSelectedAgentId(currentAgent.id);
    }
    setActiveSessionId(null);
  }, [currentAgent]);

  // Stable ref — passing an inline arrow would force ChatMessageList to
  // re-render every bubble on every keystroke (draft → ChatTab re-render).
  const handlePickPrompt = useCallback(
    (text: string) => setDraft(draftKey, text),
    [draftKey, setDraft],
  );

  // ── Cancel in-flight ───────────────────────────────────────────────────
  // Stop deletes the prompt the user just sent when the turn had not produced
  // output yet, so the cancel response is READ rather than discarded: the
  // server hands the text back here on the synchronous branch, and switches to
  // the durable-row branch when this client declares the capability (it does —
  // see `api.cancelTaskById`). Both branches are handled; neither may drop the
  // user's words.
  const handleStop = useCallback(() => {
    if (!pendingTask?.task_id || !activeSessionId) return;
    if (pendingTask.status === "queued") return;
    const taskId = pendingTask.task_id;
    const sessionId = activeSessionId;
    qc.setQueryData<ChatPendingTask>(chatKeys.pendingTask(sessionId), (old) =>
      removePendingChatTask(old, taskId),
    );
    void api
      .cancelTaskById(taskId)
      .then((result) => {
        const plan = planCancelRestore(result.cancelled_chat_message, {
          sessionId,
          restoreDraftToInput: true,
        });
        // The server really deleted that message; leaving the bubble up would
        // render a prompt that no longer exists.
        if (plan.removeMessageId) {
          removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
        }
        if (plan.restore) enqueueLocalRestore(plan.restore);
      })
      .catch(() => {
        // Silent — task may have already terminated server-side.
      })
      .finally(() => invalidatePendingTask(qc, sessionId));
  }, [
    pendingTask?.task_id,
    pendingTask?.status,
    activeSessionId,
    qc,
    enqueueLocalRestore,
  ]);

  // ── Chat queue (queued-task) actions ───────────────────────────────────
  const patchPending = useCallback(
    (updater: (old: ChatPendingTask | undefined) => ChatPendingTask) => {
      if (!activeSessionId) return;
      qc.setQueryData<ChatPendingTask>(chatKeys.pendingTask(activeSessionId), updater);
    },
    [activeSessionId, qc],
  );

  const handleQueueSendNow = useCallback(
    async (task: ChatQueuedTask) => {
      if (!activeSessionId) return;
      const sessionId = activeSessionId;
      // 乐观把目标任务提到队首；无论成败 finally 一律以 pending-task 权威刷新。
      patchPending((old) => prioritizePendingChatTask(old, task.task_id));
      try {
        const result = await api.prioritizeQueuedChatTask(
          sessionId,
          task.task_id,
        );
        if (result.task_id !== task.task_id) {
          throw new Error("invalid prioritize response");
        }
        if (result.active_task_id) {
          // 目标已接管 head —— 停掉先前 running 的任务（web 同路径经
          // cancelChatTask 停止，见 use-chat-task-actions.ts）。该任务已经
          // 有输出才会被 Steer 顶掉，故服务端走同步分支回填；这里同样读回
          // 响应，避免「顶掉即丢字」。
          await api
            .cancelTaskById(result.active_task_id)
            .then((cancelled) => {
              const plan = planCancelRestore(cancelled.cancelled_chat_message, {
                sessionId,
                restoreDraftToInput: true,
              });
              if (plan.removeMessageId) {
                removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
              }
              if (plan.restore) enqueueLocalRestore(plan.restore);
            })
            .catch(() => {
              // Silent — the task may have already terminated.
            });
        }
      } finally {
        invalidatePendingTask(qc, sessionId);
      }
    },
    [activeSessionId, patchPending, qc, enqueueLocalRestore],
  );

  const handleQueueEdit = useCallback(
    async (task: ChatQueuedTask) => {
      if (!activeSessionId) return;
      const sessionId = activeSessionId;
      await reconcileQueueCancellation(async () => {
        // queue_action=edit 在服务端取消排队任务。本地 `queueEditDraftText`
        // 只是 composer 缓存里的乐观文本；服务端的权威内容随响应
        // `cancelled_chat_message` 回来（web 同路径），因此以响应为准，
        // 缓存缺失时才退回本地构造与占位文案。
        const result = await api.cancelTaskById(task.task_id, {
          queuedAction: "edit",
          sessionId,
        });
        const plan = planCancelRestore(result.cancelled_chat_message, {
          sessionId,
          // 显式 remove 才是丢弃；edit 的语义就是「拿回来改」，所以回填。
          restoreDraftToInput: true,
        });
        if (plan.removeMessageId) {
          removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
        }
        if (plan.restore) {
          setDraft(sessionId, plan.restore.content);
          // `queue_action=edit` both writes a durable row and returns the same
          // content in this response, so the row is already satisfied — record
          // it applied and consume it now instead of waiting a round trip for
          // the composer to pick it up from the draft-restores fetch.
          settleDurableRestore(sessionId, plan.restore.id);
        } else {
          setDraft(sessionId, queueEditDraftText(task) ?? t("chat.queue.fallback"));
        }
        patchPending((old) => removePendingChatTask(old, task.task_id));
      }, () => invalidatePendingTask(qc, sessionId));
    },
    [activeSessionId, patchPending, setDraft, t, qc, settleDurableRestore],
  );

  const handleQueueRemove = useCallback(
    async (task: ChatQueuedTask) => {
      if (!activeSessionId) return;
      const sessionId = activeSessionId;
      await reconcileQueueCancellation(async () => {
        // 显式 remove 是丢弃：服务端会删掉这条排队消息，但**不回填** composer。
        // 仍要读响应，把被删掉的那条气泡从缓存里摘掉，否则界面上会留一条
        // 服务端已经不存在、且永远不会再执行的消息。
        const result = await api.cancelTaskById(task.task_id, {
          queuedAction: "remove",
          sessionId,
        });
        const plan = planCancelRestore(result.cancelled_chat_message, {
          sessionId,
          queuedAction: "remove",
          restoreDraftToInput: false,
        });
        if (plan.removeMessageId) {
          removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
        }
        patchPending((old) => removePendingChatTask(old, task.task_id));
      }, () => invalidatePendingTask(qc, sessionId));
    },
    [activeSessionId, patchPending, qc],
  );

  const handleQueueUpdate = useCallback(
    async (task: ChatQueuedTask, content: string): Promise<boolean> => {
      if (!activeSessionId) return false;
      const sessionId = activeSessionId;
      try {
        const updated = await api.updateQueuedChatTask(
          sessionId,
          task.task_id,
          content,
        );
        if (!updated.task_id) {
          throw new Error("invalid update queued task response");
        }
        patchPending((old) => applyQueuedTaskUpdate(old, updated));
        return true;
      } finally {
        invalidatePendingTask(qc, sessionId);
      }
    },
    [activeSessionId, patchPending, qc],
  );

  const handleQueueMove = useCallback(
    async (task: ChatQueuedTask, direction: "up" | "down"): Promise<void> => {
      if (!activeSessionId) return;
      const sessionId = activeSessionId;
      const currentTasks = pendingTask?.queued_tasks ?? [];
      const nextIds = reorderQueuedTaskIds(
        currentTasks,
        task.task_id,
        direction,
      );
      if (!nextIds) return;
      try {
        const res = await api.reorderQueuedChatTasks(sessionId, nextIds);
        patchPending((old) => applyQueuedTasksReorder(old, res.queued_tasks));
      } finally {
        invalidatePendingTask(qc, sessionId);
      }
    },
    [activeSessionId, pendingTask?.queued_tasks, patchPending, qc],
  );

  const handleQueueClear = useCallback(async () => {
    if (!activeSessionId) return;
    // 清空不只发生在 pendingTask 缓存里：被滤掉的排队气泡本体仍在 messages
    // 缓存中，队列一空它们就会以「服务端已删」的状态重新现身。收尾逻辑
    // （摘要清单 → 摘气泡 → 清队列 → 失效）集中在 lib/chat-queue-clear.ts，
    // 与 web handleClearQueuedTasks 同序。失败时抛给 ChatQueue 弹 Alert。
    await clearChatQueue(qc, activeSessionId, wsId);
  }, [activeSessionId, qc, wsId]);

  // ── Header / sheet actions ─────────────────────────────────────────────
  const handleNewChat = useCallback(() => {
    if (availableAgents.length > 1) {
      setAgentPickerOpen(true);
      return;
    }
    setSelectedAgentId(null);
    setActiveSessionId(null);
  }, [availableAgents.length]);

  const handlePickAgent = useCallback((agent: Agent) => {
    setSelectedAgentId(agent.id);
    setActiveSessionId(null);
  }, []);

  // Tapping a pinned agent capsule jumps straight to its latest active thread
  // when one exists, or opens a fresh conversation with that agent.
  const handleSelectPinnedAgent = useCallback(
    (agent: Agent) => {
      const latest = findLatestSessionForAgent(sessions, agent.id);
      if (latest) {
        setSelectedAgentId(null);
        setActiveSessionId(latest.id);
      } else {
        setSelectedAgentId(agent.id);
        setActiveSessionId(null);
      }
    },
    [sessions],
  );

  // Apply an `?session=<id>` deep link (e.g. tapping a chat reply notification)
  // once per distinct id so the notification lands straight on that conversation.
  const appliedSessionParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sessionParam) {
      appliedSessionParamRef.current = null;
      return;
    }
    if (appliedSessionParamRef.current === sessionParam) return;
    appliedSessionParamRef.current = sessionParam;
    setSelectedAgentId(null);
    setActiveSessionId(sessionParam);
  }, [sessionParam]);

  // Apply an `?agent=<id>` deep link exactly once per distinct id, through the
  // SAME path `handlePickAgent` uses (select the agent, drop to a blank
  // conversation). Gated on `availableAgents` so the id is only honoured for an
  // agent this viewer can actually start a run with — an archived agent, a
  // private one they cannot assign, or a stale id from an old link must not
  // leave the composer pointed at an actor that will fail on send. When the
  // gate never passes (e.g. archived agent), the tab keeps its normal default
  // rather than sticking on an empty selection.
  const appliedAgentParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!agentParam) {
      appliedAgentParamRef.current = null;
      return;
    }
    if (appliedAgentParamRef.current === agentParam) return;
    if (!availableAgents.some((a) => a.id === agentParam)) return;
    appliedAgentParamRef.current = agentParam;
    setSelectedAgentId(agentParam);
    setActiveSessionId(null);
  }, [agentParam, availableAgents]);

  // Apply the user's pick from the chat-sessions route (or "no session"
  // when they delete the active one in the sheet).
  useEffect(() => {
    if (!selectRequest) return;
    setSelectedAgentId(null);
    setActiveSessionId(selectRequest.id);
    consumeSelect();
  }, [selectRequest, consumeSelect]);

  // Apply a pinned-agent quick-launch pick from the chat-sessions route.
  useEffect(() => {
    if (!agentRequest) return;
    setSelectedAgentId(agentRequest.agentId);
    setActiveSessionId(null);
    consumePickAgent();
  }, [agentRequest, consumePickAgent]);

  // ⋯ menu on the active session — rename / pin / archive / delete via the
  // shared session-actions sheet (clears the active session on delete).
  const handleSessionMenu = useCallback(() => {
    if (!activeSession) return;
    showSessionActions(activeSession, {
      // The open session's own pending task, so the menu swaps archive for
      // stop exactly while this chat is running.
      runningTask: pendingTask?.task_id ? { task_id: pendingTask.task_id } : null,
      onDeleted: () => setActiveSessionId(null),
    });
  }, [activeSession, showSessionActions, pendingTask]);

  // ── Composer disabled-state ────────────────────────────────────────────
  // Only `"none"` disables on availability grounds. `"error"` deliberately does
  // NOT: a failed agent-list read is not evidence that the workspace has no
  // agents, and locking the input on it made a network blip look like a
  // permanent dead end (MYS-1924). The banner above the list carries the
  // failure and its retry instead; the send path already refuses safely
  // (`!currentAgent`), so an enabled composer cannot produce a bad request.
  const disabled =
    !currentAgent ||
    availability === "none" ||
    isArchived === true ||
    sessionAgentArchived ||
    !runtimeBound;
  const disabledReason = !currentAgent
    ? t("chat.noAgentSelected")
    : availability === "none"
      ? t("chat.noAgentsInWorkspace")
      : isArchived
        ? t("chat.chatArchived")
        : sessionAgentArchived
          ? t("chat.agentArchived")
          : !runtimeBound
            ? t("chat.agentNeedsRuntime")
        : undefined;

  return (
    <View className="flex-1 bg-background">
      <Header
        center={
          <ChatTitleButton
            currentSession={activeSession}
            currentAgent={currentAgent}
            onPress={() => {
              if (!wsSlug) return;
              router.push({
                pathname: "/[workspace]/chat-sessions",
                params: { workspace: wsSlug },
              });
            }}
          />
        }
        right={
          <HeaderSearchGroup>
            <ChatSessionActions
              showFind={!!activeSessionId}
              onFindPress={() => setFindOpen((prev) => !prev)}
              wakeupCount={activeSessionId ? wakeups.length : 0}
              activeWakeupCount={activeSessionId ? activeWakeupCount : 0}
              onWakeupsPress={() => setWakeupsSheetOpen(true)}
              showMore={!!activeSession}
              onMorePress={handleSessionMenu}
              onNewPress={handleNewChat}
            />
          </HeaderSearchGroup>
        }
      />
      {findOpen && activeSessionId ? (
        <ChatFindBar
          value={findQuery}
          onChange={setFindQuery}
          counter={findCounterState}
          canStep={findMatches.length > 0}
          onPrevious={handleFindPrev}
          onNext={handleFindNext}
          onClose={handleCloseFind}
          activeSnippet={activeFindMatch?.snippet ?? null}
          hasOlderMessages={messagesPageState?.hasMore ?? false}
          loadingOlder={loadingOlder}
          onLoadOlder={() => void handleLoadOlder()}
        />
      ) : null}
      {availability === "none" ? (
        <NoAgentBanner />
      ) : availability === "error" ? (
        <AgentsUnavailableBanner onRetry={retryAvailability} />
      ) : null}
      <View className="flex-1">
        <ChatMessageList
          messages={visibleMessages}
          loading={messagesLoading}
          hasSessions={sessions.length > 0}
          agent={currentAgent}
          agentName={currentAgent?.name}
          sessionId={activeSessionId}
          sessionTitle={activeSession?.title}
          onPickPrompt={handlePickPrompt}
          onCustomizeStarters={
            canCustomizeStarters ? handleCustomizeStarters : null
          }
          onQuickAction={handleQuickAction}
          quickActionsDisabled={sending || disabled}
          pendingTask={pendingTask}
          liveTaskMessages={liveTaskMessages}
          availability={presenceAvailability}
          hasOlderMessages={messagesPageState?.hasMore ?? false}
          loadingOlder={loadingOlder}
          olderLoadFailed={olderLoadFailed}
          onLoadOlder={() => void handleLoadOlder()}
          onRegenerateQuickActions={handleRegenerateQuickActions}
          quickActionsPendingMessageId={quickActionsPending?.message_id ?? null}
          scrollToMessageId={scrollToMessageId}
          scrollToNonce={scrollToNonce}
          highlightedMessageId={
            activeFindMatch?.messageId ?? quoteHighlightedId
          }
          onScrolledToMessage={() => setScrollToMessageId(null)}
          wakeups={wakeups}
          onQuoteMessage={
            !disabled && activeSessionId && memberRole !== "guest"
              ? handleQuoteMessage
              : undefined
          }
          onJumpToMessage={(id) => void handleJumpToQuotedMessage(id)}
          pauseAutoscrollToBottom={jumpingToQuote}
          onRetryFailedMessage={
            !disabled ? handleRetryFailedMessage : undefined
          }
          onOpenAgentSettings={handleOpenAgentSettings}
          onStartNewChat={handleStartNewChatWithCurrentAgent}
          emptyStateHeader={
            pinnedAvailableAgents.length > 0 ? (
              <PinnedAgentsBar
                agents={pinnedAvailableAgents}
                activeAgentId={currentAgent?.id ?? null}
                onSelectAgent={handleSelectPinnedAgent}
              />
            ) : null
          }
        />
        {/* Banner slot — web's precedence (`chat-window.tsx`): no-agent >
            archived agent > runtime required > offline. `NoAgentBanner` is
            rendered above the list rather than here, so the no-agent case
            leaves this slot empty instead of stacking a second banner. A
            retired agent is read-only rather than offline, so it outranks
            presence. */}
        {availability === "none" ? null : sessionAgentArchived ? (
          <ArchivedAgentBanner agentName={currentAgent?.name} />
        ) : runtimeBound ? (
          <OfflineBanner
            agentName={currentAgent?.name}
            availability={presenceAvailability}
          />
        ) : currentAgent ? (
          <RuntimeRequiredBanner agentName={currentAgent.name} />
        ) : null}
        <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>
          <ChatWakeupsStrip
            sessionId={activeSessionId}
            wakeups={wakeups}
            onOpenSheet={() => setWakeupsSheetOpen(true)}
          />
          <ChatQueue
            pendingTask={pendingTask}
            wakeups={wakeups}
            agentName={currentAgent?.name}
            onSendNow={handleQueueSendNow}
            onEdit={handleQueueEdit}
            onUpdate={handleQueueUpdate}
            onMove={handleQueueMove}
            onRemove={handleQueueRemove}
            onClear={handleQueueClear}
            onJumpToQuotedMessage={(id) => void handleJumpToQuotedMessage(id)}
          />
          <ChatAppRequests sessionId={activeSessionId} />
          <ChatComposer
            value={draft}
            onChangeText={(next) => setDraft(draftKey, next)}
            onSend={handleSend}
            onStop={handleStop}
            sending={sending}
            allowStop={pendingTask?.status !== "queued"}
            queueSendEnabled={pendingTask?.supports_queue === true}
            canSteerWhileSending={pendingTask?.can_supplement === true}
            defaultReplyMode={runningAgentReply}
            disabled={disabled}
            disabledReason={disabledReason}
            // Project-context chip: shown once a session exists and carries a
            // project binding; the warning follows the runtime soft gate.
            sessionId={activeSessionId}
            projectId={activeSession?.project_id ?? null}
            projectContextUnsupported={projectContextUnsupported}
            // Web locks project selection while a turn is dispatching
            // (`projectSelectionEnabled`); mirror it.
            projectContextDisabled={sending}
            // /\-menu catalog = the active agent's embedded skills (MYS-682);
            // an agent with no skills simply never arms the menu.
            activeAgentSkills={currentAgent?.skills ?? []}
            // Cancelled-prompt restore (#5219): the offer, the owner's verdict,
            // and the two callbacks that make the hand-off terminal. Only the
            // active session's composer may take it — see useChatDraftRestore.
            restoreRequest={restoreDraftRequest}
            restoreReady={restoreApplication === "apply"}
            onRestoreApplied={confirmRestoreApplied}
            quotedMessage={quotedMessage}
            agentName={currentAgent?.name}
            onClearQuotedMessage={handleClearQuotedMessage}
            onPressQuotedPreview={(id) => void handleJumpToQuotedMessage(id)}
            expandTrigger={composerExpandTrigger}
          />
        </KeyboardStickyView>
      </View>

      <ChatWakeupsSheet
        visible={wakeupsSheetOpen}
        sessionId={activeSessionId}
        wakeups={wakeups}
        onClose={() => setWakeupsSheetOpen(false)}
      />

      <AgentPickerSheet
        visible={agentPickerOpen}
        agents={availableAgents}
        currentAgentId={currentAgent?.id ?? null}
        pinnedAgents={pinnedAgents}
        canPinAgents={canPinAgents}
        onTogglePin={handleTogglePinAgent}
        onPick={handlePickAgent}
        onClose={() => setAgentPickerOpen(false)}
      />

      {renameDialog}
    </View>
  );
}
