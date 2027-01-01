/**
 * Per-project realtime subscriptions. Mounted by the project detail screen
 * with the active project id; cleans up on navigate-away.
 *
 * Filters every event by id match (`project.id === projectId` for project
 * events, `issue.project_id === projectId` for issue events) so the hook
 * only mutates the caches it owns (apps/mobile/CLAUDE.md "Realtime → Mount
 * strategy").
 *
 * Handles:
 *   - project:updated → replace detail cache (payload is full Project).
 *   - project:deleted → drop detail + resources, then fire `onDeleted` so
 *                       the screen pops back instead of stranding the user
 *                       on a 404 page.
 *   - issue:updated/created/deleted → patch the related-issues cache so
 *                       the list under the project stays in sync.
 *                       Listing-level hooks (use-my-issues-realtime) only
 *                       patch `issueKeys.myAll(wsId)`; this cache lives
 *                       under `issueKeys.list(wsId)` with a "byProject"
 *                       suffix and isn't covered by them.
 *   - reconnect       → invalidate detail + resources + related-issues
 *                       (we may have missed events while disconnected).
 *
 * `project:created` is not relevant to the per-record hook (no id match).
 */
import { useQueryClient } from "@tanstack/react-query";
import type { Issue } from "@multica/core/types";
import { issueKeys } from "@/data/queries/issue-keys";
import {
  mapIssueRows,
  readIssueRows,
  upsertIssueRow,
  type IssueListCache,
} from "@/data/queries/issue-list-cache";
import { projectKeys } from "@/data/queries/projects";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  clearProjectDetail,
  patchProjectDetail,
  removeFromProjectsList,
} from "./project-ws-updaters";

export function useProjectRealtime(
  projectId: string | undefined,
  onDeleted?: () => void,
) {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      if (!projectId) return;

      const issueListKey = [
        ...issueKeys.list(wsId),
        "byProject",
        projectId,
      ] as const;

      const invalidateThisProject = () => {
        qc.invalidateQueries({ queryKey: projectKeys.detail(wsId, projectId) });
        qc.invalidateQueries({ queryKey: projectKeys.members(wsId, projectId) });
        qc.invalidateQueries({
          queryKey: projectKeys.resources(wsId, projectId),
        });
        qc.invalidateQueries({ queryKey: issueListKey });
      };

      const leaveProject = (payload: { project_id?: string }) => {
        if (!payload?.project_id || payload.project_id !== projectId) return;
        clearProjectDetail(qc, wsId, projectId);
        removeFromProjectsList(qc, wsId, projectId);
        onDeleted?.();
      };

      return [
        // Project-level events
        ws.on("project:updated", (payload) => {
          // Member-private changes (Lead Agent, chat session, check-in) may
          // arrive as an id-only event without a `project` body.
          const project = payload?.project;
          const targetId = project?.id ?? payload?.project_id;
          if (targetId && targetId !== projectId) return;
          if (project) {
            patchProjectDetail(qc, wsId, project);
          }
          qc.invalidateQueries({ queryKey: projectKeys.detail(wsId, projectId) });
        }),
        ws.on("project:deleted", leaveProject),
        ws.on("project:members_changed", (payload) => {
          if (payload?.project_id && payload.project_id !== projectId) return;
          qc.invalidateQueries({
            queryKey: projectKeys.members(wsId, projectId),
          });
          qc.invalidateQueries({
            queryKey: projectKeys.detail(wsId, projectId),
          });
        }),
        ws.on("project:access_revoked", leaveProject),

        // Issue events for issues IN this project — patch the byProject
        // cache directly so the list stays fresh without a refetch.
        ws.on("issue:updated", (payload) => {
          const issue = payload.issue;
          // Status / project_id changes both matter:
          //  - if it was in this project and still is: replace in place
          //  - if it just moved INTO this project: append (server is authority on order)
          //  - if it just moved OUT: remove from this list
          const wasInList = readIssueRows(
            qc.getQueryData<IssueListCache>(issueListKey),
          ).some((i) => i.id === issue.id);
          const nowInProject = issue.project_id === projectId;
          if (!wasInList && !nowInProject) return;
          if (nowInProject) {
            // Replace-in-place or append once — see `upsertIssueRow`.
            qc.setQueryData<IssueListCache>(issueListKey, (old) =>
              upsertIssueRow(old, issue, "append"),
            );
          } else {
            qc.setQueryData<IssueListCache>(issueListKey, (old) =>
              mapIssueRows(old, (rows) =>
                rows.filter((i) => i.id !== issue.id),
              ),
            );
          }
        }),
        ws.on("issue:created", (payload) => {
          if (payload.issue.project_id !== projectId) return;
          // Server is the authority on list position — invalidate so we
          // refetch with the correct ordering rather than guessing.
          qc.invalidateQueries({ queryKey: issueListKey });
        }),
        ws.on("issue:deleted", (payload) => {
          qc.setQueryData<IssueListCache>(issueListKey, (old) =>
            mapIssueRows(old, (rows) =>
              rows.filter((i) => i.id !== payload.issue_id),
            ),
          );
        }),

        ws.onReconnect(invalidateThisProject),
      ];
    },
    [projectId, qc, onDeleted],
  );
}
