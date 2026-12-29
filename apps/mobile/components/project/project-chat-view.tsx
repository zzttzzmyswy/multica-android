/**
 * Native Project Chat view for a Project with a bound Lead Agent and private
 * main chat session (`project.chat_session_id`).
 *
 * Reuses mobile's proven chat primitives (`ChatMessageList`, `ChatComposer`,
 * `ChatQueue`, `OfflineBanner`, `RuntimeRequiredBanner`, `KeyboardStickyView`,
 * `useChatDraftsStore`, `useAgentPresence`) so streaming tool traces, queued
 * follow-ups, attachments, image lightbox, and Android edge-to-edge keyboard
 * lifting match the main Chat tab while isolating per-project drafts
 * (`project-workbench:<id>`) and filtering system-owned wakeup/check-in/kickoff
 * queue rows.
 *
 * Top toolbar provides:
 *   - Lead Agent capsule switcher (in-place hot-swap with unbound guard)
 *   - Proactive Check-in capsule (opens `ProjectCheckinSheet`)
 *   - Organize Context (Compact) action button (disabled while busy/archived)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Agent,
  ChatMessage,
  ChatPendingTask,
  ChatQueuedTask,
  ChatQuickAction,
  ChatQuotedMessage,
  Project,
} from "@multica/core/types";
import {
  enqueuePendingChatTask,
  hideQueuedChatMessages,
  prioritizePendingChatTask,
  removePendingChatTask,
} from "@multica/core/chat/pending";
import { api, apiErrorCode } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { agentListAllOptions } from "@/data/queries/agents";
import { memberListOptions } from "@/data/queries/members";
import {
  chatKeys,
  chatMessagesOptions,
  chatWakeupsOptions,
  loadOlderChatMessages,
  pendingChatTaskOptions,
  syncChatSessionQueries,
  taskMessagesOptions,
} from "@/data/queries/chat";
import { projectKeys } from "@/data/queries/projects";
import { useMarkChatSessionRead } from "@/data/mutations/chat";
import { useRetryChatWakeup } from "@/data/mutations/chat-wakeups";
import { useCompactProjectChat } from "@/data/mutations/projects";
import { useChatDraftsStore } from "@/data/stores/chat-drafts-store";
import { useChatSelectStore } from "@/data/chat-select-store";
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
import { EMPTY_CHAT_MESSAGES_PAGE_STATE } from "@/lib/chat-message-page";
import { didPendingTaskFinish, isPendingTaskActive } from "@/lib/chat-task-polling";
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
import { planCancelRestore } from "@/lib/chat-draft-restore";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import {
  filterProjectPendingTaskQueue,
  projectChatDraftKey,
} from "@/lib/project-chat";
import { projectReplyActivityForSession } from "@/lib/project-chat-activity";
import { useProjectChatReplies } from "@/lib/use-project-chat-replies";
import {
  CHECKIN_DAILY,
  checkinIntervalLabelKey,
  checkinIntervalOf,
  isProjectCheckinClosed,
} from "@/lib/project-checkin";
import { useAgentPresence } from "@/lib/use-agent-presence";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ChatMessageList } from "@/components/chat/chat-message-list";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatQueue } from "@/components/chat/chat-queue";
import { ChatWakeupsStrip } from "@/components/chat/chat-wakeups-strip";
import { ChatWakeupsSheet } from "@/components/chat/chat-wakeups-sheet";
import { OfflineBanner } from "@/components/chat/offline-banner";
import { RuntimeRequiredBanner } from "@/components/chat/runtime-required-banner";
import { ProjectRunningAgentsPill } from "@/components/project/project-running-agents-pill";
import { ProjectCheckinSheet } from "@/components/project/project-checkin-sheet";

interface Props {
  project: Project;
  sessionId: string;
  /** Opens the Lead Agent picker in hot-swap mode. */
  onPressSwapLead: () => void;
  /** Disables the Lead Agent pill while a swap mutation is in flight or no agents exist. */
  swapLeadDisabled?: boolean;
}

export function ProjectChatView({
  project,
  sessionId,
  onPressSwapLead,
  swapLeadDisabled = false,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id ?? null);

  const [checkinSheetOpen, setCheckinSheetOpen] = useState(false);
  const [wakeupsSheetOpen, setWakeupsSheetOpen] = useState(false);
  const [jumpMessageId, setJumpMessageId] = useState<string | null>(null);
  const [jumpNonce, setJumpNonce] = useState(0);
  const [quoteHighlightedId, setQuoteHighlightedId] = useState<string | null>(
    null,
  );
  const [jumpingToQuote, setJumpingToQuote] = useState(false);
  const [composerExpandTrigger, setComposerExpandTrigger] = useState<
    string | null
  >(null);
  const quoteJumpAttemptRef = useRef(0);
  const quoteHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [excludeCheckins, setExcludeCheckins] = useState(false);
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const runningAgentReply = useMobileRunningAgentReplyStore(
    (s) => s.runningAgentReply,
  );

  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { data: messages = [], isLoading: messagesLoading } = useQuery(
    chatMessagesOptions(sessionId),
  );
  const { data: pendingTask } = useQuery(pendingChatTaskOptions(sessionId));
  const { data: wakeups = [] } = useQuery(chatWakeupsOptions(sessionId));
  const retryWakeup = useRetryChatWakeup();
  const { data: liveTaskMessages = [] } = useQuery({
    ...taskMessagesOptions(pendingTask?.task_id),
    refetchInterval: isPendingTaskActive(pendingTask) ? 2_000 : false,
  });

  // ── Windowed history (older messages pagination) ──────────────────────
  const { data: messagesPageState } = useQuery({
    queryKey: chatKeys.messagesPage(sessionId),
    queryFn: () => EMPTY_CHAT_MESSAGES_PAGE_STATE,
    enabled: false,
    staleTime: Infinity,
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderLoadFailed, setOlderLoadFailed] = useState(false);
  const handleLoadOlder = useCallback(async () => {
    setLoadingOlder(true);
    setOlderLoadFailed(false);
    try {
      await loadOlderChatMessages(qc, sessionId);
    } catch {
      setOlderLoadFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  }, [qc, sessionId]);

  const visibleMessages = useMemo(
    () => hideQueuedChatMessages(messages, pendingTask),
    [messages, pendingTask],
  );
  const findMatches = useMemo(
    () =>
      findOpen
        ? findInChatMessages(visibleMessages, findQuery, { excludeCheckins })
        : [],
    [findOpen, visibleMessages, findQuery, excludeCheckins],
  );
  const prevFindKeyRef = useRef(`${findQuery}\0${excludeCheckins ? 1 : 0}`);
  useEffect(() => {
    if (!findOpen) return;
    const key = `${findQuery}\0${excludeCheckins ? 1 : 0}`;
    if (prevFindKeyRef.current !== key) {
      prevFindKeyRef.current = key;
      setFindActiveIndex(findMatches.length > 0 ? findMatches.length - 1 : 0);
    } else if (findMatches.length > 0 && findActiveIndex >= findMatches.length) {
      setFindActiveIndex(findMatches.length - 1);
    }
  }, [findOpen, findQuery, excludeCheckins, findMatches.length, findActiveIndex]);

  const activeFindMatch =
    findOpen && findMatches.length > 0
      ? (findMatches[Math.min(Math.max(findActiveIndex, 0), findMatches.length - 1)] ?? null)
      : null;

  useEffect(() => {
    if (!findOpen || !activeFindMatch) return;
    setJumpMessageId(activeFindMatch.messageId);
    setJumpNonce((n) => n + 1);
  }, [findOpen, activeFindMatch]);

  const findCounterState = useMemo(
    () => chatFindCounter(findQuery, findMatches.length, findActiveIndex),
    [findQuery, findMatches.length, findActiveIndex],
  );

  const handleFindPrev = useCallback(() => {
    if (findMatches.length === 0) return;
    setFindActiveIndex((curr) => stepChatFindIndex(curr, findMatches.length, "prev"));
    setJumpNonce((n) => n + 1);
  }, [findMatches.length]);

  const handleFindNext = useCallback(() => {
    if (findMatches.length === 0) return;
    setFindActiveIndex((curr) => stepChatFindIndex(curr, findMatches.length, "next"));
    setJumpNonce((n) => n + 1);
  }, [findMatches.length]);

  const handleCloseFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery("");
    setExcludeCheckins(false);
    setFindActiveIndex(0);
    setJumpMessageId(null);
  }, []);
  const filteredPendingTask = useMemo(
    () => filterProjectPendingTaskQueue(pendingTask),
    [pendingTask],
  );
  const queuedCount = filteredPendingTask?.queued_tasks?.length ?? 0;

  // Refetch messages when the in-flight task finishes so missed WS frames
  // never leave the "Thinking" pill stuck.
  const prevPendingRef = useRef<ChatPendingTask | null | undefined>(pendingTask);
  useEffect(() => {
    const prev = prevPendingRef.current;
    prevPendingRef.current = pendingTask;
    if (didPendingTaskFinish(prev, pendingTask)) {
      void qc.invalidateQueries({ queryKey: chatKeys.messages(sessionId) });
    }
  }, [pendingTask, sessionId, qc]);

  // Hot-swapping Lead Agent invalidates pending turn, restores, and transcript
  // so consecutive swaps reconcile cleanly without reload.
  const prevLeadAgentIdRef = useRef(project.lead_agent_id);
  useEffect(() => {
    if (prevLeadAgentIdRef.current === project.lead_agent_id) return;
    prevLeadAgentIdRef.current = project.lead_agent_id;
    void qc.invalidateQueries({ queryKey: chatKeys.pendingTask(sessionId) });
    void qc.invalidateQueries({ queryKey: chatKeys.draftRestores(sessionId) });
    void qc.invalidateQueries({ queryKey: chatKeys.messages(sessionId) });
  }, [project.lead_agent_id, qc, sessionId]);

  const memberRole = useMemo(
    () => members.find((m) => m.user_id === userId)?.role,
    [members, userId],
  );
  const leadAgent: Agent | null = useMemo(
    () => agents.find((a) => a.id === project.lead_agent_id) ?? null,
    [agents, project.lead_agent_id],
  );

  const isArchived = Boolean(project.archived_at);
  const isAgentArchived = Boolean(leadAgent?.archived_at);
  const accessRevoked =
    leadAgent !== null && !canAssignAgent(leadAgent, userId, memberRole);
  const runtimeBound = leadAgent !== null && isAgentRuntimeBound(leadAgent);
  const presenceDetail = useAgentPresence(wsId, leadAgent?.id);
  const presenceAvailability =
    presenceDetail === "loading" ? undefined : presenceDetail.availability;
  const sending = Boolean(pendingTask?.task_id);

  // Isolated per-project draft key (`project-workbench:<projectId>`).
  const draftKey = projectChatDraftKey(project.id);
  const draft = useChatDraftsStore((s) => s.drafts[draftKey] ?? "");
  const quotedMessage = useChatDraftsStore(
    (s) => s.quotedMessages[draftKey] ?? null,
  );
  const setDraft = useChatDraftsStore((s) => s.setDraft);
  const clearDraft = useChatDraftsStore((s) => s.clearDraft);
  const setQuotedMessage = useChatDraftsStore((s) => s.setQuotedMessage);
  const clearQuotedMessage = useChatDraftsStore((s) => s.clearQuotedMessage);

  // Resync cached messages & pending task on mount / session switch and reset in-session search.
  useEffect(() => {
    void syncChatSessionQueries(qc, sessionId);
    setFindOpen(false);
    setFindQuery("");
    setExcludeCheckins(false);
    setFindActiveIndex(0);
    setJumpMessageId(null);
    setWakeupsSheetOpen(false);
    quoteJumpAttemptRef.current += 1;
    setJumpingToQuote(false);
    setQuoteHighlightedId(null);
    if (quoteHighlightTimerRef.current) {
      clearTimeout(quoteHighlightTimerRef.current);
      quoteHighlightTimerRef.current = null;
    }
  }, [qc, sessionId]);

  useEffect(() => {
    return () => {
      if (quoteHighlightTimerRef.current) {
        clearTimeout(quoteHighlightTimerRef.current);
      }
    };
  }, []);

  useFocusEffect(
    useCallback(() => () => useChatSelectStore.getState().clear(), []),
  );

  // ── Unread project reply acknowledgment ───────────────────────────────
  const isFocused = useIsFocused();
  const { activities } = useProjectChatReplies();
  const unreadActivity = useMemo(
    () => projectReplyActivityForSession(activities, sessionId),
    [activities, sessionId],
  );
  const markRead = useMarkChatSessionRead();
  const ackedMessageIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isFocused || isArchived || !sessionId || messagesLoading) return;
    const targetMessageId = unreadActivity?.message_id;
    if (targetMessageId) {
      if (ackedMessageIdRef.current === targetMessageId) return;
      // Wait until the unread message has landed in the transcript (or there
      // are messages already rendered) before acknowledging read-through.
      const hasMessage = messages.some((m) => m.id === targetMessageId);
      if (!hasMessage && messages.length === 0) return;
      ackedMessageIdRef.current = targetMessageId;
      void api
        .readProjectReply(sessionId, targetMessageId)
        .then(() => {
          void qc.invalidateQueries({ queryKey: projectKeys.replies(wsId) });
        })
        .catch(() => {
          ackedMessageIdRef.current = null;
        });
      return;
    }
    markRead.mutate(sessionId);
    // Acknowledge on focus / unread target arrival rather than every mutation tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isFocused,
    isArchived,
    sessionId,
    messagesLoading,
    unreadActivity?.message_id,
    messages.length,
    wsId,
    qc,
  ]);

  // ── Send / Stop / Queue actions ───────────────────────────────────────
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
      if (!leadAgent || isArchived || isAgentArchived) return;
      if (accessRevoked) {
        Alert.alert(
          t("project.chat.noPermissionTitle"),
          t("project.chat.noPermissionMessage"),
        );
        return;
      }
      if (!runtimeBound) {
        Alert.alert(t("chat.runtimeRequired"), t("chat.bindRuntime"));
        return;
      }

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
          clearDraft(draftKey);
          clearQuotedMessage(draftKey);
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
      leadAgent,
      isArchived,
      isAgentArchived,
      accessRevoked,
      runtimeBound,
      quotedMessage,
      sessionId,
      qc,
      clearDraft,
      clearQuotedMessage,
      draftKey,
      t,
    ],
  );

  const handleQuickAction = useCallback(
    (action: ChatQuickAction) =>
      handleSend(action.prompt, [], { clearDraft: false, quotedMessage: null }),
    [handleSend],
  );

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
      const attempt = ++quoteJumpAttemptRef.current;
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
        setJumpMessageId(messageId);
        setJumpNonce((n) => n + 1);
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
    [qc, sessionId, t],
  );

  const handleRetryFailedMessage = useCallback(
    async (failedMessage: ChatMessage) => {
      const target = findRetryTargetForFailure(messages, failedMessage);
      if (!target) return;
      if (target.kind === "wakeup") {
        await retryWakeup.mutateAsync({
          sessionId,
          wakeupId: target.wakeupId,
        });
        return;
      }
      await handleSend(target.content, target.attachmentIds, {
        clearDraft: false,
        quotedMessage: target.quotedMessageId
          ? { id: target.quotedMessageId }
          : null,
      });
    },
    [messages, retryWakeup, sessionId, handleSend],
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

  const handlePickPrompt = useCallback(
    (text: string) => setDraft(draftKey, text),
    [draftKey, setDraft],
  );

  const handleStop = useCallback(() => {
    if (!pendingTask?.task_id || pendingTask.status === "queued") return;
    const taskId = pendingTask.task_id;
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
        if (plan.removeMessageId) {
          removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
        }
        if (plan.restore?.content) {
          setDraft(draftKey, plan.restore.content);
        }
      })
      .catch(() => {
        // Silent — task may have already terminated server-side.
      })
      .finally(() => invalidatePendingTask(qc, sessionId));
  }, [pendingTask?.task_id, pendingTask?.status, sessionId, qc, setDraft, draftKey]);

  const patchPending = useCallback(
    (updater: (old: ChatPendingTask | undefined) => ChatPendingTask) => {
      qc.setQueryData<ChatPendingTask>(chatKeys.pendingTask(sessionId), updater);
    },
    [sessionId, qc],
  );

  const handleQueueSendNow = useCallback(
    async (task: ChatQueuedTask) => {
      patchPending((old) => prioritizePendingChatTask(old, task.task_id));
      try {
        const result = await api.prioritizeQueuedChatTask(sessionId, task.task_id);
        if (result.task_id !== task.task_id) {
          throw new Error("invalid prioritize response");
        }
        if (result.active_task_id) {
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
            })
            .catch(() => {});
        }
      } finally {
        invalidatePendingTask(qc, sessionId);
      }
    },
    [sessionId, patchPending, qc],
  );

  const handleQueueEdit = useCallback(
    async (task: ChatQueuedTask) => {
      await reconcileQueueCancellation(
        async () => {
          const result = await api.cancelTaskById(task.task_id, {
            queuedAction: "edit",
            sessionId,
          });
          const plan = planCancelRestore(result.cancelled_chat_message, {
            sessionId,
            restoreDraftToInput: true,
          });
          if (plan.removeMessageId) {
            removeChatMessageFromCache(qc, sessionId, plan.removeMessageId);
          }
          setDraft(
            draftKey,
            plan.restore?.content ??
              queueEditDraftText(task) ??
              t("chat.queue.fallback"),
          );
          patchPending((old) => removePendingChatTask(old, task.task_id));
        },
        () => invalidatePendingTask(qc, sessionId),
      );
    },
    [sessionId, patchPending, setDraft, draftKey, t, qc],
  );

  const handleQueueRemove = useCallback(
    async (task: ChatQueuedTask) => {
      await reconcileQueueCancellation(
        async () => {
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
        },
        () => invalidatePendingTask(qc, sessionId),
      );
    },
    [sessionId, patchPending, qc],
  );

  const handleQueueUpdate = useCallback(
    async (task: ChatQueuedTask, content: string): Promise<boolean> => {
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
    [sessionId, patchPending, qc],
  );

  const handleQueueMove = useCallback(
    async (task: ChatQueuedTask, direction: "up" | "down"): Promise<void> => {
      const currentTasks = filteredPendingTask?.queued_tasks ?? [];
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
    [filteredPendingTask?.queued_tasks, sessionId, patchPending, qc],
  );

  const handleQueueClear = useCallback(async () => {
    await clearChatQueue(qc, sessionId, wsId);
  }, [qc, sessionId, wsId]);

  // ── Compact context action ────────────────────────────────────────────
  const compactChat = useCompactProjectChat(project.id, sessionId);
  const disabled =
    isArchived || !leadAgent || isAgentArchived || accessRevoked || !runtimeBound;
  const disabledReason = isArchived
    ? t("project.chat.archivedReadonly")
    : !leadAgent || isAgentArchived
      ? t("project.chat.noAgent")
      : accessRevoked
        ? t("project.chat.revoked")
        : !runtimeBound
          ? t("chat.runtimeRequired")
          : undefined;

  const canCompact = !isArchived && Boolean(sessionId) && !disabled;
  const compactBusy = compactChat.isPending || sending;

  const handleCompact = useCallback(() => {
    if (!canCompact) return;
    if (compactBusy) {
      Alert.alert(t("project.chat.compactTitle"), t("project.chat.compactBusy"));
      return;
    }
    Alert.alert(
      t("project.chat.compactConfirmTitle"),
      t("project.chat.compactConfirmMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("project.chat.compactAction"),
          onPress: () => {
            void compactChat
              .mutateAsync()
              .then((res) => {
                Alert.alert(
                  t("project.chat.compactTitle"),
                  res.already_compact
                    ? t("project.chat.compactAlready")
                    : t("project.chat.compactDone"),
                );
              })
              .catch((err) => {
                const code = apiErrorCode(err);
                Alert.alert(
                  t("project.chat.compactTitle"),
                  code === "chat_busy"
                    ? t("project.chat.compactBusy")
                    : t("project.chat.compactFailed"),
                );
              });
          },
        },
      ],
    );
  }, [canCompact, compactBusy, compactChat, t]);

  // ── Check-in pill label ───────────────────────────────────────────────
  const checkinClosed = isProjectCheckinClosed(project);
  const checkinPillLabel = useMemo(() => {
    if (checkinClosed) return t("project.checkin.shortLabel");
    if (!project.checkin_enabled) {
      return project.checkin_paused_reason === "idle_paused"
        ? t("project.checkin.pausedShort")
        : t("project.checkin.shortLabel");
    }
    const seconds = checkinIntervalOf(project);
    return seconds === CHECKIN_DAILY
      ? t("project.checkin.dailyShort")
      : t("project.checkin.cadenceShort", {
          interval: t(checkinIntervalLabelKey(seconds)),
        });
  }, [checkinClosed, project, t]);

  const starters = useMemo(
    () => [t("project.chat.starterPlan"), t("project.chat.starterReview")],
    [t],
  );

  const emptyState = useMemo(
    () => (
      <View className="flex-1 items-center justify-center gap-5 px-6 py-8">
        <View className="items-center gap-2">
          {leadAgent ? (
            <ActorAvatar
              type="agent"
              id={leadAgent.id}
              size={44}
              showPresence
            />
          ) : null}
          <Text className="text-center text-title-sm font-semibold text-foreground">
            {project.title}
          </Text>
          <Text className="text-center text-body text-muted-foreground">
            {leadAgent
              ? t("project.chat.originWithLead", { name: leadAgent.name })
              : t("project.chat.privateNote")}
          </Text>
          {leadAgent ? (
            <Text className="text-center text-caption text-muted-foreground">
              {t("project.chat.privateNote")}
            </Text>
          ) : null}
        </View>
        {!disabled ? (
          <View className="w-full max-w-xs gap-2">
            {starters.map((prompt, index) => (
              <Button
                key={index}
                variant="outline"
                onPress={() => setDraft(draftKey, prompt)}
                className="h-auto justify-start px-3.5 py-2.5"
                accessibilityLabel={prompt}
              >
                <Text className="text-body text-foreground">{prompt}</Text>
              </Button>
            ))}
          </View>
        ) : null}
      </View>
    ),
    [leadAgent, project.title, disabled, starters, setDraft, draftKey, t],
  );

  return (
    <View className="flex-1">
      {/* Compact Project Chat toolbar: Lead Agent switcher + Check-in + Compact */}
      <View className="flex-row items-center gap-2 border-b border-border bg-background px-3 py-2">
        <Pressable
          onPress={onPressSwapLead}
          disabled={isArchived || swapLeadDisabled}
          accessibilityRole="button"
          accessibilityLabel={t("project.chat.swapPickerTitle")}
          className={cn(
            "min-h-8 max-w-[48%] flex-row items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-2.5 py-1 active:bg-secondary",
            (isArchived || swapLeadDisabled) && "opacity-50",
          )}
        >
          {leadAgent ? (
            <ActorAvatar
              type="agent"
              id={leadAgent.id}
              size={18}
              showPresence
            />
          ) : null}
          <Text
            className="shrink text-caption font-medium text-foreground"
            numberOfLines={1}
          >
            {leadAgent?.name ?? t("project.chat.leadAgent")}
          </Text>
          {!isArchived ? (
            <Ionicons
              name="chevron-down"
              size={12}
              color={palette.mutedForeground}
            />
          ) : null}
        </Pressable>

        <View className="flex-1" />

        <Pressable
          onPress={() => setCheckinSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("project.checkin.title")}
          className={cn(
            "min-h-8 flex-row items-center gap-1 rounded-full border px-2.5 py-1 active:bg-secondary",
            project.checkin_enabled && !checkinClosed
              ? "border-brand/40 bg-brand/10"
              : "border-border bg-secondary/40",
          )}
        >
          <Ionicons
            name={
              project.checkin_enabled && !checkinClosed
                ? "notifications-outline"
                : "time-outline"
            }
            size={13}
            color={
              project.checkin_enabled && !checkinClosed
                ? palette.brand
                : palette.mutedForeground
            }
          />
          <Text
            numberOfLines={1}
            className={cn(
              "text-caption font-medium",
              project.checkin_enabled && !checkinClosed
                ? "text-brand"
                : "text-muted-foreground",
            )}
          >
            {checkinPillLabel}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setFindOpen((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={t("chat.find.open")}
          className={cn(
            "size-8 items-center justify-center rounded-full border active:bg-secondary",
            findOpen
              ? "border-brand/40 bg-brand/10"
              : "border-border bg-secondary/40",
          )}
        >
          <Ionicons
            name="search-outline"
            size={15}
            color={findOpen ? palette.brand : palette.foreground}
          />
        </Pressable>

        {canCompact ? (
          <Pressable
            onPress={handleCompact}
            disabled={compactChat.isPending}
            accessibilityRole="button"
            accessibilityLabel={t("project.chat.compactAction")}
            className={cn(
              "size-8 items-center justify-center rounded-full border border-border bg-secondary/40 active:bg-secondary",
              compactBusy && "opacity-50",
            )}
          >
            {compactChat.isPending ? (
              <ActivityIndicator size="small" color={palette.foreground} />
            ) : (
              <Ionicons
                name="contract-outline"
                size={15}
                color={palette.foreground}
              />
            )}
          </Pressable>
        ) : null}
      </View>

      {findOpen ? (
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
          showExcludeCheckins
          excludeCheckins={excludeCheckins}
          onToggleExcludeCheckins={() => setExcludeCheckins((v) => !v)}
        />
      ) : null}

      <KeyboardStickyView style={{ flex: 1 }}>
        <ChatMessageList
          messages={visibleMessages}
          loading={messagesLoading}
          hasSessions
          agent={leadAgent}
          agentName={leadAgent?.name}
          sessionId={sessionId}
          sessionTitle={project.title}
          onPickPrompt={handlePickPrompt}
          onQuickAction={handleQuickAction}
          quickActionsDisabled={sending || disabled}
          pendingTask={pendingTask}
          liveTaskMessages={liveTaskMessages}
          availability={presenceAvailability}
          hasOlderMessages={messagesPageState?.hasMore ?? false}
          loadingOlder={loadingOlder}
          olderLoadFailed={olderLoadFailed}
          onLoadOlder={handleLoadOlder}
          queuedCount={queuedCount}
          emptyState={emptyState}
          scrollToMessageId={jumpMessageId}
          scrollToNonce={jumpNonce}
          highlightedMessageId={
            activeFindMatch?.messageId ?? quoteHighlightedId
          }
          onScrolledToMessage={() => setJumpMessageId(null)}
          wakeups={wakeups}
          onQuoteMessage={
            !disabled && memberRole !== "guest" ? handleQuoteMessage : undefined
          }
          onJumpToMessage={(id) => void handleJumpToQuotedMessage(id)}
          pauseAutoscrollToBottom={jumpingToQuote}
          onRetryFailedMessage={
            !disabled ? handleRetryFailedMessage : undefined
          }
          onOpenAgentSettings={handleOpenAgentSettings}
          freshContextMode="project"
        />

        <ProjectRunningAgentsPill projectId={project.id} visible={isFocused} />

        <ChatWakeupsStrip
          sessionId={sessionId}
          wakeups={wakeups}
          onOpenSheet={() => setWakeupsSheetOpen(true)}
        />

        <ChatQueue
          pendingTask={filteredPendingTask}
          wakeups={wakeups}
          agentName={leadAgent?.name}
          onSendNow={handleQueueSendNow}
          onEdit={handleQueueEdit}
          onUpdate={handleQueueUpdate}
          onMove={handleQueueMove}
          onRemove={handleQueueRemove}
          onClear={handleQueueClear}
          onJumpToQuotedMessage={(id) => void handleJumpToQuotedMessage(id)}
        />

        {!isArchived && runtimeBound ? (
          <OfflineBanner
            agentName={leadAgent?.name}
            availability={presenceAvailability}
          />
        ) : !isArchived && leadAgent ? (
          <RuntimeRequiredBanner agentName={leadAgent.name} />
        ) : null}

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
          activeAgentSkills={leadAgent?.skills}
          disabled={disabled}
          disabledReason={disabledReason}
          quotedMessage={quotedMessage}
          agentName={leadAgent?.name}
          onClearQuotedMessage={handleClearQuotedMessage}
          onPressQuotedPreview={(id) => void handleJumpToQuotedMessage(id)}
          expandTrigger={composerExpandTrigger}
        />
      </KeyboardStickyView>

      <ChatWakeupsSheet
        visible={wakeupsSheetOpen}
        sessionId={sessionId}
        wakeups={wakeups}
        onClose={() => setWakeupsSheetOpen(false)}
      />

      <ProjectCheckinSheet
        visible={checkinSheetOpen}
        project={project}
        sessionId={sessionId}
        onClose={() => setCheckinSheetOpen(false)}
        onJumpToMessage={(messageId) => setJumpMessageId(messageId)}
      />
    </View>
  );
}
