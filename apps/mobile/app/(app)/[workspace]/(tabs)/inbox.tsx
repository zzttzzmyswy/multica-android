import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { InboxItem, SnoozedInboxIssue } from "@multica/core/types";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Header } from "@/components/ui/header";
import { IconButton } from "@/components/ui/icon-button";
import { HeaderActions } from "@/components/ui/app-header-actions";
import { ActionToast, type ActionToastState } from "@/components/ui/action-toast";
import { SwipeableInboxRow } from "@/components/inbox/swipeable-inbox-row";
import { InboxSnoozeSheet } from "@/components/inbox/inbox-snooze-sheet";
import { InboxSnoozedList } from "@/components/inbox/inbox-snoozed-list";
import { InboxWaitingList } from "@/components/inbox/inbox-waiting-list";
import { V1WorkingSettingsSheet } from "@/components/inbox/v1-working-settings-sheet";
import {
  V1NeedsMeCaughtUpCard,
  V1SectionHeader,
  V1WorkingRow,
  V1WorkingSubgroupHeader,
} from "@/components/inbox/v1-inbox-rows";
import { isInboxRowListed } from "@multica/core/inbox/snooze";
import { useInboxSnoozeWake } from "@/lib/use-inbox-snooze-wake";
import { useV1WaitingIssues } from "@/lib/use-v1-waiting-issues";
import {
  buildV1InboxListRows,
  buildV1InboxPlacement,
  buildV1WaitingEntries,
  buildV1WorkingEntries,
  countV1InboxUnread,
  isV1InboxEnabled,
  partitionV1InboxItems,
  type V1InboxListRow,
} from "@/lib/v1-inbox-sections";
import { InboxArchiveFilterSheet } from "@/components/inbox/inbox-archive-filter-sheet";
import { InboxArchiveListFooter } from "@/components/inbox/inbox-archive-list-footer";
import { AutoArchivePromptModal } from "@/components/inbox/auto-archive-prompt-modal";
import {
  archivedInboxFacetsOptions,
  archivedInboxListOptions,
  archivedInboxPagesOptions,
  inboxKeys,
  inboxListOptions,
  snoozedInboxOptions,
} from "@/data/queries/inbox";
import { subscribedIssueIdsOptions } from "@/data/queries/subscribed-issues";
import { memberListOptions } from "@/data/queries/members";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useAuthStore } from "@/data/auth-store";
import { useInboxV1Prefs } from "@/data/stores/inbox-v1-prefs-store";
import { getDisplayBaseUrl } from "@/data/server-config";
import {
  readInboxSnapshotSync,
  scheduleWriteInboxSnapshot,
} from "@/data/disk-cache";
import {
  cachedInboxSnoozedUntil,
  useArchiveAllInbox,
  useArchiveAllReadInbox,
  useArchiveCompletedInbox,
  useArchiveInbox,
  useDeleteInbox,
  useMarkAllInboxRead,
  useMarkInboxRead,
  useMarkInboxUnread,
  useRetrySourceContextQuickCreate,
  useSnoozeInbox,
  useUnsnoozeInbox,
  useUnarchiveInbox,
  useUnsubscribeAndArchiveInbox,
  undoUnsubscribeArchiveInbox,
} from "@/data/mutations/inbox";
import { ApiError, apiErrorCode } from "@/data/api-error";
import {
  useIssueActivityIssueIds as useActivityIssueIds,
  useIssueActivityMap,
} from "@/data/queries/agent-task-snapshot";
import { useWorkspaceStore } from "@/data/workspace-store";
import { ActionSheet } from "@/lib/action-sheet";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { formatSnoozeTime } from "@/lib/snooze-time";
import {
  deduplicateArchivedInboxItems,
  deduplicateInboxItems,
  getInboxDisplayTitle,
} from "@/lib/inbox-display";
import {
  archivedCountUnavailable,
  archivedEmptyReason,
  archivedEntryCount,
  archivedInboxTotal,
  archivedPriorityFilterSupport,
  archivedRowsFromPages,
  hasPagedBeyondFirst,
} from "@/lib/inbox-archive-view";
import {
  inboxLocalFacets,
  mainInboxEmptyReason,
} from "@/lib/inbox-main-view";
import {
  EMPTY_INBOX_FILTERS as EMPTY_FILTERS,
  filterInboxItems,
  inboxFilterCount,
  inboxFiltersForArchive,
  inboxFiltersForPrioritySupport,
  inboxPriorityFilterSupport,
  useInboxFilterStore,
  useInboxFilters,
} from "@/lib/inbox-filters";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

function extractInboxItemKey(item: InboxItem): string {
  return item.id;
}

function extractV1RowKey(row: V1InboxListRow): string {
  return row.key;
}

function getV1RowType(row: V1InboxListRow): string {
  return row.kind === "working_entry"
    ? row.compact
      ? "working_compact"
      : "working_standard"
    : row.kind;
}

const INBOX_CONTENT_STYLE = { paddingBottom: 24 } as const;

// Both inbox lists (main + archived) share one row-separator shape: a hairline
// under each row aligned to the avatar gutter (avatar starts at px-4 → 36pt →
// 16pt indent). Module-level so FlatList never allocates a new component type
// per render (an inline `ItemSeparatorComponent={() => …}` also defeats
// FlatList's row separators reuse).
function InboxSeparator() {
  return <View className="h-px bg-border ml-16" />;
}

export default function Inbox() {
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const qc = useQueryClient();
  const { t } = useTranslation();
  const intlLocale = useIntlLocale();
  const isFocused = useIsFocused();

  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const currentWorkspace = useMemo(
    () => workspaces.find((w) => w.id === wsId),
    [workspaces, wsId],
  );
  const isGuest = useMemo(
    () => members.find((m) => m.user_id === userId)?.role === "guest",
    [members, userId],
  );
  const v1Enabled = isV1InboxEnabled(currentWorkspace, isGuest);
  const v1Prefs = useInboxV1Prefs(wsId);
  const activityByIssueId = useIssueActivityMap();

  // Synchronous SWR disk hydration: cold-opening Inbox renders the last
  // persisted list immediately while revalidating in the background, and a
  // transient refresh timeout never blanks out the user's screen.
  const inboxDiskSnapshot = useMemo(() => {
    if (!wsId) return null;
    if (qc.getQueryData(inboxKeys.list(wsId)) !== undefined) return null;
    return readInboxSnapshotSync(getDisplayBaseUrl(), wsId);
  }, [qc, wsId]);

  const {
    data: rawItems,
    dataUpdatedAt: rawItemsUpdatedAt,
    isLoading,
    error,
    refetch,
    isRefetching,
  } = useQuery({
    ...inboxListOptions(wsId),
    enabled: !!wsId && isFocused,
    ...(inboxDiskSnapshot?.items
      ? { initialData: inboxDiskSnapshot.items, initialDataUpdatedAt: 0 }
      : {}),
  });

  useEffect(() => {
    if (!wsId || !rawItems || rawItemsUpdatedAt <= 0) return;
    const baseUrl = getDisplayBaseUrl();
    if (!baseUrl) return;
    scheduleWriteInboxSnapshot(
      baseUrl,
      wsId,
      rawItems,
      `${rawItemsUpdatedAt}:${rawItems.length}`,
    );
  }, [wsId, rawItems, rawItemsUpdatedAt]);
  // Dedup + drop archived to match web/desktop. See CLAUDE.md
  // "Behavioral parity" → inbox dedup incident.
  const data = useMemo(
    () => deduplicateInboxItems(rawItems ?? []),
    [rawItems],
  );
  // Archived sub-view. The list is the CURSOR-PAGED endpoint, not the capped
  // one: `/api/inbox/archived` carries a server-side LIMIT, so past its bound
  // the rest of the archive is simply unreachable from here — and since the
  // archive only grows, that blind spot only widens. Pages are deduplicated
  // across their boundaries by `archivedRowsFromPages`.
  const filters = useInboxFilters(wsId);
  const clearFilters = useInboxFilterStore((s) => s.clearFilters);
  const toggleStatusFilter = useInboxFilterStore((s) => s.toggleStatusFilter);
  const togglePriorityFilter = useInboxFilterStore((s) => s.togglePriorityFilter);
  const toggleActorFilter = useInboxFilterStore((s) => s.toggleActorFilter);
  const toggleUnreadOnly = useInboxFilterStore((s) => s.toggleUnreadOnly);
  const toggleIdleOnly = useInboxFilterStore((s) => s.toggleIdleOnly);

  // -- Main list's filter layer -------------------------------------------
  //
  // The four dimensions apply to BOTH lists. Web renders one
  // `InboxFilterMenu` for the two of them (`inbox-page.tsx:513-518`) and
  // filters the main list through `filterInboxItems` just like the archive
  // (`:153`); mobile had the filter store, the predicate, the counts and the
  // sheet, and wired them only into the archived branch — so the main inbox,
  // 339 groups on this deployment, could only be scrolled.
  //
  // The capability probe reads the RAW response, not the deduplicated list.
  // Whether the backend projects `issue_priority` is a property of the wire
  // format, and dedup discards rows: probing the dedup result would let a
  // list that happens to dedup to nothing answer "unknown" about a response
  // that plainly carries the field. Web probes `rawItems` for the same reason
  // (`inbox-page.tsx:151`), and the archived view hardcodes `"supported"`
  // because its paged endpoint guarantees the projection — two different
  // answers to the same question, each derived from its own source of truth.
  const rawMainItems = useMemo(() => rawItems ?? [], [rawItems]);
  const mainPrioritySupport = inboxPriorityFilterSupport(rawMainItems);
  // The copy the REQUEST and the badge use. `unknown` and `unsupported` strip
  // a priority selection rather than keeping one the backend cannot honour —
  // see `inboxFiltersForPrioritySupport`. The store keeps the user's choice, so
  // a backend that starts reporting the field brings it back.
  const mainFilters = useMemo(
    () => inboxFiltersForPrioritySupport(filters, mainPrioritySupport),
    [filters, mainPrioritySupport],
  );
  const mainActiveFilterCount = inboxFilterCount(mainFilters);
  // The issues an agent has in flight — running OR queued — for the "no agents
  // working" dimension. `undefined` until the task snapshot resolves, which the
  // predicate reads as "cannot answer yet" rather than "everybody is idle"
  // (that distinction is the difference between a correct list and the whole
  // inbox flashing past on every cold open).
  const activeIssueIds = useActivityIssueIds();
  // Only an active idle selection reads the snapshot, so task churn leaves the
  // list alone while the dimension is off. Web narrows the same way
  // (`inbox-page.tsx:174`, `idleFilterIssueIds`).
  const idleFilterIssueIds = mainFilters.idleOnly ? activeIssueIds : undefined;
  const filterContext = useMemo(
    () => ({ activeIssueIds: idleFilterIssueIds }),
    [idleFilterIssueIds],
  );
  // The list the main view DRAWS. Filtering the deduplicated rows rather than
  // the raw response keeps the two in step: dedup drops an issue's older
  // notifications in favour of its newest, and filtering first would let a
  // row that dedup was about to discard decide whether the surviving row
  // matches.
  //
  // `isInboxRowListed` runs FIRST and for a different reason (MUL-9333): it
  // drops archived rows and rows whose snooze is still ahead. The server stops
  // sending snoozed issues, but the cache still holds the copy fetched before
  // the snooze, and the optimistic write marks that copy rather than removing
  // it — without this filter the row a user just snoozed stays on screen until
  // the next refetch.
  const visibleData = useMemo(
    () =>
      filterInboxItems(
        data.filter((item) => isInboxRowListed(item)),
        mainFilters,
        filterContext,
      ),
    [data, mainFilters, filterContext],
  );

  // The snoozed list and its wake timer (MUL-9333). The query is mounted for
  // the whole screen, not just the Snoozed tab: the MAIN list has to hide and
  // later regain those rows whether or not the user ever opens the tab, and
  // `useInboxSnoozeWake` refreshes both lists when the earliest snooze runs
  // out. Nothing on the server announces that, so the client has to watch.
  const { data: snoozedRows } = useQuery({
    ...snoozedInboxOptions(wsId),
    enabled: !!wsId && isFocused,
  });
  useInboxSnoozeWake(wsId);

  // The idle dimension is ON but the snapshot has not answered yet. This is
  // neither "everyone is idle" nor "nothing matches": filtering now would
  // empty the list over a question still in flight, and pretending it answered
  // "nobody is working" would show every row. The screen renders its loading
  // state for the moment it lasts — the same treatment the inbox query itself
  // gets while it is pending.
  const idleFilterPending =
    mainFilters.idleOnly && activeIssueIds === undefined;
  // Counts over the same list, each respecting the other dimensions and
  // ignoring its own — web's main-view rule (`inbox-filter-menu.tsx:139-176`).
  //
  // The UNGATED set, unlike the list above: the idle count has to be available
  // before the dimension is switched on, or the row that offers it would carry
  // no number until it was already in use. Web reads the same full set for the
  // count (`:170-173`) while gating only the list (`:174`).
  const mainFacets = useMemo(
    () => inboxLocalFacets(data, mainFilters, { activeIssueIds }),
    [data, mainFilters, activeIssueIds],
  );
  const mainEmptyReason = mainInboxEmptyReason({
    visibleCount: visibleData.length,
    activeFilterCount: mainActiveFilterCount,
  });

  // Which view is showing. Local state, not URL-synced — mobile follows the
  // chat archive precedent (web keeps it in ?view=, a shared-link concern
  // this app doesn't have). `filtersOpen` is declared alongside it because the
  // facets query below is gated on it.
  //
  // `snoozed` is web's third tab (`inbox-view.ts`'s `InboxTab`). Mobile had
  // only two, so a notification's only exits were "read" and "archive".
  const [view, setView] = useState<"inbox" | "waiting" | "snoozed" | "archived">("inbox");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [workingSettingsOpen, setWorkingSettingsOpen] = useState(false);
  const [autoArchivePromptArmed, setAutoArchivePromptArmed] = useState(false);
  const [snoozeSheetTarget, setSnoozeSheetTarget] = useState<{
    itemId: string;
    read?: boolean;
    snoozed: boolean;
    standalone?: boolean;
  } | null>(null);
  const [toast, setToast] = useState<ActionToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback(
    (next: Omit<ActionToastState, "key">) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ ...next, key: Date.now() });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 4500);
    },
    [],
  );
  const dismissToast = useCallback(
    () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setToast(null);
    },
    [],
  );
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // If workspace switches to one without Multica 1.0, never strand on Waiting tab.
  useEffect(
    () => {
      if (!v1Enabled && view === "waiting") setView("inbox");
    },
    [v1Enabled, view],
  );

  // Multica 1.0 Waiting summaries & subscribed issue IDs — strictly gated on
  // `v1Enabled && isFocused` so older workspaces pay zero extra network cost.
  const waiting = useV1WaitingIssues(wsId, v1Enabled && isFocused);
  const { data: subscribedIssueIdList } = useQuery({
    ...subscribedIssueIdsOptions(wsId),
    enabled: !!wsId && v1Enabled && isFocused,
  });
  const subscribedIssueIds = useMemo<ReadonlySet<string>>(
    () => new Set(subscribedIssueIdList ?? []),
    [subscribedIssueIdList],
  );
  const snoozedIssueIds = useMemo<ReadonlySet<string>>(
    () => new Set((snoozedRows ?? []).map((row) => row.issue_id)),
    [snoozedRows],
  );
  const listedMainItems = useMemo(
    () => data.filter((item) => isInboxRowListed(item)),
    [data],
  );
  const v1Placement = useMemo(
    () =>
      v1Enabled
        ? buildV1InboxPlacement({
            items: rawMainItems,
            activityByIssueId,
            waitingIssueIds: waiting.waitingIssueIds,
          })
        : null,
    [v1Enabled, rawMainItems, activityByIssueId, waiting.waitingIssueIds],
  );
  const v1Partition = useMemo(
    () =>
      v1Enabled && v1Placement
        ? partitionV1InboxItems(visibleData, v1Placement)
        : null,
    [v1Enabled, v1Placement, visibleData],
  );
  const v1WorkingEntries = useMemo(() => {
    if (!v1Enabled || !v1Partition) return [];
    const excludedIssueIds = new Set<string>();
    for (const item of v1Partition.needsMe) {
      if (item.issue_id) excludedIssueIds.add(item.issue_id);
    }
    for (const item of v1Partition.updates) {
      if (item.issue_id) excludedIssueIds.add(item.issue_id);
    }
    return buildV1WorkingEntries({
      workingInboxItems: v1Partition.working,
      activityByIssueId,
      subscribedIssueIds,
      snoozedIssueIds,
      excludedIssueIds,
      includeSubscribedActive: mainActiveFilterCount === 0,
      scope: isGuest ? "mine" : v1Prefs.workingScope,
    });
  }, [
    v1Enabled,
    v1Partition,
    activityByIssueId,
    subscribedIssueIds,
    snoozedIssueIds,
    mainActiveFilterCount,
    isGuest,
    v1Prefs.workingScope,
  ],
  );
  const v1WaitingEntries = useMemo(() => {
    if (!v1Enabled || !v1Placement) return [];
    return buildV1WaitingEntries({
      waitingByIssueId: waiting.waitingByIssueId,
      inboxItems: listedMainItems,
      placement: v1Placement,
      subscribedIssueIds,
      snoozedIssueIds,
    });
  }, [
    v1Enabled,
    v1Placement,
    waiting.waitingByIssueId,
    listedMainItems,
    subscribedIssueIds,
    snoozedIssueIds,
  ],
  );
  const v1Unread = useMemo(
    () =>
      v1Enabled && v1Placement
        ? countV1InboxUnread(listedMainItems, v1Placement)
        : { needsMe: 0, updates: 0 },
    [v1Enabled, v1Placement, listedMainItems],
  );
  const v1Rows = useMemo(
    () =>
      v1Enabled && v1Partition
        ? buildV1InboxListRows({
            needsMeItems: v1Partition.needsMe,
            updateItems: v1Partition.updates,
            workingEntries: v1WorkingEntries,
            workingCollapsed: v1Prefs.workingCollapsed,
            workingOthersCollapsed: v1Prefs.workingOthersCollapsed,
            workingCompact: v1Prefs.workingCompact,
            workingScope: isGuest ? "mine" : v1Prefs.workingScope,
          })
        : [],
    [
      v1Enabled,
      v1Partition,
      v1WorkingEntries,
      v1Prefs.workingCollapsed,
      v1Prefs.workingOthersCollapsed,
      v1Prefs.workingCompact,
      v1Prefs.workingScope,
      isGuest,
    ],
  );

  // Gated on the view, matching web (`enabled: isArchivedView`): these are the
  // archive's rows, and fetching a page of them while the user reads the main
  // inbox would spend a request and 50 rows of memory on a list nobody asked
  // for. The entry row's COUNT does not need them — it comes from the facets
  // query below, which is a few hundred bytes of counts.
  const {
    data: archivedPages,
    isLoading: archivedLoading,
    isError: archivedError,
    error: archivedErrorObj,
    refetch: refetchArchived,
    isRefetching: isRefetchingArchived,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    ...archivedInboxPagesOptions(wsId, filters),
    enabled: !!wsId && view === "archived",
  });

  // Unfiltered facets, for the entry row's count. The archive's size must not
  // change when the user narrows the list, or the number under the main inbox
  // would describe their last filter instead of the archive. Keyed by the
  // empty filter set, so it is its own cache entry — and the one archive
  // request that runs in both views, because the entry row is rendered in both.
  const {
    data: archivedFacets,
    isError: facetsUnavailable,
    isPending: facetsPending,
  } = useQuery({
    ...archivedInboxFacetsOptions(wsId, EMPTY_FILTERS),
    enabled: !!wsId && isFocused,
  });

  // Fallback for a server with no facets endpoint: the capped legacy list,
  // fetched ONLY when the facets failed and only while the main view is
  // showing. It is a lower bound (that endpoint's own LIMIT), which is why it
  // is a fallback and not the source. `retry: false` because a 404 on an
  // endpoint the server does not have is not worth three attempts.
  const legacyArchivedQuery = useQuery({
    ...archivedInboxListOptions(wsId),
    enabled: !!wsId && view === "inbox" && facetsUnavailable,
    retry: false,
  });
  const legacyRowCount = useMemo(
    () =>
      legacyArchivedQuery.data
        ? deduplicateArchivedInboxItems(legacyArchivedQuery.data).length
        : undefined,
    [legacyArchivedQuery.data],
  );

  // Facets for the filter menu: SAME filters as the list, because every count
  // is "how many rows selecting this would reveal" and that answer depends on
  // the other active dimensions. Enabled only while the sheet is open — the
  // counts are menu content, and fetching them for the background list would
  // be a request per filter change with nothing on screen to show for it.
  //
  // Gated on the archived view as well as the open sheet. Both lists now open
  // the same sheet, and the main list's counts are computed locally
  // (`inboxLocalFacets`) — so without this gate, opening the filter on the main
  // inbox would spend a request on the archive's facets and then discard the
  // answer. The archive's own counts are the only ones this query has ever
  // been for.
  const {
    data: facets,
    isLoading: facetsLoading,
    isError: facetsError,
    refetch: refetchFacets,
  } = useQuery({
    ...archivedInboxFacetsOptions(wsId, filters),
    enabled: !!wsId && filtersOpen && view === "archived",
  });

  // Every fetched page, flattened and deduplicated by issue ACROSS page
  // boundaries (see `archivedRowsFromPages`): the cursor pages by time, so one
  // issue's notifications can straddle two pages, and deduplicating per page
  // would render that issue twice.
  const rawArchivedItems = useMemo(
    () => archivedRowsFromPages(archivedPages?.pages),
    [archivedPages],
  );

  // Priority filtering is always available here, and this is NOT the
  // capability probe the main inbox uses. The paged endpoint guarantees the
  // projection: it selects `iss.priority AS issue_priority` in SQL, so every
  // row of every page carries the key — including rows with no linked issue,
  // which serialize `null`. Measured against the live server across the
  // unfiltered archive and four filter combinations: 938 rows, 0 missing.
  //
  // Probing it from the returned rows (as `inboxPriorityFilterSupport` does for
  // the main inbox, whose endpoint predates the column) would be worse than
  // redundant, it would be circular: the filtered response holds only rows the
  // priority filter matched, so a probe over it answers "did the server honour
  // what I sent" instead of "does this backend have priorities" — and an EMPTY
  // result answers "unknown", which `inboxFiltersForPrioritySupport` reads as
  // "cannot filter" and strips the selection. The header and the client-side
  // pass would then disagree with the request actually on the wire, which is
  // exactly what the device run showed: a list filtered to `priorities=urgent`
  // still labelled 910 with no filter badge. Web hardcodes `"supported"` for
  // the archived view for the same reason (`inbox-page.tsx:151`).
  const prioritySupport = archivedPriorityFilterSupport();

  // The server filters, so this should be a no-op on a settled page — it earns
  // its place on the edges: an optimistic unarchive lands here before the
  // invalidate refetches, and a filter toggled while a page is in flight must
  // not leave the now-excluded rows on screen.
  //
  // `archivedFilters` is the view's effective selection: `inboxFiltersForArchive`
  // blanks the idle dimension, because the archive's list cannot honour it —
  // the store keeps the user's choice for the main inbox, but counting it here
  // would put a badge on a trigger whose list is not narrowed and enable Clear
  // for a selection this view cannot show. Web draws the same line with
  // `effectiveFilters` (`inbox-page.tsx:166-170`).
  const archivedFilters = useMemo(
    () => inboxFiltersForArchive(filters),
    [filters],
  );
  const archivedActiveFilterCount = inboxFilterCount(archivedFilters);
  const archivedData = useMemo(
    () => filterInboxItems(rawArchivedItems, archivedFilters),
    [rawArchivedItems, archivedFilters],
  );
  // The archive's real size — the facet total when the facets answered, and a
  // lower bound from the capped list when they could not (see
  // `archivedEntryCount`). Either way it is the archive, not the rows fetched
  // so far.
  const archivedTotal = archivedEntryCount({
    facetTotal: archivedInboxTotal(archivedFacets),
    facetsUnavailable,
    legacyRowCount,
  });
  const countUnavailable = archivedCountUnavailable({
    facetsUnavailable,
    fallbackPending: facetsPending || legacyArchivedQuery.isPending,
    fallbackUnavailable: legacyArchivedQuery.isError,
  });
  const emptyReason = archivedEmptyReason({
    visibleCount: archivedData.length,
    activeFilterCount: archivedActiveFilterCount,
  });

  // One entry point for "fetch the next page", shared by the footer's press
  // target and the list's `onEndReached`. `fetchNextPage` is a no-op with no
  // next page, and the in-flight guard stops a scroll from firing a second
  // request for the page a press already asked for.
  const loadNextArchivedPage = useCallback(() => {
    if (!hasNextPage || isFetchingNextPage) return;
    void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const markRead = useMarkInboxRead();
  const markUnread = useMarkInboxUnread();
  const archive = useArchiveInbox();
  const unarchive = useUnarchiveInbox();
  const deleteInbox = useDeleteInbox();
  const retrySourceContext = useRetrySourceContextQuickCreate();
  const unsubscribeArchive = useUnsubscribeAndArchiveInbox();
  const snooze = useSnoozeInbox();
  const unsnooze = useUnsnoozeInbox();
  const markAllRead = useMarkAllInboxRead();
  const archiveAll = useArchiveAllInbox();
  const archiveAllRead = useArchiveAllReadInbox();
  const archiveCompleted = useArchiveCompletedInbox();

  // Never strand the user on an empty archive: when the last archived issue is
  // restored (or a new notification revives it into the main inbox), fall back
  // to the main list. Gated on the load so a cold-open doesn't bounce before
  // the data lands, and on error so a failed fetch swaps the error message
  // for the main list and leaves the user with no idea it failed (web
  // inbox-page.tsx:188-208).
  //
  // Gated on `emptyReason` too, and that gate is the difference between a
  // helpful fallback and a bug: a filter that matches nothing also leaves the
  // list at zero, and bouncing the user to the main inbox there would eject
  // them from the archive for using its filter. Only a genuinely empty archive
  // falls back; a filtered-to-nothing one stays put and says so.
  useEffect(() => {
    if (view !== "archived") return;
    if (archivedLoading) return;
    if (archivedError) return;
    if (emptyReason !== "archive") return;
    setView("inbox");
  }, [view, archivedLoading, archivedError, emptyReason]);

  const onPressItem = useCallback((item: InboxItem) => {
    setAutoArchivePromptArmed(true);
    if (!item.read && view === "inbox") {
      // Optimistic read flip lives in useMarkInboxRead.onMutate — fires
      // setQueryData synchronously before the cancelQueries await, so the
      // row is already styled "read" by the time iOS captures the source
      // snapshot for the native stack push transition.
      markRead.mutate(item.id);
    }
    // Archived rows don't trigger markRead — the archived list carries no
    // unread dots and the server's unread count excludes archived items, so
    // a flip there would report success and change nothing on screen.
    if (!wsSlug) return;
    if (item.issue_id) {
      // Issue-backed notification → the issue detail screen. Carries the
      // inbox origin so that screen's header can offer the Archive /
      // Unarchive toggle (reversed by the view being read in) and the
      // marking of read — see issue/[id].tsx.
      router.push({
        pathname: "/[workspace]/issue/[id]",
        params: {
          workspace: wsSlug,
          id: item.issue_id,
          highlight: item.details?.comment_id,
          highlightRequest: item.details?.request_id,
          h: String(Date.now()),
          inbox: "1",
          inboxView: view,
          inboxItemId: item.id,
        },
      });
    } else if (item.details?.doc_id) {
      router.push({
        pathname: "/[workspace]/docs/[id]",
        params: {
          workspace: wsSlug,
          id: item.details.doc_id,
        },
      });
    } else if (
      item.type === "project_owner_joined" &&
      item.details?.project_id
    ) {
      router.push({
        pathname: "/[workspace]/project/[id]",
        params: {
          workspace: wsSlug,
          id: item.details.project_id,
        },
      });
    } else {
      // Plain notification (failed / unconfirmed quick-create, email …) with
      // no issue behind it — its own detail screen with the archive toggle
      // and the quick-create recovery affordance.
      router.push({
        pathname: "/[workspace]/inbox-item/[id]",
        params: {
          workspace: wsSlug,
          id: item.id,
          view: view === "archived" ? "archived" : "inbox",
        },
      });
    }
  }, [view, markRead, wsSlug]);

  // Long-press row menu — mirrors web's row context menu
  // (packages/views/inbox/components/inbox-item-actions.tsx):
  //   - main view: read-toggle (mark unread when read, mark read when not) +
  //     snooze + archive;
  //   - archived view: unarchive only. No read toggle there — archived rows
  //     are out of the unread count, and a toggle would report success and
  //     change nothing on screen.
  //
  // Snooze (MUL-9333) is offered from the main view only. A snoozed row is by
  // definition not archived and not in the main list, so there is nothing to
  // snooze from the archive, and a row inside the Snoozed view is already
  // snoozed — its menu offers the two ways back instead (see `onSnooze`).
  const confirmDeleteItem = useCallback(
    (item: InboxItem, inArchive: boolean) => {
      const descKey = item.issue_id
        ? inArchive
          ? "inbox.deleteDialog.issueDescription"
          : "inbox.deleteDialog.activeIssueDescription"
        : "inbox.deleteDialog.description";
      Alert.alert(t("inbox.deleteDialog.title"), t(descKey), [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("inbox.menu.delete"),
          style: "destructive",
          onPress: () => {
            deleteInbox.mutate(item.id, {
              onSuccess: () => {
                showToast({ message: t("inbox.toasts.deleted") });
              },
            });
          },
        },
      ]);
    },
    [t, deleteInbox, showToast],
  );

  const handleUnsubscribeAndArchive = useCallback(
    (item: InboxItem) => {
      const issueId = item.issue_id;
      if (!issueId) return;
      unsubscribeArchive.mutate(
        { id: item.id, issueId, scope: "issue" },
        {
          onSuccess: () => {
            showToast({
              message: t("inbox.toasts.unsubscribedArchived"),
              actionLabel: t("inbox.snooze.undo"),
              onAction: () => {
                void undoUnsubscribeArchiveInbox(qc, wsId, {
                  id: item.id,
                  issueId,
                }).then(
                  () =>
                    showToast({
                      message: t("subscription.undoRestoredToast"),
                    }),
                  () =>
                    showToast({
                      message: t("inbox.errors.undoUnsubscribeFailed"),
                      tone: "error",
                    }),
                );
              },
            });
          },
          onError: () => {
            showToast({
              message: t("inbox.errors.unsubscribeArchiveFailed"),
              tone: "error",
            });
          },
        },
      );
    },
    [unsubscribeArchive, showToast, t, qc, wsId],
  );

  const handleRetrySourceContext = useCallback(
    (item: InboxItem) => {
      const taskId = item.details?.task_id;
      if (!taskId) return;
      retrySourceContext.mutate(taskId, {
        onSuccess: () => {
          showToast({ message: t("inbox.toasts.sourceContextRetryStarted") });
        },
        onError: (err) => {
          showToast({
            message:
              err instanceof ApiError &&
              apiErrorCode(err) === "source_context_retry_unavailable"
                ? t("inbox.errors.sourceContextRetryUnavailable")
                : t("inbox.errors.sourceContextRetryFailed"),
            tone: "error",
          });
        },
      });
    },
    [retrySourceContext, showToast, t],
  );

  const onLongPressItem = useCallback((item: InboxItem) => {
    const canRetrySourceContext =
      item.type === "quick_create_failed" &&
      !!item.details?.source_context_id &&
      !!item.details?.task_id;

    if (view === "archived") {
      type ArchiveAction = "cancel" | "unarchive" | "retry" | "delete";
      const entries: { kind: ArchiveAction; label: string }[] = [
        { kind: "cancel", label: t("common.cancel") },
        { kind: "unarchive", label: t("inbox.menu.unarchive") },
      ];
      if (canRetrySourceContext) {
        entries.push({
          kind: "retry",
          label: t("inbox.detail.retryWithContext"),
        });
      }
      entries.push({ kind: "delete", label: t("inbox.menu.delete") });
      const deleteIndex = entries.findIndex((e) => e.kind === "delete");
      ActionSheet.showActionSheetWithOptions(
        {
          options: entries.map((e) => e.label),
          cancelButtonIndex: 0,
          destructiveButtonIndex: deleteIndex,
          title: getInboxDisplayTitle(item),
        },
        (i) => {
          const picked = entries[i ?? -1]?.kind;
          if (picked === "unarchive") unarchive.mutate(item.id);
          else if (picked === "retry") handleRetrySourceContext(item);
          else if (picked === "delete") confirmDeleteItem(item, true);
        },
      );
      return;
    }

    type MainAction =
      | "cancel"
      | "readToggle"
      | "snooze"
      | "retry"
      | "unsubscribeArchive"
      | "archive"
      | "delete";
    const entries: { kind: MainAction; label: string }[] = [
      { kind: "cancel", label: t("common.cancel") },
      {
        kind: "readToggle",
        label: item.read ? t("inbox.menu.markUnread") : t("inbox.menu.markRead"),
      },
      { kind: "snooze", label: t("inbox.snooze.action") },
    ];
    if (canRetrySourceContext) {
      entries.push({
        kind: "retry",
        label: t("inbox.detail.retryWithContext"),
      });
    }
    if (item.issue_id) {
      entries.push({
        kind: "unsubscribeArchive",
        label: t("inbox.menu.unsubscribeArchive"),
      });
    }
    entries.push({ kind: "archive", label: t("common.archive") });
    entries.push({ kind: "delete", label: t("inbox.menu.delete") });
    const deleteIndex = entries.findIndex((e) => e.kind === "delete");

    ActionSheet.showActionSheetWithOptions(
      {
        options: entries.map((e) => e.label),
        cancelButtonIndex: 0,
        destructiveButtonIndex: deleteIndex,
        title: getInboxDisplayTitle(item),
      },
      (i) => {
        const picked = entries[i ?? -1]?.kind;
        if (picked === "readToggle") {
          if (item.read) markUnread.mutate(item.id);
          else markRead.mutate(item.id);
        } else if (picked === "snooze") {
          setTimeout(() => {
            setSnoozeSheetTarget({
              itemId: item.id,
              read: item.read === true,
              snoozed: false,
            });
          }, 0);
        } else if (picked === "retry") {
          handleRetrySourceContext(item);
        } else if (picked === "unsubscribeArchive") {
          handleUnsubscribeAndArchive(item);
        } else if (picked === "archive") {
          archive.mutate(item.id);
        } else if (picked === "delete") {
          confirmDeleteItem(item, false);
        }
      },
    );
  }, [
    view,
    t,
    unarchive,
    markUnread,
    markRead,
    archive,
    confirmDeleteItem,
    handleUnsubscribeAndArchive,
    handleRetrySourceContext,
  ]);

  const handleCommitSnoozeSheet = useCallback(
    (until: Date) => {
      if (!snoozeSheetTarget) return;
      const { itemId, read: wasRead } = snoozeSheetTarget;
      const previous = cachedInboxSnoozedUntil(qc, wsId, itemId);
      void snooze.mutateAsync({ id: itemId, until }).then(
        () => {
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
              if (previous && previous.getTime() > Date.now()) {
                void snooze
                  .mutateAsync({ id: itemId, until: previous })
                  .catch(() => undefined);
              } else {
                void unsnooze
                  .mutateAsync({ id: itemId, read: wasRead })
                  .then(() =>
                    showToast({ message: t("inbox.snooze.toastUnsnoozed") }),
                  )
                  .catch(() => undefined);
              }
            },
          });
        },
        () => {
          showToast({ message: t("inbox.snooze.failed"), tone: "error" });
        },
      );
    },
    [snoozeSheetTarget, qc, wsId, snooze, unsnooze, intlLocale, t, showToast],
  );

  const handleUnsnoozeFromSheet = useCallback(
    (discard = false) => {
      if (!snoozeSheetTarget) return;
      const { itemId } = snoozeSheetTarget;
      void unsnooze
        .mutateAsync(discard ? { id: itemId, discard: true } : { id: itemId })
        .then(
          (res) => {
            const hasCounts =
              res != null &&
              (res.count !== undefined || res.discarded !== undefined);
            if (hasCounts && (res.count ?? 0) === 0 && (res.discarded ?? 0) === 0) {
              return;
            }
            showToast({
              message:
                discard && (res?.discarded ?? 0) > 0 && (res?.count ?? 0) === 0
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
    [snoozeSheetTarget, unsnooze, t, showToast],
  );

  const onPressIssueId = useCallback(
    (issueId: string) => {
      if (!wsSlug) return;
      router.push({
        pathname: "/[workspace]/issue/[id]",
        params: { workspace: wsSlug, id: issueId },
      });
    },
    [wsSlug],
  );

  // A row in the Snoozed view: tapping opens the issue, long-pressing or
  // tapping the actions button opens the two-stage snooze sheet.
  const onPressSnoozedRow = useCallback(
    (row: SnoozedInboxIssue) => {
      onPressIssueId(row.issue_id);
    },
    [onPressIssueId],
  );

  const onLongPressSnoozedRow = useCallback((row: SnoozedInboxIssue) => {
    setSnoozeSheetTarget({
      itemId: row.item_id,
      snoozed: true,
      standalone: row.standalone === true,
    });
  }, []);

  // Trailing batch menu — mirrors web's dropdown
  // (packages/views/inbox/components/inbox-page.tsx). "Mark all read" is
  // first (most common batch op); "Archive all" is destructive so it gets
  // the iOS red treatment + Alert confirm. Batch actions are MAIN-view only:
  // every entry archives from the main inbox, so offering them while the
  // archived list is on screen would read as "archive all of these" and do
  // the opposite (web hides the dropdown in the archived view too).
  const onPressMenu = () => {
    const options = [
      t("common.cancel"),
      t("inbox.menu.markAllRead"),
      t("inbox.menu.archiveAllRead"),
      t("inbox.menu.archiveCompleted"),
      t("inbox.menu.archiveAll"),
    ];
    ActionSheet.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex: 0,
        destructiveButtonIndex: 4,
        title: t("inbox.title"),
      },
      (i) => {
        if (i === 1) markAllRead.mutate();
        else if (i === 2) archiveAllRead.mutate();
        else if (i === 3) archiveCompleted.mutate();
        else if (i === 4) {
          Alert.alert(t("inbox.archiveAllTitle"), t("inbox.archiveAllMessage"), [
            { text: t("common.cancel"), style: "cancel" },
            {
              text: t("inbox.menu.archiveAll"),
              style: "destructive",
              onPress: () => archiveAll.mutate(),
            },
          ]);
        }
      },
    );
  };

  // Entry into the archive, shown under the main list (and under the empty
  // state too — that is exactly when a user goes looking for what they filed
  // away). Hidden at zero and in the archived view. Placement mirrors web
  // inbox-list.tsx and chat's archive entry.
  //
  // The count is the archive's real size, from the facet totals — NOT the
  // length of the rows fetched so far. Those rows are one cursor page; printing
  // them here was the visible half of the silent truncation this iteration
  // fixes, because a user reads a number under "Archived" as the total. The
  // filters deliberately do not narrow it: this row reports the archive, not
  // the reader's last search inside it.
  const archivedEntry =
    view === "inbox" && (archivedTotal > 0 || countUnavailable) ? (
      <Pressable
        onPress={() => setView("archived")}
        accessibilityLabel={t("inbox.archivedTitle")}
        className="flex-row items-center gap-3 px-4 py-3 mt-1 active:bg-secondary"
      >
        <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
          <Ionicons
            name="archive-outline"
            size={16}
            className="text-muted-foreground"
          />
        </View>
        <Text className="flex-1 text-body font-medium text-muted-foreground">
          {t("inbox.archivedTitle")}
        </Text>
        <Text className="text-body text-muted-foreground tabular-nums">
          {countUnavailable ? "—" : archivedTotal}
        </Text>
        <Ionicons
          name="chevron-forward"
          size={14}
          className="text-muted-foreground"
        />
      </Pressable>
    ) : null;

  const onArchiveItem = useCallback(
    (item: InboxItem) => archive.mutate(item.id),
    [archive],
  );
  const onUnarchiveItem = useCallback(
    (item: InboxItem) => unarchive.mutate(item.id),
    [unarchive],
  );
  const renderArchivedItem = useCallback(
    ({ item }: { item: InboxItem }) => (
      <SwipeableInboxRow
        item={item}
        action="restore"
        archived
        onPressItem={onPressItem}
        onActionItem={onUnarchiveItem}
        onLongPressItem={onLongPressItem}
      />
    ),
    [onPressItem, onUnarchiveItem, onLongPressItem],
  );
  const renderMainItem = useCallback(
    ({ item }: { item: InboxItem }) => (
      <SwipeableInboxRow
        item={item}
        action="archive"
        onPressItem={onPressItem}
        onActionItem={onArchiveItem}
        onLongPressItem={onLongPressItem}
      />
    ),
    [onPressItem, onArchiveItem, onLongPressItem],
  );
  const toggleWorkingCollapsed = useCallback(() => {
    v1Prefs.setWorkingCollapsed(!v1Prefs.workingCollapsed);
  }, [v1Prefs]);
  const toggleWorkingOthersCollapsed = useCallback(() => {
    v1Prefs.setWorkingOthersCollapsed(!v1Prefs.workingOthersCollapsed);
  }, [v1Prefs]);
  const openWorkingSettings = useCallback(() => {
    setWorkingSettingsOpen(true);
  }, []);
  const renderV1Row = useCallback(
    ({ item: row }: { item: V1InboxListRow }) => {
      switch (row.kind) {
        case "section_header":
          return (
            <V1SectionHeader
              section={row.section}
              count={row.count}
              collapsed={row.collapsed}
              scope={row.scope}
              onToggleCollapse={
                row.section === "working" ? toggleWorkingCollapsed : undefined
              }
              onOpenSettings={
                row.section === "working" ? openWorkingSettings : undefined
              }
            />
          );
        case "needs_me_caught_up":
          return <V1NeedsMeCaughtUpCard />;
        case "inbox_item":
          return (
            <SwipeableInboxRow
              item={row.item}
              action="archive"
              onPressItem={onPressItem}
              onActionItem={onArchiveItem}
              onLongPressItem={onLongPressItem}
            />
          );
        case "working_subgroup_header":
          return (
            <V1WorkingSubgroupHeader
              count={row.count}
              collapsed={row.collapsed}
              onToggle={toggleWorkingOthersCollapsed}
            />
          );
        case "working_entry":
          return (
            <V1WorkingRow
              entry={row.entry}
              compact={row.compact}
              onPressIssue={onPressIssueId}
              onPressInboxItem={onPressItem}
              onLongPressInboxItem={onLongPressItem}
            />
          );
      }
    },
    [
      toggleWorkingCollapsed,
      toggleWorkingOthersCollapsed,
      openWorkingSettings,
      onPressItem,
      onArchiveItem,
      onLongPressItem,
      onPressIssueId,
    ],
  );
  const archivedRefreshControl = useMemo(
    () => (
      <RefreshControl
        refreshing={isRefetchingArchived}
        onRefresh={refetchArchived}
      />
    ),
    [isRefetchingArchived, refetchArchived],
  );
  const mainRefreshControl = useMemo(
    () => <RefreshControl refreshing={isRefetching} onRefresh={refetch} />,
    [isRefetching, refetch],
  );

  // Multica 1.0 Waiting sub-view.
  if (view === "waiting") {
    return (
      <View className="flex-1 bg-background">
        <Header title={t("inbox.title")} right={<HeaderActions />} />
        <View className="flex-row items-center gap-2 px-4 pt-4 pb-3">
          <Pressable
            onPress={() => setView("inbox")}
            hitSlop={12}
            className="p-0.5"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons
              name="chevron-back"
              size={22}
              color={palette.foreground}
            />
          </Pressable>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("inbox.waiting.title")}
          </Text>
          <Text className="text-body text-muted-foreground tabular-nums">
            {v1WaitingEntries.length}
          </Text>
        </View>
        <InboxWaitingList
          entries={v1WaitingEntries}
          isLoading={waiting.isLoading}
          isRefetching={waiting.isRefetching}
          error={waiting.error}
          failed={waiting.failed}
          onRetry={waiting.retry}
          onPressIssue={onPressIssueId}
        />
      </View>
    );
  }

  // Snoozed sub-view: back row, then the entries soonest-back first. Same
  // shape as the archived sub-view.
  if (view === "snoozed") {
    return (
      <View className="flex-1 bg-background">
        <Header title={t("inbox.title")} right={<HeaderActions />} />
        <View className="flex-row items-center gap-2 px-4 pt-4 pb-3">
          <Pressable
            onPress={() => setView("inbox")}
            hitSlop={12}
            className="p-0.5"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons
              name="chevron-back"
              size={22}
              color={palette.foreground}
            />
          </Pressable>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("inbox.snooze.viewTitle")}
          </Text>
          <Text className="text-body text-muted-foreground tabular-nums">
            {snoozedRows?.length ?? 0}
          </Text>
        </View>
        <InboxSnoozedList
          rows={snoozedRows ?? []}
          onPressRow={onPressSnoozedRow}
          onLongPressRow={onLongPressSnoozedRow}
        />
        <InboxSnoozeSheet
          visible={snoozeSheetTarget !== null}
          snoozed={snoozeSheetTarget?.snoozed ?? true}
          onClose={() => setSnoozeSheetTarget(null)}
          onSnooze={handleCommitSnoozeSheet}
          onUnsnooze={
            snoozeSheetTarget?.snoozed
              ? () => handleUnsnoozeFromSheet(false)
              : undefined
          }
          onCancel={
            snoozeSheetTarget?.standalone
              ? () => handleUnsnoozeFromSheet(true)
              : undefined
          }
        />
        <AutoArchivePromptModal
        key={wsId ?? "none"}
        wsId={wsId}
        active={autoArchivePromptArmed}
      />
      <ActionToast toast={toast} onDismiss={dismissToast} />
      </View>
    );
  }

  // Archived sub-view: back row (arrow + title + count), a filter control,
  // then the paged rows. Swipe action is Restore; the header's batch menu is
  // hidden. Same shape as chat's archived view.
  if (view === "archived") {
    return (
      <View className="flex-1 bg-background">
        <Header title={t("inbox.title")} right={<HeaderActions />} />
        <View className="flex-row items-center gap-2 px-4 pt-4 pb-3">
          <Pressable
            onPress={() => setView("inbox")}
            hitSlop={12}
            className="p-0.5"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons
              name="chevron-back"
              size={22}
              className="text-foreground"
            />
          </Pressable>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("inbox.archivedTitle")}
          </Text>
          {/* The archive's real size, not the rows fetched so far — the same
              reasoning as the entry row in the main view. While a filter is
              active it reports the filtered count instead, because the list
              under it shows those rows: a total that disagreed with the list
              would read as the filter being broken. With no count available
              (a server without the facets endpoint, read from this view) an
              em dash stands in — inventing a number from the fetched pages
              would be the very conflation this iteration removes. */}
          <Text className="text-body text-muted-foreground tabular-nums">
            {archivedActiveFilterCount > 0
              ? archivedData.length
              : archivedTotal > 0
                ? archivedTotal
                : "—"}
          </Text>
          <Pressable
            onPress={() => setFiltersOpen(true)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={
              archivedActiveFilterCount > 0
                ? t("inbox.archivedFiltersActive", {
                    count: archivedActiveFilterCount,
                  })
                : t("inbox.archivedFilters")
            }
            className="flex-row items-center gap-1 p-0.5"
          >
            <Ionicons
              name="filter-outline"
              size={18}
              color={
                archivedActiveFilterCount > 0
                  ? palette.primary
                  : palette.mutedForeground
              }
            />
            {/* The count beside the glyph, so an active filter is visible
                without opening the sheet — web puts the same number on its
                trigger (`inbox-filter-menu.tsx`). */}
            {archivedActiveFilterCount > 0 ? (
              <Text className="text-caption font-medium text-primary tabular-nums">
                {archivedActiveFilterCount}
              </Text>
            ) : null}
          </Pressable>
        </View>
        <InboxArchiveFilterSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title={t("inbox.archivedFilters")}
          wsId={wsId}
          filters={filters}
          facets={facets}
          facetsLoading={facetsLoading}
          facetsError={facetsError}
          onRetryFacets={() => void refetchFacets()}
          prioritySupport={prioritySupport}
          archived
          activeCount={archivedActiveFilterCount}
          onToggleStatus={(status) => wsId && toggleStatusFilter(wsId, status)}
          onTogglePriority={(priority) =>
            wsId && togglePriorityFilter(wsId, priority)
          }
          onToggleActor={(actor) => wsId && toggleActorFilter(wsId, actor)}
          onToggleUnreadOnly={() => wsId && toggleUnreadOnly(wsId)}
          onClear={() => wsId && clearFilters(wsId)}
        />
        {archivedError && rawArchivedItems.length > 0 ? (
          <InboxRefreshErrorBanner onRetry={() => void refetchArchived()} />
        ) : null}
        {archivedLoading ? (
          <InboxLoading />
        ) : archivedError && rawArchivedItems.length === 0 ? (
          <View className="px-4 gap-3 pt-4">
            <Text className="text-body text-destructive">
              {t("inbox.archivedLoadError")}
              {archivedErrorObj instanceof Error
                ? archivedErrorObj.message
                : t("common.unknownError")}
            </Text>
            <Button variant="outline" onPress={() => refetchArchived()}>
              <Text>{t("workspace.retry")}</Text>
            </Button>
          </View>
        ) : emptyReason === "archive" ? (
          // Transient: the fallback effect flips to the main list as soon as
          // the (non-loading, non-error, unfiltered) archive is confirmed
          // empty.
          <EmptyState icon="archive-outline" title={t("inbox.archivedEmpty")} className="flex-1" />
        ) : emptyReason === "filtered" ? (
          // Deliberately NOT the empty-archive copy: nothing is missing, the
          // selection is just narrow. Wording says which, and the way out is
          // one press rather than backing out of the archive.
          <EmptyState icon="filter-outline" title={t("inbox.archivedFilterEmpty")} className="flex-1">
            <Button variant="outline" onPress={() => wsId && clearFilters(wsId)}>
              <Text>{t("inbox.archivedFiltersClear")}</Text>
            </Button>
          </EmptyState>
        ) : (
          <FlashList
            data={archivedData}
            keyExtractor={extractInboxItemKey}
            ItemSeparatorComponent={InboxSeparator}
            drawDistance={450}
            maxItemsInRecyclePool={16}
            contentContainerStyle={INBOX_CONTENT_STYLE}
            renderItem={renderArchivedItem}
            // Touch-to-load-more is the footer's press target; `onEndReached`
            // also fires when the user scrolls to the bottom, which is what
            // makes the list feel continuous. Both go through one guard so a
            // scroll cannot double-fetch a page the press already asked for.
            onEndReached={loadNextArchivedPage}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              <InboxArchiveListFooter
                hasMore={!!hasNextPage}
                isLoadingMore={isFetchingNextPage}
                isError={isFetchNextPageError}
                paged={hasPagedBeyondFirst(archivedPages?.pages.length ?? 0)}
                onLoadMore={loadNextArchivedPage}
                onRetry={loadNextArchivedPage}
              />
            }
            refreshControl={archivedRefreshControl}
          />
        )}
      </View>
    );
  }

  // The three lists as tabs, mirroring web's `InboxTabs`
  // (`inbox-tabs.tsx`: inbox / snoozed / archived). Web puts them in the page
  // header; mobile had the archive behind a footer row under the last
  // notification, which on a deployment with ~2000 notifications means
  // scrolling past all of them to reach it — and would have buried the new
  // Snoozed view the same way. A tab row under the header is always one tap
  // away and shows both counts.
  const snoozedCount = snoozedRows?.length ?? 0;
  const waitingCount = v1WaitingEntries.length;
  const tab = (
    id: "inbox" | "waiting" | "snoozed" | "archived",
    label: string,
    count?: number,
    accentCount?: boolean,
  ) => {
    const active = view === id;
    return (
      <Pressable
        key={id}
        onPress={() => setView(id)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={count ? `${label} ${count}` : label}
        className={cn(
          "h-8 flex-row items-center gap-1.5 rounded-full px-3",
          active ? "bg-secondary" : "active:bg-secondary/60",
        )}
      >
        <Text
          className={cn(
            "text-label",
            active ? "font-semibold text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </Text>
        {count ? (
          <Text
            className={cn(
              "text-caption tabular-nums",
              accentCount
                ? "font-semibold text-primary"
                : active
                  ? "text-foreground"
                  : "text-muted-foreground",
            )}
          >
            {count}
          </Text>
        ) : null}
      </Pressable>
    );
  };
  const inboxTabs = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="flex-row items-center gap-1 px-3 pb-2"
      className="grow-0"
      accessibilityRole="tablist"
    >
      {tab(
        "inbox",
        t("inbox.title"),
        v1Enabled ? v1Unread.needsMe : undefined,
        v1Enabled,
      )}
      {v1Enabled
        ? tab("waiting", t("inbox.waiting.title"), waitingCount)
        : null}
      {tab("snoozed", t("inbox.snooze.viewTitle"), snoozedCount)}
      {tab(
        "archived",
        t("inbox.archivedTitle"),
        countUnavailable ? undefined : archivedTotal,
      )}
    </ScrollView>
  );

  return (
    <View className="flex-1 bg-background">
      <Header
        title={t("inbox.title")}
        right={
          <>
            {/* The filter entry. Web puts one `InboxFilterMenu` beside the
                title and passes it whichever list is on screen
                (`inbox-page.tsx:513-518`); mobile had it only inside the
                archived branch, so the main list had no way to narrow. Same
                trigger shape as the archived sub-view's, one screen up.
                `h-10 min-w-10` matches the neighbouring `IconButton`'s touch
                target; web's trigger widens to fit the count the same way
                (`w-auto px-2`), and the glyph plus count is the idiom the
                archived sub-view already uses. */}
            <Pressable
              onPress={() => setFiltersOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                mainActiveFilterCount > 0
                  ? t("inbox.filtersActive", { count: mainActiveFilterCount })
                  : t("inbox.filters")
              }
              className="h-10 min-w-10 flex-row items-center justify-center gap-1 px-1.5 active:bg-accent rounded-md"
            >
              <Ionicons
                name="filter-outline"
                size={20}
                color={
                  mainActiveFilterCount > 0
                    ? palette.primary
                    : palette.foreground
                }
              />
              {mainActiveFilterCount > 0 ? (
                <Text className="text-caption font-medium text-primary tabular-nums">
                  {mainActiveFilterCount}
                </Text>
              ) : null}
            </Pressable>
            <IconButton
              name="ellipsis-horizontal"
              onPress={onPressMenu}
              accessibilityLabel={t("inbox.actions")}
            />
            <HeaderActions />
          </>
        }
      />
      {inboxTabs}
      <InboxArchiveFilterSheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t("inbox.filters")}
        wsId={wsId}
        filters={mainFilters}
        facets={mainFacets}
        facetsLoading={false}
        prioritySupport={mainPrioritySupport}
        archived={false}
        activeCount={mainActiveFilterCount}
        onToggleStatus={(status) => wsId && toggleStatusFilter(wsId, status)}
        onTogglePriority={(priority) =>
          wsId && togglePriorityFilter(wsId, priority)
        }
        onToggleActor={(actor) => wsId && toggleActorFilter(wsId, actor)}
        onToggleUnreadOnly={() => wsId && toggleUnreadOnly(wsId)}
        onToggleIdleOnly={() => wsId && toggleIdleOnly(wsId)}
        onClear={() => wsId && clearFilters(wsId)}
      />
      {error && rawItems !== undefined ? (
        <InboxRefreshErrorBanner onRetry={() => void refetch()} />
      ) : null}
      {isLoading || idleFilterPending ? (
        // `idleFilterPending` rides the same skeleton as the inbox query
        // itself: an idle selection whose task snapshot has not answered has
        // no list to draw yet, and the two wrong answers (draw everything, or
        // draw nothing and call it "no matches") are both worse than the
        // loading state the user already understands.
        <InboxLoading />
      ) : error && rawItems === undefined ? (
        <View className="px-4 gap-3 pt-4">
          <Text className="text-body text-destructive">
            {t("inbox.loadError")}
            {error instanceof Error ? error.message : t("common.unknownError")}
          </Text>
          <Button variant="outline" onPress={() => refetch()}>
            <Text>{t("workspace.retry")}</Text>
          </Button>
        </View>
      ) : mainEmptyReason !== "none" && (!v1Enabled || v1Rows.length === 0) ? (
        <View className="flex-1">
          {mainEmptyReason === "filtered" ? (
            // Deliberately NOT the empty-inbox copy: the inbox is not empty,
            // the selection is just narrow — and on this deployment it is
            // narrow enough to hide all 339 groups. Web draws the same
            // distinction (`inbox-page.tsx:602-617`), and the way out is one
            // press rather than clearing four dimensions by hand.
            <EmptyState icon="filter-outline" title={t("inbox.filterEmpty")} className="flex-1">
              <Button variant="outline" onPress={() => wsId && clearFilters(wsId)}>
                <Text>{t("inbox.archivedFiltersClear")}</Text>
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon="mail-open-outline"
              title={t("inbox.zero")}
              description={t("inbox.emptySubtitle")}
              className="flex-1"
            />
          )}
          {/* The archive entry is shown under BOTH empty states, matching
              web: its `InboxList` renders the footer (which carries this
              entry) in its empty branch whatever the label
              (`inbox-list.tsx:201-217`). "Nothing matches my filter" must not
              also hide the way to the archive, which is where a user who
              filed something away goes looking. */}
          {archivedEntry}
        </View>
      ) : v1Enabled ? (
        v1Rows.length === 0 ? (
          <View className="flex-1">
            <EmptyState
              icon="mail-open-outline"
              title={t("inbox.zero")}
              description={t("inbox.emptySubtitle")}
              className="flex-1"
            />
            {archivedEntry}
          </View>
        ) : (
          <FlashList
            data={v1Rows}
            keyExtractor={extractV1RowKey}
            getItemType={getV1RowType}
            drawDistance={450}
            maxItemsInRecyclePool={16}
            contentContainerStyle={INBOX_CONTENT_STYLE}
            ListFooterComponent={archivedEntry}
            renderItem={renderV1Row}
            refreshControl={mainRefreshControl}
          />
        )
      ) : (
        <FlashList
          data={visibleData}
          keyExtractor={extractInboxItemKey}
          ItemSeparatorComponent={InboxSeparator}
          drawDistance={450}
          maxItemsInRecyclePool={16}
          contentContainerStyle={INBOX_CONTENT_STYLE}
          ListFooterComponent={archivedEntry}
          renderItem={renderMainItem}
          refreshControl={mainRefreshControl}
        />
      )}
      <V1WorkingSettingsSheet
        visible={workingSettingsOpen}
        onClose={() => setWorkingSettingsOpen(false)}
        compact={v1Prefs.workingCompact}
        scope={isGuest ? "mine" : v1Prefs.workingScope}
        canToggleWorkspaceScope={!isGuest}
        onCompactChange={(next) => v1Prefs.setWorkingCompact(next)}
        onScopeChange={(next) => v1Prefs.setWorkingScope(next)}
      />
      <InboxSnoozeSheet
        visible={snoozeSheetTarget !== null}
        snoozed={snoozeSheetTarget?.snoozed ?? false}
        onClose={() => setSnoozeSheetTarget(null)}
        onSnooze={handleCommitSnoozeSheet}
        onUnsnooze={
          snoozeSheetTarget?.snoozed
            ? () => handleUnsnoozeFromSheet(false)
            : undefined
        }
        onCancel={
          snoozeSheetTarget?.standalone
            ? () => handleUnsnoozeFromSheet(true)
            : undefined
        }
      />
      <AutoArchivePromptModal
        key={wsId ?? "none"}
        wsId={wsId}
        active={autoArchivePromptArmed}
      />
      <ActionToast toast={toast} onDismiss={dismissToast} />
    </View>
  );
}

/**
 * Non-destructive inline banner shown when a background refresh times out or
 * fails while cached inbox rows are already on screen. Keeps the list usable
 * instead of replacing the screen with a full-page error.
 */
function InboxRefreshErrorBanner({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <View className="mx-4 mt-2 mb-1 flex-row items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
      <Text className="flex-1 text-caption text-destructive" numberOfLines={2}>
        {t("inbox.refreshFailedBanner")}
      </Text>
      <Pressable
        onPress={onRetry}
        hitSlop={8}
        className="rounded-md bg-background px-2.5 py-1 border border-border active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t("workspace.retry")}
      >
        <Text className="text-caption font-medium text-foreground">
          {t("workspace.retry")}
        </Text>
      </Pressable>
    </View>
  );
}

// Loading state — 6 row-shaped Skeletons matching InboxRow's layout
// (avatar circle + two text lines). Perceived perf wins over a centered
// spinner because the eye immediately sees the list-like structure.
function InboxLoading() {
  return (
    <View className="px-4 pt-4 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} className="flex-row gap-3">
          <Skeleton className="size-9 rounded-full" />
          <View className="flex-1 gap-2 pt-1">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </View>
        </View>
      ))}
    </View>
  );
}
