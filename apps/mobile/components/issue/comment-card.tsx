/**
 * Comment timeline row. Rounded gray bubble containing the parent comment
 * plus, when applicable, every descendant reply stacked inline. The bubble
 * boundary itself is the thread indicator — no "↪ Replying to" header, no
 * recursive indentation. This matches the user's design call: "放在一个 card
 * 内部就行了 / no need for the Replying to label".
 *
 * Mobile flat-list rule (apps/mobile/CLAUDE.md): same comments as web,
 * different layout — web shows recursive tree, mobile shows one bubble per
 * thread. Counts agree (no comment is dropped or duplicated).
 *
 * Interaction: long-press inside a bubble fires a native iOS
 * `ActionSheetIOS` with the comment's actions (Reply, React…, Copy,
 * Select Text, Copy Link, Resolve, Delete). While the sheet is on screen
 * the targeted bubble's border highlights. See `useCommentLongPress` in
 * `./comment-context-menu.tsx`.
 *
 * Resolved threads render in a collapsed `<ResolvedThreadBar>` by default —
 * mirrors the same state language web uses (`packages/views/issues/
 * components/resolved-thread-bar.tsx`), but the visual is a single-line
 * tap-to-expand bar at iOS section-row scale. Tap expands the bar in place;
 * when expanded the resolved indicator stays at the top of the body so the
 * user keeps the "this thread is resolved" signal even while reading.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Reaction, TimelineEntry } from "@multica/core/types";
import {
  partitionThreadHandoffRows,
  resolveHandoffDisplayUnits,
  type HandoffActor,
  type HandoffFoldSummary,
  type HandoffTaskRef,
  type SquadHandoffMeta,
} from "@multica/core/issues/agent-handoff-fold";
import {
  selectMobileExpandedHandoffs,
  useMobileHandoffExpandStore,
} from "@/data/stores/handoff-expand-store";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { AutosizeTextArea } from "@/components/ui/autosize-textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { useActorLookup } from "@/data/use-actor-name";
import { useTimeAgo } from "@/lib/time-ago";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Markdown } from "@/lib/markdown";
import { LongPressView } from "@/components/ui/long-press-view";
import { CommentAttachmentList } from "@/components/issue/comment-attachment-list";
import { HighlightOverlay } from "@/components/issue/highlight-overlay";
import {
  discardFailedComment,
  useCreateComment,
  useEditComment,
  useToggleCommentReaction,
} from "@/data/mutations/issues";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { issueAttachmentsOptions } from "@/data/queries/issues";
import { useFailedCommentsStore } from "@/data/stores/failed-comments-store";
import { useActorProfileStore } from "@/data/stores/actor-profile-store";
import { cn } from "@/lib/utils";
import { ReactionBar } from "./reaction-bar";
import { RerunButton } from "./rerun-button";
import {
  useCommentLongPress,
  useSharedCommentLongPress,
} from "./comment-context-menu";
import {
  useTimelineShared,
  type TimelineSharedValue,
} from "./timeline-shared-context";
import { retryableAgentFailureComment } from "@/lib/run-retry";
import { canManageRole } from "@/lib/member-guards";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useCommentSelectStore } from "@/data/comment-select-store";
import { useTranslation } from "@/lib/i18n/react";
import {
  useIsCommentCollapsed,
  useToggleCommentCollapsed,
} from "@/data/stores/comment-collapse-store";
import { useResolvedExpandStore } from "@/data/stores/resolved-expand-store";
import { commentPreview } from "@/lib/comment-collapse";
import { isDeletedComment } from "@/lib/comment-deletion";
import { commentVisibleText } from "@/lib/comment-reply-actions";
import {
  commentQuestion,
  hasQuestionAnswer,
} from "@/lib/agent-question";
import {
  AgentQuestionAnswerBody,
  AgentQuestionBody,
} from "./agent-question-card";
import { CommentReplyActions } from "./comment-reply-actions";
import { AppCallChips } from "./app-call-chips";
import { CommentMcpBadge } from "./comment-mcp-badge";
import { SteerBadge, SteerReceipts } from "./steer-receipts";
import { hasCommentSupplementReceipts } from "@/lib/run-steering";
import {
  actorNameText,
  joinedActorNames,
  type ActorNameState,
} from "@/lib/actor-name-state";
import {
  REVISION_CONFLICT_KEY,
  isRevisionConflictError,
  parseRevisionConflict,
  revisionForEdit,
  type EditGate,
} from "@/lib/revision-conflict";
import {
  deriveThreadResolution,
  foldThreadReplies,
} from "@/lib/thread-resolution";
import type { CommentBubblePosition } from "@/lib/timeline-virtual-items";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

interface Props {
  entry: TimelineEntry;
  /** Flattened descendant replies. Rendered inline below the parent inside
   *  the same bubble, separated by a hairline divider. */
  replies?: TimelineEntry[];
  /** Plumbed through so each CommentBody can wire its reaction toggle to
   *  the correct issue's mutation key. */
  issueId: string;
  /** Human-readable identifier (e.g. `MUL-123`) used to build the shareable
   *  web URL for the long-press "Copy Link" item. Optional — that item
   *  hides when missing. */
  issueIdentifier: string | undefined;
  /** Inbox deep-link flash target. When this matches the root entry id we
   *  flash the outer bubble (ring + bg). When it matches a reply id we
   *  flash that reply's wrapper (bg only). Mirrors web's distinction at
   *  packages/views/issues/components/comment-card.tsx:498-682. */
  highlightedCommentId?: string | null;
  /** Indexed `squad_handoff` activity metadata keyed by comment ID (MUL-11552). */
  handoffsByComment?: ReadonlyMap<string, SquadHandoffMeta>;
  /** Issue tasks for real routing fallback and active/failed run protection. */
  tasks?: readonly HandoffTaskRef[];
}

/** How many distinct authors the two folded-thread bars name before rolling the
 *  rest into `+N`. Two, because the bars are single-line section rows on a
 *  narrow phone and a third name pushes the count off the end. Shared by both
 *  bars so they cannot disagree about what "+N" started from. */
const MAX_NAMED_AUTHORS = 2;

export const CommentCard = memo(function CommentCard({
  entry,
  replies = [],
  issueId,
  issueIdentifier,
  highlightedCommentId,
  handoffsByComment,
  tasks,
}: Props) {
  // Resolved threads default to a single-line bar; tap expands in place for
  // the current session. Unmount (scroll out of viewport) resets — same
  // behavior as iOS Mail's "tap to expand a thread" pattern.
  //
  // `resolved_at` can sit on the ROOT ("Resolve thread" → the whole thread
  // folds) or on a REPLY ("Resolve thread with comment" → that reply is the
  // resolution, the other replies fold around it). Deriving it in one place
  // keeps both shapes on the same code path — see `lib/thread-resolution`.
  const resolution = useMemo(
    () => deriveThreadResolution(entry, replies),
    [entry, replies],
  );
  const rootResolved = resolution.kind === "root";
  const threadResolved = resolution.kind !== "none";
  const replyResolutionId =
    resolution.kind === "reply" ? resolution.resolutionId : null;
  const foldedReplies = useMemo(
    () => foldThreadReplies(replies, resolution),
    [replies, resolution],
  );
  // A deleted REPLY renders nothing: its row is kept only so its own replies
  // keep a direct parent (#8296), and this list is flat, so they already
  // render in its place. Web filters the same way
  // (packages/views/issues/components/comment-card.tsx). A deleted ROOT keeps
  // its row — it heads the thread.
  const visibleReplies = useMemo(
    () => replies.filter((reply) => !isDeletedComment(reply)),
    [replies],
  );
  const autoFoldAgentHandoffs = useMobileHandoffExpandStore(
    (s) => s.autoFoldAgentHandoffs,
  );
  const expandedHandoffs = useMobileHandoffExpandStore(
    useMemo(() => selectMobileExpandedHandoffs(issueId), [issueId]),
  );
  const setHandoffsExpanded = useMobileHandoffExpandStore((s) => s.setExpanded);
  const taskById = useMemo(() => {
    const map = new Map<string, HandoffTaskRef>();
    if (tasks) {
      for (const task of tasks) map.set(task.id, task);
    }
    return map;
  }, [tasks]);
  const partitionedHandoffs = useMemo(
    () =>
      partitionThreadHandoffRows(
        visibleReplies,
        (reply) => ({
          entry: reply,
          task: reply.source_task_id
            ? taskById.get(reply.source_task_id)
            : undefined,
        }),
        { enabled: autoFoldAgentHandoffs, handoffsByComment, tasks },
      ),
    [visibleReplies, taskById, autoFoldAgentHandoffs, handoffsByComment, tasks],
  );
  const handoffUnits = useMemo(
    () =>
      resolveHandoffDisplayUnits(
        partitionedHandoffs,
        expandedHandoffs,
        handoffsByComment,
      ),
    [partitionedHandoffs, expandedHandoffs, handoffsByComment],
  );
  const lastExpandedHighlightRef = useRef<string | null>(null);
  useEffect(() => {
    if (!highlightedCommentId) {
      lastExpandedHighlightRef.current = null;
      return;
    }
    if (lastExpandedHighlightRef.current === highlightedCommentId) return;
    for (const unit of partitionedHandoffs) {
      if (
        unit.kind === "handoff-fold" &&
        unit.commentIds.includes(highlightedCommentId)
      ) {
        lastExpandedHighlightRef.current = highlightedCommentId;
        setHandoffsExpanded(issueId, unit.commentIds, true);
        break;
      }
    }
  }, [highlightedCommentId, partitionedHandoffs, issueId, setHandoffsExpanded]);
  const resolutionReply = useMemo(
    () =>
      replyResolutionId
        ? (replies.find((r) => r.id === replyResolutionId) ?? null)
        : null,
    [replies, replyResolutionId],
  );
  // Primitive boolean selector: expanding one resolved thread no longer
  // re-renders every other CommentCard in the timeline.
  const expanded = useResolvedExpandStore(
    (s) => s.expandedByIssue[issueId]?.has(entry.id) ?? false,
  );
  const setResolvedExpanded = useResolvedExpandStore((s) => s.setExpanded);
  const setExpanded = useCallback(
    (next: boolean) => setResolvedExpanded(issueId, entry.id, next),
    [setResolvedExpanded, issueId, entry.id],
  );
  // Per-comment fold (iteration 179, G20). The state lives here — not inside
  // `CommentBody` — because folding a root has to hide its replies as well,
  // and the replies are rendered by this component. Replies themselves are
  // never foldable: web's `CommentRow` has no chevron either
  // (`packages/views/issues/components/comment-card.tsx:849`).
  const foldWsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const toggleFolded = useToggleCommentCollapsed();
  const rootFolded = useIsCommentCollapsed(foldWsId, issueId, entry.id);
  const handleToggleFold = useCallback(() => {
    if (foldWsId) toggleFolded(foldWsId, issueId, entry.id);
  }, [foldWsId, toggleFolded, issueId, entry.id]);
  // Highlight ring while a long-press action sheet is on screen — child
  // CommentBody flips this via onPressChange so the outer bubble shell can
  // visually bind the sheet to the targeted entry.
  const [pressedEntryId, setPressedEntryId] = useState<string | null>(null);
  const handlePressChange = useCallback(
    (entryId: string, pressed: boolean) => {
      setPressedEntryId((cur) => {
        if (pressed) return entryId;
        return cur === entryId ? null : cur;
      });
    },
    [],
  );
  const isHighlighted =
    pressedEntryId === entry.id ||
    replies.some((r) => r.id === pressedEntryId);
  // Primitive boolean selector: entering text-selection on one comment no
  // longer re-renders every other CommentCard on screen.
  const isSelectingHere = useCommentSelectStore(
    (s) =>
      s.selectingId === entry.id ||
      (s.selectingId !== null && replies.some((r) => r.id === s.selectingId)),
  );

  // Inbox deep-link target inside a folded thread expands automatically —
  // otherwise tapping a notification would just reveal a bar with no content
  // and force the user to tap again. Same reasoning applies to a manual fold:
  // deep-linking INTO a folded thread must not leave the target invisible, so
  // the fold is lifted rather than fighting the highlight. Web has no
  // equivalent (its folded root still shows every reply).
  useEffect(() => {
    if (resolution.kind === "none" || !highlightedCommentId) return;
    if (
      highlightedCommentId === entry.id ||
      replies.some((r) => r.id === highlightedCommentId)
    ) {
      setExpanded(true);
      if (foldWsId && rootFolded) {
        toggleFolded(foldWsId, issueId, entry.id);
      }
    }
  }, [
    resolution.kind,
    highlightedCommentId,
    entry.id,
    replies,
    foldWsId,
    rootFolded,
    toggleFolded,
    issueId,
    setExpanded,
  ]);

  const expandThread = useCallback(() => setExpanded(true), [setExpanded]);
  const collapseThread = useCallback(() => setExpanded(false), [setExpanded]);

  if (rootResolved && !expanded) {
    return (
      <ResolvedThreadBar
        entry={entry}
        replies={replies}
        onExpand={expandThread}
      />
    );
  }

  return (
    <View className="px-4">
      <View className="rounded-2xl">
        {/* Bubble uses `surface-1` (L 98%) — extremely subtle elevation
         *  above the page, visible mostly through the rounded edge rather
         *  than the fill (iOS settings cell feel; see Refactoring UI #4
         *  "cards subtle from page"). Internal markdown elements (table
         *  headers / code blocks via markdown-style.ts) use `surface-2`
         *  (L 90%), 8% darker than the bubble — well over the 5%
         *  perceptibility threshold so the inner box is clearly framed.
         *  Border (L 84%) adds 6% on top for the outline. See global.css
         *  for the full 5-tier elevation scale.
         *
         *  Resolved-and-expanded path dims the bubble to 70% so the
         *  "this is settled" signal persists even while reading the
         *  body — mirrors web's muted resolved card visual. */}
        <View
          className={cn(
            "bg-surface-1 rounded-2xl px-4 py-3 gap-3 border-2 border-transparent transition-colors",
            rootResolved && "opacity-70",
            isHighlighted && "border-primary/30",
            isSelectingHere && "bg-primary/5 border-primary/30",
          )}
        >
          {rootResolved ? (
            <ResolvedIndicator
              entry={entry}
              onCollapse={collapseThread}
            />
          ) : null}
          <CommentBody
            entry={entry}
            issueId={issueId}
            issueIdentifier={issueIdentifier}
            onPressChange={handlePressChange}
            collapsed={rootFolded}
            replyCount={visibleReplies.length}
            onToggleCollapse={handleToggleFold}
            threadResolved={threadResolved}
          />
          {rootFolded ? null : replyResolutionId !== null && !expanded ? (
            <>
              {/* Reply-mode resolution, folded: the other replies collapse
               *  behind one bar and the resolution stays pinned below it —
               *  web's `replyFolded` branch in comment-card.tsx. The root
               *  stays fully visible in both states. */}
              {foldedReplies.length > 0 ? (
                <View className="border-t border-border/60 pt-3">
                  <CommentsFoldBar
                    replies={foldedReplies}
                    onExpand={expandThread}
                  />
                </View>
              ) : null}
              {resolutionReply ? (
                <View className="border-t border-border/60 pt-3">
                  <ResolutionBadge />
                  <CommentBody
                    entry={resolutionReply}
                    issueId={issueId}
                    issueIdentifier={issueIdentifier}
                    onPressChange={handlePressChange}
                    threadResolved={threadResolved}
                  />
                  <ReplyHighlightOverlay
                    active={highlightedCommentId === resolutionReply.id}
                  />
                </View>
              ) : null}
            </>
          ) : handoffUnits.every((u) => u.kind === "row") ? (
            visibleReplies.map((reply) => (
              <View key={reply.id} className="border-t border-border/60 pt-3">
                {reply.id === replyResolutionId ? <ResolutionBadge /> : null}
                <CommentBody
                  entry={reply}
                  issueId={issueId}
                  issueIdentifier={issueIdentifier}
                  onPressChange={handlePressChange}
                  threadResolved={threadResolved}
                />
                <ReplyHighlightOverlay
                  active={highlightedCommentId === reply.id}
                />
              </View>
            ))
          ) : (
            handoffUnits.map((unit) => {
              if (unit.kind === "row") {
                const reply = unit.row;
                return (
                  <View key={reply.id} className="border-t border-border/60 pt-3">
                    {reply.id === replyResolutionId ? <ResolutionBadge /> : null}
                    <CommentBody
                      entry={reply}
                      issueId={issueId}
                      issueIdentifier={issueIdentifier}
                      onPressChange={handlePressChange}
                      threadResolved={threadResolved}
                    />
                    <ReplyHighlightOverlay
                      active={highlightedCommentId === reply.id}
                    />
                  </View>
                );
              }
              if (unit.kind === "handoff-folded") {
                return (
                  <MobileHandoffFoldBar
                    key={unit.id}
                    summary={unit.summary}
                    onExpand={() =>
                      setHandoffsExpanded(issueId, unit.commentIds, true)
                    }
                  />
                );
              }
              return (
                <View key={unit.id} className="gap-3">
                  <MobileHandoffCollapseBar
                    summary={unit.summary}
                    onCollapse={() =>
                      setHandoffsExpanded(issueId, unit.commentIds, false)
                    }
                  />
                  {unit.rows.map((reply) => (
                    <View
                      key={reply.id}
                      className="border-t border-border/60 pt-3"
                    >
                      {reply.id === replyResolutionId ? (
                        <ResolutionBadge />
                      ) : null}
                      <CommentBody
                        entry={reply}
                        issueId={issueId}
                        issueIdentifier={issueIdentifier}
                        onPressChange={handlePressChange}
                        threadResolved={threadResolved}
                      />
                      <ReplyHighlightOverlay
                        active={highlightedCommentId === reply.id}
                      />
                    </View>
                  ))}
                </View>
              );
            })
          )}
        </View>
        <RootHighlightOverlay active={highlightedCommentId === entry.id} />
      </View>
    </View>
  );
});

/**
 * Virtualized resolved-thread summary bar rendered as a standalone FlashList
 * item by `TimelineList`.
 */
export const VirtualizedResolvedThreadBar = memo(
  function VirtualizedResolvedThreadBar({
    entry,
    replies,
    issueId,
  }: {
    entry: TimelineEntry;
    replies: TimelineEntry[];
    issueId: string;
  }) {
    const setResolvedExpanded = useResolvedExpandStore((s) => s.setExpanded);
    const expandThread = useCallback(
      () => setResolvedExpanded(issueId, entry.id, true),
      [setResolvedExpanded, issueId, entry.id],
    );
    return (
      <ResolvedThreadBar
        entry={entry}
        replies={replies}
        onExpand={expandThread}
      />
    );
  },
);

/**
 * Virtualized intermediate reply-fold bar rendered inside a reply-resolved
 * thread bubble by `TimelineList`.
 */
export const VirtualizedCommentsFoldBar = memo(
  function VirtualizedCommentsFoldBar({
    rootId,
    replies,
    issueId,
    hasBottomSibling,
    rootResolved,
  }: {
    rootId: string;
    replies: TimelineEntry[];
    issueId: string;
    hasBottomSibling: boolean;
    rootResolved: boolean;
  }) {
    const setResolvedExpanded = useResolvedExpandStore((s) => s.setExpanded);
    const expandThread = useCallback(
      () => setResolvedExpanded(issueId, rootId, true),
      [setResolvedExpanded, issueId, rootId],
    );
    return (
      <View className="px-4">
        <View
          className={cn(
            "bg-surface-1 px-4 border-l-2 border-r-2 border-transparent",
            !hasBottomSibling && "rounded-b-2xl border-b-2",
            rootResolved && "opacity-70",
          )}
        >
          <View
            className={cn(
              "border-t border-border/60 pt-3",
              hasBottomSibling ? "pb-2.5" : "pb-3",
            )}
          >
            <CommentsFoldBar replies={replies} onExpand={expandThread} />
          </View>
        </View>
      </View>
    );
  },
);

function asHandoffLookupType(
  type: string,
): "member" | "agent" | "squad" | null {
  if (type === "member" || type === "agent" || type === "squad") return type;
  return null;
}

function formatHandoffSummaryText(
  summary: HandoffFoldSummary,
  resolveActorName: (
    type: "member" | "agent" | "squad" | string | null | undefined,
    id: string | null | undefined,
  ) => ActorNameState,
  t: (id: string, params?: Record<string, string | number>) => string,
): string {
  const resolveLabel = (type: string, id: string, embeddedName?: string) => {
    if (embeddedName) return embeddedName;
    const resolved = actorNameText(
      resolveActorName(asHandoffLookupType(type), id),
    );
    return resolved || "";
  };
  const actorLabel = (actor: HandoffActor) =>
    resolveLabel(actor.type, actor.id, actor.name);

  if (summary.count === 1 && summary.actors[0]) {
    const from = actorLabel(summary.actors[0]);
    const to = summary.singleTarget
      ? resolveLabel(summary.singleTarget.type, summary.singleTarget.id)
      : "";
    if (from && to) {
      if (summary.singleKind === "dispatch") {
        return t("handoffFold.singleDispatch", { from, to });
      }
      if (summary.singleKind === "leader") {
        return t("handoffFold.singleLeader", { from, to });
      }
      return t("handoffFold.singleTo", { from, to });
    }
    if (from) {
      return t("handoffFold.singleGeneric", { from });
    }
    return t("handoffFold.groupGeneric", { count: 1 });
  }

  if (summary.actors.length === 2) {
    const first = actorLabel(summary.actors[0]!);
    const second = actorLabel(summary.actors[1]!);
    if (first && second) {
      if (summary.maxRound >= 2) {
        return t("handoffFold.groupRounds", {
          count: summary.count,
          first,
          second,
          rounds: summary.maxRound,
        });
      }
      return t("handoffFold.groupPair", {
        count: summary.count,
        first,
        second,
      });
    }
  }

  return t("handoffFold.groupGeneric", { count: summary.count });
}

function formatHandoffTimeSpan(
  summary: HandoffFoldSummary,
  timeAgo: (iso: string) => string,
): string {
  const from = summary.firstAt ? timeAgo(summary.firstAt) : "";
  const to = summary.lastAt ? timeAgo(summary.lastAt) : "";
  if (!from && !to) return "";
  return from === to ? to : `${from} – ${to}`;
}

interface HandoffBarDeps {
  palette: ReturnType<typeof useThemePalette>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
  timeAgo: ReturnType<typeof useTimeAgo>;
}

const MobileHandoffFoldBar = memo(function MobileHandoffFoldBar(props: {
  summary: HandoffFoldSummary;
  onExpand: () => void;
}) {
  const shared = useTimelineShared();
  if (shared) {
    return (
      <MobileHandoffFoldBarInner
        {...props}
        palette={shared.palette}
        resolveActorName={shared.actorLookup.resolveActorName}
        timeAgo={shared.timeAgo}
      />
    );
  }
  return <MobileHandoffFoldBarStandalone {...props} />;
});

function MobileHandoffFoldBarStandalone(props: {
  summary: HandoffFoldSummary;
  onExpand: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const timeAgo = useTimeAgo();
  return (
    <MobileHandoffFoldBarInner
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      timeAgo={timeAgo}
    />
  );
}

function MobileHandoffFoldBarInner({
  summary,
  onExpand,
  palette,
  resolveActorName,
  timeAgo,
}: {
  summary: HandoffFoldSummary;
  onExpand: () => void;
} & HandoffBarDeps) {
  const { t } = useTranslation();
  const headline = formatHandoffSummaryText(summary, resolveActorName, t);
  const timeSpan = formatHandoffTimeSpan(summary, timeAgo);

  return (
    <View className="border-t border-border/60 pt-2.5">
      <Pressable
        onPress={onExpand}
        accessibilityRole="button"
        accessibilityLabel={headline}
        className="flex-row items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 active:opacity-75"
      >
        <Ionicons
          name="chevron-expand-outline"
          size={14}
          color={palette.mutedForeground}
        />
        <View className="flex-row items-center">
          {summary.actors.slice(0, 3).map((actor, idx) => (
            <View
              key={`${actor.type}:${actor.id}`}
              style={idx > 0 ? { marginLeft: -4 } : undefined}
            >
              <ActorAvatar
                type={actor.type as "member" | "agent" | "squad"}
                id={actor.id}
                size={16}
              />
            </View>
          ))}
        </View>
        <Text
          numberOfLines={1}
          className="flex-1 text-caption text-muted-foreground"
        >
          {headline}
        </Text>
        {timeSpan ? (
          <Text
            numberOfLines={1}
            className="text-micro text-muted-foreground shrink-0"
          >
            {timeSpan}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

const MobileHandoffCollapseBar = memo(function MobileHandoffCollapseBar(props: {
  summary: HandoffFoldSummary;
  onCollapse: () => void;
}) {
  const shared = useTimelineShared();
  if (shared) {
    return (
      <MobileHandoffCollapseBarInner
        {...props}
        palette={shared.palette}
        resolveActorName={shared.actorLookup.resolveActorName}
        timeAgo={shared.timeAgo}
      />
    );
  }
  return <MobileHandoffCollapseBarStandalone {...props} />;
});

function MobileHandoffCollapseBarStandalone(props: {
  summary: HandoffFoldSummary;
  onCollapse: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const timeAgo = useTimeAgo();
  return (
    <MobileHandoffCollapseBarInner
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      timeAgo={timeAgo}
    />
  );
}

function MobileHandoffCollapseBarInner({
  summary,
  onCollapse,
  palette,
  resolveActorName,
  timeAgo,
}: {
  summary: HandoffFoldSummary;
  onCollapse: () => void;
} & HandoffBarDeps) {
  const { t } = useTranslation();
  const headline = formatHandoffSummaryText(summary, resolveActorName, t);
  const timeSpan = formatHandoffTimeSpan(summary, timeAgo);
  const collapseText = t("handoffFold.collapseBar", { summary: headline });

  return (
    <View className="border-t border-border/60 pt-2">
      <Pressable
        onPress={onCollapse}
        accessibilityRole="button"
        accessibilityLabel={collapseText}
        className="flex-row items-center gap-2 rounded-md bg-surface-2/70 px-3 py-1.5 active:opacity-75"
      >
        <Ionicons
          name="chevron-collapse-outline"
          size={14}
          color={palette.mutedForeground}
        />
        <Text
          numberOfLines={1}
          className="flex-1 text-caption text-muted-foreground"
        >
          {collapseText}
        </Text>
        {timeSpan ? (
          <Text
            numberOfLines={1}
            className="text-micro text-muted-foreground shrink-0"
          >
            {timeSpan}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * Virtualized in-thread handoff fold bar rendered as its own FlashList row
 * inside a flattened multi-reply comment bubble.
 */
export const VirtualizedHandoffFoldBar = memo(
  function VirtualizedHandoffFoldBar({
    summary,
    position,
    rootResolved,
    onExpand,
  }: {
    summary: HandoffFoldSummary;
    position: "middle" | "bottom";
    rootResolved: boolean;
    onExpand: () => void;
  }) {
    return (
      <View className="px-4">
        <View
          className={cn(
            "bg-surface-1 px-4 border-l-2 border-r-2 border-transparent",
            position === "bottom" && "rounded-b-2xl border-b-2 pb-3",
            position === "middle" && "pb-2.5",
            rootResolved && "opacity-70",
          )}
        >
          <MobileHandoffFoldBar summary={summary} onExpand={onExpand} />
        </View>
      </View>
    );
  },
);

/**
 * Virtualized in-thread handoff collapse bar rendered above an expanded group
 * of intermediate handoff replies inside a flattened comment bubble.
 */
export const VirtualizedHandoffCollapseBar = memo(
  function VirtualizedHandoffCollapseBar({
    summary,
    position,
    rootResolved,
    onCollapse,
  }: {
    summary: HandoffFoldSummary;
    position: "middle" | "bottom";
    rootResolved: boolean;
    onCollapse: () => void;
  }) {
    return (
      <View className="px-4">
        <View
          className={cn(
            "bg-surface-1 px-4 border-l-2 border-r-2 border-transparent",
            position === "bottom" && "rounded-b-2xl border-b-2 pb-3",
            position === "middle" && "pb-2",
            rootResolved && "opacity-70",
          )}
        >
          <MobileHandoffCollapseBar summary={summary} onCollapse={onCollapse} />
        </View>
      </View>
    );
  },
);

/** Top-level folded Squad handoff bar rendered between standalone comments. */
export const MobileTopLevelHandoffFoldBar = memo(
  function MobileTopLevelHandoffFoldBar(props: {
    summary: HandoffFoldSummary;
    onExpand: () => void;
  }) {
    const shared = useTimelineShared();
    if (shared) {
      return (
        <MobileTopLevelHandoffFoldBarInner
          {...props}
          palette={shared.palette}
          resolveActorName={shared.actorLookup.resolveActorName}
          timeAgo={shared.timeAgo}
        />
      );
    }
    return <MobileTopLevelHandoffFoldBarStandalone {...props} />;
  },
);

function MobileTopLevelHandoffFoldBarStandalone(props: {
  summary: HandoffFoldSummary;
  onExpand: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const timeAgo = useTimeAgo();
  return (
    <MobileTopLevelHandoffFoldBarInner
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      timeAgo={timeAgo}
    />
  );
}

function MobileTopLevelHandoffFoldBarInner({
  summary,
  onExpand,
  palette,
  resolveActorName,
  timeAgo,
}: {
  summary: HandoffFoldSummary;
  onExpand: () => void;
} & HandoffBarDeps) {
  const { t } = useTranslation();
  const headline = formatHandoffSummaryText(summary, resolveActorName, t);
  const timeSpan = formatHandoffTimeSpan(summary, timeAgo);

  return (
    <View className="px-4">
      <Pressable
        onPress={onExpand}
        accessibilityRole="button"
        accessibilityLabel={headline}
        className="flex-row items-center gap-2 rounded-2xl bg-surface-1 px-4 py-2.5 active:opacity-75"
      >
        <Ionicons
          name="chevron-expand-outline"
          size={14}
          color={palette.mutedForeground}
        />
        <View className="flex-row items-center">
          {summary.actors.slice(0, 3).map((actor, idx) => (
            <View
              key={`${actor.type}:${actor.id}`}
              style={idx > 0 ? { marginLeft: -4 } : undefined}
            >
              <ActorAvatar
                type={actor.type as "member" | "agent" | "squad"}
                id={actor.id}
                size={16}
              />
            </View>
          ))}
        </View>
        <Text
          numberOfLines={1}
          className="flex-1 text-caption text-muted-foreground"
        >
          {headline}
        </Text>
        {timeSpan ? (
          <Text
            numberOfLines={1}
            className="text-micro text-muted-foreground shrink-0"
          >
            {timeSpan}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/** Top-level collapse bar shown above an expanded standalone handoff group. */
export const MobileTopLevelHandoffCollapseBar = memo(
  function MobileTopLevelHandoffCollapseBar(props: {
    summary: HandoffFoldSummary;
    onCollapse: () => void;
  }) {
    const shared = useTimelineShared();
    if (shared) {
      return (
        <MobileTopLevelHandoffCollapseBarInner
          {...props}
          palette={shared.palette}
          resolveActorName={shared.actorLookup.resolveActorName}
          timeAgo={shared.timeAgo}
        />
      );
    }
    return <MobileTopLevelHandoffCollapseBarStandalone {...props} />;
  },
);

function MobileTopLevelHandoffCollapseBarStandalone(props: {
  summary: HandoffFoldSummary;
  onCollapse: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const timeAgo = useTimeAgo();
  return (
    <MobileTopLevelHandoffCollapseBarInner
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      timeAgo={timeAgo}
    />
  );
}

function MobileTopLevelHandoffCollapseBarInner({
  summary,
  onCollapse,
  palette,
  resolveActorName,
  timeAgo,
}: {
  summary: HandoffFoldSummary;
  onCollapse: () => void;
} & HandoffBarDeps) {
  const { t } = useTranslation();
  const headline = formatHandoffSummaryText(summary, resolveActorName, t);
  const timeSpan = formatHandoffTimeSpan(summary, timeAgo);
  const collapseText = t("handoffFold.collapseBar", { summary: headline });

  return (
    <View className="px-4">
      <Pressable
        onPress={onCollapse}
        accessibilityRole="button"
        accessibilityLabel={collapseText}
        className="flex-row items-center gap-2 rounded-xl bg-surface-2/70 px-3 py-2 active:opacity-75"
      >
        <Ionicons
          name="chevron-collapse-outline"
          size={14}
          color={palette.mutedForeground}
        />
        <Text
          numberOfLines={1}
          className="flex-1 text-caption text-muted-foreground"
        >
          {collapseText}
        </Text>
        {timeSpan ? (
          <Text
            numberOfLines={1}
            className="text-micro text-muted-foreground shrink-0"
          >
            {timeSpan}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * Single virtualized slice of a comment thread (`single`, `top`, `middle`, or
 * `bottom`), allowing FlashList to mount and recycle ONE `CommentBody` per
 * cell even for 30+ reply threads while preserving one continuous rounded
 * thread bubble with hairline dividers between replies.
 */
export const VirtualizedCommentPart = memo(function VirtualizedCommentPart({
  entry,
  rootEntry,
  issueId,
  issueIdentifier,
  position,
  isRoot,
  rootResolved,
  threadResolved = false,
  rootFolded,
  isResolutionReply,
  visibleReplyCount,
  highlighted,
}: {
  entry: TimelineEntry;
  rootEntry: TimelineEntry;
  issueId: string;
  issueIdentifier: string | undefined;
  position: CommentBubblePosition;
  isRoot: boolean;
  rootResolved: boolean;
  threadResolved?: boolean;
  rootFolded: boolean;
  isResolutionReply: boolean;
  visibleReplyCount: number;
  highlighted: boolean;
}) {
  const shared = useTimelineShared();
  const foldWsId = shared?.wsId ?? null;
  const toggleFolded = useToggleCommentCollapsed();
  const setResolvedExpanded = useResolvedExpandStore((s) => s.setExpanded);

  const handleToggleFold = useCallback(() => {
    if (foldWsId) toggleFolded(foldWsId, issueId, entry.id);
  }, [foldWsId, toggleFolded, issueId, entry.id]);

  const collapseThread = useCallback(
    () => setResolvedExpanded(issueId, rootEntry.id, false),
    [setResolvedExpanded, issueId, rootEntry.id],
  );

  const [isPressed, setIsPressed] = useState(false);
  const handlePressChange = useCallback(
    (_entryId: string, pressed: boolean) => {
      setIsPressed(pressed);
    },
    [],
  );

  const isSelectingHere = useCommentSelectStore(
    (s) => s.selectingId === entry.id,
  );

  const shellClass =
    position === "single"
      ? "rounded-2xl py-3 border-2"
      : position === "top"
        ? "rounded-t-2xl pt-3 pb-2.5 border-t-2 border-l-2 border-r-2"
        : position === "bottom"
          ? "rounded-b-2xl border-b-2 border-l-2 border-r-2"
          : "border-l-2 border-r-2";

  const bodyNode = (
    <CommentBody
      entry={entry}
      issueId={issueId}
      issueIdentifier={issueIdentifier}
      onPressChange={handlePressChange}
      collapsed={isRoot ? rootFolded : false}
      replyCount={isRoot ? visibleReplyCount : 0}
      onToggleCollapse={isRoot ? handleToggleFold : undefined}
      threadResolved={threadResolved || rootResolved}
    />
  );

  return (
    <View className="px-4">
      <View
        className={cn(
          position === "single" && "rounded-2xl",
          position === "top" && "rounded-t-2xl",
          position === "bottom" && "rounded-b-2xl",
        )}
      >
        <View
          className={cn(
            "bg-surface-1 px-4 border-transparent",
            shellClass,
            isRoot && "gap-3",
            rootResolved && "opacity-70",
            isPressed && "border-primary/30",
            isSelectingHere && "bg-primary/5 border-primary/30",
          )}
        >
          {isRoot && rootResolved ? (
            <ResolvedIndicator entry={rootEntry} onCollapse={collapseThread} />
          ) : null}
          {isRoot ? (
            bodyNode
          ) : (
            <View
              className={cn(
                "border-t border-border/60 pt-3",
                position === "bottom" ? "pb-3" : "pb-2.5",
              )}
            >
              {isResolutionReply ? <ResolutionBadge /> : null}
              {bodyNode}
            </View>
          )}
        </View>
        {isRoot ? (
          <RootHighlightOverlay active={highlighted} />
        ) : (
          <ReplyHighlightOverlay active={highlighted} />
        )}
      </View>
    </View>
  );
});

/**
 * Compact "thread is resolved" bar — substitutes the full card when a
 * resolved root is collapsed (default state). Tap anywhere to expand.
 *
 * Mirrors web's `<ResolvedThreadBar>` (`packages/views/issues/components/
 * resolved-thread-bar.tsx`): checkmark + N participant authors + reply
 * count + chevron. On mobile we drop the dedicated <Card> chrome and use
 * the same `bg-surface-1` bubble so the resolved bar reads as the same
 * "row" rhythm as the full card it stands in for.
 */
const ResolvedThreadBar = memo(function ResolvedThreadBar({
  entry,
  replies,
  onExpand,
}: {
  entry: TimelineEntry;
  replies: TimelineEntry[];
  onExpand: () => void;
}) {
  const shared = useTimelineShared();
  if (shared) {
    return (
      <ResolvedThreadBarContent
        entry={entry}
        replies={replies}
        onExpand={onExpand}
        palette={shared.palette}
        resolveActorName={shared.actorLookup.resolveActorName}
      />
    );
  }
  return (
    <ResolvedThreadBarStandalone
      entry={entry}
      replies={replies}
      onExpand={onExpand}
    />
  );
});

function ResolvedThreadBarStandalone(props: {
  entry: TimelineEntry;
  replies: TimelineEntry[];
  onExpand: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  return (
    <ResolvedThreadBarContent
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
    />
  );
}

function ResolvedThreadBarContent({
  entry,
  replies,
  onExpand,
  palette,
  resolveActorName,
}: {
  entry: TimelineEntry;
  replies: TimelineEntry[];
  onExpand: () => void;
  palette: ReturnType<typeof useThemePalette>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
}) {
  const { t } = useTranslation();
  const mutedFg = palette.mutedForeground;

  // Unique participant set across root + replies, preserving chronological
  // order of first appearance. Up to two authors are named; the rest are
  // rolled into "+N more" so the bar stays a single line on a narrow phone.
  //
  // The join lives in `joinedActorNames` rather than here because of the two
  // ways the old inline version broke once names could be withheld: an
  // unsettled author produced "Ada, , Grace" (a separator with no word on
  // either side), and the `+N` tail counted authors it had not actually left
  // out. See that function for both.
  const authorsLabel = useMemo(() => {
    const authors: { type: string | null; id: string | null }[] = [];
    for (const e of [entry, ...replies]) {
      // A deleted comment names no author — the server clears it — so listing
      // its actor would credit someone with a message the reader cannot see.
      if (isDeletedComment(e)) continue;
      authors.push({ type: e.actor_type, id: e.actor_id });
    }
    return joinedActorNames(authors, resolveActorName, MAX_NAMED_AUTHORS);
  }, [entry, replies, resolveActorName]);

  // Deleted replies render nothing when the thread expands, so the folded
  // count must not promise them either.
  const visibleReplies = useMemo(
    () => replies.filter((reply) => !isDeletedComment(reply)),
    [replies],
  );
  const total = 1 + visibleReplies.length;
  const messageCount = t(total === 1 ? "comment.message" : "comment.messages");

  return (
    <View className="px-4">
      <Pressable
        onPress={onExpand}
        className="flex-row items-center gap-2.5 px-4 py-3 rounded-2xl bg-surface-1 active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t(
          authorsLabel
            ? "comment.resolvedBarLabel"
            : "comment.resolvedBarNoAuthorsLabel",
          { authors: authorsLabel, count: total, messageCount },
        )}
      >
        <Ionicons name="checkmark-circle" size={18} color={mutedFg} />
        <Text
          className="flex-1 text-body text-muted-foreground"
          numberOfLines={1}
        >
          {/* No name to give yet (every author's directory is still unread):
           *  the bar keeps its counts and drops the "by …" clause entirely.
           *  Withholding the whole clause — rather than leaving the template's
           *  "by" dangling in front of an empty string, or painting a skeleton
           *  into the middle of a sentence — is the choice this round makes for
           *  every name embedded mid-sentence. See `joinedActorNames`. */}
          {t(
            authorsLabel ? "comment.resolvedBar" : "comment.resolvedBarNoAuthors",
            { count: total, messageCount, authors: authorsLabel },
          )}
        </Text>
        <Ionicons name="chevron-down" size={14} color={mutedFg} />
      </Pressable>
    </View>
  );
}

/**
 * Middle fold — the thread's resolution is a REPLY, so the other replies
 * collapse behind this bar while the root and the resolution stay visible.
 * Mobile port of web's `<CommentsFoldBar>`
 * (`packages/views/issues/components/resolved-thread-bar.tsx`), at the same
 * single-line section-row scale as `<ResolvedThreadBar>` above.
 */
const CommentsFoldBar = memo(function CommentsFoldBar({
  replies,
  onExpand,
}: {
  replies: TimelineEntry[];
  onExpand: () => void;
}) {
  const shared = useTimelineShared();
  if (shared) {
    return (
      <CommentsFoldBarContent
        replies={replies}
        onExpand={onExpand}
        palette={shared.palette}
        resolveActorName={shared.actorLookup.resolveActorName}
      />
    );
  }
  return <CommentsFoldBarStandalone replies={replies} onExpand={onExpand} />;
});

function CommentsFoldBarStandalone(props: {
  replies: TimelineEntry[];
  onExpand: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  return (
    <CommentsFoldBarContent
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
    />
  );
}

function CommentsFoldBarContent({
  replies,
  onExpand,
  palette,
  resolveActorName,
}: {
  replies: TimelineEntry[];
  onExpand: () => void;
  palette: ReturnType<typeof useThemePalette>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
}) {
  const { t } = useTranslation();
  const mutedFg = palette.mutedForeground;

  const authorsLabel = useMemo(() => {
    const authors: { type: string | null; id: string | null }[] = [];
    for (const e of replies) {
      // Same rule as the resolved bar: a tombstone names no author, and the
      // bar must not list someone whose message renders no row.
      if (isDeletedComment(e)) continue;
      authors.push({ type: e.actor_type, id: e.actor_id });
    }
    return joinedActorNames(authors, resolveActorName, MAX_NAMED_AUTHORS);
  }, [replies, resolveActorName]);

  // A deleted reply renders no row when the bar is expanded, so counting it
  // here would promise a message the reader can never see.
  const total = replies.filter((reply) => !isDeletedComment(reply)).length;
  const messageCount = t(total === 1 ? "comment.message" : "comment.messages");

  return (
    <Pressable
      onPress={onExpand}
      className="flex-row items-center gap-2.5 px-3 py-2.5 rounded-xl bg-secondary/60 active:opacity-70"
      accessibilityRole="button"
      accessibilityLabel={t(
        authorsLabel ? "comment.foldBarLabel" : "comment.foldBarNoAuthorsLabel",
        { authors: authorsLabel, count: total, messageCount },
      )}
    >
      <Ionicons name="chevron-forward" size={13} color={mutedFg} />
      <Text className="flex-1 text-body text-muted-foreground" numberOfLines={1}>
        {/* Same clause-withholding rule as `<ResolvedThreadBar>` above: with no
         *  author readable, the bar says how many messages it folds and stops,
         *  rather than trailing a "by" with nothing after it. */}
        {t(authorsLabel ? "comment.foldBar" : "comment.foldBarNoAuthors", {
          count: total,
          messageCount,
          authors: authorsLabel,
        })}
      </Text>
    </Pressable>
  );
}

/**
 * "Resolution" chip pinned above the reply that settled the thread
 * ("Resolve thread with comment"). Web's `resolution_badge`; it only ever
 * renders on the single derived resolution, never on the root (that case is
 * carried by `<ResolvedIndicator>` / `<ResolvedThreadBar>`).
 */
function ResolutionBadge() {
  const { t } = useTranslation();
  return (
    <View className="flex-row items-center gap-1 pb-1.5">
      <Ionicons name="checkmark-circle" size={13} color="#22c55e" />
      <Text className="text-caption font-medium text-emerald-500">
        {t("comment.resolutionBadge")}
      </Text>
    </View>
  );
}

/**
 * Resolved indicator row that sits at the top of an expanded resolved
 * thread. Carries the "who resolved + when" attribution and a collapse
 * affordance — equivalent to web's "Mark as resolved" header bar
 * (`packages/views/issues/components/comment-card.tsx:519-532`).
 *
 * Tap collapses the thread back to the bar without firing the
 * <CommentBody> long-press action sheet (the row is a self-contained
 * Pressable, sits above CommentBody in the bubble's gap-3 layout).
 */
const ResolvedIndicator = memo(function ResolvedIndicator({
  entry,
  onCollapse,
}: {
  entry: TimelineEntry;
  onCollapse: () => void;
}) {
  const shared = useTimelineShared();
  if (shared) {
    return (
      <ResolvedIndicatorContent
        entry={entry}
        onCollapse={onCollapse}
        palette={shared.palette}
        resolveActorName={shared.actorLookup.resolveActorName}
        timeAgo={shared.timeAgo}
      />
    );
  }
  return <ResolvedIndicatorStandalone entry={entry} onCollapse={onCollapse} />;
});

function ResolvedIndicatorStandalone(props: {
  entry: TimelineEntry;
  onCollapse: () => void;
}) {
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const timeAgo = useTimeAgo();
  return (
    <ResolvedIndicatorContent
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      timeAgo={timeAgo}
    />
  );
}

function ResolvedIndicatorContent({
  entry,
  onCollapse,
  palette,
  resolveActorName,
  timeAgo,
}: {
  entry: TimelineEntry;
  onCollapse: () => void;
  palette: ReturnType<typeof useThemePalette>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
  timeAgo: ReturnType<typeof useTimeAgo>;
}) {
  const { t } = useTranslation();
  const mutedFg = palette.mutedForeground;
  // `resolved_by` is a workspace actor like any other, so the sentence naming
  // it is subject to the same rule as the two bars above: no directory answer
  // yet → say nothing about WHO, keep saying WHEN. `actorNameText` is empty for
  // `unsettled`, which selects the author-less sentence below.
  const resolverName = actorNameText(
    resolveActorName(
      entry.resolved_by_type as "member" | "agent" | null | undefined,
      entry.resolved_by_id,
    ),
  );
  const resolvedAt = entry.resolved_at ? ` · ${timeAgo(entry.resolved_at)}` : "";

  return (
    <Pressable
      onPress={onCollapse}
      className="flex-row items-center gap-2 active:opacity-60"
      accessibilityRole="button"
      accessibilityLabel={t("comment.collapseResolvedLabel")}
    >
      <Ionicons name="checkmark-circle" size={14} color={mutedFg} />
      <Text className="text-caption text-muted-foreground flex-1" numberOfLines={1}>
        {resolverName
          ? t("comment.resolvedBy", { name: resolverName })
          : t("comment.resolvedNoName")}
        {resolvedAt}
      </Text>
      <Text className="text-caption text-muted-foreground">{t("common.collapse")}</Text>
    </Pressable>
  );
}

/**
 * The root bubble's flash. Border + wash — web's `ring-2 ring-brand/50
 * bg-brand/5`. The animation itself lives in `HighlightOverlay`; this is only
 * the root's chrome.
 */
function RootHighlightOverlay({ active }: { active: boolean }) {
  return (
    <HighlightOverlay
      active={active}
      className="absolute inset-0 rounded-2xl border-2 border-brand/50 bg-brand/5"
    />
  );
}

/**
 * A reply row's flash. Same timing as the root, no border — mirrors web's reply
 * branch, which applies only `bg-brand/5`
 * (packages/views/issues/components/comment-card.tsx:682).
 */
function ReplyHighlightOverlay({ active }: { active: boolean }) {
  return (
    <HighlightOverlay active={active} className="absolute inset-0 bg-brand/5" />
  );
}

interface CommentBodyProps {
  entry: TimelineEntry;
  issueId: string;
  issueIdentifier: string | undefined;
  onPressChange?: (entryId: string, pressed: boolean) => void;
  /**
   * This row's body is folded. The fold STATE lives one level up (in
   * `CommentCard`), because folding a root has to hide its replies too and
   * those are rendered by the card, not by this row.
   */
  collapsed?: boolean;
  /** Reply count shown beside a folded root's preview (web parity). */
  replyCount?: number;
  /** Supplied only for the thread root — replies have no fold toggle, same
   *  as web, where the chevron lives on the root header and `CommentRow`
   *  never renders one (`comment-card.tsx:849`). */
  onToggleCollapse?: () => void;
  /** True when the owning thread is already resolved (root or resolution reply). */
  threadResolved?: boolean;
}

const CommentBody = memo(function CommentBody(props: CommentBodyProps) {
  const shared = useTimelineShared();
  if (shared) {
    return <CommentBodyShared {...props} shared={shared} />;
  }
  return <CommentBodyStandalone {...props} />;
});

function CommentBodyShared(
  props: CommentBodyProps & { shared: TimelineSharedValue },
) {
  const { entry, issueId, issueIdentifier, shared } = props;
  const [editing, setEditing] = useState(false);
  const [editBase, setEditBase] = useState<EditGate>({
    content: "",
    revision: undefined,
  });
  const [draft, setDraft] = useState("");

  const canOfferEdit =
    entry.actor_type === "member" &&
    !entry.question &&
    !entry.question_answer &&
    (entry.actor_id === shared.userId || canManageRole(shared.role));

  const openEditor = useCallback(() => {
    const content = entry.content ?? "";
    setEditBase({ content, revision: revisionForEdit(entry.revision) });
    setDraft(content);
    setEditing(true);
  }, [entry.content, entry.revision]);

  const longPress = useSharedCommentLongPress(
    entry,
    issueId,
    issueIdentifier,
    shared,
    canOfferEdit && entry.content ? openEditor : undefined,
  );

  return (
    <CommentBodyView
      {...props}
      palette={shared.palette}
      resolveActorName={shared.actorLookup.resolveActorName}
      userId={shared.userId}
      openProfile={shared.openProfile}
      wsSlug={shared.wsSlug}
      wsId={shared.wsId}
      timeAgo={shared.timeAgo}
      toggle={shared.toggleReaction}
      attachments={shared.issueAttachments}
      downloadSource={shared.downloadSource}
      longPress={longPress}
      editing={editing}
      setEditing={setEditing}
      editBase={editBase}
      setEditBase={setEditBase}
      draft={draft}
      setDraft={setDraft}
    />
  );
}

function CommentBodyStandalone(props: CommentBodyProps) {
  const { entry, issueId, issueIdentifier } = props;
  const palette = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const userId = useAuthStore((s) => s.user?.id);
  const { role } = useCurrentMemberRole();
  const openProfile = useActorProfileStore((s) => s.open);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const timeAgo = useTimeAgo();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const toggle = useToggleCommentReaction(issueId);
  const { data: attachments } = useQuery(
    issueAttachmentsOptions(wsId, issueId),
  );
  const downloadSource = useMemo(
    () => ({ kind: "issue" as const, name: issueIdentifier }),
    [issueIdentifier],
  );
  const [editing, setEditing] = useState(false);
  const [editBase, setEditBase] = useState<EditGate>({
    content: "",
    revision: undefined,
  });
  const [draft, setDraft] = useState("");
  const canOfferEdit =
    entry.actor_type === "member" &&
    !entry.question &&
    !entry.question_answer &&
    (entry.actor_id === userId || canManageRole(role));
  const openEditorStandalone = useCallback(() => {
    const content = entry.content ?? "";
    setEditBase({ content, revision: revisionForEdit(entry.revision) });
    setDraft(content);
    setEditing(true);
  }, [entry.content, entry.revision]);
  const longPress = useCommentLongPress(
    entry,
    issueId,
    issueIdentifier,
    canOfferEdit && entry.content ? openEditorStandalone : undefined,
  );

  return (
    <CommentBodyView
      {...props}
      palette={palette}
      resolveActorName={resolveActorName}
      userId={userId}
      openProfile={openProfile}
      wsSlug={wsSlug}
      wsId={wsId}
      timeAgo={timeAgo}
      toggle={toggle}
      attachments={attachments}
      downloadSource={downloadSource}
      longPress={longPress}
      editing={editing}
      setEditing={setEditing}
      editBase={editBase}
      setEditBase={setEditBase}
      draft={draft}
      setDraft={setDraft}
    />
  );
}

function CommentBodyView({
  entry,
  issueId,
  onPressChange,
  collapsed = false,
  replyCount = 0,
  onToggleCollapse,
  threadResolved = false,
  palette,
  resolveActorName,
  userId,
  openProfile,
  wsSlug,
  wsId,
  timeAgo,
  toggle,
  attachments,
  downloadSource,
  longPress,
  editing,
  setEditing,
  editBase,
  setEditBase,
  draft,
  setDraft,
}: CommentBodyProps & {
  palette: ReturnType<typeof useThemePalette>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
  userId: string | undefined;
  openProfile: (type: "member" | "agent", id: string) => void;
  wsSlug: string | null;
  wsId: string | null;
  timeAgo: ReturnType<typeof useTimeAgo>;
  toggle: ReturnType<typeof useToggleCommentReaction>;
  attachments: TimelineSharedValue["issueAttachments"];
  downloadSource: TimelineSharedValue["downloadSource"];
  longPress: { onLongPress: () => void; isPressed: boolean };
  editing: boolean;
  setEditing: (next: boolean) => void;
  editBase: EditGate;
  setEditBase: (next: EditGate) => void;
  draft: string;
  setDraft: (next: string) => void;
}) {
  const isSelecting = useCommentSelectStore(
    (s) => s.selectingId === entry.id,
  );
  const { t } = useTranslation();
  const isFolded = collapsed;
  const failed = useFailedCommentsStore((s) => s.failed[entry.id]);

  // The author's name as a decided fact, not a lookup string: an unread
  // directory must not put 「Unknown」 where a person's name goes, because this
  // header shows nothing else — the reader would take it as the author's name
  // (MYS-2219). `name` is therefore empty exactly when the avatar beside it is
  // also withholding its initials, and the header draws a load mark instead.
  const name = actorNameText(
    resolveActorName(
      entry.actor_type as "member" | "agent" | null | undefined,
      entry.actor_id,
    ),
  );
  const edited =
    entry.updated_at &&
    entry.created_at &&
    entry.updated_at !== entry.created_at;

  // Reactions live on TimelineEntry.reactions (mirrored from Comment).
  // Pass through to the bar; toggle finds existing match by emoji + actor.
  const reactions = useMemo<Reaction[]>(
    () => (entry.reactions ?? []) as Reaction[],
    [entry.reactions],
  );

  // A failed agent run posts a system comment naming the run that died. The
  // predicate is web's, clause for clause — see `lib/run-retry.ts`. The task id
  // is narrowed to a string so the button never renders without a target.
  const retryTaskId = retryableAgentFailureComment(entry)
    ? entry.source_task_id
    : null;

  const onToggleReaction = useCallback(
    (emoji: string) => {
      const existing = reactions.find(
        (r) =>
          r.emoji === emoji &&
          r.actor_type === "member" &&
          r.actor_id === userId,
      );
      toggle.mutate({ commentId: entry.id, emoji, existing });
    },
    [reactions, userId, toggle, entry.id],
  );

  const onOpenProfile = useMemo(
    () =>
      entry.actor_id &&
      (entry.actor_type === "member" || entry.actor_type === "agent")
        ? () =>
            openProfile(
              entry.actor_type as "member" | "agent",
              entry.actor_id,
            )
        : undefined,
    [entry.actor_id, entry.actor_type, openProfile],
  );

  const onOpenFullPicker = useMemo(
    () =>
      wsSlug
        ? () =>
            router.push({
              pathname:
                "/[workspace]/issue/[id]/comment/[commentId]/emoji-picker",
              params: {
                workspace: wsSlug,
                id: issueId,
                commentId: entry.id,
              },
            })
        : undefined,
    [wsSlug, issueId, entry.id],
  );

  const onCancelEdit = useCallback(() => setEditing(false), [setEditing]);

  const wasPressedRef = useRef(false);
  useEffect(() => {
    if (isSelecting) return;
    if (longPress.isPressed === wasPressedRef.current) return;
    wasPressedRef.current = longPress.isPressed;
    onPressChange?.(entry.id, longPress.isPressed);
  }, [longPress.isPressed, entry.id, isSelecting, onPressChange]);

  // A tombstone — a comment deleted while it still had replies (#8296). Only a
  // thread ROOT reaches here (`CommentCard` filters deleted replies out), and
  // it keeps a placeholder because its replies hang off it and the thread
  // would otherwise have no head. Mirrors web's root placeholder in
  // `packages/views/issues/components/comment-card.tsx`. Rendering the empty
  // `content` instead would leave a blank bubble with an author, timestamp and
  // reaction bar for a comment that no longer exists.
  if (isDeletedComment(entry)) {
    return (
      <Text className="text-body italic text-muted-foreground">
        {t("comment.deletedPlaceholder")}
      </Text>
    );
  }

  const question = commentQuestion(entry);
  const showQuestionAnswer = !question && hasQuestionAnswer(entry);
  const visibleText = commentVisibleText(entry);
  const hasSteerReceipts = hasCommentSupplementReceipts(entry);
  const isPinned = Boolean(entry.pinned_at);
  const foldedPreviewSource = question
    ? question.text || question.questions[0]?.title || visibleText
    : visibleText;

  const body = (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        {/* Fold toggle — root only. Web puts the same chevron in its comment
            header (`comment-card.tsx:849`) and hides only the root body;
            mobile folds the whole bubble (replies included), which is why the
            state lives in `CommentCard` and not here. See
            `lib/comment-collapse.ts` for the granularity note. */}
        {onToggleCollapse ? (
          <Pressable
            onPress={onToggleCollapse}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={
              // "Collapse Ada's comment" needs the name. Without it the label
              // would read "Collapse 's comment", so the anonymous phrasing is
              // used instead of a template with a hole in it — the same call
              // the resolved-by row makes.
              name
                ? t(isFolded ? "comment.expandAria" : "comment.collapseAria", {
                    name,
                  })
                : t(
                    isFolded
                      ? "comment.expandAriaNoName"
                      : "comment.collapseAriaNoName",
                  )
            }
            className="active:opacity-60"
          >
            <Ionicons
              name={isFolded ? "chevron-forward" : "chevron-down"}
              size={13}
              color={palette.mutedForeground}
            />
          </Pressable>
        ) : null}
        <ActorAvatar
          type={entry.actor_type as "member" | "agent"}
          id={entry.actor_id}
          size={24}
          showPresence
          onPressProfile={onOpenProfile}
        />
        {/* The author's name — or, while the directory has not answered, a
         *  load mark in the same slot. The timestamp to its right is derived
         *  from the comment itself (a measured fact), so it keeps rendering:
         *  the row still says when this was written, it just does not claim
         *  who wrote it. */}
        {name ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            className="shrink text-body font-medium text-foreground"
          >
            {name}
          </Text>
        ) : (
          <Skeleton
            className="h-3.5 w-16"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        )}
        <Text
          numberOfLines={1}
          className="shrink-0 text-caption text-muted-foreground"
        >
          · {timeAgo(entry.created_at)}
          {edited ? ` · ${t("comment.edited")}` : ""}
        </Text>
        {isPinned ? (
          <View className="shrink-0 flex-row items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5">
            <Ionicons name="pin" size={10} color={palette.mutedForeground} />
            <Text className="text-micro text-muted-foreground">
              {t("comment.pin.pinnedMarker")}
            </Text>
          </View>
        ) : null}
        {entry.actor_source === "mcp" ? (
          <CommentMcpBadge entry={entry} />
        ) : null}
        {/* Folded row keeps the summary the hidden body would have given:
            an 80-char preview and the reply count, same as web's collapsed
            header (`comment-card.tsx:873-882`). */}
        {isFolded ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            className="min-w-0 flex-1 text-caption text-muted-foreground"
          >
            {commentPreview(foldedPreviewSource)}
          </Text>
        ) : null}
        {isFolded && replyCount > 0 ? (
          <Text className="shrink-0 text-caption text-muted-foreground">
            {t(
              replyCount === 1
                ? "comment.replyCount_one"
                : "comment.replyCount_other",
              { count: replyCount },
            )}
          </Text>
        ) : null}
      </View>
      {isFolded ? null : (
        <>
          {hasSteerReceipts ? (
            <SteerBadge issueId={issueId} entry={entry} />
          ) : null}
          {editing ? (
            <CommentEditBox
              issueId={issueId}
              commentId={entry.id}
              draft={draft}
              onChangeText={setDraft}
              editBase={editBase}
              setEditBase={setEditBase}
              onClose={onCancelEdit}
            />
          ) : question ? (
            <AgentQuestionBody
              issueId={issueId}
              entry={entry}
              question={question}
              attachments={attachments}
              downloadSource={downloadSource}
              selectable={isSelecting}
            />
          ) : showQuestionAnswer ? (
            <AgentQuestionAnswerBody
              issueId={issueId}
              entry={entry}
              attachments={attachments}
              downloadSource={downloadSource}
              selectable={isSelecting}
            />
          ) : visibleText ? (
            <Markdown
              content={visibleText}
              attachments={attachments}
              selectable={isSelecting}
              downloadSource={downloadSource}
            />
          ) : null}
          <CommentAttachmentList
            attachments={entry.attachments}
            content={entry.content}
            source={downloadSource}
          />
          {entry.actor_type === "agent" && entry.source_task_id ? (
            <AppCallChips issueId={issueId} taskId={entry.source_task_id} />
          ) : null}
          {hasSteerReceipts ? (
            <SteerReceipts issueId={issueId} entry={entry} />
          ) : null}
          {failed ? (
            <FailedActions
              issueId={issueId}
              wsId={wsId}
              commentId={entry.id}
              failed={failed}
            />
          ) : (
            <>
              <CommentReplyActions
                issueId={issueId}
                entry={entry}
                threadResolved={threadResolved}
              />
              {/* G22 — the failure notice an agent run leaves behind carries the
                  id of the run that died, so the timeline can offer the same
                  retry the runs panel has (`run-row.tsx`). Web renders it here,
                  between the body and the reaction bar
                  (comment-card.tsx:716-722). */}
              {retryTaskId ? (
                <View className="pt-1">
                  <RerunButton
                    issueId={issueId}
                    taskId={retryTaskId}
                    variant="default"
                  />
                </View>
              ) : null}
              <ReactionBar
                reactions={reactions}
                currentUserId={userId}
                onToggle={onToggleReaction}
                onOpenFullPicker={onOpenFullPicker}
              />
            </>
          )}
        </>
      )}
    </View>
  );

  if (isSelecting) return body;
  // The editor owns the gesture surface while it is open — wrapping it in
  // the long-press view would keep re-opening the action sheet over the
  // keyboard and swallow taps meant for Save / Cancel.
  if (editing) return body;

  return (
    <LongPressView onLongPress={longPress.onLongPress} delayLongPress={500}>
      {body}
    </LongPressView>
  );
}

/**
 * Inline comment editor — replaces the rendered markdown in place while
 * editing, so the user keeps the thread's position and context (web swaps
 * the card body for its editor the same way). Save is disabled when the
 * trimmed draft is unchanged, mirroring web's "nothing changed — close
 * without a write" shortcut (comment-card.tsx:430-435).
 *
 * The draft is lifted into the parent (`value` / `onChangeText`) rather than
 * held here. A refused edit has to be re-savable against a NEW baseline while
 * keeping the member's text — and the text is the one thing that must not be
 * reconstructed from anywhere else. Web's editor keeps the draft in a store for
 * the same reason (`useCommentDraftStore`); this is the same idea with the card
 * itself as the owner, since mobile has exactly one editor per comment.
 */
function CommentEditBox({
  issueId,
  commentId,
  draft,
  onChangeText,
  editBase,
  setEditBase,
  onClose,
}: {
  issueId: string;
  commentId: string;
  draft: string;
  onChangeText: (next: string) => void;
  editBase: EditGate;
  setEditBase: (next: EditGate) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Mounted ONLY while editing — keeps `useEditComment` mutation observer off
  // every non-editing comment row during scrolling.
  const editComment = useEditComment(issueId);
  const saving = editComment.isPending;
  const baseline = editBase.content ?? "";
  const trimmed = draft.trim();
  const unchanged = trimmed === baseline.trim();

  const saveEdit = useCallback(
    async (next: string, gate: EditGate = editBase) => {
      try {
        await editComment.mutateAsync({
          commentId,
          content: next,
          contentBase: gate.content,
          expectedRevision: gate.revision,
        });
        onClose();
      } catch (err) {
        if (!isRevisionConflictError(err)) return;
        const conflict = parseRevisionConflict(err);
        const retryGate: EditGate =
          conflict?.actualRevision !== undefined
            ? { revision: conflict.actualRevision }
            : {};
        Alert.alert(t("comment.updateFailed"), t(REVISION_CONFLICT_KEY), [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("revision.useServer"),
            onPress: () => {
              onClose();
            },
          },
          {
            text: t("revision.keepLocal"),
            style: "destructive",
            onPress: () => {
              setEditBase(retryGate);
              void saveEdit(draft, retryGate);
            },
          },
        ]);
      }
    },
    [editComment, commentId, draft, editBase, setEditBase, onClose, t],
  );

  return (
    <View className="gap-2">
      <AutosizeTextArea
        value={draft}
        onChangeText={onChangeText}
        autoFocus
        editable={!saving}
        maxHeight={240}
        placeholder={t("comment.placeholder")}
        className="rounded-md border border-border bg-background px-3 py-2 text-body text-foreground"
        accessibilityLabel={t("comment.editComment")}
      />
      <View className="flex-row justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={saving} onPress={onClose}>
          <Text>{t("common.cancel")}</Text>
        </Button>
        <Button
          size="sm"
          disabled={saving || unchanged || trimmed.length === 0}
          onPress={() => void saveEdit(trimmed)}
        >
          <Text>{saving ? t("comment.saving") : t("common.save")}</Text>
        </Button>
      </View>
    </View>
  );
}

/**
 * Inline retry strip shown beneath a failed optimistic comment body. Sits
 * where ReactionBar normally lives — same vertical rhythm, but the slot
 * carries the error message + Retry/Discard buttons. Single source of the
 * error surface (no parallel toast), so the user always lands on the row
 * they typed if they come back later.
 */
function FailedActions({
  issueId,
  wsId,
  commentId,
  failed,
}: {
  issueId: string;
  wsId: string | null;
  commentId: string;
  failed: NonNullable<ReturnType<typeof useFailedCommentsStore.getState>["failed"][string]>;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  // Mounted ONLY for failed optimistic comments — keeps `useCreateComment`
  // mutation observer off every normal comment row during scrolling.
  const qc = useQueryClient();
  const createComment = useCreateComment(issueId);
  const destructive = palette.destructive;

  const onRetry = useCallback(() => {
    if (!wsId) return;
    discardFailedComment(qc, wsId, issueId, commentId);
    createComment.mutate({
      content: failed.content,
      parentId: failed.parentId,
      attachmentIds: failed.attachmentIds,
      suppressAgentIds: failed.suppressAgentIds,
    });
  }, [failed, qc, wsId, issueId, commentId, createComment]);

  const onDiscard = useCallback(() => {
    if (!wsId) return;
    discardFailedComment(qc, wsId, issueId, commentId);
  }, [qc, wsId, issueId, commentId]);

  return (
    <View className="flex-row items-center gap-2 mt-0.5">
      <Ionicons name="alert-circle" size={14} color={destructive} />
      <Text
        className="flex-1 text-caption text-destructive"
        numberOfLines={1}
      >
        {failed.error || t("comment.couldntSend")}
      </Text>
      <Pressable
        onPress={onRetry}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={t("comment.retryLabel")}
      >
        <Text className="text-caption text-primary font-medium">{t("common.retry")}</Text>
      </Pressable>
      <Pressable
        onPress={onDiscard}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={t("comment.discardFailedLabel")}
      >
        <Text className="text-caption text-muted-foreground font-medium">
          {t("comment.discard")}
        </Text>
      </Pressable>
    </View>
  );
}
