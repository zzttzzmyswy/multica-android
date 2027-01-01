/**
 * The scrolling timeline. ASC chronological — oldest at top, newest near the
 * bottom (above the composer). Pull-to-refresh refetches issue + timeline.
 *
 * Backend returns the full timeline in one shot (server-side pagination
 * was dropped in #2322 — p99 ~30 entries per issue, cursor walking only
 * created bugs at reply-thread boundaries). The previous "Pull to load
 * older" UX and top-edge `fetchOlder` trigger are gone.
 *
 * Inbox deep-link — FlashList v2 `startRenderingFromBottom` (mirrors
 * chat-message-list.tsx):
 *   When `highlightCommentId` is set, we pass
 *   `maintainVisibleContentPosition.startRenderingFromBottom: true` to
 *   FlashList and remount the list via `key={`hl-${highlightNonce}`}` once
 *   timeline data has arrived. FlashList's `getInitialScrollIndex()` then
 *   lands on the last data item; after the initial paint MVCP keeps the
 *   visible content stable across async resizes (Shiki highlight, image
 *   natural-size, WS `comment:updated`). No JS-side scroll dance.
 *
 *   The previous implementation hand-rolled a `landed` state gate that
 *   re-fired `scrollToEnd` on every `onContentSizeChange`. That deadlocked
 *   the user at the bottom: `onScrollBeginDrag` queued `setLanded(true)`
 *   but a concurrent `onContentSizeChange` (from MVCP's own ScrollAnchor
 *   reposition, or from a markdown pass finishing) read the stale React
 *   closure, saw `landed === false`, and slammed the user back to bottom
 *   before the commit landed. State-vs-event races don't survive iOS
 *   markdown rendering hogging the JS thread.
 *
 *   The matching <CommentCard>'s `RootHighlightOverlay` fires when the
 *   target row enters the render window — so for a deep-link pointing
 *   at an old comment, the user scrolls up and the flash plays as the
 *   row mounts. `HIGHLIGHT_HOLD_MS` (5s) is the window for that.
 *
 *   Why not `scrollToIndex`: it requires accurate height estimates that
 *   variable-height markdown bubbles can't provide, even with
 *   `onScrollToIndexFailed` retry. Same lesson web learned (see
 *   `packages/views/issues/components/issue-detail.tsx:1822-1850` — they
 *   split the path into virtualized-for-browse / flat-for-deep-link
 *   precisely because "virtualization and 'land precisely on a target'
 *   have fundamentally opposed contracts"). Mobile sidesteps the split
 *   by not pretending to land precisely.
 *
 * `maintainVisibleContentPosition` is enabled by default on FlashList v2
 * and is implemented inside the C++ shadow tree — it compensates the
 * scroll offset both when a row is INSERTED above the viewport AND when
 * an upper row RESIZES (a WS `comment:updated` / `reaction:added` /
 * `resolved` event on an older comment used to push the user's read
 * position down by the delta). On FlatList the same prop was iOS-only
 * + JS-side; the FlashList path is steadier and animates the offset
 * compensation rather than snapping it.
 *
 * List engine: FlashList v2 (Shopify). Migrated from FlatList because:
 *   1. Cell recycling — markdown bubbles (Shiki highlight, image natural-
 *      size, lightbox provider injection) are expensive to mount; FlashList
 *      keeps them in recycled cells when scrolling through history rather
 *      than re-running the multi-pass render each time a row re-enters the
 *      window.
 *   2. Native MVCP — see paragraph above. Smoother behavior than FlatList's
 *      JS-side implementation when WS events resize an upper row.
 *   3. Async-render stability — async markdown size changes inside the
 *      viewport no longer cause the visual "twitch" we saw with FlatList,
 *      because FlashList re-layouts inside the shadow tree without
 *      surfacing a JS-side onContentSizeChange storm.
 *
 * What FlashList v2 does NOT change about this file:
 *   - The deep-link "land at bottom + flash on row mount" pattern (Linear
 *     iOS). FlashList's `scrollToIndex` is still estimate-based, so we
 *     intentionally don't try to land precisely on a specific comment —
 *     we land at the bottom and let `RootHighlightOverlay` claim the
 *     target when the user scrolls past it. `startRenderingFromBottom`
 *     is NOT enabled: a normal issue-open should show the header (title,
 *     description, status) first, not jump straight to the latest reply.
 *   - Spacing between rows. FlashList ignores `gap-*` on
 *     `contentContainer` the same way it does in chat-message-list.tsx —
 *     we use `ItemSeparatorComponent` for the 12 px breathing room and
 *     `ListHeaderComponentStyle` to add the same gap below the header.
 */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewToken,
} from "react-native";
import { router } from "expo-router";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Issue, TimelineEntry } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { IssueHeaderCard } from "./issue-header-card";
import { IssueDescription } from "./issue-description";
import { IssueReactionRow } from "./issue-reaction-row";
import { IssueParentSection } from "./issue-parent-section";
import { IssueChildrenHeader } from "./issue-children-section";
import { IssueRow } from "./issue-row";
import {
  IssueDuplicateBanner,
  IssueDuplicatesSection,
} from "./issue-duplicates";
import { IssueRelationsSection } from "./issue-relations";
import { IssueSourceContextBanner } from "./issue-source-context";
import { PullRequestList } from "./pull-request-list";
import { IssueEnvironmentsSection } from "./issue-environments-section";
import { IssueAppsSection } from "./issue-apps-section";
import { DeliverablesSection } from "./deliverables-section";
import { QuickActionsSection } from "@/components/quick-action/quick-actions-section";
import { WakeupsSection } from "./wakeups-section";
import { isClosedIssue } from "@/lib/wakeup-presentation";
import { IssueDetailsSection } from "./issue-details-section";
import { IssueMetadataSection } from "./issue-metadata-section";
import { SubscriptionControl } from "./subscription-control";
import { PinnedCommentsBar } from "./pinned-comments-bar";
import { selectPinnedComments } from "@/lib/pinned-comments";
import { ActivityRow } from "./activity-row";
import {
  VirtualizedCommentPart,
  VirtualizedCommentsFoldBar,
  VirtualizedHandoffCollapseBar,
  VirtualizedHandoffFoldBar,
  VirtualizedResolvedThreadBar,
  MobileTopLevelHandoffCollapseBar,
  MobileTopLevelHandoffFoldBar,
} from "./comment-card";
import {
  indexSquadHandoffs,
  isProtectedRunStatus,
  partitionThreadHandoffRows,
  partitionTopLevelHandoffs,
  resolveHandoffDisplayUnits,
  type HandoffFoldSummary,
  type HandoffTaskRef,
} from "@multica/core/issues/agent-handoff-fold";
import {
  selectMobileExpandedHandoffs,
  useMobileHandoffExpandStore,
} from "@/data/stores/handoff-expand-store";
import { TimelineSharedProvider } from "./timeline-shared-context";
import { useLastViewedStore } from "@/data/stores/last-viewed-store";
import { useIssueBatchSelectionStore } from "@/data/stores/issue-batch-selection-store";
import { useCommentCollapseStore } from "@/data/stores/comment-collapse-store";
import {
  selectExpandedResolved,
  useResolvedExpandStore,
} from "@/data/stores/resolved-expand-store";
import type { TimelineRow } from "@/lib/timeline-thread";
import {
  getCachedDeliverableFiles,
  getDerivedTimelineRows,
} from "@/lib/timeline-derived-cache";
import {
  flattenCommentThread,
  type VirtualCommentItem,
} from "@/lib/timeline-virtual-items";
import {
  createHeadTimelineWindow,
  createInitialTimelineWindow,
  createTailTimelineWindow,
  expandWindowNewer,
  expandWindowOlder,
  focusRowInWindow,
  reconcileTimelineWindow,
  type TimelineWindow,
} from "@/lib/timeline-window";
import { groupSubIssuesByStage } from "@/lib/sub-issue-grouping";
import { openIssuePicker } from "@/lib/issue-picker-route";
import { ImageSequenceProvider } from "@/lib/markdown/image-sequence";
import {
  issueAttachmentsOptions,
  issueChildProgressOptions,
  issueTasksOptions,
  type ChildProgress,
} from "@/data/queries/issues";
import { useWorkspaceStore } from "@/data/workspace-store";
import type { ImageSequenceBlock } from "@multica/core/attachments/image-sequence";
import { collectDeliverableFiles } from "@multica/core/attachments/deliverables";
import type { DownloadSource } from "@/lib/download-store";
import { useCommentSelectStore } from "@/data/comment-select-store";
import { useTranslation } from "@/lib/i18n/react";
import {
  descriptionFindOffset,
  descriptionTargetIndex,
  FIND_TARGET_TITLE,
  isDescriptionFindTarget,
} from "@/lib/issue-find";
import { HighlightOverlay } from "./highlight-overlay";
import {
  isNearBottom,
  AT_BOTTOM_SLACK_PX,
  nextFabVisibility,
  nextJumpTopFabVisibility,
} from "@/lib/scroll-bottom";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { ScrollJumpControl } from "@/components/ui/scroll-jump-control";
import type { ActionToastState } from "@/components/ui/action-toast";
import type { MarkdownSegmentLayout } from "@/lib/markdown";
import {
  collectOpenQuestions,
  computeOffscreenOpenQuestionState,
  HIDDEN_OFFSCREEN_QUESTION,
  type OffscreenOpenQuestionState,
} from "@/lib/offscreen-open-question";

interface Props {
  issue: Issue;
  entries: TimelineEntry[] | undefined;
  timelineLoading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Direct sub-issues of the parent, for the sub-task section in the
   *  header. `undefined` covers loading/error; an empty array hides the
   *  section. */
  subIssues?: Issue[];
  wsSlug?: string;
  /** Opens the full-screen interactive Task Tree modal (when issue has parent or children). */
  onOpenTree?: () => void;
  /**
   * Remove this issue's duplicate mark (MUL-7349), when it has one. Passed in
   * rather than handled here because the write is a status change on the issue
   * the SCREEN owns (`useUnmarkDuplicate`) and this list is presentational —
   * same split as `onRefresh`.
   */
  onUnmarkDuplicate?: () => void;
  /** A mark write is in flight, so the banner's action is disabled. */
  unmarkingDuplicate?: boolean;
  /** True when opened from Inbox or with a deep-link highlight so even shorter
   *  issues anchor cleanly at the latest comments. Long issues (> 40 rows)
   *  automatically start tail-anchored regardless of entry point. */
  preferLatest?: boolean;
  /** Inbox deep-link target. Root comment id OR reply id — replies live
   *  inline inside their parent's CommentCard, so a reply target scrolls
   *  to the parent's row and the card highlights the matching child. */
  highlightCommentId?: string;
  /** Per-tap nonce. Re-tapping the same inbox row produces the same
   *  `highlightCommentId` but a fresh nonce, which re-triggers the
   *  scroll-and-flash effect (without this, identical props short-circuit). */
  highlightNonce?: string;
  /** Thread-navigator jump target (a top-level comment id). Distinct from
   *  `highlightCommentId`, which deep-links from inbox and deliberately lands
   *  at the BOTTOM with MVCP; a navigator jump must land ON the thread, so it
   *  scrolls by index instead. */
  jumpToThreadId?: string;
  /** Per-jump nonce — re-picking the same thread re-fires the scroll. */
  jumpNonce?: string;
  /** In-page find target, from `lib/issue-find.ts`. Either a comment id —
   *  which may be a ROOT **or a reply** — or one of the header sentinels
   *  (`FIND_TARGET_TITLE` / `findDescriptionTarget(i)`).
   *
   *  A comment lands like a navigator jump (scroll to the owning row) and
   *  resolves through replies too: a reply is not its own row in the mobile
   *  flat list, so matching only `row.entry.id` would leave every hit inside a
   *  reply with no scroll target — and replies are precisely the half of the
   *  timeline find exists to reach.
   *
   *  A sentinel lands on the header block instead. That is a different scroll
   *  (an offset, not a row index) and a different flash surface, which is why
   *  the two are told apart here rather than both being fed to `scrollToIndex`. */
  findTargetId?: string;
  /** Per-step nonce. Stepping onto the same comment twice (a query edited back
   *  to a previous one, or two hits inside one comment) must re-fire the
   *  scroll and re-flash, so the target alone cannot be the trigger. */
  findNonce?: string;
  /** Reports offscreen open Agent Question Card dock pill state whenever
   *  visibility, count, target id, or scroll direction changes. */
  onOffscreenOpenQuestionChange?: (state: OffscreenOpenQuestionState) => void;
  /** Where inside a description segment the match sits, `0 ≤ fraction ≤ 1`, as
   *  computed by `lib/issue-find.ts` (MYS-2112). Only meaningful together with
   *  a description `findTargetId`: it is what turns "the segment that holds the
   *  match" into a position inside that segment.
   *
   *  Undefined for every other target, and also for a description target when
   *  the caller had no fraction to give — in which case the landing degrades to
   *  the segment's top, which is still strictly better than the description's. */
  findFraction?: number;
  /** Optional parent toast callback for Undo actions inside meta sections. */
  onShowToast?: (toast: Omit<ActionToastState, "key">) => void;
}

/** How long the flash stays "claimed" before we let a new highlight take
 *  over. The fade-out itself is driven by the Reanimated sequence inside
 *  CommentCard; this is just the upstream gate. 5s gives the user time
 *  to land at the bottom, realise the target is an older comment, and
 *  scroll up to it — the overlay still fires when the row mounts. */
const HIGHLIGHT_HOLD_MS = 5000;

/** Flash length after a thread-navigator jump. Shorter than the deep-link's
 *  hold: the jump lands the row in view immediately, so the flash only has to
 *  confirm which row it was — not keep a target alive while the reader scrolls
 *  a long way to reach it. Web's `jumpToThread` uses 2s for the same reason. */
const JUMP_HIGHLIGHT_HOLD_MS = 2000;

/** Sentinel id for the "New since last view" divider row injected into the
 *  FlatList data. Picked because it can never collide with a real comment
 *  / activity uuid. */
const DIVIDER_ID = "__divider__";

/**
 * Discriminated virtualized item fed to FlashList.
 *
 * Sub-issues (which can number 90+ on large umbrella issues like MYS-2293) are
 * flattened into virtualized FlashList items instead of being mounted all at
 * once inside `ListHeaderComponent`, avoiding thousands of offscreen native
 * views and multi-hundred-millisecond frame stalls while keeping exact visual
 * order (Header → Sub-tasks → Meta sections + Activity heading → Timeline).
 */
type TimelineListItem =
  | { kind: "subissue-header"; key: string }
  | { kind: "subissue-stage"; key: string; stage: number }
  | { kind: "subissue-row"; key: string; child: Issue }
  | { kind: "meta-sections"; key: string }
  | VirtualCommentItem
  | {
      kind: "top-handoff-fold-bar";
      key: string;
      commentIds: string[];
      summary: HandoffFoldSummary;
      isFirstTimeline: boolean;
    }
  | {
      kind: "top-handoff-collapse-bar";
      key: string;
      commentIds: string[];
      summary: HandoffFoldSummary;
      isFirstTimeline: boolean;
    }
  | {
      kind: "timeline";
      key: string;
      entry: TimelineEntry;
      replies: TimelineEntry[];
      isFirstTimeline: boolean;
    };

const LIST_CONTENT_STYLE = { paddingBottom: 16 } as const;
const MVCP_NORMAL = { startRenderingFromBottom: false } as const;
const MVCP_DEEP_LINK = { startRenderingFromBottom: true } as const;
/** Minimum cooldown between scroll-triggered lazy window expansions so one
 *  fling cannot cascade multiple pages in a single frame burst. */
const LAZY_EXPAND_COOLDOWN_MS = 220;

interface TimelineWindowState {
  issueId: string;
  total: number;
  epoch: number;
  highlightStamp: string;
  window: TimelineWindow;
}

function findRowIndexForCommentId(
  rows: readonly TimelineRow[],
  targetId: string | undefined,
): number | undefined {
  if (!targetId) return undefined;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (
      row.entry.id === targetId ||
      row.replies.some((reply) => reply.id === targetId)
    ) {
      return i;
    }
  }
  return undefined;
}

function extractListItemKey(item: TimelineListItem): string {
  return item.key;
}

function getListItemType(item: TimelineListItem): string {
  switch (item.kind) {
    case "subissue-header":
      return "subissue-header";
    case "subissue-stage":
      return "subissue-stage";
    case "subissue-row":
      return "subissue-row";
    case "meta-sections":
      return "meta-sections";
    case "comment-resolved-bar":
      return "comment-resolved";
    case "comment-fold-bar":
      return "comment-fold-bar";
    case "comment-handoff-fold-bar":
      return `comment-handoff-fold-${item.position}`;
    case "comment-handoff-collapse-bar":
      return `comment-handoff-collapse-${item.position}`;
    case "top-handoff-fold-bar":
      return "top-handoff-fold-bar";
    case "top-handoff-collapse-bar":
      return "top-handoff-collapse-bar";
    case "comment-part":
      return `comment-${item.position}`;
    case "timeline":
      if (item.entry.id === DIVIDER_ID) return "divider";
      return "activity";
  }
}

/** Whether a find target names one of the two header blocks rather than a
 *  comment. Every other target is a comment id.
 *
 *  A description target is now per-SEGMENT (`findDescriptionTarget`), so the
 *  test goes through `isDescriptionFindTarget` rather than comparing against
 *  the bare sentinel — otherwise every hit past the description's first segment
 *  would fall through to the comment path and find no row to scroll to. */
function isHeaderFindTarget(id: string): boolean {
  return id === FIND_TARGET_TITLE || isDescriptionFindTarget(id);
}

export function TimelineList({
  issue,
  entries,
  timelineLoading,
  refreshing,
  onRefresh,
  subIssues,
  wsSlug,
  onOpenTree,
  onUnmarkDuplicate,
  unmarkingDuplicate,
  preferLatest,
  highlightCommentId,
  highlightNonce,
  jumpToThreadId,
  jumpNonce,
  findTargetId,
  findNonce,
  findFraction,
  onOffscreenOpenQuestionChange,
  onShowToast,
}: Props) {
  const { t } = useTranslation();
  // Selection controls the Android Done toolbar and iOS tap-to-dismiss
  // responder. When null, the Pressable stays disabled and every tap
  // passes through to comment cards / chip rows / reactions normally.
  const selectingId = useCommentSelectStore((s) => s.selectingId);

  // Server already returns ASC oldest-first. Pipeline (WeakMap-cached by
  // `entries` reference so warm re-entries pay 0.0 ms):
  //   1. coalesceTimeline → merge consecutive identical activities
  //   2. buildTimelineRows → bundle replies with their parent root
  const data = useMemo<TimelineRow[]>(
    () => getDerivedTimelineRows(entries),
    [entries],
  );

  // Every image on this screen, in render order: built lazily ONLY when a user
  // taps an image to open the lightbox (zero array allocation on open).
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { data: issueAttachments } = useQuery(
    issueAttachmentsOptions(wsId, issue.id),
  );
  const { data: issueTasks = [] } = useQuery(issueTasksOptions(wsId, issue.id));

  // ── Squad intermediate handoff auto-fold (MUL-11552) ──────────────────
  const handoffsByComment = useMemo(
    () => indexSquadHandoffs(entries ?? []),
    [entries],
  );
  const handoffTasks = useMemo<readonly HandoffTaskRef[]>(
    () =>
      issueTasks.map((task) => ({
        id: task.id,
        agent_id: task.agent_id,
        status: task.status,
        created_at: task.created_at,
        trigger_comment_id: task.trigger_comment_id ?? null,
        coalesced_comment_ids: task.coalesced_comment_ids ?? null,
        delivered_comment_ids: task.delivered_comment_ids ?? null,
      })),
    [issueTasks],
  );
  const taskById = useMemo(() => {
    const map = new Map<string, HandoffTaskRef>();
    for (const task of handoffTasks) map.set(task.id, task);
    return map;
  }, [handoffTasks]);
  const protectedRunCommentIds = useMemo(() => {
    const set = new Set<string>();
    for (const task of handoffTasks) {
      if (!isProtectedRunStatus(task.status)) continue;
      if (task.trigger_comment_id) set.add(task.trigger_comment_id);
      if (task.delivered_comment_ids) {
        for (const cid of task.delivered_comment_ids) set.add(cid);
      }
    }
    return set;
  }, [handoffTasks]);

  const autoFoldAgentHandoffs = useMobileHandoffExpandStore(
    (s) => s.autoFoldAgentHandoffs,
  );
  const hydrateHandoffPref = useMobileHandoffExpandStore(
    (s) => s.hydratePreference,
  );
  const expandedHandoffs = useMobileHandoffExpandStore(
    useMemo(() => selectMobileExpandedHandoffs(issue.id), [issue.id]),
  );
  const setHandoffsExpanded = useMobileHandoffExpandStore((s) => s.setExpanded);
  const expandAllHandoffs = useMobileHandoffExpandStore((s) => s.expandAll);
  const collapseAllHandoffs = useMobileHandoffExpandStore((s) => s.collapseAll);

  useEffect(() => {
    void hydrateHandoffPref();
  }, [hydrateHandoffPref]);
  const getImageBlocks = useCallback<() => readonly ImageSequenceBlock[]>(() => {
    const blocks: ImageSequenceBlock[] = [
      { content: issue.description, attachments: issueAttachments },
    ];
    for (const row of data) {
      if (row.entry.type !== "comment") continue;
      blocks.push({
        content: row.entry.content,
        attachments: row.entry.attachments,
      });
      for (const reply of row.replies) {
        blocks.push({ content: reply.content, attachments: reply.attachments });
      }
    }
    return blocks;
  }, [issue.description, issueAttachments, data]);
  const imageBlocksVersion = useMemo(
    () => ({ d: issue.description, a: issueAttachments, r: data }),
    [issue.description, issueAttachments, data],
  );

  // Memoized, not an inline literal: `useOpenDeliverable` carries `source` in a
  // `useCallback` dependency list, so a fresh object each render would rebuild
  // that callback every time.
  const deliverableSource = useMemo<DownloadSource>(
    () => ({ kind: "issue", name: issue.identifier }),
    [issue.identifier],
  );

  const listRef = useRef<FlashListRef<TimelineListItem>>(null);
  // Where the header's two flashable blocks sit inside the scroll content, as
  // measured by the description wrapper's own `onLayout`. Only the description
  // needs this: the title is at offset 0, but the header card above the
  // description grows and shrinks with its attribute chips, custom properties
  // and agent-activity row, so its offset is not a constant. A ref, not state:
  // measuring must not re-render the list, and nothing renders from the value.
  const measuredHeaderTopsRef = useRef({ description: 0 });
  // Each description segment's measured rectangle, WRAPPER-RELATIVE (exactly
  // what `IssueDescription` reports), keyed by the segment index `splitMarkdown`
  // assigned (MYS-2112). This is what lets a find hit deep in the description
  // land on the segment holding it rather than on the description's top. A ref,
  // not state: measuring must not re-render the list, and nothing renders from
  // these values.
  //
  // The description's own offset is added when these are READ, never when they
  // are written. Storing scroll-content coordinates instead would be wrong twice
  // over: it double-counts that offset (a bug this round shipped and the device
  // caught — a 213dp overshoot that pushed the match past the viewport edge),
  // and it goes stale the moment the header card above resizes, since that moves
  // every segment in the content without moving any of them inside the
  // description, so no segment `onLayout` would fire to correct it. Reading
  // through `measuredHeaderTopsRef` (which DOES re-fire on that change) keeps
  // the landing and the flash consistent by construction.
  const measuredSegmentRectsRef = useRef(
    new Map<number, { top: number; height: number }>(),
  );
  // The scroll container's visible height, captured by `handleScroll`. Read by
  // the description landing, which centres the match — see
  // `descriptionFindOffset` for why centring rather than a top pad. `0` until
  // the first scroll event, which the landing treats as "no pad".
  const viewportHeightRef = useRef(0);
  // Gates single-shot per (commentId, nonce) tuple. Re-tap from inbox
  // bumps the nonce → ref no longer matches → effect re-fires.
  const lastStampRef = useRef<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  // ── "New since last view" divider ─────────────────────────────────────
  // Snapshot the last-viewed timestamp ONCE on mount. Subsequent WS
  // appends shouldn't shift the divider — the user wants a stable
  // "where I was when I came back" boundary. The store update happens on
  // unmount, gated on the user having actually scrolled past the divider.
  const lastViewedSnapshotRef = useRef<string | null | undefined>(undefined);
  if (lastViewedSnapshotRef.current === undefined) {
    lastViewedSnapshotRef.current =
      useLastViewedStore.getState().getLastViewed(issue.id) ?? null;
  }
  const dividerAnchorId = useMemo(() => {
    const snapshot = lastViewedSnapshotRef.current;
    if (!snapshot) return null;
    // First entry strictly newer than the snapshot anchors the divider;
    // divider draws ABOVE this row. If everything is older, no divider.
    const found = data.find((r) => r.entry.created_at > snapshot);
    return found ? found.entry.id : null;
  }, [data]);
  const dividerScrolledPastRef = useRef(false);

  useEffect(() => {
    if (!highlightCommentId || data.length === 0) return;
    const stamp = `${highlightCommentId}:${highlightNonce ?? ""}`;
    if (lastStampRef.current === stamp) return;
    lastStampRef.current = stamp;

    setHighlightedId(highlightCommentId);

    const fade = setTimeout(() => setHighlightedId(null), HIGHLIGHT_HOLD_MS);
    return () => clearTimeout(fade);
  }, [highlightCommentId, highlightNonce, data.length]);

  // ── New-comment-while-reading chip ────────────────────────────────────
  // After landing, if WS appends new entries while the user is NOT at the
  // bottom, surface a floating "↓ N new" chip instead of silently shifting
  // content below the viewport. Tapping the chip scrolls to bottom and
  // clears the counter; reaching the bottom by hand also clears it.
  const [newCount, setNewCount] = useState(0);
  const isAtBottomRef = useRef(true);

  // ── "Jump to bottom" floating button ─────────────────────────────────
  // Shown while the user is scrolled up away from the latest comment and
  // hidden once they return to the bottom. Distinct from the "↓ N new"
  // chip: that chip only appears when WS appends arrive while scrolled up,
  // whereas the FAB reflects the bare at-bottom state regardless of new
  // content. `handleScroll` already tracks at-bottom; we fold the FAB flip
  // into it so a habitually-churned scroll handler doesn't re-render per
  // frame (state update only fires on an actual visibility change).
  //
  // A normal issue-open lands at the TOP (header first) — the FAB should
  // greet the reader immediately. Only a deep-link (`highlightCommentId`)
  // starts at the bottom (FlashList `startRenderingFromBottom`), where the
  // FAB starts hidden. The up button starts hidden either way: at the top it
  // is pointless, and at the bottom the "caught up" state stays clean.
  const [showJumpFab, setShowJumpFab] = useState(!(preferLatest || highlightCommentId));
  const showJumpFabRef = useRef(!(preferLatest || highlightCommentId));
  const [showJumpTopFab, setShowJumpTopFab] = useState(false);
  const showJumpTopFabRef = useRef(false);
  // Anti-cascade guards for scroll-driven lazy loading: `userHasDraggedRef`
  // flips true only once the scroll offset moves past its initial settle point,
  // preventing FlashList's initial bottom-anchored layout from firing
  // `onStartReached` before the reader actually scrolls; `lastExpandAtRef`
  // throttles rapid expansion bursts during fast flings.
  const userHasDraggedRef = useRef(false);
  const initialScrollYRef = useRef<number | null>(null);
  const lastExpandAtRef = useRef(0);

  const lastDataLenRef = useRef(0);
  useEffect(() => {
    const grew = data.length > lastDataLenRef.current;
    const diff = data.length - lastDataLenRef.current;
    lastDataLenRef.current = data.length;
    if (!grew) return;
    // `isAtBottomRef` defaults to `true` so the initial 0→N load is treated
    // as "user is already at the bottom" and the chip stays silent until a
    // later WS append arrives while the user is scrolled up.
    if (isAtBottomRef.current) return;
    setNewCount((prev) => prev + diff);
  }, [data.length]);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      if (initialScrollYRef.current === null) {
        initialScrollYRef.current = contentOffset.y;
      } else if (Math.abs(contentOffset.y - initialScrollYRef.current) > 8) {
        userHasDraggedRef.current = true;
      }
      // The visible height, kept for the find landing: centring a description
      // hit needs it, and `onScroll` is the earliest point it is known without
      // adding a second layout listener to the list. A ref, not state — nothing
      // renders from it, and a scroll handler that set state per frame would be
      // the churn the FAB logic above exists to avoid.
      viewportHeightRef.current = layoutMeasurement.height;
      const metrics = {
        contentOffsetY: contentOffset.y,
        contentHeight: contentSize.height,
        viewportHeight: layoutMeasurement.height,
        slackPx: AT_BOTTOM_SLACK_PX,
      };
      const nowAtBottom = isNearBottom(metrics);
      const wasAtBottom = isAtBottomRef.current;
      isAtBottomRef.current = nowAtBottom;
      // Reaching the bottom clears the unread-new chip — same iMessage /
      // chat-app semantic: "I've caught up".
      if (!wasAtBottom && nowAtBottom && newCount > 0) {
        setNewCount(0);
      }
      // FAB shows when scrolled up, hides when at bottom. `onScroll` fires
      // every frame; only re-render when a button's visibility flips.
      const nextFab = nextFabVisibility(showJumpFabRef.current, metrics);
      if (nextFab !== showJumpFabRef.current) {
        showJumpFabRef.current = nextFab;
        setShowJumpFab(nextFab);
      }
      const nextTopFab = nextJumpTopFabVisibility(
        showJumpTopFabRef.current,
        metrics,
      );
      if (nextTopFab !== showJumpTopFabRef.current) {
        showJumpTopFabRef.current = nextTopFab;
        setShowJumpTopFab(nextTopFab);
      }
    },
    [newCount],
  );

  // ── Inject divider as a sentinel row before its anchor entry ──────────
  // FlatList wants a flat data[] and a stable key per row. Rather than
  // teach the renderer about "items + dividers" via a union type, fake a
  // TimelineRow with a sentinel id; renderItem checks the id first.
  const dataWithDivider = useMemo<TimelineRow[]>(() => {
    if (!dividerAnchorId) return data;
    const anchorIdx = data.findIndex((r) => r.entry.id === dividerAnchorId);
    if (anchorIdx <= 0) return data;
    const divider: TimelineRow = {
      // Cast: this entry is a synthetic marker, not a real TimelineEntry —
      // renderItem keys off `id === DIVIDER_ID` and never reads other fields.
      entry: {
        id: DIVIDER_ID,
        type: "activity",
        created_at: "",
        actor_type: "",
        actor_id: "",
      } as unknown as TimelineEntry,
      replies: [],
    };
    return [...data.slice(0, anchorIdx), divider, ...data.slice(anchorIdx)];
  }, [data, dividerAnchorId]);

  // Partition top-level standalone agent handoffs and thread-level reply
  // handoffs once per timeline/task change so deep-link / find auto-expansion,
  // Activity-header toggle counts, and virtualized FlashList rows stay 100%
  // consistent.
  const topLevelPartitioned = useMemo(
    () =>
      partitionTopLevelHandoffs(
        dataWithDivider,
        (row) => {
          if (row.entry.id === DIVIDER_ID || row.entry.type !== "comment") {
            return { isDiscussion: false };
          }
          const liveReplyCount = row.replies.filter(
            (r) => !r.deleted_at,
          ).length;
          const ownTask = row.entry.source_task_id
            ? taskById.get(row.entry.source_task_id)
            : undefined;
          const hasProtectedRuns =
            protectedRunCommentIds.has(row.entry.id) ||
            (ownTask ? isProtectedRunStatus(ownTask.status) : false);
          return {
            isDiscussion: true,
            entry: row.entry,
            liveReplyCount,
            hasProtectedRuns,
            task: ownTask,
          };
        },
        {
          enabled: autoFoldAgentHandoffs,
          handoffsByComment,
          tasks: handoffTasks,
        },
      ),
    [
      dataWithDivider,
      autoFoldAgentHandoffs,
      handoffsByComment,
      handoffTasks,
      taskById,
      protectedRunCommentIds,
    ],
  );

  const handoffPartitions = useMemo(() => {
    const allFoldableIds: string[] = [];
    const groupIdsByCommentId = new Map<string, string[]>();
    const unresolvedThreadUnits: ReturnType<
      typeof partitionThreadHandoffRows<TimelineEntry>
    >[] = [];
    if (!autoFoldAgentHandoffs) {
      return { allFoldableIds, groupIdsByCommentId, unresolvedThreadUnits };
    }
    for (const unit of topLevelPartitioned) {
      if (unit.kind !== "handoff-fold") continue;
      for (const cid of unit.commentIds) {
        allFoldableIds.push(cid);
        groupIdsByCommentId.set(cid, unit.commentIds);
      }
    }
    for (const row of data) {
      if (row.entry.type !== "comment") continue;
      const visibleReplies = row.replies.filter((r) => !r.deleted_at);
      if (visibleReplies.length === 0) continue;
      const units = partitionThreadHandoffRows(
        visibleReplies,
        (reply) => ({
          entry: reply,
          task: reply.source_task_id
            ? taskById.get(reply.source_task_id)
            : undefined,
        }),
        { enabled: true, handoffsByComment, tasks: handoffTasks },
      );
      if (!row.entry.resolved_at) {
        unresolvedThreadUnits.push(units);
      }
      for (const unit of units) {
        if (unit.kind !== "handoff-fold") continue;
        for (const cid of unit.commentIds) {
          if (!row.entry.resolved_at) {
            allFoldableIds.push(cid);
          }
          groupIdsByCommentId.set(cid, unit.commentIds);
        }
      }
    }
    return { allFoldableIds, groupIdsByCommentId, unresolvedThreadUnits };
  }, [
    autoFoldAgentHandoffs,
    topLevelPartitioned,
    data,
    taskById,
    handoffsByComment,
    handoffTasks,
  ]);

  const resolvedTopLevel = useMemo(
    () =>
      resolveHandoffDisplayUnits(
        topLevelPartitioned,
        expandedHandoffs,
        handoffsByComment,
      ),
    [topLevelPartitioned, expandedHandoffs, handoffsByComment],
  );

  const handoffSummary = useMemo(() => {
    let foldedNowCount = 0;
    if (autoFoldAgentHandoffs) {
      for (const unit of resolvedTopLevel) {
        if (unit.kind === "handoff-folded") {
          foldedNowCount += unit.commentIds.length;
        }
      }
      for (const units of handoffPartitions.unresolvedThreadUnits) {
        const resolved = resolveHandoffDisplayUnits(
          units,
          expandedHandoffs,
          handoffsByComment,
        );
        for (const unit of resolved) {
          if (unit.kind === "handoff-folded") {
            foldedNowCount += unit.commentIds.length;
          }
        }
      }
    }
    return {
      allFoldableIds: handoffPartitions.allFoldableIds,
      foldedNowCount,
    };
  }, [
    autoFoldAgentHandoffs,
    resolvedTopLevel,
    handoffPartitions,
    expandedHandoffs,
    handoffsByComment,
  ]);

  // Index each `dataWithDivider` row's top-level handoff role in O(N) so
  // `listItems` can slice the exact `TimelineWindow` `[start, end)` while
  // rendering folded/expanded top-level handoff bars seamlessly.
  const topLevelRoleByEntryId = useMemo(() => {
    const foldedByEntryId = new Map<
      string,
      { id: string; commentIds: string[]; summary: HandoffFoldSummary }
    >();
    const expandedHeadByEntryId = new Map<
      string,
      { id: string; commentIds: string[]; summary: HandoffFoldSummary }
    >();
    for (const unit of resolvedTopLevel) {
      if (unit.kind === "handoff-folded") {
        const meta = {
          id: unit.id,
          commentIds: unit.commentIds,
          summary: unit.summary,
        };
        for (const cid of unit.commentIds) foldedByEntryId.set(cid, meta);
      } else if (unit.kind === "handoff-expanded" && unit.commentIds.length > 0) {
        expandedHeadByEntryId.set(unit.commentIds[0]!, {
          id: unit.id,
          commentIds: unit.commentIds,
          summary: unit.summary,
        });
      }
    }
    return { foldedByEntryId, expandedHeadByEntryId };
  }, [resolvedTopLevel]);

  // Sub-issue batch-selection + nested progress map — only queried when this
  // issue actually has sub-issues so leaf issues pay zero extra overhead.
  const hasSubIssues = !!subIssues && subIssues.length > 0;
  const { data: childProgress } = useQuery({
    ...issueChildProgressOptions(wsId),
    enabled: hasSubIssues,
  });
  const sectionSelectionMode = useIssueBatchSelectionStore(
    useCallback(
      (s) =>
        s.selectionMode &&
        !!subIssues?.some((child) => s.selectedIds.has(child.id)),
      [subIssues],
    ),
  );

  // Subscribe once per issue for resolved-expansion and manual root-folding so
  // `flattenCommentThread` can virtualize every reply as its own FlashList row
  // without mounting per-cell store subscriptions during scrolling.
  const hydrateCollapse = useCommentCollapseStore((s) => s.hydrate);
  useEffect(() => {
    if (wsId) void hydrateCollapse(wsId);
  }, [wsId, hydrateCollapse]);
  const collapsedRootList = useCommentCollapseStore((s) =>
    wsId ? s.byWorkspace[wsId]?.[issue.id] : undefined,
  );
  const foldedRootIds = useMemo<ReadonlySet<string> | undefined>(
    () =>
      collapsedRootList && collapsedRootList.length > 0
        ? new Set(collapsedRootList)
        : undefined,
    [collapsedRootList],
  );
  const expandedResolvedIds = useResolvedExpandStore(
    useMemo(() => selectExpandedResolved(issue.id), [issue.id]),
  );

  // ── Bidirectional lazy windowing state ──────────────────────────────
  // Long issues (> 40 rows) start anchored at the latest 25 rows with
  // `includeHeader: false`, keeping FlashList bounded and preventing async
  // header / sub-issue / meta-section height shifts from yanking the scroll
  // position while loading.
  const wantLatest = Boolean(preferLatest || highlightCommentId);
  const highlightStamp = highlightCommentId
    ? `${highlightCommentId}:${highlightNonce ?? ""}`
    : "";

  const [windowState, setWindowState] = useState<TimelineWindowState>(() => ({
    issueId: issue.id,
    total: dataWithDivider.length,
    epoch: 0,
    highlightStamp,
    window: createInitialTimelineWindow({
      totalRows: dataWithDivider.length,
      preferLatest: wantLatest,
      targetRowIndex: findRowIndexForCommentId(
        dataWithDivider,
        highlightCommentId,
      ),
    }),
  }));

  // Synchronous state reconciliation when the issue changes, timeline data
  // arrives / grows / shrinks, or an inbox deep-link re-fires with a new nonce.
  // Doing this inline (React's "adjusting state when props change" pattern)
  // ensures FlashList mounts ONCE with the exact window on the very first frame
  // timeline data lands — zero top-then-bottom flash.
  let activeWindowState = windowState;
  if (windowState.issueId !== issue.id) {
    userHasDraggedRef.current = false;
    activeWindowState = {
      issueId: issue.id,
      total: dataWithDivider.length,
      epoch: windowState.epoch + 1,
      highlightStamp,
      window: createInitialTimelineWindow({
        totalRows: dataWithDivider.length,
        preferLatest: wantLatest,
        targetRowIndex: findRowIndexForCommentId(
          dataWithDivider,
          highlightCommentId,
        ),
      }),
    };
    setWindowState(activeWindowState);
  } else if (
    highlightStamp !== "" &&
    highlightStamp !== windowState.highlightStamp &&
    dataWithDivider.length > 0
  ) {
    userHasDraggedRef.current = false;
    activeWindowState = {
      issueId: issue.id,
      total: dataWithDivider.length,
      epoch: windowState.epoch + 1,
      highlightStamp,
      window: createInitialTimelineWindow({
        totalRows: dataWithDivider.length,
        preferLatest: true,
        targetRowIndex: findRowIndexForCommentId(
          dataWithDivider,
          highlightCommentId,
        ),
      }),
    };
    setWindowState(activeWindowState);
  } else if (windowState.total !== dataWithDivider.length) {
    const nextWin =
      windowState.total === 0 && dataWithDivider.length > 0
        ? createInitialTimelineWindow({
            totalRows: dataWithDivider.length,
            preferLatest: wantLatest,
            targetRowIndex: findRowIndexForCommentId(
              dataWithDivider,
              highlightCommentId,
            ),
          })
        : reconcileTimelineWindow(
            windowState.window,
            windowState.total,
            dataWithDivider.length,
            wantLatest,
          );
    activeWindowState = {
      ...windowState,
      total: dataWithDivider.length,
      window: nextWin,
    };
    setWindowState(activeWindowState);
  }

  const windowStateRef = useRef(activeWindowState);
  windowStateRef.current = activeWindowState;
  const activeWindow = activeWindowState.window;

  // When a long issue opens directly into tail-anchored mode, hide the
  // "jump to bottom" FAB until the user actually scrolls up away from the tail.
  useEffect(() => {
    initialScrollYRef.current = null;
    if (activeWindow.startFromBottom && activeWindow.end >= dataWithDivider.length) {
      showJumpFabRef.current = false;
      setShowJumpFab(false);
    }
  }, [activeWindowState.epoch, activeWindow.startFromBottom, activeWindow.end, dataWithDivider.length]);

  const onJumpToNew = useCallback(() => {
    setNewCount(0);
    if (windowStateRef.current.window.end < dataWithDivider.length) {
      userHasDraggedRef.current = false;
      showJumpFabRef.current = false;
      setShowJumpFab(false);
      setWindowState((prev) => ({
        ...prev,
        total: dataWithDivider.length,
        epoch: prev.epoch + 1,
        window: createTailTimelineWindow(dataWithDivider.length),
      }));
    } else {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [dataWithDivider.length]);

  const onJumpToTop = useCallback(() => {
    if (
      !windowStateRef.current.window.includeHeader ||
      windowStateRef.current.window.start > 0
    ) {
      userHasDraggedRef.current = false;
      showJumpTopFabRef.current = false;
      setShowJumpTopFab(false);
      setWindowState((prev) => ({
        ...prev,
        total: dataWithDivider.length,
        epoch: prev.epoch + 1,
        window: createHeadTimelineWindow(dataWithDivider.length),
      }));
    } else {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
  }, [dataWithDivider.length]);

  const handleLoadOlderManual = useCallback(() => {
    setWindowState((prev) => {
      const next = expandWindowOlder(prev.window, dataWithDivider.length);
      if (next === prev.window) return prev;
      return { ...prev, total: dataWithDivider.length, window: next };
    });
  }, [dataWithDivider.length]);

  const handleLoadOlderOnScroll = useCallback(() => {
    if (!userHasDraggedRef.current) return;
    const now = Date.now();
    if (now - lastExpandAtRef.current < LAZY_EXPAND_COOLDOWN_MS) return;
    lastExpandAtRef.current = now;
    handleLoadOlderManual();
  }, [handleLoadOlderManual]);

  const handleLoadNewerManual = useCallback(() => {
    setWindowState((prev) => {
      const next = expandWindowNewer(prev.window, dataWithDivider.length);
      if (next === prev.window) return prev;
      return { ...prev, total: dataWithDivider.length, window: next };
    });
  }, [dataWithDivider.length]);

  const handleLoadNewerOnScroll = useCallback(() => {
    if (!userHasDraggedRef.current) return;
    const now = Date.now();
    if (now - lastExpandAtRef.current < LAZY_EXPAND_COOLDOWN_MS) return;
    lastExpandAtRef.current = now;
    handleLoadNewerManual();
  }, [handleLoadNewerManual]);

  // Unified virtualized list items — strictly bounded to the active lazy window
  // `[activeWindow.start, activeWindow.end)` so `flattenCommentThread` and
  // FlashList never process 1,600+ offscreen rows at once.
  const listItems = useMemo<TimelineListItem[]>(() => {
    const items: TimelineListItem[] = [];
    if (activeWindow.includeHeader) {
      if (subIssues && subIssues.length > 0) {
        items.push({ kind: "subissue-header", key: "__subissue_header__" });
        const groups = groupSubIssuesByStage(subIssues);
        for (let gi = 0; gi < groups.length; gi++) {
          const group = groups[gi]!;
          if (group.stage != null) {
            items.push({
              kind: "subissue-stage",
              key: `__subissue_stage_${group.stage}__`,
              stage: group.stage,
            });
          }
          for (const child of group.items) {
            items.push({
              kind: "subissue-row",
              key: `sub:${child.id}`,
              child,
            });
          }
        }
      }
      items.push({ kind: "meta-sections", key: "__meta_sections__" });
    }
    const flattenOpts = {
      expandedResolvedIds,
      foldedRootIds,
      handoff: {
        enabled: autoFoldAgentHandoffs,
        expandedIds: expandedHandoffs,
        handoffsByComment,
        tasks: handoffTasks,
        taskById,
      },
    };
    const start = Math.max(0, activeWindow.start);
    const end = Math.min(dataWithDivider.length, activeWindow.end);
    const emittedFoldGroupIds = new Set<string>();
    let emittedTimelineCount = 0;
    for (let i = start; i < end; i++) {
      const row = dataWithDivider[i]!;
      const isFirst = emittedTimelineCount === 0;
      const foldedMeta = topLevelRoleByEntryId.foldedByEntryId.get(
        row.entry.id,
      );
      if (foldedMeta) {
        if (!emittedFoldGroupIds.has(foldedMeta.id)) {
          emittedFoldGroupIds.add(foldedMeta.id);
          items.push({
            kind: "top-handoff-fold-bar",
            key: `top::${foldedMeta.id}`,
            commentIds: foldedMeta.commentIds,
            summary: foldedMeta.summary,
            isFirstTimeline: isFirst,
          });
          emittedTimelineCount += 1;
        }
        continue;
      }
      const expandedMeta = topLevelRoleByEntryId.expandedHeadByEntryId.get(
        row.entry.id,
      );
      if (expandedMeta) {
        items.push({
          kind: "top-handoff-collapse-bar",
          key: `top::${expandedMeta.id}`,
          commentIds: expandedMeta.commentIds,
          summary: expandedMeta.summary,
          isFirstTimeline: isFirst,
        });
        emittedTimelineCount += 1;
      }
      const rowIsFirst = emittedTimelineCount === 0;
      if (row.entry.id !== DIVIDER_ID && row.entry.type === "comment") {
        const parts = flattenCommentThread(row, rowIsFirst, flattenOpts);
        for (let p = 0; p < parts.length; p++) {
          items.push(parts[p]!);
        }
      } else {
        items.push({
          kind: "timeline",
          key: row.entry.id,
          entry: row.entry,
          replies: row.replies,
          isFirstTimeline: rowIsFirst,
        });
      }
      emittedTimelineCount += 1;
    }
    return items;
  }, [
    activeWindow.includeHeader,
    activeWindow.start,
    activeWindow.end,
    subIssues,
    dataWithDivider,
    expandedResolvedIds,
    foldedRootIds,
    autoFoldAgentHandoffs,
    expandedHandoffs,
    handoffsByComment,
    handoffTasks,
    taskById,
    topLevelRoleByEntryId,
  ]);

  // Auto-expand a collapsed resolved, manually folded, or Squad-handoff folded
  // group when an inbox deep-link or in-page find targets it or one of its replies.
  useEffect(() => {
    if (!highlightedId) return;
    const handoffGroupIds =
      handoffPartitions.groupIdsByCommentId.get(highlightedId);
    if (
      handoffGroupIds &&
      handoffGroupIds.some((cid) => !expandedHandoffs.has(cid))
    ) {
      setHandoffsExpanded(issue.id, handoffGroupIds, true);
    }
    for (const row of data) {
      if (row.entry.type !== "comment") continue;
      if (
        row.entry.id === highlightedId ||
        row.replies.some((r) => r.id === highlightedId)
      ) {
        if (
          row.entry.resolved_at ||
          row.replies.some((r) => r.resolved_at)
        ) {
          useResolvedExpandStore
            .getState()
            .setExpanded(issue.id, row.entry.id, true);
        }
        if (wsId && foldedRootIds?.has(row.entry.id)) {
          useCommentCollapseStore.getState().toggle(wsId, issue.id, row.entry.id);
        }
        break;
      }
    }
  }, [
    highlightedId,
    data,
    issue.id,
    wsId,
    foldedRootIds,
    handoffPartitions.groupIdsByCommentId,
    expandedHandoffs,
    setHandoffsExpanded,
  ]);

  // ── Thread-navigator jump ─────────────────────────────────────────────
  // Land the picked thread's row at the top of the viewport, then flash it
  // through the SAME `highlightedId` channel the inbox deep-link uses — one
  // "this is the row you asked for" affordance, not two.
  //
  // `scrollToIndex` rather than the deep-link's `startRenderingFromBottom`:
  // a deep-link wants the end of the document, a navigator jump wants one
  // specific row (web `jumpToThread` reads the same way). FlashList's index
  // is into `listItems`, so resolve it against that array, header and
  // virtualized sub-issues included.
  const lastJumpRef = useRef<string | null>(null);
  const [pinnedJump, setPinnedJump] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const externalJumpStamp = jumpToThreadId
    ? `${jumpToThreadId}:${jumpNonce ?? ""}`
    : null;
  const lastExternalJumpStampRef = useRef<string | null>(externalJumpStamp);
  useEffect(() => {
    if (externalJumpStamp !== lastExternalJumpStampRef.current) {
      lastExternalJumpStampRef.current = externalJumpStamp;
      if (externalJumpStamp) setPinnedJump(null);
    }
  }, [externalJumpStamp]);
  const onJumpToPinnedComment = useCallback((commentId: string) => {
    setPinnedJump((prev) => ({
      id: commentId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const activeJumpId = pinnedJump?.id ?? jumpToThreadId;
  const activeJumpNonce = pinnedJump
    ? `pinned:${pinnedJump.nonce}`
    : (jumpNonce ?? "");

  useEffect(() => {
    if (!activeJumpId || dataWithDivider.length === 0) return;
    const stamp = `${activeJumpId}:${activeJumpNonce}`;
    if (lastJumpRef.current === stamp) return;

    const handoffGroupIds =
      handoffPartitions.groupIdsByCommentId.get(activeJumpId);
    if (
      handoffGroupIds &&
      handoffGroupIds.some((cid) => !expandedHandoffs.has(cid))
    ) {
      setHandoffsExpanded(issue.id, handoffGroupIds, true);
      return;
    }

    const targetRow = data.find(
      (row) =>
        row.entry.type === "comment" &&
        (row.entry.id === activeJumpId ||
          row.replies.some((reply) => reply.id === activeJumpId)),
    );
    if (targetRow) {
      const needsResolvedExpand =
        Boolean(targetRow.entry.resolved_at || targetRow.replies.some((r) => r.resolved_at)) &&
        !expandedResolvedIds?.has(targetRow.entry.id);
      const needsUnfold = Boolean(wsId && foldedRootIds?.has(targetRow.entry.id));
      if (needsResolvedExpand) {
        useResolvedExpandStore
          .getState()
          .setExpanded(issue.id, targetRow.entry.id, true);
      }
      if (needsUnfold && wsId) {
        useCommentCollapseStore
          .getState()
          .toggle(wsId, issue.id, targetRow.entry.id);
      }
      if (needsResolvedExpand || needsUnfold) return;
    }

    const index = listItems.findIndex(
      (row) =>
        (row.kind === "timeline" && row.entry.id === activeJumpId) ||
        (row.kind === "comment-resolved-bar" && row.entry.id === activeJumpId) ||
        (row.kind === "comment-part" && row.entry.id === activeJumpId),
    );
    if (index < 0) {
      // Target thread lies outside the current lazy window — focus a bounded
      // window around it and let the next commit resolve `scrollToIndex`.
      const targetRowIdx = findRowIndexForCommentId(
        dataWithDivider,
        activeJumpId,
      );
      if (targetRowIdx !== undefined) {
        setWindowState((prev) => {
          const next = focusRowInWindow(
            prev.window,
            targetRowIdx,
            dataWithDivider.length,
          );
          if (next === prev.window) return prev;
          userHasDraggedRef.current = false;
          return {
            ...prev,
            total: dataWithDivider.length,
            epoch: prev.epoch + 1,
            window: next,
          };
        });
      }
      return;
    }
    lastJumpRef.current = stamp;

    // The promise rejects when the index cannot be resolved yet (FlashList
    // still measuring); swallowing it is right here — the row is on screen
    // either way, and the flash below still marks it.
    listRef.current
      ?.scrollToIndex({ index, animated: true, viewPosition: 0 })
      .catch(() => {});
    setHighlightedId(activeJumpId);
    const fade = setTimeout(() => setHighlightedId(null), JUMP_HIGHLIGHT_HOLD_MS);
    return () => clearTimeout(fade);
  }, [
    activeJumpId,
    activeJumpNonce,
    data,
    dataWithDivider,
    listItems,
    expandedResolvedIds,
    foldedRootIds,
    handoffPartitions.groupIdsByCommentId,
    expandedHandoffs,
    setHandoffsExpanded,
    issue.id,
    wsId,
  ]);

  // ── In-page find step ─────────────────────────────────────────────────
  // Stepping through find hits reuses the SAME `highlightedId` channel the
  // deep-link and the navigator jump use — one "this is the row you asked for"
  // affordance, not three.
  //
  // The lookup goes through replies as well as top-level rows. Replies live
  // inside their parent's `CommentCard` rather than in `dataWithDivider`, so
  // resolving only `row.entry.id` would find nothing for a hit inside a reply —
  // i.e. for exactly the matches that motivated this feature. `CommentCard`
  // already highlights a child reply when `highlightedCommentId` names it
  // (`reply.id === highlightedCommentId`), so scrolling to the OWNING row is
  // all that is needed for the flash to land on the right line.
  //
  // Hold time matches a navigator jump rather than the 5s inbox hold: find
  // lands the row in view immediately and the reader may step again at any
  // moment, so the flash only has to confirm which row it was.
  const lastFindRef = useRef<string | null>(null);
  // A find hit in the title or the description is not a row, so it cannot go
  // through `scrollToIndex`: the header is `ListHeaderComponent`, above index
  // 0, and scrolling row 0 into view would push the very block holding the
  // match off the top of the screen. Those two get an offset scroll instead,
  // and their own flash surface (`findHeaderFlash`) rather than
  // `highlightedId` — which is a COMMENT-id channel, and a sentinel pushed
  // through it would reach every `CommentCard` as a target that matches
  // nothing.
  const [findHeaderFlash, setFindHeaderFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!findTargetId) return;
    const stamp = `${findTargetId}:${findNonce ?? ""}`;
    if (lastFindRef.current === stamp) return;

    if (isHeaderFindTarget(findTargetId)) {
      // If currently in tail-windowed mode without the header mounted, switch
      // to the head window first and defer committing `lastFindRef` until the
      // header is on screen.
      if (!activeWindow.includeHeader) {
        setWindowState((prev) => {
          if (prev.window.includeHeader) return prev;
          userHasDraggedRef.current = false;
          return {
            ...prev,
            total: dataWithDivider.length,
            epoch: prev.epoch + 1,
            window: createHeadTimelineWindow(dataWithDivider.length),
          };
        });
        return;
      }
      // Deliberately NOT gated on `dataWithDivider.length`: the header exists
      // whether or not the issue has comments, and an issue whose description
      // is its only prose (the case this round exists for) must still land.
      lastFindRef.current = stamp;
      // The title sits at the very top, so 0 is exact. A description hit sits
      // below the header card, whose height varies with the attribute chips and
      // any custom properties, so its offset is what `onLayout` measured.
      //
      // For the description the landing is the SEGMENT that holds the match
      // (MYS-2112), not the description's top: the description renders as a
      // list of segments, each measured by its own `onLayout`
      // (`measuredSegmentRectsRef`), and a hit deep in the 4th segment is
      // unreachable from the top — measured on MYS-2077, the matched row sits
      // 1,987dp down against a ~700dp viewport. `descriptionFindOffset` then
      // CENTRES the match inside that measured rectangle, which is what makes
      // the modelled fraction's error survivable (it measured 12 points of a
      // segment on the fixture — far more than a top pad could absorb). See that
      // function's docblock for the numbers and for why web centres too.
      //
      // A segment whose rectangle is not measured yet degrades to the
      // description's top — exactly the previous behaviour, so nothing that
      // worked before can regress.
      const segmentTop = isDescriptionFindTarget(findTargetId)
        ? measuredSegmentRectsRef.current.get(descriptionTargetIndex(findTargetId))
        : undefined;
      const offset =
        findTargetId === FIND_TARGET_TITLE
          ? 0
          : descriptionFindOffset({
              segmentTop:
                segmentTop === undefined
                  ? Math.max(0, measuredHeaderTopsRef.current.description)
                  : Math.max(
                      0,
                      measuredHeaderTopsRef.current.description + segmentTop.top,
                    ),
              segmentHeight: segmentTop?.height ?? 0,
              fraction: findFraction,
              viewportHeight: viewportHeightRef.current,
            });
      listRef.current?.scrollToOffset({ offset, animated: true });
      setFindHeaderFlash(findTargetId);
      const fade = setTimeout(() => setFindHeaderFlash(null), JUMP_HIGHLIGHT_HOLD_MS);
      return () => clearTimeout(fade);
    }

    if (dataWithDivider.length === 0) return;
    // If an in-page find match hits a comment inside a folded Squad handoff
    // group (top-level or thread-level), auto-expand that group first so the
    // next commit lands directly on the matched comment without skipping it.
    const findHandoffGroupIds =
      handoffPartitions.groupIdsByCommentId.get(findTargetId);
    if (
      findHandoffGroupIds &&
      findHandoffGroupIds.some((cid) => !expandedHandoffs.has(cid))
    ) {
      setHandoffsExpanded(issue.id, findHandoffGroupIds, true);
      return;
    }
    const index = listItems.findIndex((row) => {
      if (row.kind === "timeline") {
        return (
          row.entry.id === findTargetId ||
          row.replies.some((reply) => reply.id === findTargetId)
        );
      }
      if (row.kind === "comment-part") {
        return (
          row.entry.id === findTargetId ||
          (row.rootFolded &&
            row.replies.some((reply) => reply.id === findTargetId))
        );
      }
      if (row.kind === "comment-resolved-bar") {
        return (
          row.entry.id === findTargetId ||
          row.replies.some((reply) => reply.id === findTargetId)
        );
      }
      if (row.kind === "comment-fold-bar") {
        return row.replies.some((reply) => reply.id === findTargetId);
      }
      return false;
    });
    // The stamp is committed only once the row resolves. Committing it first
    // (as the navigator effect below does) would burn the one shot on a render
    // where the target's row is not in `data` yet, and the scroll could then
    // never fire — the stamp would already match on the render that does have
    // it. Re-running `findIndex` on later renders is free; a lost jump is not.
    if (index < 0) {
      const targetRowIdx = findRowIndexForCommentId(
        dataWithDivider,
        findTargetId,
      );
      if (targetRowIdx !== undefined) {
        setWindowState((prev) => {
          const next = focusRowInWindow(
            prev.window,
            targetRowIdx,
            dataWithDivider.length,
          );
          if (next === prev.window) return prev;
          userHasDraggedRef.current = false;
          return {
            ...prev,
            total: dataWithDivider.length,
            epoch: prev.epoch + 1,
            window: next,
          };
        });
      }
      return;
    }
    lastFindRef.current = stamp;

    // Swallowed for the same reason the navigator's is: a rejection means
    // FlashList has not measured the index yet — the row is on screen either
    // way, and the flash below still marks it.
    listRef.current
      ?.scrollToIndex({ index, animated: true, viewPosition: 0 })
      .catch(() => {});
    setHighlightedId(findTargetId);
    const fade = setTimeout(() => setHighlightedId(null), JUMP_HIGHLIGHT_HOLD_MS);
    return () => clearTimeout(fade);
    // `findFraction` is a dependency for closure correctness — the effect body
    // reads it to compute the landing. It advances together with `findNonce`
    // (the screen sets both from one match), so it can never cause a re-fire the
    // stamp guard would not already have allowed: the guard is keyed on
    // (targetId, nonce), and a fraction that changed under a fixed nonce would be
    // a screen bug, not a reason to scroll.
  }, [
    findTargetId,
    findNonce,
    findFraction,
    activeWindow.includeHeader,
    dataWithDivider,
    listItems,
    handoffPartitions.groupIdsByCommentId,
    expandedHandoffs,
    setHandoffsExpanded,
    issue.id,
  ]);

  // ── Offscreen open Agent Question tracking (MUL-11773) ───────────────
  const openQuestions = useMemo(
    () => collectOpenQuestions(entries),
    [entries],
  );
  const viewableKeysRef = useRef<Set<string>>(new Set());
  const visibleRangeRef = useRef<{
    min: number | null;
    max: number | null;
    settled: boolean;
  }>({ min: null, max: null, settled: false });
  const lastReportedOffscreenRef = useRef<OffscreenOpenQuestionState>(
    HIDDEN_OFFSCREEN_QUESTION,
  );
  const offscreenCallbackRef = useRef(onOffscreenOpenQuestionChange);
  offscreenCallbackRef.current = onOffscreenOpenQuestionChange;

  const emitOffscreenQuestion = useCallback(() => {
    const cb = offscreenCallbackRef.current;
    if (!cb) return;
    const next = computeOffscreenOpenQuestionState({
      openQuestions,
      listItems,
      viewableKeys: viewableKeysRef.current,
      viewabilitySettled:
        visibleRangeRef.current.settled || listItems.length === 0,
      minVisibleIndex: visibleRangeRef.current.min,
      maxVisibleIndex: visibleRangeRef.current.max,
      allRows: dataWithDivider,
      windowStart: activeWindow.start,
      windowEnd: activeWindow.end,
    });
    const prev = lastReportedOffscreenRef.current;
    if (
      prev.visible === next.visible &&
      prev.target?.id === next.target?.id &&
      prev.count === next.count &&
      prev.direction === next.direction
    ) {
      return;
    }
    lastReportedOffscreenRef.current = next;
    cb(next);
  }, [
    openQuestions,
    listItems,
    dataWithDivider,
    activeWindow.start,
    activeWindow.end,
  ]);

  useEffect(() => {
    viewableKeysRef.current = new Set();
    visibleRangeRef.current = { min: null, max: null, settled: false };
    if (lastReportedOffscreenRef.current.visible) {
      lastReportedOffscreenRef.current = HIDDEN_OFFSCREEN_QUESTION;
      offscreenCallbackRef.current?.(HIDDEN_OFFSCREEN_QUESTION);
    }
  }, [issue.id, activeWindowState.epoch]);

  useEffect(() => {
    emitOffscreenQuestion();
  }, [emitOffscreenQuestion]);

  // Mark "scrolled past" once the divider row leaves the viewport — used
  // by the unmount effect below to decide whether to bump last-viewed.
  const viewabilityConfig = useMemo(
    () => ({ itemVisiblePercentThreshold: 1 }),
    [],
  );
  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (openQuestions.length > 0 && offscreenCallbackRef.current) {
        const keys = new Set<string>();
        let minIdx = Number.POSITIVE_INFINITY;
        let maxIdx = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < viewableItems.length; i++) {
          const token = viewableItems[i]!;
          if (token.isViewable === false) continue;
          if (typeof token.key === "string") keys.add(token.key);
          if (typeof token.index === "number") {
            if (token.index < minIdx) minIdx = token.index;
            if (token.index > maxIdx) maxIdx = token.index;
          }
        }
        viewableKeysRef.current = keys;
        visibleRangeRef.current = {
          min: Number.isFinite(minIdx) ? minIdx : null,
          max: Number.isFinite(maxIdx) ? maxIdx : null,
          settled: true,
        };
        emitOffscreenQuestion();
      }
      if (!dividerAnchorId) return;
      if (dividerScrolledPastRef.current) return;
      const dividerIdx = listItems.findIndex(
        (r) => r.kind === "timeline" && r.entry.id === DIVIDER_ID,
      );
      if (dividerIdx < 0) return;
      const minVisibleIdx = viewableItems.reduce(
        (acc, v) => (v.index != null && v.index < acc ? v.index : acc),
        Number.POSITIVE_INFINITY,
      );
      if (minVisibleIdx > dividerIdx) {
        dividerScrolledPastRef.current = true;
      }
    },
    [dividerAnchorId, listItems, openQuestions.length, emitOffscreenQuestion],
  );
  // FlashList v2 captures `viewabilityConfigCallbackPairs` at mount —
  // "Changing viewabilityConfig on the fly is not supported." So we wrap
  // the handler in a stable ref-backed forwarder and pass a frozen pairs
  // array. The inner closure still updates with deps (dividerAnchorId,
  // dataWithDivider), but the prop identity FlashList sees is stable.
  const handlerRef = useRef(handleViewableItemsChanged);
  useEffect(() => {
    handlerRef.current = handleViewableItemsChanged;
  }, [handleViewableItemsChanged]);
  const stableViewabilityHandler = useCallback(
    (info: { viewableItems: ViewToken[] }) => handlerRef.current(info),
    [],
  );
  const viewabilityCallbackPairs = useRef([
    {
      viewabilityConfig,
      onViewableItemsChanged: stableViewabilityHandler,
    },
  ]);

  // On unmount, mark the issue's timeline as "viewed up to now" if the
  // user has either (a) scrolled past the divider or (b) had no divider
  // because everything was already older than their previous visit.
  // Otherwise leave the snapshot alone so a next visit preserves the
  // "where I was" line.
  const markViewed = useLastViewedStore((s) => s.markViewed);
  useEffect(() => {
    const issueId = issue.id;
    return () => {
      if (!dividerAnchorId || dividerScrolledPastRef.current) {
        markViewed(issueId);
      }
    };
    // We intentionally bind the cleanup to the issueId-snapshot only —
    // re-running on `dividerAnchorId` changes would lose the original
    // anchor's "scrolled past" state if WS extended the timeline mid-read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue.id]);

  // The rectangle the description's flash should cover: the segment holding the
  // active find hit, in the coordinate space of the description block's wrapper
  // (which is what `absolute` inside that wrapper resolves against). The ref
  // already stores wrapper-relative coordinates, so this is a direct read — the
  // block's own offset is never added here.
  //
  // Zero when the target is the title, when the description is not being
  // flashed, or when the segment has not been measured — and a zero-height
  // overlay draws nothing, so no stale rectangle can linger over the block.
  const descriptionFlashRect = useMemo(() => {
    if (!findHeaderFlash || !isDescriptionFindTarget(findHeaderFlash)) {
      return { top: 0, left: 0, right: 0, height: 0 };
    }
    const rect = measuredSegmentRectsRef.current.get(
      descriptionTargetIndex(findHeaderFlash),
    );
    if (!rect || rect.height <= 0) {
      return { top: 0, left: 0, right: 0, height: 0 };
    }
    return { top: rect.top, left: 0, right: 0, height: rect.height };
  }, [findHeaderFlash]);

  const onDescriptionLayout = useCallback((e: LayoutChangeEvent) => {
    measuredHeaderTopsRef.current.description = e.nativeEvent.layout.y;
  }, []);

  const onSegmentLayout = useCallback((report: MarkdownSegmentLayout) => {
    measuredSegmentRectsRef.current.set(report.index, {
      top: report.top,
      height: report.height,
    });
  }, []);

  const onListLayout = useCallback((e: LayoutChangeEvent) => {
    viewportHeightRef.current = e.nativeEvent.layout.height;
  }, []);

  const ListHeader = (
    activeWindow.includeHeader ? (
      <TimelineListHeader
        issue={issue}
        onUnmarkDuplicate={onUnmarkDuplicate}
        unmarkingDuplicate={unmarkingDuplicate}
        findHeaderFlash={findHeaderFlash}
        onDescriptionLayout={onDescriptionLayout}
        onSegmentLayout={onSegmentLayout}
        descriptionFlashRect={descriptionFlashRect}
        wsSlug={wsSlug}
        onOpenTree={onOpenTree}
      />
    ) : (
      <OlderTimelineHeader
        olderCount={activeWindow.start}
        issueTitle={issue.title}
        onLoadOlder={handleLoadOlderManual}
        onJumpToTop={onJumpToTop}
      />
    )
  );

  const remainingNewerCount = Math.max(
    0,
    dataWithDivider.length - activeWindow.end,
  );
  const ListFooter =
    remainingNewerCount > 0 ? (
      <NewerTimelineFooter
        newerCount={remainingNewerCount}
        onLoadNewer={handleLoadNewerManual}
        onJumpToBottom={onJumpToNew}
      />
    ) : null;

  // Stable key per `(issue.id, epoch)`: NEVER changes during SWR revalidation,
  // WS appends, or lazy window expansion — eliminating the full FlashList
  // unmount/remount jump that previously occurred when `hasData` flipped.
  const flashListKey = `${issue.id}:${activeWindowState.epoch}`;

  const renderItem = useCallback(
    ({ item }: { item: TimelineListItem }) => {
      switch (item.kind) {
        case "subissue-header":
          return (
            <IssueChildrenHeader
              issueId={issue.id}
              wsSlug={wsSlug}
              onOpenTree={onOpenTree}
            />
          );
        case "subissue-stage":
          return <SubIssueStageHeader stage={item.stage} />;
        case "subissue-row":
          return (
            <VirtualizedSubIssueRow
              child={item.child}
              wsSlug={wsSlug}
              wsId={wsId}
              childProgress={childProgress?.[item.child.id]}
              sectionSelectionMode={sectionSelectionMode}
            />
          );
        case "meta-sections":
          return (
            <TimelineMetaSections
              issue={issue}
              entries={entries}
              deliverableSource={deliverableSource}
              subIssueCount={subIssues ? subIssues.length : null}
              timelineLoading={timelineLoading}
              handoffFoldCount={
                autoFoldAgentHandoffs
                  ? handoffSummary.allFoldableIds.length
                  : 0
              }
              handoffFoldedNowCount={handoffSummary.foldedNowCount}
              onToggleAllHandoffs={() => {
                if (handoffSummary.foldedNowCount === 0) {
                  collapseAllHandoffs(issue.id);
                } else {
                  expandAllHandoffs(issue.id, handoffSummary.allFoldableIds);
                }
              }}
              onJumpToPinnedComment={onJumpToPinnedComment}
              onShowToast={onShowToast}
            />
          );
        case "comment-resolved-bar": {
          const rowGapClass = item.isFirstTimeline ? undefined : "mt-3";
          return (
            <View className={rowGapClass}>
              <VirtualizedResolvedThreadBar
                entry={item.entry}
                replies={item.replies}
                issueId={issue.id}
              />
            </View>
          );
        }
        case "comment-fold-bar":
          return (
            <VirtualizedCommentsFoldBar
              rootId={item.rootId}
              replies={item.replies}
              issueId={issue.id}
              hasBottomSibling={item.hasBottomSibling}
              rootResolved={item.rootResolved}
            />
          );
        case "comment-handoff-fold-bar":
          return (
            <VirtualizedHandoffFoldBar
              summary={item.summary}
              position={item.position}
              rootResolved={item.rootResolved}
              onExpand={() =>
                setHandoffsExpanded(issue.id, item.commentIds, true)
              }
            />
          );
        case "comment-handoff-collapse-bar":
          return (
            <VirtualizedHandoffCollapseBar
              summary={item.summary}
              position={item.position}
              rootResolved={item.rootResolved}
              onCollapse={() =>
                setHandoffsExpanded(issue.id, item.commentIds, false)
              }
            />
          );
        case "top-handoff-fold-bar": {
          const rowGapClass = item.isFirstTimeline ? undefined : "mt-3";
          return (
            <View className={rowGapClass}>
              <MobileTopLevelHandoffFoldBar
                summary={item.summary}
                onExpand={() =>
                  setHandoffsExpanded(issue.id, item.commentIds, true)
                }
              />
            </View>
          );
        }
        case "top-handoff-collapse-bar": {
          const rowGapClass = item.isFirstTimeline ? undefined : "mt-3";
          return (
            <View className={rowGapClass}>
              <MobileTopLevelHandoffCollapseBar
                summary={item.summary}
                onCollapse={() =>
                  setHandoffsExpanded(issue.id, item.commentIds, false)
                }
              />
            </View>
          );
        }
        case "comment-part": {
          const rowGapClass =
            item.isRoot && !item.isFirstTimeline ? "mt-3" : undefined;
          return (
            <View className={rowGapClass}>
              <VirtualizedCommentPart
                entry={item.entry}
                rootEntry={item.rootEntry}
                issueId={issue.id}
                issueIdentifier={issue.identifier}
                position={item.position}
                isRoot={item.isRoot}
                rootResolved={item.rootResolved}
                threadResolved={item.threadResolved}
                rootFolded={item.rootFolded}
                isResolutionReply={item.isResolutionReply}
                visibleReplyCount={item.visibleReplyCount}
                highlighted={highlightedId === item.entry.id}
              />
            </View>
          );
        }
        case "timeline": {
          const rowGapClass = item.isFirstTimeline ? undefined : "mt-3";
          if (item.entry.id === DIVIDER_ID) {
            return (
              <View className={rowGapClass}>
                <UnreadDivider />
              </View>
            );
          }
          return (
            <View className={rowGapClass}>
              <ActivityRow entry={item.entry} highlighted={highlightedId === item.entry.id} />
            </View>
          );
        }
      }
    },
    [
      issue,
      entries,
      deliverableSource,
      subIssues,
      timelineLoading,
      wsSlug,
      wsId,
      onOpenTree,
      onShowToast,
      childProgress,
      sectionSelectionMode,
      highlightedId,
      autoFoldAgentHandoffs,
      handoffSummary,
      setHandoffsExpanded,
      expandAllHandoffs,
      collapseAllHandoffs,
      onJumpToPinnedComment,
    ],
  );

  // Stationary initial loading shell: when cold-opening an issue without cached
  // timeline entries, wait for the timeline response before mounting FlashList.
  // Mounting FlashList at y=0 and then remounting it at the bottom when data
  // arrives was the primary cause of visible loading jumps on long issues.
  if (entries === undefined && timelineLoading) {
    return (
      <View className="flex-1 bg-background">
        <View className="px-4 pt-3 pb-2 border-b border-border/60">
          <Text
            className="text-body font-semibold text-foreground"
            numberOfLines={2}
          >
            {issue.title}
          </Text>
        </View>
        <View className="flex-1 items-center justify-center gap-2 px-6">
          <ActivityIndicator />
          <Text className="text-caption text-muted-foreground">
            {t("timeline.loadingComments")}
          </Text>
        </View>
      </View>
    );
  }

  const effectiveShowJumpTop =
    showJumpTopFab || !activeWindow.includeHeader || activeWindow.start > 0;
  const effectiveShowJumpBottom =
    showJumpFab || remainingNewerCount > 0;

  return (
    <TimelineSharedProvider
      issueId={issue.id}
      issueIdentifier={issue.identifier}
      issueAttachments={issueAttachments}
    >
    <ImageSequenceProvider
      getBlocks={getImageBlocks}
      blocksVersion={imageBlocksVersion}
    >
    <View className="flex-1">
      {/* Android native selection owns body touches. Do not enable an
          ancestor tap responder that clears the mode on selection touches. */}
    {Platform.OS === "android" && selectingId ? (
      <View className="flex-row items-center gap-2 px-3 py-2 bg-muted">
        <Text className="flex-1 text-caption text-muted-foreground" accessibilityLiveRegion="polite">
          {t("menu.selectTextHint")}
        </Text>
        <Button variant="ghost" onPress={() => useCommentSelectStore.getState().clear()}>
          <Text>{t("common.done")}</Text>
        </Button>
      </View>
    ) : null}
      <Pressable
        onPress={
          selectingId
            ? () => useCommentSelectStore.getState().clear()
            : undefined
        }
        disabled={Platform.OS === "android" || !selectingId}
        style={{ flex: 1 }}
      >
      <FlashList
        key={flashListKey}
        ref={listRef}
        data={listItems}
        keyExtractor={extractListItemKey}
        ListHeaderComponent={ListHeader}
        ListFooterComponent={ListFooter}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={
          activeWindow.startFromBottom ? MVCP_DEEP_LINK : MVCP_NORMAL
        }
        onStartReached={
          activeWindow.start > 0 ? handleLoadOlderOnScroll : undefined
        }
        onStartReachedThreshold={0.3}
        onEndReached={
          remainingNewerCount > 0 ? handleLoadNewerOnScroll : undefined
        }
        onEndReachedThreshold={0.4}
        drawDistance={280}
        maxItemsInRecyclePool={8}
        renderItem={renderItem}
        getItemType={getListItemType}
        onScroll={handleScroll}
        onLayout={onListLayout}
        onScrollBeginDrag={() => {
          if (Platform.OS !== "android") useCommentSelectStore.getState().clear();
        }}
        onMomentumScrollBegin={() => {
          if (Platform.OS !== "android") useCommentSelectStore.getState().clear();
        }}
        viewabilityConfigCallbackPairs={viewabilityCallbackPairs.current}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        contentContainerStyle={LIST_CONTENT_STYLE}
      />
      </Pressable>
      {newCount > 0 ? (
        <NewCommentChip count={newCount} onPress={onJumpToNew} />
      ) : null}
      <ScrollJumpControl
        showJumpToTop={effectiveShowJumpTop}
        showJumpToBottom={effectiveShowJumpBottom}
        onJumpToTop={onJumpToTop}
        onJumpToBottom={onJumpToNew}
        jumpToTopLabel={t("a11y.jumpToTop")}
        jumpToBottomLabel={t("a11y.jumpToBottom")}
      />
    </View>
    </ImageSequenceProvider>
    </TimelineSharedProvider>
  );
}

/**
 * Compact, fixed-height header shown above tail-windowed long issues while
 * older entries are still collapsed above. Contains zero async queries and
 * zero variable-height markdown so it cannot cause layout shifts during load.
 */
const OlderTimelineHeader = memo(function OlderTimelineHeader({
  olderCount,
  issueTitle,
  onLoadOlder,
  onJumpToTop,
}: {
  olderCount: number;
  issueTitle: string;
  onLoadOlder: () => void;
  onJumpToTop: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  return (
    <View className="px-4 pt-3 pb-2 gap-2">
      <View className="flex-row items-center justify-between gap-2 rounded-xl border border-border bg-surface-1 px-3 py-2">
        <Text
          className="flex-1 text-caption font-medium text-foreground"
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {issueTitle}
        </Text>
        <Pressable
          onPress={onJumpToTop}
          hitSlop={8}
          className="flex-row items-center gap-1 rounded-md bg-secondary px-2 py-1 active:opacity-70"
          accessibilityRole="button"
          accessibilityLabel={t("timeline.viewDetailsTop")}
        >
          <Ionicons
            name="arrow-up-outline"
            size={12}
            color={palette.foreground}
          />
          <Text className="text-micro font-medium text-foreground">
            {t("timeline.viewDetailsTop")}
          </Text>
        </Pressable>
      </View>
      <Pressable
        onPress={onLoadOlder}
        className="flex-row items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 py-2.5 px-3 active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t("timeline.loadOlderCount", { count: olderCount })}
      >
        <Ionicons
          name="chevron-up"
          size={14}
          color={palette.mutedForeground}
        />
        <Text className="text-caption font-medium text-muted-foreground">
          {t("timeline.loadOlderCount", { count: olderCount })}
        </Text>
      </Pressable>
    </View>
  );
});

/**
 * Compact footer shown below a head/around lazy window when newer entries
 * remain below. Tapping loads the next slice or jumps straight to latest.
 */
const NewerTimelineFooter = memo(function NewerTimelineFooter({
  newerCount,
  onLoadNewer,
  onJumpToBottom,
}: {
  newerCount: number;
  onLoadNewer: () => void;
  onJumpToBottom: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  return (
    <View className="px-4 pt-3 pb-2 flex-row items-center gap-2">
      <Pressable
        onPress={onLoadNewer}
        className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 py-2.5 px-3 active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t("timeline.loadNewerCount", { count: newerCount })}
      >
        <Ionicons
          name="chevron-down"
          size={14}
          color={palette.mutedForeground}
        />
        <Text className="text-caption font-medium text-muted-foreground">
          {t("timeline.loadNewerCount", { count: newerCount })}
        </Text>
      </Pressable>
      <Pressable
        onPress={onJumpToBottom}
        className="flex-row items-center gap-1 rounded-xl bg-primary px-3 py-2.5 active:opacity-80"
        accessibilityRole="button"
        accessibilityLabel={t("timeline.jumpToLatest")}
      >
        <Ionicons
          name="arrow-down"
          size={13}
          color={palette.primaryForeground}
        />
        <Text className="text-caption font-semibold text-primary-foreground">
          {t("timeline.jumpToLatest")}
        </Text>
      </Pressable>
    </View>
  );
});

const TimelineListHeader = memo(function TimelineListHeader({
  issue,
  onUnmarkDuplicate,
  unmarkingDuplicate,
  findHeaderFlash,
  onDescriptionLayout,
  onSegmentLayout,
  descriptionFlashRect,
  wsSlug,
  onOpenTree,
}: {
  issue: Issue;
  onUnmarkDuplicate?: () => void;
  unmarkingDuplicate?: boolean;
  findHeaderFlash: string | null;
  onDescriptionLayout: (e: LayoutChangeEvent) => void;
  onSegmentLayout: (report: MarkdownSegmentLayout) => void;
  descriptionFlashRect: { top: number; left: number; right: number; height: number };
  wsSlug?: string;
  onOpenTree?: () => void;
}) {
  return (
    <View>
      {onUnmarkDuplicate ? (
        <IssueDuplicateBanner
          issue={issue}
          onUnmark={onUnmarkDuplicate}
          unmarking={unmarkingDuplicate}
        />
      ) : null}
      <IssueSourceContextBanner issue={issue} />
      <IssueHeaderCard
        issue={issue}
        titleHighlighted={findHeaderFlash === FIND_TARGET_TITLE}
      />
      <View onLayout={onDescriptionLayout}>
        <IssueDescription
          issueId={issue.id}
          description={issue.description}
          onSegmentLayout={onSegmentLayout}
        />
        <HighlightOverlay
          active={findHeaderFlash !== null && isDescriptionFindTarget(findHeaderFlash)}
          className="absolute rounded-lg border-2 border-brand/50 bg-brand/5"
          style={descriptionFlashRect}
        />
      </View>
      <IssueReactionRow issue={issue} />
      <IssueParentSection
        issue={issue}
        wsSlug={wsSlug}
        onOpenTree={onOpenTree}
      />
    </View>
  );
});

const TimelineMetaSections = memo(function TimelineMetaSections({
  issue,
  entries,
  deliverableSource,
  subIssueCount,
  timelineLoading,
  handoffFoldCount,
  handoffFoldedNowCount,
  onToggleAllHandoffs,
  onJumpToPinnedComment,
  onShowToast,
}: {
  issue: Issue;
  entries: TimelineEntry[] | undefined;
  deliverableSource: DownloadSource;
  subIssueCount: number | null;
  timelineLoading: boolean;
  handoffFoldCount: number;
  handoffFoldedNowCount: number;
  onToggleAllHandoffs: () => void;
  onJumpToPinnedComment: (commentId: string) => void;
  onShowToast?: (toast: Omit<ActionToastState, "key">) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  // Computed lazily ONLY when the meta-sections FlashList item actually mounts
  // (below sub-issues) and WeakMap-cached by `entries` reference.
  const deliverableFiles = useMemo(
    () =>
      getCachedDeliverableFiles(entries, () =>
        collectDeliverableFiles(entries ?? []),
      ),
    [entries],
  );
  const pinnedComments = useMemo(
    () => selectPinnedComments(entries),
    [entries],
  );
  return (
    <View className="mb-1">
      <IssueRelationsSection issue={issue} />
      <IssueDuplicatesSection issueId={issue.id} />
      <PullRequestList issueId={issue.id} identifier={issue.identifier} />
      <IssueEnvironmentsSection issueId={issue.id} />
      <IssueAppsSection issueId={issue.id} />
      <DeliverablesSection
        files={deliverableFiles}
        identifier={issue.identifier}
        entries={entries}
        source={deliverableSource}
      />
      <QuickActionsSection issueId={issue.id} />
      <WakeupsSection
        issueId={issue.id}
        closed={isClosedIssue(issue)}
        defaultAgentId={
          issue.assignee_type === "agent"
            ? (issue.assignee_id ?? undefined)
            : undefined
        }
        onNotify={onShowToast}
      />
      <IssueDetailsSection issue={issue} />
      <IssueMetadataSection metadata={issue.metadata} />
      <View className="px-4 pt-4 pb-2 border-t border-border">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="text-caption uppercase tracking-wider text-muted-foreground font-medium">
            {t("timeline.activity")}
          </Text>
          <View className="flex-row items-center gap-2">
            {handoffFoldCount > 0 ? (
              <Pressable
                onPress={onToggleAllHandoffs}
                accessibilityRole="button"
                className="flex-row items-center gap-1 rounded-md px-2 py-1 active:bg-secondary"
              >
                <Ionicons
                  name={
                    handoffFoldedNowCount === 0
                      ? "eye-off-outline"
                      : "eye-outline"
                  }
                  size={13}
                  color={palette.mutedForeground}
                />
                <Text className="text-caption text-muted-foreground">
                  {handoffFoldedNowCount === 0
                    ? t("handoffFold.hideAll")
                    : handoffFoldedNowCount < handoffFoldCount
                      ? t("handoffFold.showRemaining", {
                          count: handoffFoldedNowCount,
                        })
                      : t("handoffFold.showAll", {
                          count: handoffFoldedNowCount,
                        })}
                </Text>
              </Pressable>
            ) : null}
            <SubscriptionControl
              issueId={issue.id}
              childCount={subIssueCount}
              onNotify={onShowToast}
            />
          </View>
        </View>
      </View>
      {pinnedComments.length > 0 ? (
        <PinnedCommentsBar
          comments={pinnedComments}
          onJump={onJumpToPinnedComment}
        />
      ) : null}
      {timelineLoading && (!entries || entries.length === 0) ? (
        <View className="py-6 items-center">
          <ActivityIndicator />
        </View>
      ) : null}
    </View>
  );
});

const SubIssueStageHeader = memo(function SubIssueStageHeader({
  stage,
}: {
  stage: number;
}) {
  const { t } = useTranslation();
  return (
    <View className="px-4 pt-2 pb-1">
      <Text className="text-caption font-medium text-muted-foreground">
        {t("timeline.stage", { stage })}
      </Text>
    </View>
  );
});

const VirtualizedSubIssueRow = memo(function VirtualizedSubIssueRow({
  child,
  wsSlug,
  wsId,
  childProgress,
  sectionSelectionMode,
}: {
  child: Issue;
  wsSlug: string | undefined;
  wsId: string | null;
  childProgress: ChildProgress | undefined;
  sectionSelectionMode: boolean;
}) {
  const queryClient = useQueryClient();
  const selected = useIssueBatchSelectionStore((s) =>
    s.selectedIds.has(child.id),
  );
  const enterSelection = useIssueBatchSelectionStore((s) => s.enterSelection);
  const toggleSelection = useIssueBatchSelectionStore((s) => s.toggle);

  const onPress = useCallback(() => {
    if (sectionSelectionMode) {
      toggleSelection(child.id);
      return;
    }
    if (wsSlug) router.push(`/${wsSlug}/issue/${child.id}`);
  }, [sectionSelectionMode, toggleSelection, child.id, wsSlug]);

  const onLongPress = useCallback(
    () => enterSelection(child.id),
    [enterSelection, child.id],
  );
  const onPressStatus = useCallback(
    () => openIssuePicker("status", child, wsSlug, wsId, queryClient),
    [child, wsSlug, wsId, queryClient],
  );
  const onPressAssignee = useCallback(
    () => openIssuePicker("assignee", child, wsSlug, wsId, queryClient),
    [child, wsSlug, wsId, queryClient],
  );
  const onPressDueDate = useCallback(
    () => openIssuePicker("due-date", child, wsSlug, wsId, queryClient),
    [child, wsSlug, wsId, queryClient],
  );

  return (
    <IssueRow
      issue={child}
      showStatus
      childProgress={childProgress}
      selectionMode={sectionSelectionMode}
      selected={selected}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressStatus={onPressStatus}
      onPressAssignee={onPressAssignee}
      onPressDueDate={onPressDueDate}
      dueDate={child.due_date}
    />
  );
});

/**
 * Horizontal rule + "New" pill spanning the row width. Drawn between the
 * last entry the user had seen on their previous visit and the first one
 * they haven't. Mirrors Slack / iMessage / Things' "unread divider"
 * idiom — a passive visual mark, not interactive (no tap-to-dismiss; it
 * disappears the next time the user scrolls past and unmounts the screen).
 */
function UnreadDivider() {
  const { t } = useTranslation();
  return (
    <View className="flex-row items-center gap-2 px-4">
      <View className="flex-1 h-px bg-destructive/40" />
      <Text className="text-micro uppercase tracking-wider font-medium text-destructive">
        {t("timeline.new")}
      </Text>
      <View className="flex-1 h-px bg-destructive/40" />
    </View>
  );
}

/**
 * Floating "↓ N new" chip pinned above the composer area. Surfaces WS
 * arrivals the user can't currently see because they're scrolled up.
 * Tap → smooth scrollToEnd + reset counter. Reaching the bottom by hand
 * also clears it (see handleScroll above).
 *
 * Positioned absolute bottom-center inside the parent <View flex-1> wrap;
 * doesn't overlap content because the timeline's `contentContainer`
 * already has its own bottom padding for breathing room above the
 * composer hand-off.
 */
function NewCommentChip({
  count,
  onPress,
}: {
  count: number;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const fg = palette.primaryForeground;
  const messages = t(count === 1 ? "comment.message" : "comment.messages");
  return (
    <Pressable
      onPress={onPress}
      className="absolute bottom-3 self-center px-3.5 py-1.5 rounded-full bg-primary active:opacity-80 flex-row items-center gap-1.5"
      accessibilityRole="button"
      accessibilityLabel={t("timeline.jumpToNew", { count, messages })}
      style={{
        // shadow comes from system, not Tailwind — keeps the chip readable
        // against either light or dark timeline content beneath.
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.18,
        shadowRadius: 6,
        elevation: 4,
      }}
    >
      <Ionicons name="arrow-down" size={14} color={fg} />
      <Text className="text-caption font-semibold text-primary-foreground">
        {t("timeline.newCount", { count })}
      </Text>
    </Pressable>
  );
}
