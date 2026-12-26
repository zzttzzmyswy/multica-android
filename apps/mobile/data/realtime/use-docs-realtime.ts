/**
 * Workspace Docs realtime — listing-level subscriptions mounted inside
 * `<RealtimeSubscriptions />` in `app/(app)/[workspace]/_layout.tsx`.
 *
 * Mirrors `packages/core/realtime/use-realtime-sync.ts:2026-2050`:
 *   - doc:created / doc_folder:created / doc_folder:deleted → invalidate tree
 *   - doc_folder:updated → cascade `docKeys.all(wsId)` on `visibility_changed`,
 *                          else invalidate tree
 *   - doc:updated        → patch tree & same-rev detail in place, refetch
 *                          detail on newer revision, invalidate versions
 *   - doc:deleted        → invalidate tree + doc detail
 *   - doc_comment:changed → invalidate doc comments + task runs
 *   - reconnect          → invalidate `docKeys.all(wsId)`
 */
import { useQueryClient } from "@tanstack/react-query";
import { docKeys } from "@/data/queries/docs";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  applyDocCommentChanged,
  applyDocDeleted,
  applyDocFolderUpdated,
  applyDocUpdated,
} from "./docs-ws-updaters";

export function useDocsRealtime() {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      const invalidateTree = () => {
        void qc.invalidateQueries({ queryKey: docKeys.tree(wsId) });
      };
      const invalidateAll = () => {
        void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
      };

      return [
        ws.on("doc:created", invalidateTree),
        ws.on("doc_folder:created", invalidateTree),
        ws.on("doc_folder:deleted", invalidateTree),
        ws.on("doc_folder:updated", (payload) => {
          applyDocFolderUpdated(qc, wsId, payload);
        }),
        ws.on("doc:updated", (payload) => {
          applyDocUpdated(qc, wsId, payload);
        }),
        ws.on("doc:deleted", (payload) => {
          applyDocDeleted(qc, wsId, payload);
        }),
        ws.on("doc_comment:changed", (payload) => {
          applyDocCommentChanged(qc, wsId, payload);
        }),
        ws.onReconnect(invalidateAll),
      ];
    },
    [qc],
  );
}
