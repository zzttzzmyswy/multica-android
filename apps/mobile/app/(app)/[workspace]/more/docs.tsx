/**
 * Workspace Docs tree browser & instant server-side search screen.
 *
 * Mirrors web's `DocsHomePage` + `DocTree` (`packages/views/docs/components/`):
 *   - Separates Workspace and Private ("Only me") sections at root
 *   - Indented collapsible folder hierarchy rendered via FlashList
 *   - Instant debounced server-side full-text search (`GET /api/docs/search`)
 *     with highlighted title and content snippets
 *   - Sort modes (manual team order / name / recently updated / created) +
 *     expand all / collapse all
 *   - Folder & doc management: create, rename folder, move (including
 *     Workspace ↔ Private when permitted), copy link, and permission-gated
 *     delete (`canDeleteDoc`)
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Text as RNText,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  DocFolder,
  DocSummary,
  DocVisibility,
  SearchDocResult,
} from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { IconButton } from "@/components/ui/icon-button";
import { SearchField } from "@/components/ui/search-field";
import { Text } from "@/components/ui/text";
import {
  DocMoveModal,
  type DocMoveTarget,
} from "@/components/docs/doc-move-modal";
import {
  DocNameModal,
  type DocNameModalState,
} from "@/components/docs/doc-name-modal";
import { DocReorderSheet } from "@/components/docs/doc-reorder-sheet";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import {
  useCreateDoc,
  useCreateDocFolder,
  useDeleteDoc,
  useDeleteDocFolder,
  useMoveDoc,
  useMoveDocFolder,
  useRenameDocFolder,
  useReorderDocTree,
} from "@/data/mutations/docs";
import { agentListAllOptions } from "@/data/queries/agents";
import { docTreeOptions } from "@/data/queries/docs";
import { getWebBaseUrl } from "@/data/server-config";
import { useWorkspaceStore } from "@/data/workspace-store";
import { ActionSheet } from "@/lib/action-sheet";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { canDeleteDoc, canReclaimDoc } from "@/lib/docs/permissions";
import {
  flattenDocTreeRows,
  folderAncestry,
  type DocTreeRow,
  type DocTreeSort,
} from "@/lib/docs/tree";
import {
  computeReorderedIds,
  getReorderableSiblings,
  getSiblingMoveState,
  type ReorderKind,
} from "@/lib/docs/reorder";
import { useTranslation } from "@/lib/i18n/react";
import { searchHighlightParts } from "@/lib/search-highlight";
import { useTimeAgo } from "@/lib/time-ago";
import { useSkillRole } from "@/lib/use-skill-role";

const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_LIMIT = 30;

const SORT_LABELS: Record<DocTreeSort, string> = {
  manual: "docs.tree.sortManual",
  name: "docs.tree.sortName",
  updated: "docs.tree.sortUpdated",
  created: "docs.tree.sortCreated",
};

function HighlightedText({
  text,
  query,
  className,
  numberOfLines,
}: {
  text: string;
  query: string;
  className?: string;
  numberOfLines?: number;
}) {
  const palette = useThemePalette();
  const parts = useMemo(() => searchHighlightParts(text, query), [text, query]);
  return (
    <Text className={className} numberOfLines={numberOfLines}>
      {parts.map((part, i) =>
        part.hit ? (
          <RNText
            key={i}
            style={{
              backgroundColor: palette.secondary,
              color: palette.foreground,
              fontWeight: "700",
            }}
          >
            {part.text}
          </RNText>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

const SectionHeaderRow = memo(function SectionHeaderRow({
  visibility,
  count,
  onAddInSection,
}: {
  visibility: DocVisibility;
  count: number;
  onAddInSection: (visibility: DocVisibility) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const isPrivate = visibility === "private";
  return (
    <View className="flex-row items-center justify-between px-4 pt-4 pb-1.5">
      <View className="flex-row items-center gap-1.5">
        {isPrivate ? (
          <Ionicons
            name="lock-closed-outline"
            size={13}
            color={palette.mutedForeground}
          />
        ) : (
          <Ionicons
            name="book-outline"
            size={13}
            color={palette.mutedForeground}
          />
        )}
        <Text className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
          {isPrivate
            ? t("docs.tree.sectionPrivate")
            : t("docs.tree.sectionWorkspace")}
        </Text>
        <Text className="text-micro tabular-nums text-muted-foreground/70">
          {count}
        </Text>
      </View>
      <Pressable
        onPress={() => onAddInSection(visibility)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("docs.actions.newDoc")}
        className="rounded-md p-1 active:bg-secondary"
      >
        <Ionicons name="add" size={16} color={palette.mutedForeground} />
      </Pressable>
    </View>
  );
});

const FolderRowItem = memo(function FolderRowItem({
  folder,
  depth,
  expanded,
  docCount,
  onToggle,
  onMore,
}: {
  folder: DocFolder;
  depth: number;
  expanded: boolean;
  docCount: number;
  onToggle: (id: string) => void;
  onMore: (folder: DocFolder) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  return (
    <Pressable
      onPress={() => onToggle(folder.id)}
      onLongPress={() => onMore(folder)}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      className="flex-row items-center gap-2 pr-3 py-3 active:bg-secondary"
      style={{ paddingLeft: 12 + Math.min(depth, 6) * 18 }}
    >
      <Ionicons
        name={expanded ? "chevron-down" : "chevron-forward"}
        size={15}
        color={palette.mutedForeground}
      />
      <Ionicons
        name={expanded ? "folder-open-outline" : "folder-outline"}
        size={18}
        color={
          folder.visibility === "private"
            ? palette.mutedForeground
            : palette.brand
        }
      />
      <Text
        className="min-w-0 flex-1 text-body font-medium text-foreground"
        numberOfLines={1}
      >
        {folder.title}
      </Text>
      {docCount > 0 ? (
        <Text className="text-micro tabular-nums text-muted-foreground">
          {docCount}
        </Text>
      ) : null}
      <Pressable
        onPress={() => onMore(folder)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("docs.tree.moreFor", { title: folder.title })}
        className="rounded-md p-1 active:bg-secondary"
      >
        <Ionicons
          name="ellipsis-horizontal"
          size={16}
          color={palette.mutedForeground}
        />
      </Pressable>
    </Pressable>
  );
});

const DocRowItem = memo(function DocRowItem({
  doc,
  depth,
  onOpen,
  onMore,
}: {
  doc: DocSummary;
  depth: number;
  onOpen: (id: string) => void;
  onMore: (doc: DocSummary) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const title = doc.title || t("docs.untitled");
  return (
    <Pressable
      onPress={() => onOpen(doc.id)}
      onLongPress={() => onMore(doc)}
      accessibilityRole="button"
      className="flex-row items-center gap-2.5 pr-3 py-3 active:bg-secondary"
      style={{ paddingLeft: 12 + Math.min(depth, 6) * 18 + 20 }}
    >
      <Ionicons
        name={
          doc.visibility === "private"
            ? "lock-closed-outline"
            : "document-text-outline"
        }
        size={17}
        color={palette.mutedForeground}
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          className={
            doc.title
              ? "text-body text-foreground"
              : "text-body text-muted-foreground italic"
          }
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text className="text-micro text-muted-foreground" numberOfLines={1}>
          {t("docs.versionNumber", { number: doc.versionCount })} ·{" "}
          {timeAgo(doc.updatedAt)}
        </Text>
      </View>
      <Pressable
        onPress={() => onMore(doc)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("docs.tree.moreFor", { title })}
        className="rounded-md p-1 active:bg-secondary"
      >
        <Ionicons
          name="ellipsis-horizontal"
          size={16}
          color={palette.mutedForeground}
        />
      </Pressable>
    </Pressable>
  );
});

const SearchHitRow = memo(function SearchHitRow({
  item,
  query,
  folderPath,
  onOpen,
}: {
  item: SearchDocResult;
  query: string;
  folderPath: string;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const title = item.title || t("docs.untitled");
  const isPrivate = item.visibility === "private";
  return (
    <Pressable
      onPress={() => onOpen(item.id)}
      accessibilityRole="button"
      className="mx-3 my-1 rounded-xl border border-border/60 bg-surface-1 px-3.5 py-3 gap-1.5 active:bg-secondary"
    >
      <View className="flex-row items-center gap-2">
        <Ionicons
          name={isPrivate ? "lock-closed-outline" : "document-text-outline"}
          size={16}
          color={palette.mutedForeground}
        />
        <HighlightedText
          text={title}
          query={query}
          className="min-w-0 flex-1 text-body-lg font-semibold text-foreground"
          numberOfLines={2}
        />
      </View>
      <Text className="text-caption text-muted-foreground" numberOfLines={1}>
        {folderPath ||
          (isPrivate
            ? t("docs.visibility.private")
            : t("docs.visibility.workspace"))}{" "}
        · {t("docs.versionNumber", { number: item.versionCount })} ·{" "}
        {timeAgo(item.updatedAt)}
      </Text>
      {item.matchSource === "content" && item.matchedSnippet ? (
        <View className="rounded-lg bg-background px-2.5 py-1.5">
          <HighlightedText
            text={item.matchedSnippet}
            query={query}
            className="text-caption text-muted-foreground"
            numberOfLines={3}
          />
        </View>
      ) : null}
    </Pressable>
  );
});

export default function DocsBrowseScreen() {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const role = useSkillRole(wsId);

  const treeQuery = useQuery(docTreeOptions(wsId));
  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));

  const createDoc = useCreateDoc();
  const createFolder = useCreateDocFolder();
  const renameFolder = useRenameDocFolder();
  const moveDoc = useMoveDoc();
  const moveFolder = useMoveDocFolder();
  const deleteDoc = useDeleteDoc();
  const deleteFolder = useDeleteDocFolder();
  const reorderTree = useReorderDocTree();

  const [sort, setSort] = useState<DocTreeSort>("manual");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [nameModal, setNameModal] = useState<DocNameModalState | null>(null);
  const [moveTarget, setMoveTarget] = useState<DocMoveTarget | null>(null);
  const [reorderTarget, setReorderTarget] = useState<{
    kind: ReorderKind;
    parentId: string | null;
    visibility: DocVisibility;
  } | null>(null);

  // Instant server-side full-text search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchDocResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const runSearch = useCallback((raw: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (abortRef.current) abortRef.current.abort();
    const trimmed = raw.trim();
    if (!trimmed) {
      setSearchHits([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    setSearchError(null);
    debounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await api.searchDocs(
          { q: trimmed, limit: SEARCH_LIMIT },
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setSearchHits(res.docs);
          setSearching(false);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setSearchError(
            err instanceof Error ? err.message : t("common.unknownError"),
          );
          setSearching(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);
  }, [t]);

  const onSearchChange = useCallback(
    (value: string) => {
      setSearchQuery(value);
      runSearch(value);
    },
    [runSearch],
  );

  const tree = treeQuery.data;
  const folders = useMemo(() => tree?.folders ?? [], [tree]);
  const docs = useMemo(() => tree?.docs ?? [], [tree]);

  const rows = useMemo<DocTreeRow[]>(() => {
    if (!tree) return [];
    return flattenDocTreeRows({ tree, expandedIds, sort });
  }, [tree, expandedIds, sort]);

  const folderPathById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) {
      map.set(
        f.id,
        folderAncestry(folders, f.id)
          .map((item) => item.title)
          .join(" / "),
      );
    }
    return map;
  }, [folders]);

  const toggleFolder = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openDoc = useCallback(
    (id: string) => {
      if (!wsSlug) return;
      router.push(`/${wsSlug}/docs/${id}`);
    },
    [wsSlug],
  );

  const openCreateMenu = useCallback(
    (defaultVisibility: DocVisibility = "workspace") => {
      ActionSheet.showActionSheetWithOptions(
        {
          title: t("docs.actions.new"),
          options: [
            t("docs.actions.newDoc"),
            t("docs.actions.newFolder"),
            t("common.cancel"),
          ],
          cancelButtonIndex: 2,
        },
        (index) => {
          if (index === 0) {
            setNameModal({
              mode: "create-doc",
              folderId: null,
              defaultVisibility,
              allowVisibilityChoice: true,
            });
          } else if (index === 1) {
            setNameModal({
              mode: "create-folder",
              parentId: null,
              defaultVisibility,
              allowVisibilityChoice: true,
            });
          }
        },
      );
    },
    [t],
  );

  const openDisplayMenu = useCallback(() => {
    const sortKeys: DocTreeSort[] = ["manual", "name", "updated", "created"];
    const options = [
      ...sortKeys.map(
        (key) => `${sort === key ? "✓ " : ""}${t(SORT_LABELS[key])}`,
      ),
      t("docs.tree.expandAll"),
      t("docs.tree.collapseAll"),
      t("common.cancel"),
    ];
    ActionSheet.showActionSheetWithOptions(
      {
        title: t("docs.tree.settings"),
        options,
        cancelButtonIndex: options.length - 1,
      },
      (index) => {
        if (index >= 0 && index < sortKeys.length) {
          setSort(sortKeys[index]!);
        } else if (index === sortKeys.length) {
          setExpandedIds(new Set(folders.map((f) => f.id)));
        } else if (index === sortKeys.length + 1) {
          setExpandedIds(new Set());
        }
      },
    );
  }, [folders, sort, t]);

  const openFolderMenu = useCallback(
    (folder: DocFolder) => {
      const deletable = canDeleteDoc(folder, userId, role, agents);
      const reclaimable = canReclaimDoc(folder, userId, role, agents);
      const actions: { label: string; destructive?: boolean; run: () => void }[] = [
        {
          label: t("docs.actions.newDoc"),
          run: () =>
            setNameModal({
              mode: "create-doc",
              folderId: folder.id,
              folderTitle: folder.title,
              defaultVisibility: folder.visibility,
              allowVisibilityChoice: false,
            }),
        },
        {
          label: t("docs.actions.newFolder"),
          run: () =>
            setNameModal({
              mode: "create-folder",
              parentId: folder.id,
              parentTitle: folder.title,
              defaultVisibility: folder.visibility,
              allowVisibilityChoice: false,
            }),
        },
        {
          label: t("docs.actions.rename"),
          run: () =>
            setNameModal({
              mode: "rename-folder",
              folderId: folder.id,
              initialTitle: folder.title,
            }),
        },
        {
          label: t("docs.actions.move"),
          run: () =>
            setMoveTarget({
              kind: "folder",
              id: folder.id,
              title: folder.title,
              currentFolderId: folder.parentId,
              visibility: folder.visibility,
              canReclaim: reclaimable,
            }),
        },
      ];
      if (sort === "manual" && tree) {
        const moveState = getSiblingMoveState({
          tree,
          kind: "folder",
          id: folder.id,
          parentId: folder.parentId,
          visibility: folder.visibility,
        });
        if (moveState.canMoveUp) {
          actions.push({
            label: t("docs.actions.moveUp"),
            run: () => {
              const orderedIds = computeReorderedIds(
                moveState.siblings,
                moveState.index,
                moveState.index - 1,
              );
              if (orderedIds) {
                reorderTree.mutate({
                  kind: "folder",
                  parentId: folder.parentId,
                  visibility:
                    folder.parentId === null ? folder.visibility : undefined,
                  orderedIds,
                });
              }
            },
          });
        }
        if (moveState.canMoveDown) {
          actions.push({
            label: t("docs.actions.moveDown"),
            run: () => {
              const orderedIds = computeReorderedIds(
                moveState.siblings,
                moveState.index,
                moveState.index + 1,
              );
              if (orderedIds) {
                reorderTree.mutate({
                  kind: "folder",
                  parentId: folder.parentId,
                  visibility:
                    folder.parentId === null ? folder.visibility : undefined,
                  orderedIds,
                });
              }
            },
          });
        }
        if (moveState.siblings.length > 1) {
          actions.push({
            label: t("docs.actions.reorder"),
            run: () =>
              setReorderTarget({
                kind: "folder",
                parentId: folder.parentId,
                visibility: folder.visibility,
              }),
          });
        }
      }
      if (deletable) {
        actions.push({
          label: t("docs.actions.delete"),
          destructive: true,
          run: () => {
            Alert.alert(
              t("docs.delete.folderTitle"),
              t("docs.delete.folderDescription", { title: folder.title }),
              [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("docs.delete.confirm"),
                  style: "destructive",
                  onPress: () => deleteFolder.mutate(folder.id),
                },
              ],
            );
          },
        });
      }

      const labels = [...actions.map((a) => a.label), t("common.cancel")];
      const destructiveIndex = actions.findIndex((a) => a.destructive);
      ActionSheet.showActionSheetWithOptions(
        {
          title: folder.title,
          options: labels,
          cancelButtonIndex: labels.length - 1,
          ...(destructiveIndex >= 0
            ? { destructiveButtonIndex: destructiveIndex }
            : {}),
        },
        (index) => {
          actions[index]?.run();
        },
      );
    },
    [agents, deleteFolder, reorderTree, role, sort, t, tree, userId],
  );

  const openDocMenu = useCallback(
    (doc: DocSummary) => {
      const title = doc.title || t("docs.untitled");
      const deletable = canDeleteDoc(doc, userId, role, agents);
      const reclaimable = canReclaimDoc(doc, userId, role, agents);
      const actions: { label: string; destructive?: boolean; run: () => void }[] = [
        {
          label: t("docs.actions.edit"),
          run: () => wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/edit`),
        },
        {
          label: t("docs.comments.title"),
          run: () => wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/comments`),
        },
        {
          label: t("docs.actions.history"),
          run: () => wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/history`),
        },
        {
          label: t("docs.actions.move"),
          run: () =>
            setMoveTarget({
              kind: "doc",
              id: doc.id,
              title,
              currentFolderId: doc.folderId,
              visibility: doc.visibility,
              canReclaim: reclaimable,
            }),
        },
        ...(sort === "manual" && tree
          ? (() => {
              const moveState = getSiblingMoveState({
                tree,
                kind: "doc",
                id: doc.id,
                parentId: doc.folderId,
                visibility: doc.visibility,
              });
              const reorderActions: {
                label: string;
                destructive?: boolean;
                run: () => void;
              }[] = [];
              if (moveState.canMoveUp) {
                reorderActions.push({
                  label: t("docs.actions.moveUp"),
                  run: () => {
                    const orderedIds = computeReorderedIds(
                      moveState.siblings,
                      moveState.index,
                      moveState.index - 1,
                    );
                    if (orderedIds) {
                      reorderTree.mutate({
                        kind: "doc",
                        parentId: doc.folderId,
                        visibility:
                          doc.folderId === null ? doc.visibility : undefined,
                        orderedIds,
                      });
                    }
                  },
                });
              }
              if (moveState.canMoveDown) {
                reorderActions.push({
                  label: t("docs.actions.moveDown"),
                  run: () => {
                    const orderedIds = computeReorderedIds(
                      moveState.siblings,
                      moveState.index,
                      moveState.index + 1,
                    );
                    if (orderedIds) {
                      reorderTree.mutate({
                        kind: "doc",
                        parentId: doc.folderId,
                        visibility:
                          doc.folderId === null ? doc.visibility : undefined,
                        orderedIds,
                      });
                    }
                  },
                });
              }
              if (moveState.siblings.length > 1) {
                reorderActions.push({
                  label: t("docs.actions.reorder"),
                  run: () =>
                    setReorderTarget({
                      kind: "doc",
                      parentId: doc.folderId,
                      visibility: doc.visibility,
                    }),
                });
              }
              return reorderActions;
            })()
          : []),
        {
          label: t("docs.actions.copyLink"),
          run: () => {
            const base = getWebBaseUrl();
            if (!base || !wsSlug) return;
            const url = `${base}/${wsSlug}/docs/${encodeURIComponent(doc.id)}`;
            void Clipboard.setStringAsync(url).then((ok) => {
              if (ok) {
                Alert.alert(t("docs.linkCopied"));
                void Haptics.notificationAsync(
                  Haptics.NotificationFeedbackType.Success,
                ).catch(() => {});
              }
            });
          },
        },
      ];
      if (deletable) {
        actions.push({
          label: t("docs.actions.delete"),
          destructive: true,
          run: () => {
            Alert.alert(
              t("docs.delete.title"),
              t("docs.delete.description", { title }),
              [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("docs.delete.confirm"),
                  style: "destructive",
                  onPress: () => deleteDoc.mutate(doc.id),
                },
              ],
            );
          },
        });
      }

      const labels = [...actions.map((a) => a.label), t("common.cancel")];
      const destructiveIndex = actions.findIndex((a) => a.destructive);
      ActionSheet.showActionSheetWithOptions(
        {
          title,
          options: labels,
          cancelButtonIndex: labels.length - 1,
          ...(destructiveIndex >= 0
            ? { destructiveButtonIndex: destructiveIndex }
            : {}),
        },
        (index) => {
          actions[index]?.run();
        },
      );
    },
    [agents, deleteDoc, reorderTree, role, sort, t, tree, userId, wsSlug],
  );

  const handleNameSubmit = useCallback(
    ({ title, visibility }: { title: string; visibility: DocVisibility }) => {
      if (!nameModal) return;
      if (nameModal.mode === "create-doc") {
        const targetFolderId = nameModal.folderId;
        createDoc.mutate(
          {
            title,
            content: "",
            folderId: targetFolderId,
            visibility,
          },
          {
            onSuccess: (created) => {
              setNameModal(null);
              if (targetFolderId) {
                setExpandedIds((prev) => new Set(prev).add(targetFolderId));
              }
              if (wsSlug) router.push(`/${wsSlug}/docs/${created.id}/edit`);
            },
          },
        );
      } else if (nameModal.mode === "create-folder") {
        const targetParentId = nameModal.parentId;
        createFolder.mutate(
          {
            title,
            parentId: targetParentId,
            visibility,
          },
          {
            onSuccess: (created) => {
              setNameModal(null);
              setExpandedIds((prev) => {
                const next = new Set(prev);
                if (targetParentId) next.add(targetParentId);
                next.add(created.id);
                return next;
              });
            },
          },
        );
      } else {
        renameFolder.mutate(
          { id: nameModal.folderId, title },
          { onSuccess: () => setNameModal(null) },
        );
      }
    },
    [createDoc, createFolder, nameModal, renameFolder, wsSlug],
  );

  const handleMoveConfirm = useCallback(
    ({
      folderId,
      visibility,
    }: {
      folderId: string | null;
      visibility?: DocVisibility;
    }) => {
      if (!moveTarget) return;
      if (moveTarget.kind === "doc") {
        moveDoc.mutate(
          { id: moveTarget.id, folderId, visibility },
          { onSuccess: () => setMoveTarget(null) },
        );
      } else {
        moveFolder.mutate(
          { id: moveTarget.id, parentId: folderId, visibility },
          { onSuccess: () => setMoveTarget(null) },
        );
      }
    },
    [moveDoc, moveFolder, moveTarget],
  );

  const headerRight = useCallback(
    () => (
      <HeaderSearchGroup>
        <View className="flex-row items-center gap-1">
          <IconButton
            name="swap-vertical-outline"
            onPress={openDisplayMenu}
            accessibilityLabel={t("docs.tree.settings")}
            toolbar
          />
          <IconButton
            name="add"
            onPress={() => openCreateMenu("workspace")}
            accessibilityLabel={t("docs.actions.new")}
            toolbar
          />
        </View>
      </HeaderSearchGroup>
    ),
    [openCreateMenu, openDisplayMenu, t],
  );

  const renderTreeItem = useCallback(
    ({ item }: { item: DocTreeRow }) => {
      switch (item.kind) {
        case "section":
          return (
            <SectionHeaderRow
              visibility={item.visibility}
              count={item.count}
              onAddInSection={openCreateMenu}
            />
          );
        case "folder":
          return (
            <FolderRowItem
              folder={item.folder}
              depth={item.depth}
              expanded={item.expanded}
              docCount={item.docCount}
              onToggle={toggleFolder}
              onMore={openFolderMenu}
            />
          );
        case "doc":
          return (
            <DocRowItem
              doc={item.doc}
              depth={item.depth}
              onOpen={openDoc}
              onMore={openDocMenu}
            />
          );
        case "empty-folder":
          return (
            <View
              className="py-2 pr-4"
              style={{ paddingLeft: 12 + Math.min(item.depth, 6) * 18 + 20 }}
            >
              <Text className="text-caption text-muted-foreground/70">
                {t("docs.tree.emptyFolder")}
              </Text>
            </View>
          );
        case "empty-section":
          return (
            <View className="px-4 py-2.5">
              <Text className="text-caption text-muted-foreground/70">
                {item.visibility === "private"
                  ? t("docs.tree.privateEmpty")
                  : t("docs.tree.empty")}
              </Text>
            </View>
          );
      }
    },
    [openCreateMenu, openDoc, openDocMenu, openFolderMenu, t, toggleFolder],
  );

  const trimmedSearch = searchQuery.trim();
  const isSearchMode = trimmedSearch.length > 0;
  const isEmptyTree =
    !treeQuery.isLoading &&
    !treeQuery.error &&
    folders.length === 0 &&
    docs.length === 0;

  const renderSearchItem = useCallback(
    ({ item }: { item: SearchDocResult }) => (
      <SearchHitRow
        item={item}
        query={trimmedSearch}
        folderPath={item.folderId ? (folderPathById.get(item.folderId) ?? "") : ""}
        onOpen={openDoc}
      />
    ),
    [folderPathById, openDoc, trimmedSearch],
  );

  return (
    <>
      <Stack.Screen options={{ headerRight }} />
      <View className="flex-1 bg-background">
        <SearchField
          className="mx-3 mt-2 mb-1.5"
          value={searchQuery}
          onChange={onSearchChange}
          placeholder={t("docs.search.placeholder")}
        />

        {isSearchMode ? (
          searching && searchHits.length === 0 ? (
            <View className="flex-1 items-center justify-center py-12">
              <ActivityIndicator color={palette.mutedForeground} />
            </View>
          ) : searchError ? (
            <View className="px-4 pt-6 gap-3">
              <Text className="text-body text-destructive">{searchError}</Text>
              <Button variant="outline" onPress={() => runSearch(searchQuery)}>
                <Text>{t("docs.editor.retry")}</Text>
              </Button>
            </View>
          ) : (
            <FlashList
              data={searchHits}
              keyExtractor={(item) => item.id}
              renderItem={renderSearchItem}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24, paddingTop: 4 }}
              ListEmptyComponent={
                <EmptyState
                  icon="search-outline"
                  title={t("docs.search.noResultsTitle")}
                  description={t("docs.search.noResultsDescription", {
                    query: trimmedSearch,
                  })}
                />
              }
            />
          )
        ) : treeQuery.isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={palette.mutedForeground} />
          </View>
        ) : treeQuery.error ? (
          <View className="px-4 pt-6 gap-3">
            <Text className="text-body font-medium text-destructive">
              {t("docs.page.loadErrorTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {treeQuery.error instanceof Error
                ? treeQuery.error.message
                : t("docs.page.loadErrorFallback")}
            </Text>
            <Button variant="outline" onPress={() => void treeQuery.refetch()}>
              <Text>{t("docs.editor.retry")}</Text>
            </Button>
          </View>
        ) : isEmptyTree ? (
          <View className="flex-1 items-center justify-center px-6 gap-2">
            <Ionicons
              name="document-text-outline"
              size={36}
              color={palette.mutedForeground}
            />
            <Text className="text-title-sm font-semibold text-foreground text-center mt-2">
              {t("docs.tree.empty")}
            </Text>
            <Text className="text-body text-muted-foreground text-center">
              {t("docs.intro.description")}
            </Text>
            <View className="flex-row gap-2 mt-4">
              <Button
                onPress={() =>
                  setNameModal({
                    mode: "create-doc",
                    folderId: null,
                    defaultVisibility: "workspace",
                    allowVisibilityChoice: true,
                  })
                }
              >
                <Text>{t("docs.actions.newDoc")}</Text>
              </Button>
              <Button
                variant="outline"
                onPress={() =>
                  setNameModal({
                    mode: "create-folder",
                    parentId: null,
                    defaultVisibility: "workspace",
                    allowVisibilityChoice: true,
                  })
                }
              >
                <Text>{t("docs.actions.newFolder")}</Text>
              </Button>
            </View>
          </View>
        ) : (
          <FlashList
            data={rows}
            keyExtractor={(item) => item.key}
            getItemType={(item) => item.kind}
            renderItem={renderTreeItem}
            contentContainerStyle={{ paddingBottom: 32 }}
            refreshing={treeQuery.isRefetching}
            onRefresh={() => void treeQuery.refetch()}
          />
        )}
      </View>

      <DocNameModal
        state={nameModal}
        pending={
          createDoc.isPending || createFolder.isPending || renameFolder.isPending
        }
        onClose={() => setNameModal(null)}
        onSubmit={handleNameSubmit}
      />

      <DocMoveModal
        target={moveTarget}
        folders={folders}
        pending={moveDoc.isPending || moveFolder.isPending}
        onClose={() => setMoveTarget(null)}
        onConfirm={handleMoveConfirm}
      />

      {reorderTarget && tree ? (
        <DocReorderSheet
          visible
          kind={reorderTarget.kind}
          siblings={getReorderableSiblings({
            tree,
            kind: reorderTarget.kind,
            parentId: reorderTarget.parentId,
            visibility: reorderTarget.visibility,
          })}
          saving={reorderTree.isPending}
          onReorder={(orderedIds) => {
            reorderTree.mutate({
              kind: reorderTarget.kind,
              parentId: reorderTarget.parentId,
              visibility:
                reorderTarget.parentId === null
                  ? reorderTarget.visibility
                  : undefined,
              orderedIds,
            });
          }}
          onClose={() => setReorderTarget(null)}
        />
      ) : null}
    </>
  );
}
