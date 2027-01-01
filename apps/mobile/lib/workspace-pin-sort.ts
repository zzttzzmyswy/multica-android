/**
 * Pure workspace pin sorting & optimistic patch helpers (v0.17.4-myswy.2).
 *
 * Pinned workspaces appear first sorted by `pinned_at` descending (newest pin
 * first, stable on ties); unpinned workspaces follow preserving their original
 * relative order.
 */
import type { Workspace } from "@multica/core/types";

export function isWorkspacePinned(
  workspace: Pick<Workspace, "pinned_at">,
): boolean {
  return Boolean(workspace.pinned_at && workspace.pinned_at.trim().length > 0);
}

function pinTimestampKey(pinnedAt: string): number {
  const parsed = Date.parse(pinnedAt);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * Stable sort placing pinned workspaces first (newest `pinned_at` first) and
 * preserving the original order of unpinned workspaces.
 */
export function sortWorkspacesByPin<
  T extends Pick<Workspace, "id" | "pinned_at">,
>(workspaces: readonly T[]): T[] {
  return workspaces
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aPinned = isWorkspacePinned(a.item);
      const bPinned = isWorkspacePinned(b.item);
      if (aPinned && bPinned) {
        const aVal = a.item.pinned_at!;
        const bVal = b.item.pinned_at!;
        const aMs = pinTimestampKey(aVal);
        const bMs = pinTimestampKey(bVal);
        if (!Number.isNaN(aMs) && !Number.isNaN(bMs) && aMs !== bMs) {
          return bMs - aMs;
        }
        const lex = bVal.localeCompare(aVal);
        if (lex !== 0) return lex;
        return a.index - b.index;
      }
      if (aPinned) return -1;
      if (bPinned) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function partitionWorkspacesByPin<
  T extends Pick<Workspace, "id" | "pinned_at">,
>(workspaces: readonly T[]): { pinned: T[]; unpinned: T[] } {
  const sorted = sortWorkspacesByPin(workspaces);
  const pinned: T[] = [];
  const unpinned: T[] = [];
  for (const ws of sorted) {
    if (isWorkspacePinned(ws)) pinned.push(ws);
    else unpinned.push(ws);
  }
  return { pinned, unpinned };
}

export function applyOptimisticWorkspacePin(
  workspaces: readonly Workspace[],
  workspaceId: string,
  pinned: boolean,
  nowIso: string = new Date().toISOString(),
): Workspace[] {
  return sortWorkspacesByPin(
    workspaces.map((ws) =>
      ws.id === workspaceId
        ? { ...ws, pinned_at: pinned ? (ws.pinned_at ?? nowIso) : null }
        : ws,
    ),
  );
}

export function applyAuthoritativeWorkspacePin(
  workspaces: readonly Workspace[],
  workspaceId: string,
  pinnedAt: string | null,
): Workspace[] {
  return sortWorkspacesByPin(
    workspaces.map((ws) =>
      ws.id === workspaceId ? { ...ws, pinned_at: pinnedAt } : ws,
    ),
  );
}
