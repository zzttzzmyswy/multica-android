/**
 * Pure TanStack Query cache updaters for Workspace Docs WebSocket events.
 *
 * Mirrors `packages/core/docs/realtime.ts` and `use-realtime-sync.ts:2026-2050`
 * from web (`v0.17.4-myswy.1`), bound to mobile's own `docKeys` factory.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Doc, DocTree } from "@multica/core/types";
import { DocSummarySchema } from "@/data/docs-schemas";
import { docKeys } from "@/data/queries/doc-keys";

/**
 * Applies a `doc:updated` event to the cache.
 * Patches the tree and same-revision detail in place, invalidates detail when
 * a newer revision arrives, and invalidates version history when `version` is
 * present. Falls back to `docKeys.all(wsId)` on a malformed summary payload.
 */
export function applyDocUpdated(
  qc: QueryClient,
  wsId: string,
  payload: unknown,
): void {
  const event = payload as { doc?: unknown; version?: unknown } | undefined;
  const parsed = DocSummarySchema.safeParse(event?.doc);
  if (!parsed.success) {
    void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    return;
  }
  const summary = parsed.data;

  const tree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
  if (tree) {
    const known = tree.docs.find((doc) => doc.id === summary.id);
    if (!known) {
      void qc.invalidateQueries({ queryKey: docKeys.tree(wsId) });
    } else if (summary.revision >= known.revision) {
      qc.setQueryData<DocTree>(docKeys.tree(wsId), {
        ...tree,
        docs: tree.docs.map((doc) => (doc.id === summary.id ? summary : doc)),
      });
    }
  }

  const detailKey = docKeys.detail(wsId, summary.id);
  const detail = qc.getQueryData<Doc>(detailKey);
  if (detail && summary.revision >= detail.revision) {
    if (summary.revision === detail.revision) {
      qc.setQueryData<Doc>(detailKey, { ...detail, ...summary });
    } else {
      void qc.invalidateQueries({ queryKey: detailKey });
    }
  }

  if (typeof event?.version === "number") {
    void qc.invalidateQueries({ queryKey: docKeys.versions(wsId, summary.id) });
    void qc.invalidateQueries({
      queryKey: docKeys.version(wsId, summary.id, event.version),
    });
  }
}

/**
 * Applies `doc_folder:updated`: ordinary renames/moves refresh the tree only;
 * a folder visibility transition cascades to every doc inside it, so all doc
 * queries for the workspace are invalidated.
 */
export function applyDocFolderUpdated(
  qc: QueryClient,
  wsId: string,
  payload: unknown,
): void {
  const event = payload as { visibility_changed?: unknown } | undefined;
  if (event?.visibility_changed === true) {
    void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    return;
  }
  void qc.invalidateQueries({ queryKey: docKeys.tree(wsId) });
}

export function applyDocDeleted(
  qc: QueryClient,
  wsId: string,
  payload: unknown,
): void {
  void qc.invalidateQueries({ queryKey: docKeys.tree(wsId) });
  const docId = (payload as { doc_id?: unknown } | undefined)?.doc_id;
  if (typeof docId === "string" && docId.length > 0) {
    void qc.invalidateQueries({ queryKey: docKeys.detail(wsId, docId) });
  }
}

export function applyDocCommentChanged(
  qc: QueryClient,
  wsId: string,
  payload: unknown,
): void {
  const docId = (payload as { doc_id?: unknown } | undefined)?.doc_id;
  if (typeof docId === "string" && docId.length > 0) {
    void qc.invalidateQueries({ queryKey: docKeys.comments(wsId, docId) });
    void qc.invalidateQueries({ queryKey: docKeys.tasks(wsId, docId) });
  }
}
