/**
 * Chat message list — user / assistant bubbles, oldest at top, newest at
 * bottom. Initial render lands at the bottom; new arrivals auto-scroll
 * when the user is anchored near the bottom; reading history is never
 * yanked down.
 *
 * Behavioral parity (apps/mobile/CLAUDE.md):
 *   - Render ALL message roles. Unknown role values are downgraded to
 *     "assistant" by ChatMessageSchema's `.catch()`, so this list never
 *     needs to silently drop a row.
 *   - Render `failure_reason` messages with destructive styling — same
 *     boolean as web's destructive bubble + failureReasonLabel().
 *
 * v1 simplifications:
 *   - No "Replied in Ns" badge under assistant bubbles (elapsed_ms is
 *     parsed but not displayed). Easy v2 add — show below the bubble.
 *   - Attachments bound to a message but NOT referenced inline in `content`
 *     render as standalone cards below the bubble via `CommentAttachmentList`
 *     (same component the comment thread uses; mirrors web reusing
 *     `AttachmentList` in chat). Inline `![](url)` / `[name](url)` still flow
 *     through the markdown renderer and are de-duped out of the card list.
 *
 * Interaction: long-press inside a bubble fires a native iOS
 * `ActionSheetIOS` (Copy / Select Text / Cancel). While the sheet is on
 * screen the targeted bubble's border highlights. The assistant branch
 * has no border baseline because its bubble has no shell — adding a 2px
 * baseline would shift layout per message. See `useChatMessageLongPress`
 * in `./message-long-press.tsx`.
 *
 * List engine: FlashList v2 (Shopify). FlatList was the original choice
 * (per the now-outdated "no FlashList" baseline in apps/mobile/CLAUDE.md
 * — written before FlashList v2 stabilised). FlatList's `scrollToEnd` is
 * janky on variable-height lists by RN's own docs admission, and our
 * markdown bubbles render in multiple async passes (Shiki highlight,
 * image natural-size, lightbox provider injection) — each pass used to
 * fire onContentSizeChange and trigger another forced scroll, causing
 * the "open chat → feels stuck" jank. FlashList v2 replaces the manual
 * scroll dance with `maintainVisibleContentPosition`
 * (default-on; locks visible item across content changes) +
 * `startRenderingFromBottom` (initial paint at bottom, no setTimeout
 * hacks). Cell recycling also keeps scroll-up smooth.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type {
  Agent,
  ChatMessage,
  ChatPendingTask,
  ChatQuickAction,
  ChatWakeup,
  TaskMessagePayload,
} from "@multica/core/types";
import type { AgentAvailability } from "@multica/core/agents";
import { prepareTaskMessages } from "@multica/core/task-transcript";
import { taskMessagesOptions } from "@/data/queries/chat";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/lib/markdown";
import { ImageSequenceProvider } from "@/lib/markdown/image-sequence";
import {
  formatRawErrorForDisplay,
  latestRetryableFailureId,
  resolveChatFailureMeta,
} from "@/lib/chat-failure";
import {
  includeWakeupDividerMessages,
  resolveWakeupDividerReason,
} from "@/lib/chat-wakeup-timing";
import { stripChatQuickActionsProtocol } from "@/lib/chat-quick-actions";
import { onboardingOpeningMessageId } from "@/lib/chat-onboarding";
import { formatElapsedMs } from "@/lib/format-elapsed";
import {
  filterVisibleChatMessages,
  isPendingChatTurnVisible,
  shouldShowChatEmptyState,
} from "@/lib/project-chat";
import { cn } from "@/lib/utils";
import { useChatSelectStore } from "@/data/chat-select-store";
import { useChatMessageLongPress } from "./message-long-press";
import { LongPressView } from "@/components/ui/long-press-view";
import { ChatEmptyState } from "./chat-empty-state";
import { OnboardingStarterCards } from "./onboarding-starter-cards";
import { ChatThinkingStream } from "./chat-thinking-stream";
import { QuotedMessageLine } from "./chat-quote";
import { splitTurnWorkLog } from "@/lib/chat-thinking-steps";
import { isSteeredMessageId } from "@/lib/chat-worklog-memory";
// Reuse the comment thread's standalone attachment list — same design web
// reuses in chat (AttachmentList). Renders any bound attachment not already
// referenced inline in the message content, with same-file dedup.
import { CommentAttachmentList } from "@/components/issue/comment-attachment-list";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import {
  AT_BOTTOM_SLACK_PX,
  nextFabVisibility,
  nextJumpTopFabVisibility,
} from "@/lib/scroll-bottom";
import { ScrollJumpControl } from "@/components/ui/scroll-jump-control";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

interface Props {
  messages: ChatMessage[];
  loading: boolean;
  /** Has the workspace ever started a chat? Drives empty-state copy. */
  hasSessions: boolean;
  /** Currently picked / inherited agent's display name. */
  agentName?: string;
  /** The agent the empty state belongs to. Its `conversation_starters` decide
   *  which suggestions the empty state shows (MUL-6629). */
  agent?: Agent | null;
  /** Opens the agent editor on its conversation starters, or null/absent to
   *  hide the affordance. Resolved by the parent, which holds the permission
   *  and the backend-capability reads. */
  onCustomizeStarters?: (() => void) | null;
  /** Current session's id — scopes WorkLog fold memory across switches. */
  sessionId?: string | null;
  /** Current session's title — recorded into the download manager's history
   *  as the source name for attachments downloaded from this list. */
  sessionTitle?: string;
  /** Receive a starter-prompt tap. Caller writes into the draft store
   *  (or focuses the composer with the text) — empty state stays neutral
   *  about send vs. preview. */
  onPickPrompt: (text: string) => void;
  /** Send a persisted assistant follow-up without first copying it into draft. */
  onQuickAction?: (action: ChatQuickAction) => void | Promise<unknown>;
  quickActionsDisabled?: boolean;
  /** Server-authoritative pending-task snapshot for the active session.
   *  Used to render the live timeline + status line as the last item in
   *  the message stream, mirroring web's
   *  `packages/views/chat/components/chat-message-list.tsx` placement. */
  pendingTask?: ChatPendingTask | null;
  /** Live timeline rows for the in-flight task. Already fetched by the
   *  parent so this list doesn't have to manage its own subscription. */
  liveTaskMessages?: TaskMessagePayload[];
  /** Resolved availability — drives the StatusPill's "Offline" /
   *  "Reconnecting" stages. Pass `undefined` while loading. */
  availability?: AgentAvailability;
  /** Is there older history above the window? Drives the list header row.
   *  False once the oldest page has been reached (and on a deployment whose
   *  backend predates the paged endpoint, where the first fetch is the whole
   *  transcript). */
  hasOlderMessages?: boolean;
  /** An older-page request is in flight. */
  loadingOlder?: boolean;
  /** The last older-page request failed — the header offers a retry instead
   *  of spinning, so a cellular blip can't silently end the scrollback. */
  olderLoadFailed?: boolean;
  /** Fired by `onStartReached` when the reader scrolls to the top. */
  onLoadOlder?: () => void;
  /** Refresh the latest assistant turn's follow-up suggestions. Present only
   *  for the session's newest assistant message (web parity — regeneration
   *  resumes the newest provider state). */
  onRegenerateQuickActions?: (message: ChatMessage) => void | Promise<unknown>;
  /** The message id whose suggestions are being regenerated, if any. */
  quickActionsPendingMessageId?: string | null;
  /** Number of human queued follow-ups rendered below the list so empty state
   *  does not hide queued items while zero persisted messages exist. */
  queuedCount?: number;
  /** Optional custom empty state (e.g. Project Chat origin header & starters). */
  emptyState?: ReactNode;
  /** Optional message id to scroll into view (e.g. jumping from a Check-in brief or in-session search). */
  scrollToMessageId?: string | null;
  /** Monotonic nonce so stepping onto the same target re-triggers scroll + pulse. */
  scrollToNonce?: number;
  /** Message id currently highlighted by in-session search. */
  highlightedMessageId?: string | null;
  /** Fired once `scrollToMessageId` has been dispatched to the list. */
  onScrolledToMessage?: () => void;
  /** Conversation wakeups used to label `message_kind === "wakeup"` dividers. */
  wakeups?: readonly ChatWakeup[];
  /** Quote a delivered message into the composer (absent on read-only chats). */
  onQuoteMessage?: (message: ChatMessage) => void;
  /** Jump to the original message when tapping a quoted summary line. */
  onJumpToMessage?: (messageId: string) => void;
  /** Pause autoscroll-to-bottom while paginating backwards to reveal a quoted message. */
  pauseAutoscrollToBottom?: boolean;
  /** Retry callback for the latest failed/stopped turn. */
  onRetryFailedMessage?: (message: ChatMessage) => Promise<void> | void;
  /** Navigate to the active agent's settings page (`action` recovery tier). */
  onOpenAgentSettings?: (agentId: string) => void;
  /** Start a fresh chat session (`context_overflow` recovery tier). */
  onStartNewChat?: () => void;
  /** Project chat reuses its canonical session with a fresh model context instead of spawning a new chat. */
  freshContextMode?: "new_chat" | "project";
  /** Optional quick pinned-agent capsules rendered inside empty state. */
  emptyStateHeader?: ReactNode;
}

export const ChatMessageList = memo(function ChatMessageList({
  messages: allMessages,
  loading,
  hasSessions,
  agentName,
  agent = null,
  onCustomizeStarters = null,
  sessionId = null,
  sessionTitle,
  onPickPrompt,
  onQuickAction,
  quickActionsDisabled = false,
  pendingTask,
  liveTaskMessages,
  availability,
  hasOlderMessages = false,
  loadingOlder = false,
  olderLoadFailed = false,
  onLoadOlder,
  onRegenerateQuickActions,
  quickActionsPendingMessageId = null,
  queuedCount = 0,
  emptyState,
  scrollToMessageId = null,
  scrollToNonce = 0,
  highlightedMessageId = null,
  onScrolledToMessage,
  wakeups,
  onQuoteMessage,
  onJumpToMessage,
  pauseAutoscrollToBottom = false,
  onRetryFailedMessage,
  onOpenAgentSettings,
  onStartNewChat,
  freshContextMode = "new_chat",
  emptyStateHeader,
}: Props) {
  // Selection controls the Android Done toolbar and iOS tap-to-dismiss
  // responder. When null, the Pressable stays disabled and every tap
  // passes through to the list cells / bubble long-press wrappers normally.
  const selectingId = useChatSelectStore((s) => s.selectingId);

  // Filter out withheld system turns (`project_checkin`, `project_kickoff`)
  // via `filterVisibleChatMessages`, while re-inserting `wakeup` rows so they
  // render as lightweight wakeup trigger dividers instead of empty bubbles.
  const filteredVisible = useMemo(
    () => filterVisibleChatMessages(allMessages),
    [allMessages],
  );
  const messages = useMemo(
    () => includeWakeupDividerMessages(allMessages, filteredVisible),
    [allMessages, filteredVisible],
  );
  const wakeupById = useMemo(() => {
    const map = new Map<string, ChatWakeup>();
    for (const w of wakeups ?? []) map.set(w.id, w);
    return map;
  }, [wakeups]);
  const latestFailureId = useMemo(
    () => latestRetryableFailureId(messages),
    [messages],
  );
  const isTurnRunning = Boolean(pendingTask?.task_id);

  // Every image in this session, in message order (MUL-5752), so tapping one
  // opens the lightbox at its position and a swipe walks the rest.
  //
  // Above the loading / empty early returns because hooks must run on every
  // render — an empty `messages` just yields an empty block list.
  //
  // Persisted messages only — same boundary web draws: a task transcript's
  // images live behind a separate cache and inside a folded section, so they
  // keep opening on their own rather than joining a sequence the reader
  // cannot see the rest of.
  const imageBlocks = useMemo(
    () =>
      messages.map((message) => ({
        content: message.content,
        attachments: message.attachments,
      })),
    [messages],
  );

  // ── "Jump to top / bottom" floating control ─────────────────────────
  // Shows when the user scrolls up away from the latest message and hides
  // as soon as they return to the bottom. The chat list already auto-scrolls
  // to the bottom on new arrivals (maintainVisibleContentPosition), so this
  // is a manual affordance for a user mid-way through reading history who
  // wants to leap back to the newest content. The up button additionally
  // hides at the top, where it is pointless.
  const { t } = useTranslation();
  const listRef = useRef<FlashListRef<ChatMessage>>(null);
  const [showJumpFab, setShowJumpFab] = useState(false);
  const [showJumpTopFab, setShowJumpTopFab] = useState(false);
  // `onScroll` fires every frame; guard setState so we only re-render when
  // a flag actually flips, keeping the high-frequency scroll handler cheap.
  const showJumpFabRef = useRef(false);
  const showJumpTopFabRef = useRef(false);

  const handleChatScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const metrics = {
        contentOffsetY: contentOffset.y,
        contentHeight: contentSize.height,
        viewportHeight: layoutMeasurement.height,
        slackPx: AT_BOTTOM_SLACK_PX,
      };
      const next = nextFabVisibility(showJumpFabRef.current, metrics);
      if (next !== showJumpFabRef.current) {
        showJumpFabRef.current = next;
        setShowJumpFab(next);
      }
      const nextTop = nextJumpTopFabVisibility(
        showJumpTopFabRef.current,
        metrics,
      );
      if (nextTop !== showJumpTopFabRef.current) {
        showJumpTopFabRef.current = nextTop;
        setShowJumpTopFab(nextTop);
      }
    },
    [],
  );

  const onJumpToBottom = useCallback(() => {
    listRef.current?.scrollToEnd({ animated: true });
  }, []);

  const onJumpToTop = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  useEffect(() => {
    if (!scrollToMessageId) return;
    const index = messages.findIndex((m) => m.id === scrollToMessageId);
    if (index < 0) return;
    try {
      void listRef.current?.scrollToIndex({
        index,
        animated: true,
        viewPosition: 0.5,
      });
    } catch {
      // Ignore if FlashList has not measured yet.
    }
    onScrolledToMessage?.();
  }, [scrollToMessageId, scrollToNonce, messages, onScrolledToMessage]);

  // The live trace, merged and masked the way web's `buildTimeline` prepares
  // it: the daemon splits one `thinking` block across several flush-timed
  // messages, so the raw stream would count one step per flush and show
  // secrets web masks.
  const liveTimeline = useMemo(
    () =>
      prepareTaskMessages(liveTaskMessages ?? []).map((item) =>
        item.type === "text" && item.content
          ? { ...item, content: stripChatQuickActionsProtocol(item.content) }
          : item,
      ),
    [liveTaskMessages],
  );
  const liveSplit = useMemo(
    () => splitTurnWorkLog(liveTimeline, { extractTrailingAnswer: true }),
    [liveTimeline],
  );

  // The session's newest assistant turn — the only one whose follow-up chips
  // can be regenerated, because regeneration resumes the newest provider
  // state. Read off the persisted window (not the live row) so the affordance
  // tracks the real tail. Mirrors web's `latestAssistantMessageId`.
  const latestAssistantMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m && m.role === "assistant" && m.task_id) return m.id;
    }
    return null;
  }, [messages]);

  // Mika's onboarding opening self-describes (`message_kind` is stamped by the
  // completion path; the hidden kickoff row never reaches clients) and carries
  // the product's starter cards INSTEAD of that turn's quick-action chips
  // (web chat-message-list.tsx:213-221, MUL-5765).
  const starterCardsMessageId = useMemo(
    () => onboardingOpeningMessageId(messages),
    [messages],
  );

  // Stable renderItem identity so memoized cell components actually skip
  // re-renders when a sibling bubble updates. `sessionTitle` changes only
  // across sessions (string), `onQuickAction` is already a stable ref from
  // the parent, `quickActionsDisabled` is a bool.
  const renderItem = useCallback(
    ({ item }: { item: ChatMessage }) => (
      <MessageRow
        message={item}
        agentId={agent?.id ?? null}
        agentName={agentName}
        sessionId={sessionId}
        sessionTitle={sessionTitle}
        wakeup={item.wakeup_id ? wakeupById.get(item.wakeup_id) : undefined}
        onQuickAction={onQuickAction}
        quickActionsDisabled={quickActionsDisabled}
        onRegenerateQuickActions={onRegenerateQuickActions}
        canRegenerateQuickActions={item.id === latestAssistantMessageId}
        quickActionsPending={quickActionsPendingMessageId === item.id}
        showStarterCards={item.id === starterCardsMessageId}
        isHighlighted={highlightedMessageId === item.id}
        onQuoteMessage={onQuoteMessage}
        onJumpToMessage={onJumpToMessage}
        onRetryFailedMessage={
          onRetryFailedMessage &&
          !isTurnRunning &&
          item.id === latestFailureId
            ? onRetryFailedMessage
            : undefined
        }
        onOpenAgentSettings={onOpenAgentSettings}
        onStartNewChat={onStartNewChat}
        freshContextMode={freshContextMode}
      />
    ),
    [
      agent?.id,
      agentName,
      sessionId,
      sessionTitle,
      wakeupById,
      onQuickAction,
      quickActionsDisabled,
      onRegenerateQuickActions,
      latestAssistantMessageId,
      quickActionsPendingMessageId,
      starterCardsMessageId,
      highlightedMessageId,
      onQuoteMessage,
      onJumpToMessage,
      onRetryFailedMessage,
      isTurnRunning,
      latestFailureId,
      onOpenAgentSettings,
      onStartNewChat,
      freshContextMode,
    ],
  );

  // Show the live unified WorkLog until the persisted assistant message lands.
  // Evaluate BEFORE the empty-state guard so a kickoff turn or queued
  // follow-ups still render live status instead of hiding behind emptyState.
  const showLiveSection = isPendingChatTurnVisible(messages, pendingTask);
  const showEmpty = shouldShowChatEmptyState({
    visibleMessages: messages,
    pendingTask,
    queuedCount,
  });

  if (loading && showEmpty) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }

  if (showEmpty) {
    if (emptyState) {
      return <>{emptyState}</>;
    }
    // Empty new-chat state. Lives here (rather than the parent screen) so
    // the empty state and the rendered list share spacing/layout rules.
    return (
      <ChatEmptyState
        hasSessions={hasSessions}
        agent={agent}
        agentName={agentName}
        onPickPrompt={onPickPrompt}
        onCustomizeStarters={onCustomizeStarters}
        topSlot={emptyStateHeader}
      />
    );
  }

  return (
    // Android native text selection must own body touches, including handle
    // drags. Keep the outer responder disabled there and exit explicitly.
    <ImageSequenceProvider blocks={imageBlocks}>
    <View className="flex-1">
    {Platform.OS === "android" && selectingId ? (
      <View className="flex-row items-center gap-2 px-3 py-2 bg-muted">
        <Text className="flex-1 text-caption text-muted-foreground" accessibilityLiveRegion="polite">
          {t("menu.selectTextHint")}
        </Text>
        <Button variant="ghost" onPress={() => useChatSelectStore.getState().clear()}>
          <Text>{t("common.done")}</Text>
        </Button>
      </View>
    ) : null}
    <Pressable
      onPress={
        selectingId
          ? () => useChatSelectStore.getState().clear()
          : undefined
      }
      disabled={Platform.OS === "android" || !selectingId}
      style={{ flex: 1 }}
    >
    {/* `key` on first message id forces remount on session switch so
        `startRenderingFromBottom` re-fires and we land at the new
        session's bottom (instead of inheriting the previous session's
        scroll position). Cheap because sessions are switched, not
        re-rendered every keystroke. */}
    <FlashList
      ref={listRef}
      key={messages[0]?.id ?? "empty"}
      data={messages}
      keyExtractor={(m) => m.id}
      renderItem={renderItem}
      // Mixed cell types (user / assistant / failure / project_notice / wakeup)
      // — telling FlashList v2 apart means the recycler never reuses a
      // notice, wakeup divider, or failure slot for a normal bubble.
      getItemType={(item) =>
        item.message_kind === "project_notice"
          ? "project_notice"
          : item.message_kind === "wakeup"
            ? "wakeup"
            : item.failure_reason
              ? "failure"
              : item.role
      }
      ItemSeparatorComponent={MessageSeparator}
      onScroll={handleChatScroll}
      // FlashList fires this when the reader reaches the top of the window —
      // the trigger for pulling the previous page. Not `onEndReached`: chat
      // grows at the BOTTOM, so history is what sits above the first item.
      // The parent owns the in-flight guard, so a burst of these while the
      // request is pending collapses to one fetch.
      onStartReached={hasOlderMessages ? onLoadOlder : undefined}
      onStartReachedThreshold={0.5}
      ListHeaderComponent={
        hasOlderMessages ? (
          <OlderMessagesHeader
            loading={loadingOlder}
            failed={olderLoadFailed}
            onRetry={onLoadOlder}
          />
        ) : null
      }
      ListFooterComponent={
        showLiveSection ? (
          <View style={{ paddingTop: 12 }} className="gap-2">
            {liveSplit.prefaceProse ? (
              <Markdown content={liveSplit.prefaceProse} />
            ) : null}
            <ChatThinkingStream
              sessionId={sessionId}
              foldKey={pendingTask?.task_id ?? "live"}
              items={liveSplit.workLogItems}
              rawTaskMessages={liveTaskMessages}
              pendingTask={pendingTask}
              availability={availability}
              isStreaming
              isActivePhase={liveSplit.isActivePhase}
              startedAt={pendingTask?.created_at ?? null}
            />
            {liveSplit.trailingAnswer ? (
              <Markdown content={liveSplit.trailingAnswer} />
            ) : null}
          </View>
        ) : null
      }
      // Outer padding mirrors web's max-w-4xl px-5 py-4 container at
      // mobile scale. Vertical gap between bubbles handled by
      // ItemSeparatorComponent (FlashList doesn't honour `gap-*` on
      // contentContainer the way FlatList's gap-via-NativeWind did).
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 16,
      }}
      // Chat behavior: initial render at the bottom; when new messages
      // arrive AND the user is within 20% of the bottom, auto-scroll.
      // Reading history (further than 20% up) is preserved. Pause bottom
      // anchoring while jumping backwards to a quoted message so loading
      // older pages never bounces back to the tail.
      maintainVisibleContentPosition={
        pauseAutoscrollToBottom
          ? { startRenderingFromBottom: true }
          : {
              autoscrollToBottomThreshold: 0.2,
              startRenderingFromBottom: true,
            }
      }
      // On iOS a user-initiated scroll exits message text-selection mode —
      // matches iMessage's behavior where scrolling implicitly commits /
      // dismisses the selection caret. Hooks both drag-start and the
      // momentum kick after a flick so a fast scroll can't escape.
      onScrollBeginDrag={() => {
        if (Platform.OS !== "android") useChatSelectStore.getState().clear();
      }}
      onMomentumScrollBegin={() => {
        if (Platform.OS !== "android") useChatSelectStore.getState().clear();
      }}
      // iMessage-style keyboard dismissal: dragging the list pulls the
      // keyboard down with the finger (iOS); tapping empty space between
      // bubbles dismisses it. `handled` keeps Pressables inside bubbles
      // (long-press action sheet etc.) firing normally.
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
    />
    </Pressable>
    <ScrollJumpControl
      showJumpToTop={showJumpTopFab}
      showJumpToBottom={showJumpFab}
      onJumpToTop={onJumpToTop}
      onJumpToBottom={onJumpToBottom}
      jumpToTopLabel={t("a11y.jumpToTop")}
      jumpToBottomLabel={t("a11y.jumpToBottom")}
    />
    </View>
    </ImageSequenceProvider>
  );
});

function MessageSeparator() {
  return <View style={{ height: 12 }} />;
}

/**
 * Top-of-list row for windowed history. Three states, mirroring web's
 * `loading_older` row (`packages/views/chat/components/chat-message-list.tsx`):
 * a spinner while a page is in flight, a tap-to-retry line after a failure,
 * and nothing at all otherwise — the row is only mounted while `hasMore`, so
 * the idle case never occupies space above the first message.
 *
 * The failure state matters more on a phone than on web: cellular drops are
 * routine, and without it a single failed request would look like "you have
 * reached the beginning of the conversation".
 */
function OlderMessagesHeader({
  loading,
  failed,
  onRetry,
}: {
  loading: boolean;
  failed: boolean;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  if (failed && !loading) {
    return (
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        className="flex-row items-center justify-center gap-1.5 py-3 active:opacity-70"
      >
        <Ionicons name="refresh" size={14} className="text-muted-foreground" />
        <Text className="text-caption text-muted-foreground">
          {t("chat.olderLoadFailed")}
        </Text>
        <Text className="text-caption font-medium text-primary">
          {t("common.retry")}
        </Text>
      </Pressable>
    );
  }
  return (
    <View className="flex-row items-center justify-center gap-2 py-3">
      <ActivityIndicator size="small" />
      <Text className="text-caption text-muted-foreground">
        {t("chat.loadingOlder")}
      </Text>
    </View>
  );
}

const MessageRow = memo(function MessageRow({
  message,
  agentId,
  agentName,
  sessionId,
  sessionTitle,
  wakeup,
  onQuickAction,
  quickActionsDisabled,
  onRegenerateQuickActions,
  canRegenerateQuickActions,
  quickActionsPending,
  showStarterCards,
  isHighlighted,
  onQuoteMessage,
  onJumpToMessage,
  onRetryFailedMessage,
  onOpenAgentSettings,
  onStartNewChat,
  freshContextMode = "new_chat",
}: {
  message: ChatMessage;
  agentId?: string | null;
  agentName?: string;
  sessionId?: string | null;
  sessionTitle?: string;
  wakeup?: ChatWakeup;
  onQuickAction?: (action: ChatQuickAction) => void | Promise<unknown>;
  quickActionsDisabled: boolean;
  onRegenerateQuickActions?: (message: ChatMessage) => void | Promise<unknown>;
  canRegenerateQuickActions: boolean;
  quickActionsPending: boolean;
  /** Onboarding opening: render the product's starter cards in place of this
   *  turn's chips (web chat-message-list.tsx:606, MUL-5765). */
  showStarterCards: boolean;
  isHighlighted: boolean;
  onQuoteMessage?: (message: ChatMessage) => void;
  onJumpToMessage?: (messageId: string) => void;
  onRetryFailedMessage?: (message: ChatMessage) => Promise<void> | void;
  onOpenAgentSettings?: (agentId: string) => void;
  onStartNewChat?: () => void;
  freshContextMode?: "new_chat" | "project";
}) {
  const { t } = useTranslation();
  const chatSource = { kind: "chat", name: sessionTitle } as const;
  const isUser = message.role === "user";
  const isFailure = !!message.failure_reason;
  const isSelecting = useChatSelectStore(
    (s) => s.selectingId === message.id,
  );
  const longPress = useChatMessageLongPress(message, {
    onQuote: onQuoteMessage,
  });

  if (message.message_kind === "project_notice") {
    return (
      <View
        className={cn(
          "items-center px-6 py-1.5 rounded-lg",
          isHighlighted && "bg-brand/10",
        )}
      >
        <Text className="text-center text-caption text-muted-foreground">
          {message.content}
        </Text>
      </View>
    );
  }

  if (message.message_kind === "wakeup") {
    return (
      <ChatWakeupDivider
        message={message}
        wakeup={wakeup}
        isHighlighted={isHighlighted}
      />
    );
  }

  if (isFailure) {
    return (
      <FailureBubble
        message={message}
        agentId={agentId}
        sessionId={sessionId}
        rawError={message.content}
        elapsedMs={message.elapsed_ms ?? null}
        isSelecting={isSelecting}
        isHighlighted={isHighlighted}
        longPress={longPress}
        onRetry={onRetryFailedMessage}
        onOpenAgentSettings={onOpenAgentSettings}
        onStartNewChat={onStartNewChat}
        freshContextMode={freshContextMode}
      />
    );
  }

  const isSteered = isUser && isSteeredMessageId(message.id);
  const body = (
    <View className="self-end max-w-[88%] items-end gap-1">
      {isSteered ? (
        <Text className="px-1 text-micro text-muted-foreground">
          {t("chat.steer.badge")}
        </Text>
      ) : null}
      {isUser && message.quoted_message ? (
        <QuotedMessageLine
          quoted={message.quoted_message}
          agentName={agentName}
          onJump={onJumpToMessage}
          align="end"
          className="px-1"
        />
      ) : null}
      <View
        className={cn(
          "w-full gap-1.5 rounded-2xl rounded-br-md border-2 px-3.5 py-2.5 transition-colors",
          isHighlighted
            ? "bg-brand/10 border-brand"
            : isSelecting
              ? "bg-primary/5 border-primary/30"
              : longPress.isPressed
                ? "bg-muted border-primary/30"
                : "bg-surface-1 border-transparent",
        )}
      >
        <Markdown
          content={message.content}
          attachments={message.attachments}
          selectable={isSelecting}
          compact
          downloadSource={chatSource}
        />
        <CommentAttachmentList
          attachments={message.attachments}
          content={message.content}
          source={chatSource}
        />
      </View>
    </View>
  );

  if (isUser) {
    if (isSelecting) return body;
    return (
      <LongPressView onLongPress={longPress.onLongPress} delayLongPress={500}>
        {body}
      </LongPressView>
    );
  }

  return (
    <AssistantRow
      message={message}
      sessionId={sessionId}
      sessionTitle={sessionTitle}
      isSelecting={isSelecting}
      isHighlighted={isHighlighted}
      longPress={longPress}
      onQuickAction={onQuickAction}
      quickActionsDisabled={quickActionsDisabled}
      onRegenerateQuickActions={onRegenerateQuickActions}
      canRegenerateQuickActions={canRegenerateQuickActions}
      quickActionsPending={quickActionsPending}
      showStarterCards={showStarterCards}
    />
  );
});

/**
 * Persisted assistant message. Renders:
 *
 *   - Process-steps fold (from `task-messages` cache; same cache fed by
 *     the live timeline above, so completed runs keep their trace).
 *   - Markdown content (the model's final answer).
 *   - "Replied in Ns" caption when `elapsed_ms` is stamped.
 *
 * Web's equivalent is `AssistantMessage` in packages/views/chat/components/
 * chat-message-list.tsx — same shape, simplified for RN (no inner Tooltip
 * / Copy button — long-press already exposes Copy via the native action
 * sheet, and selection mode owns the highlight, so a hover-only Copy
 * affordance would be redundant on mobile).
 */
function usePersistedTurnWorkLog(taskId: string | null | undefined) {
  const { data: timeline = [] } = useQuery(taskMessagesOptions(taskId));
  const timelineItems = useMemo(
    () =>
      prepareTaskMessages(timeline).map((item) =>
        item.type === "text" && item.content
          ? { ...item, content: stripChatQuickActionsProtocol(item.content) }
          : item,
      ),
    [timeline],
  );
  const turnSplit = useMemo(
    () => splitTurnWorkLog(timelineItems),
    [timelineItems],
  );
  return { timeline, turnSplit };
}

function AssistantRow({
  message,
  sessionId,
  sessionTitle,
  isSelecting,
  isHighlighted,
  longPress,
  onQuickAction,
  quickActionsDisabled,
  onRegenerateQuickActions,
  canRegenerateQuickActions,
  quickActionsPending,
  showStarterCards,
}: {
  message: ChatMessage;
  sessionId?: string | null;
  sessionTitle?: string;
  isSelecting: boolean;
  isHighlighted: boolean;
  longPress: ReturnType<typeof useChatMessageLongPress>;
  onQuickAction?: (action: ChatQuickAction) => void | Promise<unknown>;
  quickActionsDisabled: boolean;
  onRegenerateQuickActions?: (message: ChatMessage) => void | Promise<unknown>;
  canRegenerateQuickActions: boolean;
  quickActionsPending: boolean;
  /** Onboarding opening: render the product's starter cards in place of this
   *  turn's chips (web chat-message-list.tsx:606, MUL-5765). */
  showStarterCards: boolean;
}) {
  const { t } = useTranslation();
  const chatSource = { kind: "chat", name: sessionTitle } as const;
  const { timeline, turnSplit } = usePersistedTurnWorkLog(message.task_id);
  const hasWorkLog = turnSplit.workLogItems.length > 0;
  const isNoResponse = message.message_kind === "no_response";
  const body = (
    <View
      className={cn(
        "gap-1.5 rounded-xl",
        isHighlighted && "bg-brand/10 px-2 py-1.5 -mx-2",
      )}
    >
      {turnSplit.prefaceProse ? (
        <Markdown
          content={turnSplit.prefaceProse}
          attachments={message.attachments}
          selectable={isSelecting}
          downloadSource={chatSource}
        />
      ) : null}
      {hasWorkLog ? (
        <ChatThinkingStream
          sessionId={sessionId}
          foldKey={message.task_id ?? message.id}
          items={turnSplit.workLogItems}
          attachments={message.attachments}
          isStreaming={false}
          isActivePhase={false}
          elapsedMs={message.elapsed_ms ?? null}
        />
      ) : null}
      {isNoResponse ? (
        <Text className="text-body italic text-muted-foreground">
          {t("chat.finishedWithoutReply")}
        </Text>
      ) : (
        <Markdown
          content={message.content}
          attachments={message.attachments}
          selectable={isSelecting}
          downloadSource={chatSource}
        />
      )}
      <CommentAttachmentList
        attachments={message.attachments}
        content={message.content}
        source={chatSource}
      />
      {/* Avoid duplicating duration when WorkLog already renders "Worked for Xs". */}
      {message.elapsed_ms != null && !hasWorkLog ? (
        <ElapsedCaption
          variant={isNoResponse ? "finished" : "replied"}
          elapsedMs={message.elapsed_ms}
        />
      ) : null}
    </View>
  );
  const messageBody = isSelecting ? body : (
    <LongPressView onLongPress={longPress.onLongPress} delayLongPress={500}>
      {body}
    </LongPressView>
  );
  const actions = message.quick_actions ?? [];
  if (!onQuickAction) return messageBody;

  // The onboarding opening owns this turn's suggestion strip: its cards are
  // product-fixed, and the server skips chip generation for it (MUL-5765).
  // This branch must come BEFORE the "no actions → render nothing" exit below,
  // because that exit is exactly the blank first screen the cards exist to
  // prevent — on a deployment with no LLM configured, `quick_actions` is empty
  // for every turn, so the opening had nothing at all to tap.
  if (showStarterCards) {
    return (
      <View className="gap-2">
        {messageBody}
        <OnboardingStarterCards
          onPick={onQuickAction}
          disabled={quickActionsDisabled}
        />
      </View>
    );
  }

  // Chips > skeleton > nothing. Web shows the skeleton INSTEAD of the chips
  // while a supplement is pending (`chat-message-list.tsx:616-620`), but that
  // assumes a refresh usually returns different suggestions. On a phone the
  // reflow of pills vanishing and reappearing is the more jarring outcome, so
  // existing chips stay put (inert) and the skeleton is reserved for the case
  // web cannot have: a turn awaiting a supplement with no chips yet to show.
  // Same end state, steadier intermediate.
  if (actions.length === 0 && !quickActionsPending) return messageBody;
  return (
    <View className="gap-2">
      {messageBody}
      {actions.length > 0 ? (
        <QuickActions
          actions={actions}
          disabled={quickActionsDisabled}
          onSelect={onQuickAction}
          onRegenerate={
            onRegenerateQuickActions && canRegenerateQuickActions
              ? () => onRegenerateQuickActions(message)
              : undefined
          }
          pending={quickActionsPending}
        />
      ) : (
        <QuickActionsSkeleton />
      )}
    </View>
  );
}

/**
 * Pill-shaped placeholders for the gap between a refresh tap and the
 * `chat:quick_actions` event. Widths are staggered so the row reads as
 * "buttons coming" rather than a progress bar. Nothing here is actionable,
 * so it is hidden from assistive tech.
 */
function QuickActionsSkeleton() {
  const { t } = useTranslation();
  return (
    <View
      className="flex-row flex-wrap items-center gap-2 pt-0.5"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text className="shrink-0 text-caption text-muted-foreground">
        {t("chat.quickActionsHeading")}
      </Text>
      <View className="h-10 w-24 rounded-full bg-muted" />
      <View className="h-10 w-32 rounded-full bg-muted" />
      <View className="h-10 w-28 rounded-full bg-muted" />
    </View>
  );
}

function QuickActions({
  actions,
  disabled,
  onSelect,
  onRegenerate,
  pending = false,
}: {
  actions: ChatQuickAction[];
  disabled: boolean;
  onSelect: (action: ChatQuickAction) => void | Promise<unknown>;
  /** Present only on the session's latest turn — re-runs the suggestion pass. */
  onRegenerate?: () => void | Promise<unknown>;
  /** The turn awaits a supplement: old chips stay visible but inert, and the
   *  refresh icon spins until `chat:quick_actions` lands (or the pending
   *  marker's own deadline expires). */
  pending?: boolean;
}) {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // The pending marker is the single source of truth for the spinner: the WS
  // event clears it on success and the timeout hook clears it from the cache
  // if no event ever arrives, so nothing here needs its own expiry timer.
  const blocked = disabled || submitting || regenerating || pending;

  const handleSelect = async (action: ChatQuickAction) => {
    if (blocked) return;
    setSubmitting(true);
    try {
      await onSelect(action);
    } catch {
      // The send path rolls back its optimistic message. Keep the action usable
      // so a transient request failure can be retried.
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async () => {
    if (blocked || !onRegenerate) return;
    setRegenerating(true);
    try {
      await onRegenerate();
    } catch {
      // The mutation rolls the pending marker back; surface a notice so the
      // silent re-enable isn't mistaken for "no suggestions this time".
      Alert.alert(t("chat.regenerateQuickActionsFailed"));
    } finally {
      setRegenerating(false);
    }
  };

  const spinning = pending || regenerating;

  return (
    <View
      className="flex-row flex-wrap items-center gap-2 pt-0.5"
      accessibilityLabel={t("a11y.suggestedFollowUps")}
    >
      <Text className="shrink-0 text-caption text-muted-foreground">
        {t("chat.quickActionsHeading")}
      </Text>
      {actions.slice(0, 3).map((action, index) => (
        <Pressable
          key={`${action.label}-${index}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={() => void handleSelect(action)}
          className={cn(
            "min-h-10 max-w-full flex-row items-center gap-1 rounded-full border px-3 active:opacity-70",
            action.primary
              ? "border-primary/30 bg-primary/10"
              : "border-border bg-background",
            blocked && "opacity-50",
          )}
        >
          <Text
            numberOfLines={1}
            className={cn(
              "shrink text-body font-medium",
              action.primary ? "text-primary" : "text-foreground",
            )}
          >
            {action.label}
          </Text>
          {action.primary ? (
            <Text className="text-body font-medium text-primary">↗</Text>
          ) : null}
        </Pressable>
      ))}
      {onRegenerate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("chat.regenerateQuickActions")}
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={() => void handleRegenerate()}
          hitSlop={8}
          className={cn(
            "h-10 w-10 items-center justify-center rounded-full active:opacity-70",
            blocked && "opacity-50",
          )}
        >
          {/* Ionicons has no animated spin, so the pending state swaps to the
              ActivityIndicator rather than rotating the glyph — same visual
              contract as web's `animate-spin`, with no animation dependency. */}
          {spinning ? (
            <ActivityIndicator size="small" />
          ) : (
            <Ionicons name="refresh" size={16} className="text-muted-foreground" />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

// Persistent caption rendered under the assistant bubble / failure bubble
// once the server has written `elapsed_ms`. Server computes once at task
// completion, so this caption is identical across reloads and clients.
function ElapsedCaption({
  variant,
  elapsedMs,
}: {
  variant: "replied" | "failed" | "finished";
  elapsedMs: number;
}) {
  const { t } = useTranslation();
  const elapsed = formatElapsedMs(elapsedMs);
  const label =
    variant === "replied"
      ? t("chat.repliedIn", { elapsed })
      : variant === "finished"
        ? t("chat.finishedIn", { elapsed })
        : t("chat.failedAfter", { elapsed });
  return (
    <Text className="text-caption text-muted-foreground/80 mt-1">{label}</Text>
  );
}

function ChatWakeupDivider({
  message,
  wakeup,
  isHighlighted,
}: {
  message: ChatMessage;
  wakeup?: ChatWakeup;
  isHighlighted: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reasonKey = resolveWakeupDividerReason(message, wakeup);
  const reason = t(`chat.wakeup.divider.${reasonKey}`);
  const title = wakeup?.title?.trim();

  return (
    <View
      className={cn(
        "flex-row items-center gap-2 rounded-lg px-2 py-1.5",
        isHighlighted && "bg-brand/10",
      )}
    >
      <View className="h-px flex-1 bg-border" />
      <Ionicons name="alarm-outline" size={13} color={palette.brand} />
      <Text
        numberOfLines={1}
        className="max-w-[78%] shrink text-caption text-muted-foreground"
      >
        {title ? `${reason} · ${title}` : reason}
      </Text>
      <View className="h-px flex-1 bg-border" />
    </View>
  );
}

function FailureBubble({
  message,
  agentId,
  sessionId,
  rawError,
  elapsedMs,
  isSelecting,
  isHighlighted,
  longPress,
  onRetry,
  onOpenAgentSettings,
  onStartNewChat,
  freshContextMode = "new_chat",
}: {
  message: ChatMessage;
  agentId?: string | null;
  sessionId?: string | null;
  rawError: string;
  elapsedMs: number | null;
  isSelecting: boolean;
  isHighlighted: boolean;
  longPress: ReturnType<typeof useChatMessageLongPress>;
  onRetry?: (message: ChatMessage) => Promise<void> | void;
  onOpenAgentSettings?: (agentId: string) => void;
  onStartNewChat?: () => void;
  freshContextMode?: "new_chat" | "project";
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const [retrying, setRetrying] = useState(false);

  const meta = useMemo(
    () => resolveChatFailureMeta(message.failure_reason),
    [message.failure_reason],
  );
  const cleanedRawError = useMemo(
    () => formatRawErrorForDisplay(rawError),
    [rawError],
  );
  const hasRawError = cleanedRawError.length > 0;
  const { turnSplit } = usePersistedTurnWorkLog(message.task_id);
  const hasWorkLog = turnSplit.workLogItems.length > 0;

  const isStopped = meta.category === "stopped";
  const isActionNeeded = meta.category === "action";
  const isInPlaceFreshContext =
    meta.recovery === "new_chat" && freshContextMode === "project";

  const title = t(`chat.failure.title.${meta.copyKey}`);
  const guidance = isInPlaceFreshContext
    ? t("chat.failure.projectFreshContextGuidance")
    : t(`chat.failure.body.${meta.copyKey}`);

  const handleRetry = useCallback(async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      await onRetry(message);
    } finally {
      setRetrying(false);
    }
  }, [onRetry, retrying, message]);

  const hasPrimaryAgentSettings =
    meta.recovery === "agent_settings" &&
    Boolean(agentId && onOpenAgentSettings);
  const hasPrimaryNewChat =
    meta.recovery === "new_chat" &&
    !isInPlaceFreshContext &&
    Boolean(onStartNewChat);
  const hasPrimaryRetry =
    (meta.recovery === "retry" || isInPlaceFreshContext) && Boolean(onRetry);
  const hasSecondaryRetry =
    !hasPrimaryRetry && meta.allowSecondaryRetry && Boolean(onRetry);

  const retryLabel = isInPlaceFreshContext
    ? t("chat.failure.retryFreshContext")
    : isStopped
      ? t("chat.failure.resend")
      : t("chat.failure.retry");

  // Failed/interrupted turns preserve preface prose outside WorkLog and render
  // produced WorkLog chronologically ABOVE the failure card (MUL-11779).
  const body = (
    <View
      className={cn(
        "gap-2 rounded-xl",
        isHighlighted && "bg-brand/10 px-2 py-1.5 -mx-2",
      )}
    >
      {turnSplit.prefaceProse ? (
        <Markdown
          content={turnSplit.prefaceProse}
          attachments={message.attachments}
          selectable={isSelecting}
        />
      ) : null}
      {hasWorkLog ? (
        <ChatThinkingStream
          sessionId={sessionId}
          foldKey={message.task_id ?? message.id}
          items={turnSplit.workLogItems}
          attachments={message.attachments}
          isStreaming={false}
          isActivePhase={false}
          elapsedMs={elapsedMs}
          interrupted
        />
      ) : null}

      {isStopped ? (
        <View
          className={cn(
            "self-start max-w-[92%] flex-row flex-wrap items-center gap-2 rounded-xl border bg-surface-1 px-3 py-2",
            isHighlighted
              ? "border-brand"
              : isSelecting || longPress.isPressed
                ? "border-primary/30"
                : "border-border",
          )}
        >
          <Ionicons
            name="stop-circle-outline"
            size={15}
            color={palette.mutedForeground}
          />
          <Text className="text-caption font-medium text-muted-foreground">
            {t("chat.failure.stoppedLabel")}
          </Text>
          {elapsedMs != null && !hasWorkLog ? (
            <Text className="text-caption tabular-nums text-muted-foreground/80">
              · {formatElapsedMs(elapsedMs)}
            </Text>
          ) : null}
          {onRetry ? (
            <Pressable
              onPress={() => void handleRetry()}
              disabled={retrying}
              accessibilityRole="button"
              accessibilityLabel={retryLabel}
              className="min-h-7 flex-row items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 active:opacity-70"
            >
              {retrying ? (
                <ActivityIndicator size="small" color={palette.foreground} />
              ) : (
                <>
                  <Ionicons
                    name="refresh"
                    size={12}
                    color={palette.foreground}
                  />
                  <Text className="text-caption font-medium text-foreground">
                    {retryLabel}
                  </Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View className="self-start w-full max-w-[92%]">
          <View
            className={cn(
              "rounded-2xl border px-3.5 py-3 gap-2",
              isHighlighted
                ? "border-brand"
                : isSelecting || longPress.isPressed
                  ? "border-primary/40"
                  : isActionNeeded
                    ? "border-amber-500/35 bg-amber-500/10"
                    : "border-destructive/35 bg-destructive/10",
            )}
          >
            <View className="flex-row items-center gap-2">
              <View
                className={cn(
                  "size-6 items-center justify-center rounded-lg",
                  isActionNeeded ? "bg-amber-500/15" : "bg-destructive/15",
                )}
              >
                <Ionicons
                  name={
                    isActionNeeded
                      ? "warning-outline"
                      : "alert-circle-outline"
                  }
                  size={15}
                  color={isActionNeeded ? "#d97706" : palette.destructive}
                />
              </View>
              <Text
                className={cn(
                  "min-w-0 flex-1 text-body font-semibold",
                  isActionNeeded ? "text-foreground" : "text-destructive",
                )}
              >
                {title}
              </Text>
            </View>

            <Text className="text-caption leading-5 text-muted-foreground">
              {guidance}
            </Text>

            {hasPrimaryAgentSettings ||
            hasPrimaryNewChat ||
            hasPrimaryRetry ||
            hasSecondaryRetry ? (
              <View className="flex-row flex-wrap items-center gap-2 pt-0.5">
                {hasPrimaryAgentSettings && agentId && onOpenAgentSettings ? (
                  <Pressable
                    onPress={() => onOpenAgentSettings(agentId)}
                    accessibilityRole="button"
                    accessibilityLabel={t("chat.failure.openAgentSettings")}
                    className="min-h-9 flex-row items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 active:opacity-80"
                  >
                    <Ionicons
                      name="settings-outline"
                      size={14}
                      color={palette.primaryForeground}
                    />
                    <Text className="text-caption font-semibold text-primary-foreground">
                      {t("chat.failure.openAgentSettings")}
                    </Text>
                  </Pressable>
                ) : null}

                {hasPrimaryNewChat && onStartNewChat ? (
                  <Pressable
                    onPress={onStartNewChat}
                    accessibilityRole="button"
                    accessibilityLabel={t("chat.failure.startNewChat")}
                    className="min-h-9 flex-row items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 active:opacity-80"
                  >
                    <Ionicons
                      name="add-circle-outline"
                      size={14}
                      color={palette.primaryForeground}
                    />
                    <Text className="text-caption font-semibold text-primary-foreground">
                      {t("chat.failure.startNewChat")}
                    </Text>
                  </Pressable>
                ) : null}

                {hasPrimaryRetry ? (
                  <Pressable
                    onPress={() => void handleRetry()}
                    disabled={retrying}
                    accessibilityRole="button"
                    accessibilityLabel={retryLabel}
                    className="min-h-9 flex-row items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 active:opacity-80"
                  >
                    {retrying ? (
                      <ActivityIndicator
                        size="small"
                        color={palette.primaryForeground}
                      />
                    ) : (
                      <>
                        <Ionicons
                          name="refresh"
                          size={14}
                          color={palette.primaryForeground}
                        />
                        <Text className="text-caption font-semibold text-primary-foreground">
                          {retryLabel}
                        </Text>
                      </>
                    )}
                  </Pressable>
                ) : null}

                {hasSecondaryRetry ? (
                  <Pressable
                    onPress={() => void handleRetry()}
                    disabled={retrying}
                    accessibilityRole="button"
                    accessibilityLabel={t("chat.failure.retry")}
                    className="min-h-9 flex-row items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 active:opacity-70"
                  >
                    {retrying ? (
                      <ActivityIndicator
                        size="small"
                        color={palette.foreground}
                      />
                    ) : (
                      <>
                        <Ionicons
                          name="refresh"
                          size={13}
                          color={palette.foreground}
                        />
                        <Text className="text-caption font-medium text-foreground">
                          {t("chat.failure.retry")}
                        </Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {hasRawError ? (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <View
                    accessibilityRole="button"
                    accessibilityLabel={t("a11y.showErrorDetails")}
                    className="flex-row items-center gap-1 pt-0.5 active:opacity-70"
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={12}
                      color={palette.mutedForeground}
                    />
                    <Text className="text-caption text-muted-foreground">
                      {t("a11y.showDetails")}
                    </Text>
                  </View>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <View className="mt-1.5 rounded-lg bg-muted/50 px-2.5 py-2">
                    <Text
                      className="text-caption text-muted-foreground"
                      selectable={isSelecting}
                    >
                      {cleanedRawError}
                    </Text>
                  </View>
                </CollapsibleContent>
              </Collapsible>
            ) : null}
          </View>
          {elapsedMs != null && !hasWorkLog ? (
            <ElapsedCaption variant="failed" elapsedMs={elapsedMs} />
          ) : null}
        </View>
      )}
    </View>
  );
  if (isSelecting) return body;
  return (
    <LongPressView onLongPress={longPress.onLongPress} delayLongPress={500}>
      {body}
    </LongPressView>
  );
}
