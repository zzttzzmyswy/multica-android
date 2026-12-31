/**
 * Pure manual-order sibling calculations for Workspace Docs tree reordering
 * (`POST /api/docs/reorder`). Mirrors web `doc-tree.tsx` sibling grouping and
 * manual sort rules so mobile up/down and sheet reordering always submit the
 * exact sibling ID sequence expected by the server.
 */
import type {
  DocFolder,
  DocSummary,
  DocTree,
  DocVisibility,
} from "@multica/core/types";
import { sortDocNodes } from "./tree";

export type ReorderKind = "folder" | "doc";

export interface ReorderableSibling {
  id: string;
  title: string;
  position?: number | null;
  visibility: DocVisibility;
  createdAt?: string;
}

function normalizeVisibility(vis: DocVisibility | undefined): DocVisibility {
  return vis === "private" ? "private" : "workspace";
}

/**
 * Returns all siblings under `(parentId, visibility)` sorted in manual order.
 * For non-root parents (`parentId !== null`), parent identity already determines
 * visibility; for root (`parentId === null`), `visibility` separates the
 * Workspace root from the Private ("Only me") root.
 */
export function getReorderableSiblings(args: {
  tree: Pick<DocTree, "folders" | "docs">;
  kind: ReorderKind;
  parentId: string | null;
  visibility: DocVisibility;
}): ReorderableSibling[] {
  const { tree, kind, parentId } = args;
  const targetVis = normalizeVisibility(args.visibility);

  if (kind === "folder") {
    const matches: DocFolder[] = tree.folders.filter((f) => {
      if (f.parentId !== parentId) return false;
      if (parentId !== null) return true;
      return normalizeVisibility(f.visibility) === targetVis;
    });
    return sortDocNodes(matches, "manual").map((f) => ({
      id: f.id,
      title: f.title,
      position: f.position,
      visibility: normalizeVisibility(f.visibility),
      createdAt: f.createdAt,
    }));
  }

  const matches: DocSummary[] = tree.docs.filter((d) => {
    if (d.folderId !== parentId) return false;
    if (parentId !== null) return true;
    return normalizeVisibility(d.visibility) === targetVis;
  });
  return sortDocNodes(matches, "manual").map((d) => ({
    id: d.id,
    title: d.title,
    position: d.position,
    visibility: normalizeVisibility(d.visibility),
    createdAt: d.createdAt,
  }));
}

export interface SiblingMoveState {
  siblings: ReorderableSibling[];
  index: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export function getSiblingMoveState(args: {
  tree: Pick<DocTree, "folders" | "docs">;
  kind: ReorderKind;
  id: string;
  parentId: string | null;
  visibility: DocVisibility;
}): SiblingMoveState {
  const siblings = getReorderableSiblings(args);
  const index = siblings.findIndex((s) => s.id === args.id);
  return {
    siblings,
    index,
    canMoveUp: index > 0,
    canMoveDown: index >= 0 && index < siblings.length - 1,
  };
}

/**
 * Computes the next `orderedIds` array after moving an item from `fromIndex` to
 * `toIndex`. Returns `null` when indices are out of bounds or unchanged.
 */
export function computeReorderedIds(
  siblings: readonly Pick<ReorderableSibling, "id">[],
  fromIndex: number,
  toIndex: number,
): string[] | null {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= siblings.length ||
    toIndex >= siblings.length ||
    fromIndex === toIndex
  ) {
    return null;
  }
  const ids = siblings.map((s) => s.id);
  const [moved] = ids.splice(fromIndex, 1);
  if (!moved) return null;
  ids.splice(toIndex, 0, moved);
  return ids;
}
