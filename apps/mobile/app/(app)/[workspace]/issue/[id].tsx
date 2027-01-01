/**
 * Issue detail screen.
 *
 * Read-mostly timeline with an inline comment composer pinned to the
 * bottom (`<InlineCommentComposer>`). The composer is a single
 * `<TextInput>` + mention suggestion bar — no modal route, no toolbar,
 * no draft persistence. Sticks to the keyboard via `KeyboardStickyView`.
 *
 * Header note: the parent _layout.tsx already declares the `issue/[id]`
 * Stack.Screen with title "Issue". We override that here once the data
 * lands so the navigation bar shows `MUL-123` (Linear-style).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import type { Attachment, InboxItem, Issue } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { RefreshErrorBanner } from "@/components/ui/refresh-error-banner";
import { ActionToast, type ActionToastState } from "@/components/ui/action-toast";
import { InboxSnoozeSheet } from "@/components/inbox/inbox-snooze-sheet";
import {
  findCachedIssueInQueries,
  isTerminalResourceError,
} from "@/lib/network-resilience";
import { HeaderSearchButton } from "@/components/ui/header-search-button";
import { TimelineList } from "@/components/issue/timeline-list";
import { BatchActionBar } from "@/components/issue/batch-action-bar";
import {
  AgentHeaderBadge,
  useIssueAgentBadgePresent,
} from "@/components/issue/agent-header-badge";
import {
  IssueWakeupHeaderBadge,
  useIssueWakeupBadgePresent,
} from "@/components/issue/issue-wakeup-header-badge";
import {
  planHeaderActions,
  type HeaderActionKey,
} from "@/lib/issue-header-actions";
import { InlineCommentComposer } from "@/components/issue/inline-comment-composer";
import { IssueAppRequests } from "@/components/apps/app-requests";
import { OpenQuestionJumpPill } from "@/components/issue/open-question-pill";
import {
  HIDDEN_OFFSCREEN_QUESTION,
  type OffscreenOpenQuestionState,
} from "@/lib/offscreen-open-question";
import { actorNameText } from "@/lib/actor-name-state";
import {
  issueDetailOptions,
  issueKeys,
  issueTimelineOptions,
  issueChildrenOptions,
} from "@/data/queries/issues";
import { useDeleteIssue, useUpdateIssueRelations, useUnmarkDuplicate } from "@/data/mutations/issues";
import {
  cachedIssueSnoozedUntil,
  useArchiveInbox,
  useSnoozeInboxIssue,
  useUnarchiveInbox,
  useUnsnoozeInboxIssue,
} from "@/data/mutations/inbox";
import {
  findSnoozedInboxIssue,
  inboxKeys,
  snoozedInboxOptions,
} from "@/data/queries/inbox";
import { memberListOptions } from "@/data/queries/members";
import { formatSnoozeTime } from "@/lib/snooze-time";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { pinListOptions } from "@/data/queries/pins";
import { useCreatePin, useDeletePin } from "@/data/mutations/pins";
import { useIssueUnread } from "@/data/queries/issue-unread";
import {
  useMarkIssueRead,
  useMarkIssueUnread,
} from "@/data/mutations/issue-unread";
import { useMarkIssueReadWhileViewing } from "@/lib/use-mark-issue-read-while-viewing";
import { useMarkIssueInboxReadWhileViewing } from "@/lib/use-mark-issue-inbox-read-while-viewing";
import { useAuthStore } from "@/data/auth-store";
import { useIssueRealtime } from "@/data/realtime/use-issue-realtime";
import { useWorkspaceStore } from "@/data/workspace-store";
import { githubKeys } from "@/data/queries/github";
import { getInboxArchiveMode } from "@/lib/inbox-display";
import { getDisplayBaseUrl, getWebBaseUrl } from "@/data/server-config";
import {
  readIssueSnapshotSync,
  scheduleWriteIssueSnapshot,
} from "@/data/disk-cache";
import { pickLatestWorkDir } from "@/lib/workdir-path";
import { useCreateSubIssue } from "@/lib/use-create-sub-issue";
import { api } from "@/data/api";
import { ActionSheet } from "@/lib/action-sheet";
import { useViewedIssuesStore } from "@/data/viewed-issues-store";
import { useCommentSelectStore } from "@/data/comment-select-store";
import { useReplyTargetStore } from "@/data/stores/reply-target-store";
import { ThreadNavSheet } from "@/components/issue/thread-nav-sheet";
import { IssueTreeModal } from "@/components/issue/issue-tree-modal";
import { FindBar } from "@/components/issue/find-bar";
import {
  collectSearchables,
  findCounter,
  findInTimeline,
  matchTarget,
  stepMatch,
  type FindMatch,
} from "@/lib/issue-find";
import { createLazyFindIndex } from "@/lib/lazy-find-index";
import { activityBlockIndex } from "@/lib/activity-search";
import { useActorLookup } from "@/data/use-actor-name";
import { useStatusLabel } from "@/lib/status-options";
import { resolveCatalogState } from "@/lib/catalog-state";
import { showMarkDuplicateAction } from "@/lib/issue-duplicates";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";

/** No matches, as a shared frozen value: handing a fresh `[]` to a `useMemo`
 *  consumer on every keystroke would defeat its dependency check. */
const NO_MATCHES: readonly FindMatch[] = Object.freeze([]);

/** Labels for header controls that moved into the overflow menu. */
type FoldableActionKey =
  | "archive"
  | "threadNav"
  | "find"
  | "agentBadge"
  | "wakeupBadge";

const FOLDED_ACTION_LABEL: Record<
  FoldableActionKey,
  (
    t: (id: string) => string,
    archiveMode: "archive" | "unarchive" | null,
  ) => string
> = {
  threadNav: (t) => t("threadNav.open"),
  find: (t) => t("detail.find.placeholder"),
  agentBadge: (t) => t("runsTimeline.title"),
  wakeupBadge: (t) => t("wakeups.wait.open"),
  archive: (t, archiveMode) =>
    t(
      archiveMode === "unarchive"
        ? "inbox.detail.unarchive"
        : "inbox.detail.archive",
    ),
};

/** Only actions with an overflow equivalent may fold. */
function isFoldableAction(key: HeaderActionKey): key is FoldableActionKey {
  return (
    key === "archive" ||
    key === "threadNav" ||
    key === "find" ||
    key === "agentBadge" ||
    key === "wakeupBadge"
  );
}

export default function IssueDetail() {
  // `highlight` + `h` come from inbox deep-link (apps/mobile/app/(app)/
  // [workspace]/(tabs)/inbox.tsx). `highlight` is the target comment id;
  // `h` is a per-tap nonce so re-tapping the same row re-fires the
  // scroll-and-flash effect. `inbox` / `inboxView` / `inboxItemId` carry the
  // inbox origin so the header can offer the Archive / Unarchive toggle
  // (reversed by the view the row was read in) — see onPressItem in
  // (tabs)/inbox.tsx.
  const {
    id,
    workspace: wsSlug,
    highlight,
    highlightRequest,
    h,
    inbox,
    inboxView,
    inboxItemId,
  } = useLocalSearchParams<{
    id: string;
    workspace: string;
    highlight?: string;
    highlightRequest?: string;
    h?: string;
    inbox?: string;
    inboxView?: string;
    inboxItemId?: string;
  }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const qc = useQueryClient();
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();

  // Thread navigator. The target id rides with a nonce because picking the
  // same thread twice must re-fire the scroll — same reason the inbox
  // deep-link carries `h`.
  const [threadNavOpen, setThreadNavOpen] = useState(false);
  const [treeModalOpen, setTreeModalOpen] = useState(false);
  const onOpenTree = useCallback(() => setTreeModalOpen(true), []);
  const [jumpTarget, setJumpTarget] = useState<{
    id: string;
    nonce: string;
  } | null>(null);
  const onJumpToThread = useCallback((threadId: string) => {
    setJumpTarget({ id: threadId, nonce: String(Date.now()) });
  }, []);
  const [offscreenQuestion, setOffscreenQuestion] =
    useState<OffscreenOpenQuestionState>(HIDDEN_OFFSCREEN_QUESTION);
  const onJumpToOpenQuestion = useCallback(() => {
    if (offscreenQuestion.target) {
      onJumpToThread(offscreenQuestion.target.id);
    }
  }, [offscreenQuestion.target, onJumpToThread]);

  // ── In-page find (web's Cmd/Ctrl+F) ───────────────────────────────────
  // State lives here rather than in a hook so the search itself stays a pure
  // function (`lib/issue-find.ts`) that the Node vitest lane can pin, and so
  // the header button and the bar share one owner. The match set is derived
  // from the timeline query further down — see `searchables` there.
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [activeMatch, setActiveMatch] = useState(-1);

  // Synchronous SWR disk hydration: when cold-opening a previously viewed
  // issue (e.g. MYS-2293 with 1,597 timeline entries), seed TanStack Query
  // with `initialDataUpdatedAt: 0` so the full issue paints immediately while
  // a background network revalidation refreshes any new server updates.
  const diskSnapshot = useMemo(() => {
    if (!wsId || !id) return null;
    const hasMemoryDetail =
      qc.getQueryData(issueKeys.detail(wsId, id)) !== undefined;
    const hasMemoryTimeline =
      qc.getQueryData(issueKeys.timeline(wsId, id)) !== undefined;
    if (hasMemoryDetail && hasMemoryTimeline) return null;
    return readIssueSnapshotSync(getDisplayBaseUrl(), wsId, id);
  }, [qc, wsId, id]);

  useEffect(() => {
    if (!wsId || !id || !diskSnapshot?.attachments) return;
    if (qc.getQueryData(issueKeys.attachments(wsId, id)) === undefined) {
      qc.setQueryData(
        issueKeys.attachments(wsId, id),
        diskSnapshot.attachments,
        { updatedAt: 0 },
      );
    }
  }, [qc, wsId, id, diskSnapshot]);

  const cachedListIssue = useMemo(() => {
    if (!wsId || !id || diskSnapshot?.issue) return undefined;
    if (qc.getQueryData(issueKeys.detail(wsId, id)) !== undefined) {
      return undefined;
    }
    return findCachedIssueInQueries(qc, wsId, id);
  }, [qc, wsId, id, diskSnapshot]);

  const initialIssue = diskSnapshot?.issue ?? cachedListIssue;

  const detail = useQuery({
    ...issueDetailOptions(wsId, id),
    ...(initialIssue
      ? { initialData: initialIssue, initialDataUpdatedAt: 0 }
      : {}),
  });
  const timeline = useQuery({
    ...issueTimelineOptions(wsId, id),
    ...(diskSnapshot?.timeline
      ? { initialData: diskSnapshot.timeline, initialDataUpdatedAt: 0 }
      : {}),
  });
  // Thread navigator's read state. `timeline.data === []` cannot tell "still
  // loading" from "this issue has no comments", and picking "no threads" from
  // a pending read would assert an absence that was never observed.
  const timelineState = resolveCatalogState({
    items: timeline.data,
    isPending: timeline.isPending,
    isError: timeline.isError,
  });
  const children = useQuery({
    ...issueChildrenOptions(wsId, id),
    ...(diskSnapshot?.children
      ? { initialData: diskSnapshot.children, initialDataUpdatedAt: 0 }
      : {}),
  });

  // Seed identifier lookup cache with the current issue + its direct children
  // so comments referencing this issue or its sub-issues resolve synchronously
  // in `<Markdown>` with zero network roundtrips and zero post-mount re-layout.
  useEffect(() => {
    if (!wsId) return;
    if (detail.data?.identifier) {
      const key = issueKeys.identifier(wsId, detail.data.identifier);
      if (qc.getQueryData(key) === undefined) {
        qc.setQueryData(key, detail.data);
      }
    }
    if (children.data) {
      for (const child of children.data) {
        if (!child.identifier) continue;
        const key = issueKeys.identifier(wsId, child.identifier);
        if (qc.getQueryData(key) === undefined) {
          qc.setQueryData(key, child);
        }
      }
    }
  }, [wsId, detail.data, children.data, qc]);

  // Debounced background persistence once fresh server data lands so cold
  // starts hit the disk SWR snapshot without ever blocking render or scroll.
  useEffect(() => {
    if (!wsId || !id || !detail.data) return;
    const hasFresh =
      detail.dataUpdatedAt > 0 ||
      timeline.dataUpdatedAt > 0 ||
      children.dataUpdatedAt > 0;
    if (!hasFresh) return;
    const baseUrl = getDisplayBaseUrl();
    if (!baseUrl) return;
    const attachments = qc.getQueryData<Attachment[]>(
      issueKeys.attachments(wsId, id),
    );
    const stamp = `${detail.dataUpdatedAt}:${timeline.dataUpdatedAt}:${children.dataUpdatedAt}:${attachments?.length ?? 0}`;
    scheduleWriteIssueSnapshot(
      baseUrl,
      wsId,
      id,
      {
        issue: detail.data,
        timeline: timeline.data,
        children: children.data,
        attachments,
      },
      stamp,
    );
  }, [
    wsId,
    id,
    qc,
    detail.data,
    detail.dataUpdatedAt,
    timeline.data,
    timeline.dataUpdatedAt,
    children.data,
    children.dataUpdatedAt,
  ]);

  // In-page find, derived from the issue read. The searchable set is rebuilt
  // only when the issue record or the timeline changes — a keystroke re-runs
  // the (cheap) scan, not the markdown walk. Same split as web, whose host
  // passes a `contentKey` and whose hook re-walks the DOM only when it changes.
  //
  // The container is web's: title → description → timeline. Title and
  // description are already on the `issue` object (`issueDetailOptions`), so
  // indexing them adds no request; comments and activity rows both come from
  // the timeline read the screen already makes. Together they are the whole of
  // what this screen renders as text — see the module docblock for what is
  // deliberately out (the sidebar sections, an activity row's ×N chip and
  // timestamp).
  //
  // Read off `detail.data` rather than the `issue` alias further down: this
  // memo runs before that `const` is initialised, so touching it here would be
  // a temporal-dead-zone throw on the first render.
  const headerTitle = detail.data?.title ?? "";
  const headerDescription = detail.data?.description ?? null;

  // Activity rows are indexed by the text they DRAW, through the same helper
  // the row renders from (`lib/activity-search.ts`), so "searched text == drawn
  // text" cannot drift. Two things make this correct rather than merely cheap:
  // the helper coalesces internally, so a merged-away entry contributes no
  // target the list cannot scroll to; and it needs no new request, because the
  // timeline is already here.
  //
  // Both resolvers are memoised at their source: `useActorLookup`'s
  // `resolveActorName` is a `useCallback` on its lookup maps AND the per-type
  // settle flags, and `useStatusLabel`'s resolver is a `useCallback` on the
  // (now memoised) status catalog. That matters — this memo must rebuild when
  // the workspace member / agent / status lists land, or the haystack would
  // keep the pre-load state the rows have since replaced. It must ALSO rebuild
  // when only the settle flags change with the maps unchanged (a failed read
  // settling into `error`), which is why the resolver itself is the dep rather
  // than the maps behind it.
  //
  // `resolveActorName` (not `getName`) is what the activity row draws through,
  // so it is what the index must use too: while a directory is unread the row
  // paints a skeleton and says no name, and find must have nothing to match
  // for that run (MYS-2219).
  const { resolveActorName } = useActorLookup();
  const statusLabel = useStatusLabel(wsId);

  // Build the activity index lazily on demand (called only inside
  // `createLazyFindIndex` when the user actually types in Find) while keeping
  // the exact reactivity deps for actor/status/locale settlement.
  const buildActivityBlocks = useCallback(
    () =>
      activityBlockIndex(timeline.data, {
        resolveActorName,
        statusLabel,
        locale: intlLocale,
      }),
    [timeline.data, resolveActorName, statusLabel, intlLocale],
  );

  // The find haystack (including `activityBlockIndex`) is computed lazily on
  // first read inside `createLazyFindIndex` so neither the markdown walk nor
  // the activity sentence formatting runs on the issue-open critical path.
  const searchables = useMemo(
    () =>
      createLazyFindIndex(() => {
        const activityBlocks = buildActivityBlocks();
        return collectSearchables(
          timeline.data,
          { title: headerTitle, description: headerDescription },
          activityBlocks,
        );
      }),
    [timeline.data, headerTitle, headerDescription, buildActivityBlocks],
  );

  // Lightweight JS-side open-path timing telemetry (route entry → detail ready
  // → first interactive frame after timeline data arrives) so on-device
  // benchmarks can record exact JS latency alongside `am start -W` / gfxinfo.
  const mountPerfRef = useRef<{ id: string; t0: number; loggedDetail: boolean; loggedTimeline: boolean }>({
    id: id ?? "",
    t0: Date.now(),
    loggedDetail: false,
    loggedTimeline: false,
  });
  if (mountPerfRef.current.id !== (id ?? "")) {
    mountPerfRef.current = {
      id: id ?? "",
      t0: Date.now(),
      loggedDetail: false,
      loggedTimeline: false,
    };
  }
  useEffect(() => {
    const state = mountPerfRef.current;
    if (!detail.data || state.loggedDetail) return;
    state.loggedDetail = true;
    const raf = requestAnimationFrame(() => {
      console.info(
        "[PERF:ISSUE_DETAIL]",
        JSON.stringify({
          event: "detail_ready",
          issueId: state.id,
          ms: Date.now() - state.t0,
        }),
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [detail.data]);
  useEffect(() => {
    const state = mountPerfRef.current;
    if (!detail.data || !timeline.data || state.loggedTimeline) return;
    state.loggedTimeline = true;
    const raf = requestAnimationFrame(() => {
      console.info(
        "[PERF:ISSUE_DETAIL]",
        JSON.stringify({
          event: "timeline_ready",
          issueId: state.id,
          entries: timeline.data?.length ?? 0,
          children: children.data?.length ?? 0,
          ms: Date.now() - state.t0,
        }),
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [detail.data, timeline.data, children.data]);

  // Only scan while the bar is open AND there is something to look for.
  // `findInTimeline` returns `[]` for an empty/whitespace query anyway, so this
  // guard changes no result — it only stops opening an empty find bar from
  // forcing the (expensive) haystack build through `searchables.get()`.
  const matches = useMemo(
    () =>
      findOpen && findQuery.trim().length > 0
        ? findInTimeline(searchables.get(), findQuery)
        : NO_MATCHES,
    [searchables, findQuery, findOpen],
  );
  const counter = findCounter(findQuery, matches.length, activeMatch);

  // Scroll-and-flash is driven ONLY by a user navigation (typing, or pressing
  // an arrow) — never by the match set changing underneath. Web is explicit
  // about this (`use-in-page-find.ts`: "Scroll only when the query changed —
  // never yank the view while content mutates underneath a fixed active
  // match"), and it matters here too: a comment arriving over the websocket
  // recomputes `matches`, which an effect keyed on the active match would turn
  // into a scroll away from whatever the reader was looking at.
  //
  // The nonce is a counter, not a timestamp: two steps inside the same
  // millisecond are possible with a fast tap and would otherwise be an
  // identical prop change that never re-fires.
  const stepNonceRef = useRef(0);
  const [findStep, setFindStep] = useState<{
    id: string;
    nonce: string;
    /** Where inside the target the match sits, for a description segment
     *  (MYS-2112). Travels WITH the step rather than being looked up later, so
     *  the landing can never use the fraction of a different hit than the one
     *  the nonce names — the two are read from the same match in one go. */
    fraction?: number;
  } | null>(null);
  // `list` is passed in rather than read from `matches` so a query edit can
  // navigate into the NEW match set in the same tick, before React has
  // re-rendered with it.
  const applyFindTarget = useCallback(
    (list: readonly FindMatch[], index: number) => {
      const match = list[index];
      const target = matchTarget(match);
      if (!target) {
        setFindStep(null);
        return;
      }
      stepNonceRef.current += 1;
      setFindStep({
        id: target,
        nonce: String(stepNonceRef.current),
        fraction: match?.fraction,
      });
    },
    [],
  );

  const closeFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery("");
    setActiveMatch(-1);
    setFindStep(null);
  }, []);
  const stepFind = useCallback(
    (direction: 1 | -1) => {
      const next = stepMatch(activeMatch, matches.length, direction);
      setActiveMatch(next);
      applyFindTarget(matches, next);
    },
    [activeMatch, matches, applyFindTarget],
  );
  // Editing the query restarts navigation at the first hit, like web's
  // `recompute(resetActive: true)`.
  //
  // Scans the same condition `matches` uses, through `searchables.get()` — this
  // is where an empty bar first touches the haystack (the user typed, so the
  // build is now work they asked for). Skipping the scan for a blank query
  // costs nothing: `findInTimeline` would have returned `[]` for it anyway, and
  // `applyFindTarget([], 0)` clears the step exactly as before.
  const onFindQueryChange = useCallback(
    (value: string) => {
      setFindQuery(value);
      const next =
        value.trim().length > 0
          ? findInTimeline(searchables.get(), value)
          : NO_MATCHES;
      setActiveMatch(next.length > 0 ? 0 : -1);
      applyFindTarget(next, 0);
    },
    [searchables, applyFindTarget],
  );
  // Leaving the issue drops the bar, so coming back starts clean — and a stale
  // highlight or counter cannot outlive the screen. The route reuses this
  // component when it swaps to another issue, so the `id` change is the event
  // that matters; web closes find on the same signal. (On mount every setter
  // receives its own initial value, so React bails out and no render happens.)
  useEffect(() => {
    closeFind();
  }, [id, closeFind]);

  // Subscribe to per-issue WS events: status/priority/assignee/label
  // changes, comments, activity, reactions, agent task progress.
  // Mounted with `id` — cleans up automatically on navigate-away.
  // If another client deletes the issue we're viewing, pop back so the
  // user isn't stranded on a 404 detail page.
  useIssueRealtime(id, () => router.back());

  // Track viewed issues so the chat composer's `@` suggestion bar can
  // surface "Recent" — the user just looked at MUL-123, likely wants to
  // ask the agent about it next. Workspace-scoped + in-memory; see
  // data/viewed-issues-store.ts.
  useEffect(() => {
    if (wsId && id) {
      useViewedIssuesStore.getState().push(wsId, id);
    }
  }, [wsId, id]);

  // Screen-scoped composer state — clear on unmount so re-entering the
  // issue starts from a clean slate (no stale text-selection comment id,
  // no stale "Replying to X" target). Both stores are singletons used by
  // the long-press action sheet.
  useEffect(() => {
    return () => {
      useCommentSelectStore.getState().clear();
      useReplyTargetStore.getState().clear();
    };
  }, []);

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        detail.refetch(),
        qc.invalidateQueries({ queryKey: issueKeys.timeline(wsId, id) }),
        qc.invalidateQueries({ queryKey: issueKeys.children(wsId, id) }),
        qc.invalidateQueries({ queryKey: githubKeys.pullRequests(id) }),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  }, [detail, qc, wsId, id]);

  const issue = detail.data;
  const deleteIssue = useDeleteIssue();
  const updateRelations = useUpdateIssueRelations();
  // Duplicate mark removal (MUL-7349). Bound here rather than inside the
  // timeline list because the write is a status change on THIS issue, and the
  // list is presentational — it renders the banner, the screen owns the write.
  const unmarkDuplicate = useUnmarkDuplicate(id);
  const onUnmarkDuplicate = useCallback(
    () => unmarkDuplicate.mutate(),
    [unmarkDuplicate],
  );
  const archive = useArchiveInbox();
  const unarchive = useUnarchiveInbox();
  const snoozeIssueMutation = useSnoozeInboxIssue();
  const unsnoozeIssueMutation = useUnsnoozeInboxIssue();
  const palette = useThemePalette();
  const [snoozeSheetOpen, setSnoozeSheetOpen] = useState(false);
  const [toast, setToast] = useState<ActionToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((next: Omit<ActionToastState, "key">) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ ...next, key: Date.now() });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);
  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // Inbox-originated detail (deep link from an inbox row): the header shows an
  // Archive (main view) / Unarchive (archived view) toggle that mirrors web's
  // inbox detail panel. Only rendered when the row actually carried an id.
  const fromInbox = inbox === "1";
  const archiveMode = fromInbox
    ? getInboxArchiveMode(inboxView === "archived" ? "archived" : "inbox")
    : null;
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { data: workspaceMembers = [] } = useQuery(memberListOptions(wsId));
  const isGuest = useMemo(
    () => workspaceMembers.find((m) => m.user_id === userId)?.role === "guest",
    [workspaceMembers, userId],
  );
  const { data: snoozedRows } = useQuery({
    ...snoozedInboxOptions(wsId),
    enabled: !!wsId && !isGuest,
  });
  const activeSnooze = useMemo(
    () => findSnoozedInboxIssue(snoozedRows, issue?.id),
    [snoozedRows, issue?.id],
  );
  const activeSnoozeLabel = useMemo(() => {
    if (!activeSnooze) return null;
    const until = new Date(activeSnooze.snoozed_until);
    if (Number.isNaN(until.getTime())) return null;
    return formatSnoozeTime(
      until,
      new Date(),
      intlLocale,
      t("inbox.snooze.tomorrow"),
    );
  }, [activeSnooze, intlLocale, t]);

  const handleSnoozeIssue = useCallback(
    (until: Date) => {
      if (!issue) return;
      const previous = cachedIssueSnoozedUntil(qc, wsId, issue.id);
      const activeItem = qc
        .getQueryData<InboxItem[]>(inboxKeys.list(wsId))
        ?.find((item) => item.issue_id === issue.id && !item.archived);
      const wasRead = activeItem?.read === true;
      const readItemId = wasRead ? activeItem?.id : undefined;
      void snoozeIssueMutation
        .mutateAsync({
          issueId: issue.id,
          until,
          issueIdentifier: issue.identifier,
          issueTitle: issue.title,
          issueStatus: issue.status,
        })
        .then(
          (res) => {
            const label = formatSnoozeTime(
              until,
              new Date(),
              intlLocale,
              t("inbox.snooze.tomorrow"),
            );
            showToast({
              message: t("inbox.snooze.toastSnoozed", { time: label }),
              actionLabel: t("inbox.snooze.undo"),
              onAction: () => {
                if (res.created) {
                  void unsnoozeIssueMutation
                    .mutateAsync({ issueId: issue.id, discard: true })
                    .then(() =>
                      showToast({ message: t("inbox.snooze.toastCancelled") }),
                    )
                    .catch(() => undefined);
                } else if (previous && previous.getTime() > Date.now()) {
                  void snoozeIssueMutation
                    .mutateAsync({
                      issueId: issue.id,
                      until: previous,
                      issueIdentifier: issue.identifier,
                      issueTitle: issue.title,
                      issueStatus: issue.status,
                    })
                    .catch(() => undefined);
                } else {
                  void unsnoozeIssueMutation
                    .mutateAsync({
                      issueId: issue.id,
                      read: wasRead,
                      readItemId,
                    })
                    .then(() =>
                      showToast({ message: t("inbox.snooze.toastUnsnoozed") }),
                    )
                    .catch(() => undefined);
                }
              },
            });
          },
          () => {
            showToast({
              message: t("inbox.snooze.failed"),
              tone: "error",
            });
          },
        );
    },
    [
      issue,
      qc,
      wsId,
      snoozeIssueMutation,
      unsnoozeIssueMutation,
      intlLocale,
      t,
      showToast,
    ],
  );

  const handleUnsnoozeIssue = useCallback(
    (discard = false) => {
      if (!issue) return;
      void unsnoozeIssueMutation
        .mutateAsync(discard ? { issueId: issue.id, discard: true } : { issueId: issue.id })
        .then(
          (res) => {
            if (res.count === 0 && res.discarded === 0) return;
            showToast({
              message:
                discard && res.discarded > 0 && res.count === 0
                  ? t("inbox.snooze.toastCancelled")
                  : t("inbox.snooze.toastUnsnoozed"),
            });
          },
          () => {
            showToast({
              message: t("inbox.snooze.unsnoozeFailed"),
              tone: "error",
            });
          },
        );
    },
    [issue, unsnoozeIssueMutation, t, showToast],
  );

  const onToggleInboxArchive = useCallback(() => {
    if (!inboxItemId || !archiveMode) return;
    // Optimistic patch + invalidate both inbox lists live in the mutations;
    // popping back to the list shows the row already gone (archived) or back
    // in the main inbox (unarchived). Read state is preserved verbatim.
    const mutate = archiveMode === "archive" ? archive : unarchive;
    mutate.mutate(inboxItemId, { onSuccess: () => router.back() });
  }, [inboxItemId, archiveMode, archive, unarchive]);

  // ── Header action budget (MYS-2534) ────────────────────────────────────
  // The native header sizes its title LAST, so the trailing actions decide
  // whether the identifier survives: seven 40dp buttons left it 27dp on a
  // 411dp phone and it rendered as "MYS-…". `planHeaderActions` decides what
  // the bar can afford and folds the rest into the overflow menu; the two
  // badges report their own presence so nothing invisible reserves width.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const agentBadgePresent = useIssueAgentBadgePresent(id);
  const wakeupBadgePresent = useIssueWakeupBadgePresent(id);
  const headerActions = useMemo(() => {
    // Only what will actually draw. A badge that renders null must not reserve
    // width — that would fold a real button to make room for nothing.
    const present: HeaderActionKey[] = ["search", "threadNav", "find", "overflow"];
    if (fromInbox && inboxItemId && archiveMode) present.push("archive");
    if (agentBadgePresent) present.push("agentBadge");
    if (wakeupBadgePresent) present.push("wakeupBadge");
    return planHeaderActions(windowWidth, present, fontScale);
  }, [
    windowWidth,
    fontScale,
    fromInbox,
    inboxItemId,
    archiveMode,
    agentBadgePresent,
    wakeupBadgePresent,
  ]);
  const { data: pins } = useQuery(pinListOptions(wsId, userId));
  const isPinned =
    !!issue &&
    !!pins?.some((p) => p.item_type === "issue" && p.item_id === issue.id);
  const createPin = useCreatePin();
  const deletePin = useDeletePin();
  const issueUnread = useIssueUnread(wsId, id);
  const markIssueRead = useMarkIssueRead(wsId);
  const markIssueUnread = useMarkIssueUnread(wsId);
  useMarkIssueReadWhileViewing(wsId, id);
  useMarkIssueInboxReadWhileViewing(wsId, id, !fromInbox);
  const createSubIssue = useCreateSubIssue();

  // "Copy local workdir path" — web parity
  // (packages/views/issues/actions/issue-actions-menu-items.tsx:137). Web
  // fetches the issue's task list while the menu is open and reads the answer
  // from cache, because a browser only grants clipboard access inside the
  // click's transient activation. React Native has no such constraint, so
  // here the list is fetched on demand — the issue screen pays nothing until
  // the action is actually used.
  const copyWorkdirPath = useCallback(async () => {
    if (!issue) return;
    let workDir: string | undefined;
    try {
      workDir = pickLatestWorkDir(await api.listTasksByIssue(issue.id));
    } catch {
      // A failed lookup and "never run by a local agent" are the same thing
      // for this action: there is no path to copy. Web collapses them too.
      workDir = undefined;
    }
    if (!workDir) {
      Alert.alert(t("issue.workdirPathUnavailable"));
      return;
    }
    const copied = await Clipboard.setStringAsync(workDir);
    Alert.alert(
      t(copied ? "issue.workdirPathCopied" : "issue.workdirPathCopyFailed"),
    );
  }, [issue, t]);

  // Three-dot menu: Pin/Unpin / Copy link / Copy local workdir path / Open on
  // web (if web URL set) / Delete. Mirrors apps/mobile/app/(app)/[workspace]/
  // project/[id].tsx — same ActionSheetIOS + Alert.alert confirm pattern.
  // Property edits (status, priority, assignee, due_date) live on the
  // IssueHeaderCard chips inside the timeline list, not in this menu — one
  // entry per action.
  const onPressMore = useCallback(() => {
    if (!issue || !wsSlug) return;
    const webUrl = getWebBaseUrl();
    const issueLink = webUrl
      ? `${webUrl}/${wsSlug}/issue/${issue.identifier}`
      : null;
    type ActionEntry = { kind: string; label: string };
    const actions: ActionEntry[] = [
      { kind: "cancel", label: t("issue.cancel") },
      { kind: isPinned ? "unpin" : "pin", label: isPinned ? t("issue.unpin") : t("issue.pin") },
      {
        kind: issueUnread ? "markRead" : "markUnread",
        label: issueUnread ? t("issueUnread.markRead") : t("issueUnread.markUnread"),
      },
      ...(!isGuest
        ? [
            {
              kind: "snooze",
              label: activeSnoozeLabel
                ? `${t("inbox.snooze.action")} · ${activeSnoozeLabel}`
                : t("inbox.snooze.action"),
            },
          ]
        : []),
      { kind: "edit", label: t("issue.editDetails") },
      // Issue-tree relations (MYS-493) — web's "Relations" submenu flattened
      // into the mobile ActionSheet (one entry per action). Create sub-issue
      // opens the new-issue form with this issue preset as the parent, add
      // sub-issue / set parent open searchable pickers, remove parent applies
      // directly (reversible via set parent). Entry order follows web's
      // submenu (issue-actions-menu-items.tsx:290-310).
      { kind: "createChild", label: t("issueRelation.createChildTitle") },
      { kind: "addChild", label: t("issueRelation.addChildTitle") },
      { kind: "setParent", label: t("issueRelation.setParentTitle") },
    ];
    if (issue.parent_issue_id || (children.data && children.data.length > 0)) {
      actions.push({
        kind: "openTree",
        label: t("issueTree.openAction"),
      });
    }
    if (issue.parent_issue_id) {
      actions.push({
        kind: "removeParent",
        label: t("issueRelation.removeParentAction"),
      });
    }
    // Blocked-by relations (v0.13). Web puts these two in the same Relations
    // submenu, after "add sub-issue" and before "mark as duplicate"
    // (`issue-actions-menu-items.tsx:503-508`); the position is kept so the two
    // clients' menus read in the same order.
    //
    // Unconditional, and that is the point: `IssueRelationsSection` renders
    // NOTHING on an issue with no relations (`issueRelations(...).empty`), so
    // its own "+" is unreachable on exactly the issue that needs to gain its
    // first blocker. This menu is the only entry point present on every issue,
    // which is why web keeps an equivalent item here as well.
    actions.push(
      { kind: "addBlocker", label: t("relations.addBlocker") },
      { kind: "addBlocking", label: t("relations.addBlocking") },
    );
    // Duplicate mark (MUL-7349). Web puts it in the same "Relations" submenu as
    // the four above (issue-actions-menu-items.tsx:359), after "add sub-issue"
    // — the position is kept so the two clients' menus read in the same order.
    //
    // Hidden for an issue that is ALREADY a duplicate: marking a duplicate is a
    // different operation from what the reader wants there (follow it to the
    // original, which the banner does), and the server refuses the write from
    // the other end with `issue_has_duplicates` anyway. Every other issue gets
    // the entry and may be refused with a sentence naming the reason.
    if (showMarkDuplicateAction(issue)) {
      actions.push({ kind: "markDuplicate", label: t("duplicates.markAction") });
    }
    if (issueLink) actions.push({ kind: "copy", label: t("issue.copyLink") });
    actions.push({ kind: "copyWorkdir", label: t("issue.copyWorkdirPath") });
    if (issueLink) actions.push({ kind: "openWeb", label: t("issue.openWeb") });
    actions.push({ kind: "delete", label: t("issue.deleteIssue") });
    const destructiveIndex = actions.length - 1;
    // Actions the header bar had no width for (MYS-2534) are reachable here,
    // at the top of the sheet: they are navigational, they were in the toolbar
    // a moment ago, and burying them between "copy link" and "delete" would
    // read as an afterthought. Placed AFTER `cancel` so its index-0 contract
    // holds, and BEFORE the issue's own actions so the sheet keeps one block
    // of "go somewhere" above one block of "change the issue".
    const foldedActions: ActionEntry[] = headerActions.folded
      .filter(isFoldableAction)
      .map((key) => ({
        kind: key,
        label: FOLDED_ACTION_LABEL[key](t, archiveMode),
      }));
    if (foldedActions.length > 0) {
      actions.splice(1, 0, ...foldedActions);
    }
    ActionSheet.showActionSheetWithOptions(
      {
        options: actions.map((a) => a.label),
        cancelButtonIndex: 0,
        destructiveButtonIndex: actions.indexOf(actions[destructiveIndex]),
        title: issue.identifier,
      },
      (i) => {
        const kind = actions[i]?.kind;
        if (kind === "threadNav") {
          setThreadNavOpen(true);
        } else if (kind === "find") {
          setFindOpen(true);
        } else if (kind === "agentBadge" || kind === "wakeupBadge") {
          router.push({
            pathname:
              kind === "agentBadge"
                ? "/[workspace]/issue/[id]/runs"
                : "/[workspace]/issue/[id]/wakeups",
            params: { workspace: wsSlug, id: issue.id },
          });
        } else if (kind === "archive" || kind === "unarchive") {
          onToggleInboxArchive();
        } else if (kind === "pin") {
          createPin.mutate({ item_type: "issue", item_id: issue.id });
        } else if (kind === "unpin") {
          deletePin.mutate({ itemType: "issue", itemId: issue.id });
        } else if (kind === "markRead") {
          markIssueRead.mutate(issue.id);
        } else if (kind === "markUnread") {
          markIssueUnread.mutate(issue.id);
        } else if (kind === "snooze") {
          setTimeout(() => setSnoozeSheetOpen(true), 0);
        } else if (kind === "edit") {
          if (wsSlug) router.push(`/${wsSlug}/issue/${issue.id}/edit`);
        } else if (kind === "createChild") {
          createSubIssue(issue);
        } else if (kind === "addChild") {
          if (wsSlug)
            router.push(`/${wsSlug}/issue/${issue.id}/picker/child`);
        } else if (kind === "setParent") {
          if (wsSlug)
            router.push(`/${wsSlug}/issue/${issue.id}/picker/parent`);
        } else if (kind === "openTree") {
          setTimeout(() => setTreeModalOpen(true), 0);
        } else if (kind === "addBlocker") {
          if (wsSlug)
            router.push(`/${wsSlug}/issue/${issue.id}/picker/blocker`);
        } else if (kind === "addBlocking") {
          if (wsSlug)
            router.push(`/${wsSlug}/issue/${issue.id}/picker/blocking`);
        } else if (kind === "markDuplicate") {
          if (wsSlug)
            router.push(`/${wsSlug}/issue/${issue.id}/picker/duplicate`);
        } else if (kind === "removeParent") {
          // Reported by `useUpdateIssueRelations`' own write-failure title;
          // a per-call onError here would fire a second alert for the same
          // failure.
          updateRelations.mutate({
            id: issue.id,
            patch: { parent_issue_id: null, stage: null },
          });
        } else if (kind === "copy" && issueLink) {
          Clipboard.setStringAsync(issueLink);
        } else if (kind === "copyWorkdir") {
          void copyWorkdirPath();
        } else if (kind === "openWeb" && issueLink) {
          Linking.openURL(issueLink);
        } else if (kind === "delete") {
          confirmDelete(issue, t, () =>
            deleteIssue.mutate(issue.id, {
              onSuccess: () => router.back(),
            }),
          );
        }
      },
    );
  }, [
    issue,
    wsSlug,
    children.data,
    deleteIssue,
    isPinned,
    issueUnread,
    markIssueRead,
    markIssueUnread,
    isGuest,
    activeSnoozeLabel,
    createPin,
    deletePin,
    updateRelations,
    createSubIssue,
    copyWorkdirPath,
    t,
    // Folded header actions (MYS-2534) are dispatched from this same sheet, so
    // the callback has to rebuild when the plan changes.
    headerActions.folded,
    onToggleInboxArchive,
    archiveMode,
  ]);

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: issue?.identifier ?? t("screen.issue"),
          headerBackTitle: t("common.back"),
          headerRight: issue
            ? () => (
                <View className="flex-row items-center gap-1">
                  {/* Global search, carrying THIS issue's id so the panel can
                   *  offer its four issue-scoped commands (web gates them on
                   *  `currentIssueId`). Second in the group only to the
                   *  thread navigator, and deliberately NOT adjacent to the
                   *  in-page find button below: global search and web's
                   *  Cmd/Ctrl+F are different actions, so the thread
                   *  navigator sits between the two magnifiers.
                   *
                   *  This screen declares its own `headerRight`, which
                   *  replaces the navigator default outright, so the entry
                   *  has to be composed in here — see
                   *  components/ui/header-search-button.tsx. */}
                  <HeaderSearchButton issueId={id} toolbar />
                  {/* Thread navigator — the same position web gives it,
                   *  because it navigates the document while everything to
                   *  its right acts on the issue. Web hides it on mobile (its
                   *  own comment says the panel "needs a sheet"); this button
                   *  is that sheet.
                   *
                   *  First to fold when the bar runs out of width: the
                   *  overflow menu carries the same entry (see the
                   *  `threadNav` case in `onPressMore`), so folding it costs
                   *  one tap. */}
                  {headerActions.visible.includes("threadNav") ? (
                    <IconButton
                      name="list-outline"
                      onPress={() => setThreadNavOpen(true)}
                      accessibilityLabel={t("threadNav.open")}
                      toolbar
                    />
                  ) : null}
                  {/* In-page find — web's Cmd/Ctrl+F. Placed next to the
                   *  thread navigator because the two are complements, not
                   *  duplicates: the navigator jumps to a THREAD by its root
                   *  comment's preview, while find searches every comment's
                   *  full body. Neither replaces the other, so this must not
                   *  displace the navigator's button. */}
                  {headerActions.visible.includes("find") ? (
                    <IconButton
                      name="search-outline"
                      onPress={() => setFindOpen(true)}
                      accessibilityLabel={t("detail.find.placeholder")}
                      toolbar
                    />
                  ) : null}
                  {/* Inbox-origin archive toggle. Archive (main view) vs
                   *  Unarchive (archived view), mirroring web's inbox detail
                   *  panel; hidden for every other entry point into the issue.
                   */}
                  {fromInbox &&
                  inboxItemId &&
                  archiveMode &&
                  headerActions.visible.includes("archive") ? (
                    <IconButton
                      name={
                        archiveMode === "archive"
                          ? "archive-outline"
                          : "arrow-undo-outline"
                      }
                      onPress={onToggleInboxArchive}
                      accessibilityLabel={t(
                        archiveMode === "archive"
                          ? "inbox.detail.archive"
                          : "inbox.detail.unarchive",
                      )}
                      toolbar
                    />
                  ) : null}
                  {/* Ambient agent-working badge — renders null when no
                   *  active tasks, so it doesn't crowd the header in the
                   *  common case. See agent-header-badge.tsx. */}
                  {headerActions.visible.includes("agentBadge") ? (
                    <AgentHeaderBadge issueId={id} />
                  ) : null}
                  {headerActions.visible.includes("wakeupBadge") ? (
                    <IssueWakeupHeaderBadge issueId={id} />
                  ) : null}
                  <IconButton
                    name="ellipsis-horizontal"
                    onPress={onPressMore}
                    accessibilityLabel={t("issue.actions")}
                    toolbar
                  />
                </View>
              )
            : undefined,
        }}
      />
      {detail.isLoading && !issue ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : !issue || isTerminalResourceError(detail.error) ? (
        <View className="flex-1 items-center justify-center px-6 gap-3">
          <Text className="text-body text-destructive text-center">
            {t("issues.loadError")}
            {detail.error instanceof Error
              ? detail.error.message
              : t("issue.notFound")}
          </Text>
          <Button
            variant="outline"
            onPress={() => {
              void detail.refetch();
              void timeline.refetch();
              void children.refetch();
            }}
          >
            <Text>{t("issue.retry")}</Text>
          </Button>
        </View>
      ) : (
        <View className="flex-1">
          {detail.error || timeline.error ? (
            <RefreshErrorBanner
              retrying={detail.isRefetching || timeline.isRefetching}
              onRetry={() => {
                void detail.refetch();
                void timeline.refetch();
                void children.refetch();
              }}
            />
          ) : null}
          {activeSnooze && activeSnoozeLabel ? (
            <View className="mx-4 mt-2 mb-1 flex-row items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2">
              <Pressable
                onPress={() => setSnoozeSheetOpen(true)}
                className="flex-row items-center gap-2 flex-1 min-w-0 active:opacity-70"
                accessibilityRole="button"
                accessibilityLabel={t("inbox.snooze.changeTime")}
              >
                <Ionicons
                  name="alarm-outline"
                  size={15}
                  color={palette.primary}
                />
                <Text
                  className="flex-1 text-caption font-medium text-foreground"
                  numberOfLines={1}
                >
                  {t("inbox.snooze.snoozedUntilBanner", {
                    time: activeSnoozeLabel,
                  })}
                </Text>
              </Pressable>
              <View className="flex-row items-center gap-1.5 shrink-0">
                {activeSnooze.standalone ? (
                  <Pressable
                    onPress={() => handleUnsnoozeIssue(true)}
                    hitSlop={6}
                    accessibilityRole="button"
                    className="rounded-md border border-border bg-background px-2 py-1 active:opacity-70"
                  >
                    <Text className="text-caption font-medium text-destructive">
                      {t("inbox.snooze.cancel")}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => handleUnsnoozeIssue(false)}
                  hitSlop={6}
                  accessibilityRole="button"
                  className="rounded-md border border-border bg-background px-2 py-1 active:opacity-70"
                >
                  <Text className="text-caption font-medium text-foreground">
                    {t("inbox.snooze.unsnooze")}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          <TimelineList
            issue={issue}
            entries={timeline.data}
            timelineLoading={timeline.isLoading}
            refreshing={manualRefreshing}
            onRefresh={onRefresh}
            preferLatest={fromInbox || Boolean(highlight)}
            highlightCommentId={highlight}
            highlightNonce={h}
            jumpToThreadId={jumpTarget?.id}
            jumpNonce={jumpTarget?.nonce}
            findTargetId={findStep?.id}
            findNonce={findStep?.nonce}
            findFraction={findStep?.fraction}
            subIssues={children.data}
            wsSlug={wsSlug}
            onOpenTree={
              issue.parent_issue_id || (children.data && children.data.length > 0)
                ? onOpenTree
                : undefined
            }
            onUnmarkDuplicate={onUnmarkDuplicate}
            unmarkingDuplicate={unmarkDuplicate.isPending}
            onOffscreenOpenQuestionChange={setOffscreenQuestion}
            onShowToast={showToast}
          />
          {/* In-page find bar. Floats over the timeline so the reader keeps
              seeing the document it is scrolling — a sheet would cover the
              very comments it navigates. Rendered only while open, so the
              input's `autoFocus` fires on every open. */}
          {findOpen ? (
            <FindBar
              value={findQuery}
              onChange={onFindQueryChange}
              counter={counter}
              canStep={matches.length > 0}
              onPrevious={() => stepFind(-1)}
              onNext={() => stepFind(1)}
              onClose={closeFind}
            />
          ) : null}
          {/* Multi-select on the sub-issue rows (long-press) raises the
              shared batch bar here, where it can span the screen — the
              children section lives inside the timeline's scroll content and
              an absolutely-positioned bar would scroll away with it. The bar
              intersects its `issues` with the live selection, so it stays
              hidden while a selection made on a list screen is carried in.

              `oneShot` mirrors web's `clearSelectionOnApply` on this exact
              call site (issue-detail.tsx:3681-3685): a batch edit on sub-issues
              is a one-shot dispatch, and leaving the bar up over the parent's
              timeline reads as unfinished. The full-screen lists deliberately
              omit it so several edits can be chained. */}
          <BatchActionBar issues={children.data ?? []} oneShot />
          {offscreenQuestion.visible && offscreenQuestion.target ? (
            <OpenQuestionJumpPill
              direction={offscreenQuestion.direction}
              count={offscreenQuestion.count}
              askerName={actorNameText(
                resolveActorName(
                  offscreenQuestion.target.actor_type as
                    | "member"
                    | "agent"
                    | null
                    | undefined,
                  offscreenQuestion.target.actor_id,
                ),
              )}
              onPress={onJumpToOpenQuestion}
            />
          ) : null}
          <IssueAppRequests issueId={id} highlightId={highlightRequest} />
          <InlineCommentComposer issueId={id} />
        </View>
      )}
      {/* Thread navigator sheet. Outside the content branch so an empty
          timeline still opens it and says "no threads" rather than leaving the
          header button inert. */}
      <ThreadNavSheet
        visible={threadNavOpen}
        onClose={() => setThreadNavOpen(false)}
        entries={timeline.data}
        timelineState={timelineState}
        onRetry={timeline.refetch}
        onJump={onJumpToThread}
      />
      <IssueTreeModal
        visible={treeModalOpen}
        wsId={wsId}
        wsSlug={wsSlug}
        issueId={id}
        rootIdentifierHint={issue?.identifier ?? null}
        onClose={() => setTreeModalOpen(false)}
      />
      <InboxSnoozeSheet
        visible={snoozeSheetOpen}
        snoozed={Boolean(activeSnooze)}
        onClose={() => setSnoozeSheetOpen(false)}
        onSnooze={handleSnoozeIssue}
        onUnsnooze={activeSnooze ? () => handleUnsnoozeIssue(false) : undefined}
        onCancel={
          activeSnooze?.standalone ? () => handleUnsnoozeIssue(true) : undefined
        }
      />
      <ActionToast
        toast={toast}
        onDismiss={dismissToast}
        bottomOffset={76}
      />
    </View>
  );
}

function confirmDelete(
  issue: Issue,
  t: (id: string, params?: Record<string, string | number>) => string,
  onConfirm: () => void,
) {
  Alert.alert(
    t("issue.deleteTitle"),
    t("issue.deleteMessage", { identifier: issue.identifier }),
    [
      { text: t("issue.cancel"), style: "cancel" },
      { text: t("issue.delete"), style: "destructive", onPress: onConfirm },
    ],
  );
}
