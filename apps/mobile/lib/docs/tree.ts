/**
 * Pure tree ordering, folder statistics, ancestry, move validation, and
 * flat-list projection for Workspace Docs.
 *
 * Mirrors `packages/core/docs/tree.ts` and `packages/views/docs/components/move-dialog.tsx`
 * from the web reference (`v0.17.4-myswy.1`, commit `99b83adb33`).
 * Kept React-Native-free so every invariant runs in the Node vitest lane.
 */
import type { DocFolder, DocSummary, DocTree, DocVisibility } from "@multica/core/types";

export type DocTreeSort = "manual" | "name" | "updated" | "created";

/** Natural, case-insensitive title comparator shared across tree, browse, and move picker. */
export function compareDocTitles(a: string, b: string): number {
  return a.localeCompare(b, undefined, {
    sensitivity: "base",
    numeric: true,
  });
}

interface SortableDocNode {
  id: string;
  title: string;
  position?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

function compareTimestampDesc(
  a: string | undefined,
  b: string | undefined,
): number {
  const ta = a ? Date.parse(a) : Number.NaN;
  const tb = b ? Date.parse(b) : Number.NaN;
  const va = Number.isFinite(ta) ? ta : 0;
  const vb = Number.isFinite(tb) ? tb : 0;
  return vb - va;
}

function compareManualPosition(a: SortableDocNode, b: SortableDocNode): number {
  const pa = a.position ?? null;
  const pb = b.position ?? null;
  if (pa !== null && pb !== null) {
    if (pa !== pb) return pa - pb;
  } else if (pa !== null) {
    return -1;
  } else if (pb !== null) {
    return 1;
  }
  const byTitle = compareDocTitles(a.title, b.title);
  if (byTitle !== 0) return byTitle;
  return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
}

/**
 * Sorts sibling folders or docs under one parent.
 * - `manual`: team-shared server `position` ascending (unpositioned rows follow in natural title order).
 * - `name`: natural case-insensitive title order.
 * - `updated`: newest activity first (uses `updatedAtById` override when provided).
 * - `created`: newest created first.
 */
export function sortDocNodes<T extends SortableDocNode>(
  items: readonly T[],
  sort: DocTreeSort = "manual",
  updatedAtById?: ReadonlyMap<string, string>,
): T[] {
  return [...items].sort((a, b) => {
    if (sort === "manual") return compareManualPosition(a, b);
    if (sort === "name") {
      const byTitle = compareDocTitles(a.title, b.title);
      return byTitle !== 0
        ? byTitle
        : (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
    }
    if (sort === "updated") {
      const diff = compareTimestampDesc(
        updatedAtById?.get(a.id) ?? a.updatedAt,
        updatedAtById?.get(b.id) ?? b.updatedAt,
      );
      return diff !== 0 ? diff : compareDocTitles(a.title, b.title);
    }
    const diff = compareTimestampDesc(a.createdAt, b.createdAt);
    return diff !== 0 ? diff : compareDocTitles(a.title, b.title);
  });
}

/**
 * Computes recursive doc counts and latest updated timestamps for every folder,
 * resilient to cyclic parent chains.
 */
export function computeFolderStats(
  folders: readonly Pick<DocFolder, "id" | "parentId" | "updatedAt">[],
  docs: readonly Pick<DocSummary, "folderId" | "updatedAt">[],
): { docCounts: Map<string, number>; latestUpdated: Map<string, string> } {
  const childFolders = new Map<string, string[]>();
  const latestUpdated = new Map<string, string>();
  const directCounts = new Map<string, number>();

  for (const f of folders) {
    if (f.parentId) {
      const list = childFolders.get(f.parentId);
      if (list) list.push(f.id);
      else childFolders.set(f.parentId, [f.id]);
    }
    if (f.updatedAt) latestUpdated.set(f.id, f.updatedAt);
  }
  for (const d of docs) {
    if (!d.folderId) continue;
    directCounts.set(d.folderId, (directCounts.get(d.folderId) ?? 0) + 1);
    const prev = latestUpdated.get(d.folderId);
    if (d.updatedAt && (!prev || Date.parse(d.updatedAt) > Date.parse(prev))) {
      latestUpdated.set(d.folderId, d.updatedAt);
    }
  }

  const docCounts = new Map<string, number>();
  const resolvedUpdated = new Map<string, string>();

  const visit = (
    id: string,
    visiting: Set<string>,
  ): { count: number; updated: string } => {
    const cached = docCounts.get(id);
    if (cached !== undefined) {
      return { count: cached, updated: resolvedUpdated.get(id) ?? "" };
    }
    if (visiting.has(id)) return { count: 0, updated: "" };
    visiting.add(id);
    let count = directCounts.get(id) ?? 0;
    let updated = latestUpdated.get(id) ?? "";
    for (const childId of childFolders.get(id) ?? []) {
      const child = visit(childId, visiting);
      count += child.count;
      if (
        child.updated &&
        (!updated || Date.parse(child.updated) > Date.parse(updated))
      ) {
        updated = child.updated;
      }
    }
    visiting.delete(id);
    docCounts.set(id, count);
    if (updated) resolvedUpdated.set(id, updated);
    return { count, updated };
  };

  for (const f of folders) {
    visit(f.id, new Set());
  }

  return { docCounts, latestUpdated: resolvedUpdated };
}

/** Folders from the root down to `folderId` (inclusive). */
export function folderAncestry(
  folders: readonly DocFolder[],
  folderId: string | null,
): DocFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: DocFolder[] = [];
  let cur = folderId ? byId.get(folderId) : undefined;
  while (cur && chain.length <= folders.length) {
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return chain;
}

/** Whether `folderId` may move under `parentId` without becoming its own ancestor. */
export function canMoveFolder(
  folders: readonly DocFolder[],
  folderId: string,
  parentId: string | null,
): boolean {
  if (parentId === null) return true;
  return !folderAncestry(folders, parentId).some((f) => f.id === folderId);
}

/** Flat row model for FlashList tree rendering. */
export type DocTreeRow =
  | {
      kind: "section";
      key: string;
      visibility: DocVisibility;
      count: number;
    }
  | {
      kind: "folder";
      key: string;
      folder: DocFolder;
      depth: number;
      expanded: boolean;
      docCount: number;
      hasChildren: boolean;
    }
  | {
      kind: "doc";
      key: string;
      doc: DocSummary;
      depth: number;
    }
  | {
      kind: "empty-folder";
      key: string;
      folderId: string;
      depth: number;
    }
  | {
      kind: "empty-section";
      key: string;
      visibility: DocVisibility;
    };

/**
 * Projects a `DocTree` into a flat FlashList array split by visibility
 * (`workspace` section followed by `private` section), respecting expanded
 * folder ids, sort mode, and orphan-parent safety.
 */
export function flattenDocTreeRows({
  tree,
  expandedIds,
  sort = "manual",
}: {
  tree: DocTree;
  expandedIds: ReadonlySet<string>;
  sort?: DocTreeSort;
}): DocTreeRow[] {
  const { docCounts, latestUpdated } = computeFolderStats(
    tree.folders,
    tree.docs,
  );

  const buildSection = (visibility: DocVisibility): DocTreeRow[] => {
    const secFolders = tree.folders.filter((f) =>
      visibility === "private"
        ? f.visibility === "private"
        : f.visibility !== "private",
    );
    const secDocs = tree.docs.filter((d) =>
      visibility === "private"
        ? d.visibility === "private"
        : d.visibility !== "private",
    );

    const folderIds = new Set(secFolders.map((f) => f.id));
    const foldersByParent = new Map<string | null, DocFolder[]>();
    for (const f of secFolders) {
      const parent = f.parentId && folderIds.has(f.parentId) ? f.parentId : null;
      const list = foldersByParent.get(parent);
      if (list) list.push(f);
      else foldersByParent.set(parent, [f]);
    }

    const docsByFolder = new Map<string | null, DocSummary[]>();
    for (const d of secDocs) {
      const parent = d.folderId && folderIds.has(d.folderId) ? d.folderId : null;
      const list = docsByFolder.get(parent);
      if (list) list.push(d);
      else docsByFolder.set(parent, [d]);
    }

    const rows: DocTreeRow[] = [];
    const visited = new Set<string>();

    const walk = (parentId: string | null, depth: number) => {
      const childFolders = sortDocNodes(
        foldersByParent.get(parentId) ?? [],
        sort,
        latestUpdated,
      );
      const childDocs = sortDocNodes(docsByFolder.get(parentId) ?? [], sort);

      for (const folder of childFolders) {
        if (visited.has(folder.id)) continue;
        visited.add(folder.id);
        const expanded = expandedIds.has(folder.id);
        const subFolders = foldersByParent.get(folder.id) ?? [];
        const subDocs = docsByFolder.get(folder.id) ?? [];
        const hasChildren = subFolders.length > 0 || subDocs.length > 0;
        rows.push({
          kind: "folder",
          key: `folder:${folder.id}`,
          folder,
          depth,
          expanded,
          docCount: docCounts.get(folder.id) ?? 0,
          hasChildren,
        });
        if (expanded) {
          if (hasChildren) {
            walk(folder.id, depth + 1);
          } else {
            rows.push({
              kind: "empty-folder",
              key: `empty-folder:${folder.id}`,
              folderId: folder.id,
              depth: depth + 1,
            });
          }
        }
      }

      for (const doc of childDocs) {
        rows.push({
          kind: "doc",
          key: `doc:${doc.id}`,
          doc,
          depth,
        });
      }
    };

    walk(null, 0);
    return rows;
  };

  const wsRows = buildSection("workspace");
  const privRows = buildSection("private");
  const wsDocCount = tree.docs.filter((d) => d.visibility !== "private").length;
  const privDocCount = tree.docs.filter((d) => d.visibility === "private").length;

  const out: DocTreeRow[] = [];

  if (wsRows.length > 0 || privRows.length > 0) {
    out.push({
      kind: "section",
      key: "section:workspace",
      visibility: "workspace",
      count: wsDocCount,
    });
    if (wsRows.length > 0) {
      out.push(...wsRows);
    } else {
      out.push({
        kind: "empty-section",
        key: "empty-section:workspace",
        visibility: "workspace",
      });
    }

    out.push({
      kind: "section",
      key: "section:private",
      visibility: "private",
      count: privDocCount,
    });
    if (privRows.length > 0) {
      out.push(...privRows);
    } else {
      out.push({
        kind: "empty-section",
        key: "empty-section:private",
        visibility: "private",
      });
    }
  }

  return out;
}

export interface MoveDestinationOption {
  key: string;
  folderId: string | null;
  visibility: DocVisibility;
  title: string | null;
  depth: number;
  disabled: boolean;
}

/**
 * Builds the flat indented destination picker for moving a doc or folder,
 * mirroring web's `MoveDialog`:
 *   - Lists Workspace root + workspace folder subtree
 *   - Lists Private root + private folder subtree when the item is already
 *     private OR the caller has `canReclaim` permission
 *   - Disables moving a folder into itself or any of its descendants
 */
export function flattenMoveDestinations({
  folders,
  target,
  canReclaim,
}: {
  folders: readonly DocFolder[];
  target: { kind: "doc" | "folder"; id: string; visibility: DocVisibility };
  canReclaim: boolean;
}): MoveDestinationOption[] {
  const flattenGroup = (
    groupFolders: readonly DocFolder[],
    visibility: DocVisibility,
  ): MoveDestinationOption[] => {
    const ids = new Set(groupFolders.map((f) => f.id));
    const byParent = new Map<string | null, DocFolder[]>();
    for (const f of groupFolders) {
      const parent = f.parentId && ids.has(f.parentId) ? f.parentId : null;
      const list = byParent.get(parent);
      if (list) list.push(f);
      else byParent.set(parent, [f]);
    }
    const out: MoveDestinationOption[] = [
      {
        key: `root:${visibility}`,
        folderId: null,
        visibility,
        title: null,
        depth: 0,
        disabled: false,
      },
    ];
    const seen = new Set<string>();
    const walk = (parent: string | null, depth: number) => {
      const kids = sortDocNodes(byParent.get(parent) ?? [], "manual");
      for (const f of kids) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        const disabled =
          target.kind === "folder" && !canMoveFolder(folders, target.id, f.id);
        out.push({
          key: `folder:${f.id}`,
          folderId: f.id,
          visibility,
          title: f.title,
          depth,
          disabled,
        });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 1);
    return out;
  };

  const wsFolders = folders.filter((f) => f.visibility !== "private");
  const privFolders = folders.filter((f) => f.visibility === "private");
  const showPrivate = target.visibility === "private" || canReclaim;

  return [
    ...flattenGroup(wsFolders, "workspace"),
    ...(showPrivate ? flattenGroup(privFolders, "private") : []),
  ];
}
