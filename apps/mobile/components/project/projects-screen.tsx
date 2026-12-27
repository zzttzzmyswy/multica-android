/**
 * Shared projects browser — the list body only (loading / error / empty /
 * rows), no screen chrome. Used by both the "Projects" bottom-tab
 * (`(tabs)/projects.tsx`, which draws its own `<Header>`) and the
 * `more/projects` push screen (native Stack header). The `+` create action
 * is a prop: each host renders it where that route's header lives, so we
 * never double-draw a title bar.
 *
 * Search / filter / sort / multi-select (web projects-page parity,
 * MYS-1020): a search field, status + priority + lead filter chips, a sort
 * picker (5 fields × direction), and a batch toolbar (pin/unpin any member,
 * delete workspace admin) that appears in long-press selection mode. Sort +
 * filter state lives in a session store; search and selection stay
 * session-local like web.
 *
 * Lead chips (iter-130) mirror web's `leads` dimension
 * (projects-page.tsx:855-865,1076-1098): the option set is derived from the
 * loaded projects themselves — composite `type:id` refs with an occurrence
 * count — so a project with no lead contributes no option (web has no
 * "unassigned" row either), and the chips stay empty until a project
 * actually carries a lead.
 *
 * WS `project:*` events keep the cache fresh via the listing-level
 * realtime hook (`useProjectsRealtime` in `_layout.tsx`), so
 * pull-to-refresh is rarely needed but kept for the cellular-edge case
 * where a WS reconnect missed events.
 */
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { create } from "zustand";
import type {
  Project,
  ProjectPriority,
  ProjectStatus,
} from "@multica/core/types";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { ProjectRow } from "@/components/project/project-row";
import { projectListOptions } from "@/data/queries/projects";
import { pinListOptions } from "@/data/queries/pins";
import { memberListOptions } from "@/data/queries/members";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAuthStore } from "@/data/auth-store";
import { useActorLookup } from "@/data/use-actor-name";
import {
  useBatchDeleteProjects,
  useBatchPinToggle,
} from "@/data/mutations/project-batch";
import { useTranslation } from "@/lib/i18n/react";
import { useProjectArchiveActions } from "@/lib/use-project-archive";
import { useProjectChatReplies } from "@/lib/use-project-chat-replies";
import { ActionSheet } from "@/lib/action-sheet";
import { catalogRead } from "@/lib/catalog-read";
import {
  projectPriorityLabel,
  projectStatusLabel,
} from "@/lib/project-status";
import { cn } from "@/lib/utils";
import {
  countActiveProjectFilters,
  EMPTY_PROJECT_FILTERS,
  filterProjects,
  PROJECT_PRIORITIES,
  PROJECT_SCOPES,
  projectScopeCounts,
  type ProjectScope,
  PROJECT_SORT_DEFAULT_DIRECTION,
  PROJECT_SORT_FIELDS,
  PROJECT_STATUSES,
  leadFilterOptions,
  sortProjects,
  toggleInList,
  type ProjectListFilters,
  type ProjectSortField,
} from "@/lib/filter-projects";
import { ProjectCellEditor } from "@/components/project/project-cell-editor";
import {
  PROJECT_CELL_TITLE_KEY,
  type ProjectCellColumn,
} from "@/lib/project-inline-edit";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

// Sort + filter dimensions persist for the session; web persists these in
// its view store but a session-scoped store keeps the phone honest when a
// teammate re-shares a filter — and matches how mobile's issue list treats
// filters (see data/stores/issue-filter-slice.ts).
interface ProjectMobileViewState {
  sortField: ProjectSortField;
  sortDirection: "asc" | "desc";
  filters: ProjectListFilters;
  /**
   * Lifecycle scope (iteration 302, web `projects-page.tsx` `ProjectScope`).
   * Session-scoped like the other dimensions above. `all` is the default and
   * means "the live lifecycle": archived projects sit outside it, in `archived`.
   */
  scope: ProjectScope;
  setSort: (field: ProjectSortField, direction: "asc" | "desc") => void;
  toggleFilter: (key: "statuses" | "priorities" | "leads", value: string) => void;
  setScope: (scope: ProjectScope) => void;
  clearFilters: () => void;
}

const DEFAULT_VIEW = {
  sortField: "created" as ProjectSortField,
  sortDirection: PROJECT_SORT_DEFAULT_DIRECTION.created,
  filters: EMPTY_PROJECT_FILTERS,
  scope: "all" as ProjectScope,
};

/** The scope switch's labels. Explicit so a new scope cannot be added without
 *  a name — the same contract `PROJECT_ROW_ACTION_LABEL_KEY` has. */
const PROJECT_SCOPE_LABEL_KEY: Record<ProjectScope, string> = {
  all: "projects.scopeAll",
  active: "projects.scopeActive",
  closed: "projects.scopeClosed",
  archived: "projects.scopeArchived",
};

export const useProjectMobileViewStore = create<ProjectMobileViewState>()(
  (set) => ({
    ...DEFAULT_VIEW,
    setSort: (field, direction) =>
      set({ sortField: field, sortDirection: direction }),
    toggleFilter: (key, value) =>
      set((state) => ({
        filters: {
          ...state.filters,
          [key]: toggleInList(state.filters[key], value),
        },
      })),
    setScope: (scope) => set({ scope }),
    clearFilters: () => set({ filters: { ...EMPTY_PROJECT_FILTERS } }),
  }),
);

function ProjectSeparator() {
  return <View className="h-px bg-border ml-4" />;
}

export function ProjectsScreen({
  onCreate,
}: {
  /** Called when the "+" header action is pressed. */
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const { resolveActorName } = useActorLookup();

  const { data = [], isLoading, error, refetch, isRefetching } = useQuery(
    projectListOptions(wsId),
  );
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const { statusByProject: replyStatusByProject } = useProjectChatReplies();
  const pinsRead = catalogRead(
    useQuery({
      ...pinListOptions(wsId, currentUserId),
      enabled: !!wsId && !!currentUserId,
    }),
  );
  const pins = pinsRead.items;

  const sortField = useProjectMobileViewStore((s) => s.sortField);
  const sortDirection = useProjectMobileViewStore((s) => s.sortDirection);
  const filters = useProjectMobileViewStore((s) => s.filters);
  const scope = useProjectMobileViewStore((s) => s.scope);
  const setSort = useProjectMobileViewStore((s) => s.setSort);
  const toggleFilter = useProjectMobileViewStore((s) => s.toggleFilter);
  const setScope = useProjectMobileViewStore((s) => s.setScope);
  const clearFilters = useProjectMobileViewStore((s) => s.clearFilters);

  const [search, setSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());

  const isWorkspaceAdmin = useMemo(() => {
    if (!currentUserId) return false;
    return members.some(
      (m) =>
        m.user_id === currentUserId &&
        (m.role === "owner" || m.role === "admin"),
    );
  }, [members, currentUserId]);

  const pinnedProjectIds = useMemo(() => {
    const s = new Set<string>();
    for (const pin of pins) if (pin.item_type === "project") s.add(pin.item_id);
    return s;
  }, [pins]);

  // Scope and filters compose: the scope decides which lifecycle bucket a row
  // is in, the chips narrow within it. Neither hides a row from the other.
  const visible = useMemo(
    () =>
      sortProjects(
        filterProjects(data, search, filters, scope),
        sortField,
        sortDirection,
      ),
    [data, search, filters, scope, sortField, sortDirection],
  );

  // Counts read the FULL set, never `visible`: a badge that changes when you
  // toggle an unrelated status chip would make the switch look like a filter.
  const scopeCounts = useMemo(() => projectScopeCounts(data), [data]);

  // Lead filter options derive from the FULL project set (not `visible`) so
  // toggling another dimension never makes a lead chip disappear — same rule
  // as web's `leadOptions` useMemo. A project without a lead contributes
  // nothing, which is why there is no "unassigned" chip: web's loop
  // `continue`s on the same condition.
  //
  // Reads through the shared decision (`filter-projects.ts:leadFilterOptions`):
  // the chip's TEXT is withheld while its directory is unread, but its ORDER is
  // settled on the composite reference so the chips do not reshuffle as
  // directories answer (MYS-2227 — the same split iteration 255 made for the
  // issue table's grouped cells).
  const leadOptions = useMemo(
    () => leadFilterOptions(data, resolveActorName),
    [data, resolveActorName],
  );

  const activeFilterCount = countActiveProjectFilters(filters);

  const selectedProjects = useMemo(
    () => visible.filter((p) => selectedIds.has(p.id)),
    [visible, selectedIds],
  );
  const allSelected =
    visible.length > 0 && selectedProjects.length === visible.length;

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds(allSelected ? new Set() : new Set(visible.map((p) => p.id)));
  }, [allSelected, visible]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const batchPin = useBatchPinToggle();
  const batchDelete = useBatchDeleteProjects();

  // Archive flow (iteration 302). Mounted ONCE for the whole list — the
  // mutations take the project id as their variable rather than binding it at
  // hook construction, so a list of any length shares one instance. Web has the
  // same shape (`useArchiveProjects` holds no per-row state).
  const archiveFlow = useProjectArchiveActions();
  const requestRowArchive = archiveFlow.requestArchive;
  const requestRowRestore = archiveFlow.requestRestore;

  // Row-level writes (MYS-2197). Both go through the SAME mutations the batch
  // toolbar uses: `batchPin` already wraps the shared pin pair, and the delete
  // takes a one-element id list through `useBatchDeleteProjects` rather than
  // standing up a second delete path — `useDeleteProject` is bound to a single
  // id at hook-construction time, so a row menu could not share one instance
  // across rows anyway, and the batch mutation already owns exactly this
  // snapshot → filter → restore sequence for a set of ids. That keeps one
  // confirmed question and one failure alert for both entry points, which is
  // the split web has (`ProjectRowActions` and `ProjectBatchToolbar` mount the
  // same `useDeleteProject`).
  const toggleRowPin = useCallback(
    (project: Project, pinned: boolean) => {
      if (pinned) batchPin.unpin(project.id);
      else batchPin.pin(project.id);
    },
    [batchPin],
  );

  const confirmRowDelete = useCallback(
    (project: Project) => {
      Alert.alert(
        t("project.deleteTitle"),
        t("project.deleteMessage"),
        [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("projects.batchDelete"),
            style: "destructive",
            onPress: () =>
              batchDelete.mutate([project.id], {
                onError: (err) =>
                  Alert.alert(
                    t("project.deleteFailed"),
                    err instanceof Error
                      ? err.message
                      : t("common.unknownError"),
                  ),
              }),
          },
        ],
      );
    },
    [batchDelete, t],
  );

  // The row menu's props, shared by both views (MYS-2197). `pinsResolved` is
  // the load-bearing half: the kebab refuses to name a pin direction while the
  // pin list is still loading or failed, because `pinnedProjectIds` is empty in
  // both of those states and reading that emptiness as "nothing is pinned"
  // would offer 「置顶」 over a project the user already pinned.
  const rowMenu = useMemo(
    () => ({
      pinnedIds: pinnedProjectIds,
      pinsResolved: pinsRead.isResolved,
      canDelete: isWorkspaceAdmin,
      onTogglePin: toggleRowPin,
      onDelete: confirmRowDelete,
      onArchive: requestRowArchive,
      onRestore: requestRowRestore,
    }),
    [
      pinnedProjectIds,
      pinsRead.isResolved,
      isWorkspaceAdmin,
      toggleRowPin,
      confirmRowDelete,
      requestRowArchive,
      requestRowRestore,
    ],
  );

  // In-row status / priority / lead editing (MYS-2202), shared by both views
  // the way `rowMenu` is — one sheet, one write path, so the table and the card
  // cannot drift on either. The target is re-derived from `visible` on every
  // render (below) so a write that lands while the sheet is open is reflected
  // immediately, and so a project filtered or deleted out from under the open
  // sheet closes it instead of editing a stale row.
  const [cellKey, setCellKey] = useState<{
    projectId: string;
    column: ProjectCellColumn;
  } | null>(null);

  const cellTarget = useMemo(() => {
    if (!cellKey) return null;
    const project = visible.find((p) => p.id === cellKey.projectId);
    return project ? { project, column: cellKey.column } : null;
  }, [cellKey, visible]);

  const openCellEditor = useCallback(
    (project: Project, column: ProjectCellColumn) =>
      setCellKey({ projectId: project.id, column }),
    [],
  );
  const closeCellEditor = useCallback(() => setCellKey(null), []);

  const inlineEdit = useMemo(
    () => ({ onEdit: openCellEditor, selectionMode }),
    [openCellEditor, selectionMode],
  );

  const confirmBatchDelete = useCallback(() => {
    const ids = selectedProjects.map((p) => p.id);
    if (ids.length === 0) return;
    Alert.alert(
      t("projects.batchDeleteTitle"),
      t("projects.batchDeleteMessage", { count: ids.length }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("projects.batchDelete"),
          style: "destructive",
          onPress: () =>
            batchDelete.mutate(ids, {
              onSuccess: clearSelection,
              onError: (err) =>
                Alert.alert(
                  t("projects.batchDeleteFailed"),
                  err instanceof Error
                    ? err.message
                    : t("common.unknownError"),
                ),
            }),
        },
      ],
    );
  }, [selectedProjects, batchDelete, clearSelection, t]);

  const anyUnpinnedSelected = selectedProjects.some(
    (p) => !pinnedProjectIds.has(p.id),
  );

  const handleBatchPin = useCallback(() => {
    for (const p of selectedProjects) {
      if (anyUnpinnedSelected && !pinnedProjectIds.has(p.id)) {
        batchPin.pin(p.id);
      } else if (!anyUnpinnedSelected && pinnedProjectIds.has(p.id)) {
        batchPin.unpin(p.id);
      }
    }
  }, [selectedProjects, anyUnpinnedSelected, pinnedProjectIds, batchPin]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    clearSelection();
  }, [clearSelection]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }

  if (error) {
    return (
      <View className="px-4 gap-3 pt-4">
        <Text className="text-body text-destructive">
          {t("projects.loadFailed")}
          {error instanceof Error ? error.message : t("common.unknownError")}
        </Text>
        <Button variant="outline" onPress={() => refetch()}>
          <Text>{t("common.retry")}</Text>
        </Button>
      </View>
    );
  }

  if (data.length === 0) {
    return (
      <EmptyState
        icon="layers-outline"
        title={t("projects.emptyTitle")}
        description={t("projects.emptyMessage")}
        className="flex-1"
      >
        <Button onPress={onCreate} className="min-h-12 rounded-xl">
          <Text>{t("projects.create")}</Text>
        </Button>
      </EmptyState>
    );
  }

  return (
    <View className="flex-1">
      {/* Search + toolbar row */}
      <View className="px-4 pt-2 pb-2 gap-2 border-b border-border">
        {/* Lifecycle scope (iteration 302, web `ProjectScope`). A horizontal
            scroller rather than a wrapping row: four labels including
            「已归档的项目」 do not fit a 360dp phone, and wrapping would push the
            search field off the first screen. The counts come from the full
            project set so they do not change as filter chips are toggled. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row items-center gap-1.5"
        >
          {PROJECT_SCOPES.map((value) => {
            const active = scope === value;
            const count = scopeCounts[value];
            return (
              <Pressable
                key={value}
                onPress={() => setScope(value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={cn(
                  "flex-row items-center gap-1 rounded-md border px-2.5 py-1.5 active:opacity-70",
                  active
                    ? "border-brand bg-brand/10"
                    : "border-border bg-secondary/50",
                )}
              >
                <Text
                  className={cn(
                    "text-caption",
                    active ? "text-brand font-medium" : "text-muted-foreground",
                  )}
                >
                  {t(PROJECT_SCOPE_LABEL_KEY[value])}
                </Text>
                <Text
                  className={cn(
                    "text-micro tabular-nums",
                    active ? "text-brand" : "text-muted-foreground/70",
                  )}
                >
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <TextField
              value={search}
              onChangeText={setSearch}
              placeholder={t("projects.searchPlaceholder")}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              className="min-h-9"
            />
          </View>
          <FilterChip
            label={t("projects.filter")}
            active={activeFilterCount > 0}
            badge={activeFilterCount}
            icon="filter-outline"
            onPress={() => setFilterOpen((v) => !v)}
          />
          <SortPicker
            sortField={sortField}
            sortDirection={sortDirection}
            onChange={(field, direction) => setSort(field, direction)}
          />
        </View>

        {filterOpen ? (
          <View className="gap-2">
            <FilterRow
              label={t("projects.filterStatus")}
              options={PROJECT_STATUSES}
              selected={filters.statuses}
              onToggle={(v) => toggleFilter("statuses", v)}
              labelFor={(v) => projectStatusLabel(v as ProjectStatus)}
            />
            <FilterRow
              label={t("projects.filterPriority")}
              options={PROJECT_PRIORITIES}
              selected={filters.priorities}
              onToggle={(v) => toggleFilter("priorities", v)}
              labelFor={(v) => projectPriorityLabel(v as ProjectPriority)}
            />
            {leadOptions.length > 0 ? (
              <FilterRow
                label={t("projects.filterLead")}
                options={leadOptions.map((o) => o.value)}
                selected={filters.leads}
                onToggle={(v) => toggleFilter("leads", v)}
                labelFor={(v) => {
                  const opt = leadOptions.find((o) => o.value === v);
                  if (!opt) return v;
                  // Withheld name: the count is still true (it comes from the
                  // project rows, not a directory), so the chip keeps it and
                  // only the name is replaced.
                  const name = opt.label ?? "";
                  return name ? `${name} (${opt.count})` : `(${opt.count})`;
                }}
              />
            ) : null}
            {activeFilterCount > 0 ? (
              <Pressable
                onPress={clearFilters}
                accessibilityRole="button"
                className="self-start active:opacity-70"
              >
                <Text className="text-caption text-brand">
                  {t("projects.clearFilters")}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {visible.length !== data.length ? (
          <Text className="text-micro text-muted-foreground">
            {t("projects.resultsCount", { count: visible.length })}
          </Text>
        ) : null}
      </View>

      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        ItemSeparatorComponent={ProjectSeparator}
        initialNumToRender={12}
        windowSize={9}
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={40}
        ListEmptyComponent={
          <EmptyState
            icon="search-outline"
            title={
              scope === "archived" && activeFilterCount === 0 && !search.trim()
                ? t("projects.noArchived")
                : t("projects.noMatches")
            }
            className="py-10"
          />
        }
        renderItem={({ item }) => (
          <ProjectRow
            project={item}
            menu={rowMenu}
            inlineEdit={inlineEdit}
            replyStatus={replyStatusByProject.get(item.id) ?? null}
            selectionMode={selectionMode}
            selected={selectedIds.has(item.id)}
            onLongPress={() => {
              if (!selectionMode) setSelectionMode(true);
              toggleSelected(item.id);
            }}
            onPress={() => {
              if (selectionMode) {
                toggleSelected(item.id);
                return;
              }
              if (wsSlug) router.push(`/${wsSlug}/project/${item.id}`);
            }}
          />
        )}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={refetch} />
        }
        contentContainerClassName="pb-6"
      />

      {/* Batch toolbar — pinned above the tab bar, mirrors the other lists */}
      {selectionMode ? (
        <View className="absolute bottom-4 left-4 right-4 rounded-lg border border-border bg-background px-3 py-2 shadow-lg flex-row items-center gap-3">
          <Pressable
            onPress={toggleSelectAll}
            accessibilityRole="button"
            className="active:opacity-70"
          >
            <Text className="text-caption text-brand">
              {allSelected
                ? t("projects.clearSelection")
                : t("projects.selectAll")}
            </Text>
          </Pressable>
          <Text className="text-caption text-muted-foreground">
            {t("projects.selectedCount", { count: selectedIds.size })}
          </Text>
          <View className="flex-1" />
          <Pressable
            onPress={handleBatchPin}
            accessibilityRole="button"
            disabled={batchPin.isPending || selectedIds.size === 0}
            className="p-1 active:opacity-70"
          >
            <Ionicons
              name="pin"
              size={18}
              color={anyUnpinnedSelected ? theme.brand : theme.mutedForeground}
            />
          </Pressable>
          {isWorkspaceAdmin ? (
            <Pressable
              onPress={confirmBatchDelete}
              accessibilityRole="button"
              disabled={batchDelete.isPending || selectedIds.size === 0}
              className="p-1 active:opacity-70"
            >
              <Ionicons
                name="trash-outline"
                size={18}
                color={theme.destructive}
              />
            </Pressable>
          ) : null}
          <Pressable
            onPress={exitSelectionMode}
            accessibilityRole="button"
            className="p-1 active:opacity-70"
          >
            <Ionicons name="close" size={18} color={theme.mutedForeground} />
          </Pressable>
        </View>
      ) : null}

      {/* In-row cell editor (MYS-2202). Mounted once for the whole list and
          hosted here rather than inside the row so there is one editor for
          the entire list. */}
      <ProjectCellEditor
        target={cellTarget}
        onClose={closeCellEditor}
        title={cellTarget ? t(PROJECT_CELL_TITLE_KEY[cellTarget.column]) : ""}
      />
    </View>
  );
}

function FilterChip({
  label,
  active,
  badge,
  icon,
  onPress,
}: {
  label: string;
  active: boolean;
  badge: number;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
}) {
  const palette = useThemePalette();
  const muted = palette.mutedForeground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={cn(
        "flex-row items-center gap-1 rounded-md border px-2 py-1.5 active:opacity-70",
        active ? "border-brand bg-brand/10" : "border-border bg-secondary/50",
      )}
    >
      <Ionicons
        name={icon}
        size={14}
        color={active ? palette.brand : muted}
      />
      <Text
        className={cn(
          "text-caption",
          active ? "text-brand font-medium" : "text-muted-foreground",
        )}
      >
        {label}
        {badge > 0 ? ` (${badge})` : ""}
      </Text>
    </Pressable>
  );
}

const SORT_FIELD_LABEL: Record<ProjectSortField, string> = {
  name: "projects.sortName",
  priority: "projects.sortPriority",
  status: "projects.sortStatus",
  progress: "projects.sortProgress",
  created: "projects.sortCreated",
};

function SortPicker({
  sortField,
  sortDirection,
  onChange,
}: {
  sortField: ProjectSortField;
  sortDirection: "asc" | "desc";
  onChange: (field: ProjectSortField, direction: "asc" | "desc") => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const muted = palette.mutedForeground;

  const options: {
    field: ProjectSortField;
    direction: "asc" | "desc";
    label: string;
  }[] = [];
  for (const field of PROJECT_SORT_FIELDS) {
    const defaultDir = PROJECT_SORT_DEFAULT_DIRECTION[field];
    options.push({ field, direction: defaultDir, label: t(SORT_FIELD_LABEL[field]) });
    if (sortField === field) {
      options.push({
        field,
        direction: defaultDir === "asc" ? "desc" : "asc",
        label: `${t(SORT_FIELD_LABEL[field])} (${defaultDir === "asc" ? t("projects.sortDescending") : t("projects.sortAscending")})`,
      });
    }
  }

  const openSortPicker = () => {
    const labels = options.map((o) => o.label);
    const cancelLabel = t("common.cancel");
    const cancelButtonIndex = labels.length;
    ActionSheet.showActionSheetWithOptions(
      {
        title: t("projects.sort"),
        options: [...labels, cancelLabel],
        cancelButtonIndex,
      },
      (index) => {
        if (index === undefined || index < 0 || index >= options.length) return;
        const option = options[index];
        onChange(option.field, option.direction);
      },
    );
  };

  const activeLabel =
    sortField === "created" && sortDirection === "desc"
      ? t(SORT_FIELD_LABEL.created)
      : `${t(SORT_FIELD_LABEL[sortField])} (${sortDirection === "asc" ? t("projects.sortAscending") : t("projects.sortDescending")})`;

  return (
    <Pressable
      onPress={openSortPicker}
      accessibilityRole="button"
      accessibilityLabel={t("projects.sort")}
      className="flex-row items-center gap-1 rounded-md border border-border bg-secondary/50 px-2 py-1.5 active:opacity-70"
    >
      <Ionicons name="swap-vertical" size={14} color={muted} />
      <Text className="text-caption text-muted-foreground" numberOfLines={1}>
        {activeLabel}
      </Text>
    </Pressable>
  );
}

function FilterRow({
  label,
  options,
  selected,
  onToggle,
  labelFor,
}: {
  label: string;
  options: readonly string[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  labelFor: (value: string) => string;
}) {
  return (
    <View className="flex-row items-start gap-2">
      <Text className="mt-1.5 w-12 text-micro text-muted-foreground">
        {label}
      </Text>
      <View className="flex-1 flex-row flex-wrap gap-1.5">
        {options.map((value) => {
          const active = selected.includes(value);
          return (
            <Pressable
              key={value}
              onPress={() => onToggle(value)}
              accessibilityRole="button"
              accessibilityLabel={labelFor(value)}
              className={cn(
                "rounded-full border px-2.5 py-1 active:opacity-70",
                active
                  ? "border-brand bg-brand/10"
                  : "border-border bg-secondary/50",
              )}
            >
              <Text
                className={cn(
                  "text-micro",
                  active ? "text-brand font-medium" : "text-muted-foreground",
                )}
              >
                {labelFor(value)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function useCreateProject() {
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  return useCallback(() => {
    if (wsSlug) router.push(`/${wsSlug}/project/new`);
  }, [wsSlug]);
}
