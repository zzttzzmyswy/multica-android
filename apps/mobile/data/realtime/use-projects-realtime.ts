/**
 * Projects realtime — listing-level subscriptions. Mounted globally
 * (workspace-session-lifetime) alongside `useMyIssuesRealtime` so the
 * project list stays fresh even if the user is on chat or an issue.
 *
 * Event coverage:
 *   - project:created → upsert into the list cache. The payload carries
 *                       the full Project; no refetch.
 *   - project:updated → patch list + detail (full replace on detail).
 *   - project:deleted → strip from list and drop detail + resources caches.
 *   - reconnect       → invalidate project list (we may have missed
 *                       create/delete events while disconnected).
 *
 * Per the patch-over-invalidate rule in apps/mobile/CLAUDE.md "Realtime →
 * Patch over invalidate (cellular-data rule)", every event with a full
 * payload patches the cache directly.
 */
import { useQueryClient } from "@tanstack/react-query";
import { projectKeys } from "@/data/queries/projects";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  clearProjectDetail,
  patchProjectDetail,
  patchProjectsList,
  removeFromProjectsList,
  upsertIntoProjectsList,
} from "./project-ws-updaters";

export function useProjectsRealtime() {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      const invalidateOnReconnect = () => {
        void qc.invalidateQueries({ queryKey: projectKeys.list(wsId) });
        void qc.invalidateQueries({ queryKey: projectKeys.replies(wsId) });
      };

      const dropProject = (payload: { project_id?: string }) => {
        if (!payload?.project_id) return;
        removeFromProjectsList(qc, wsId, payload.project_id);
        clearProjectDetail(qc, wsId, payload.project_id);
        void qc.invalidateQueries({ queryKey: projectKeys.replies(wsId) });
      };

      return [
        ws.on("project:created", (payload) => {
          if (payload?.project) {
            upsertIntoProjectsList(qc, wsId, payload.project);
          }
        }),
        ws.on("project:updated", (payload) => {
          if (payload?.project) {
            patchProjectsList(qc, wsId, payload.project);
            patchProjectDetail(qc, wsId, payload.project);
            return;
          }
          // Member-private change (id-only update): refresh list and targeted detail.
          void qc.invalidateQueries({ queryKey: projectKeys.list(wsId) });
          if (payload?.project_id) {
            void qc.invalidateQueries({
              queryKey: projectKeys.detail(wsId, payload.project_id),
            });
          }
        }),
        ws.on("project:deleted", dropProject),
        ws.on("project:access_revoked", dropProject),
        ws.on("chat:project_activity", (payload) => {
          const targetWsId = payload?.workspace_id || wsId;
          if (!targetWsId) return;
          void qc.invalidateQueries({ queryKey: projectKeys.replies(targetWsId) });
        }),
        ws.on("chat:session_read", () => {
          if (!wsId) return;
          void qc.invalidateQueries({ queryKey: projectKeys.replies(wsId) });
        }),
        ws.onReconnect(invalidateOnReconnect),
      ];
    },
    [qc],
  );
}
