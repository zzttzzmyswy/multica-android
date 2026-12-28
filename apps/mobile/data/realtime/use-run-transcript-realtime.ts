import { useQueryClient } from "@tanstack/react-query";
import { issueKeys } from "@/data/queries/issue-keys";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import { appendTaskMessage, refreshTaskMessages } from "./chat-ws-updaters";

/**
 * Pure event-filter predicate exported for unit tests. Matches a task-scoped
 * realtime payload when `task_id` matches and (if both carry `issue_id`) the
 * issue matches too.
 */
export function isTargetRunEvent(
  payload: { issue_id?: string; task_id: string },
  issueId: string,
  taskId: string,
): boolean {
  if (payload.task_id !== taskId) return false;
  if (issueId && payload.issue_id && payload.issue_id !== issueId) return false;
  return true;
}

/**
 * Owns a single run's live WebSocket scope subscription (`scope: "task"`) for
 * the lifetime of a transcript screen, modal, or expanded live log.
 *
 * - Sends `subscribe` on mount (and on reconnect via `WSClient.subscribeTask`),
 *   backfilling `taskMessages` whenever `subscribe_ack` lands.
 * - Appends incoming `task:message` frames in real time.
 * - Backfills both `taskMessages` and the owning issue's task lists on
 *   terminal events (`task:completed` / `task:failed` / `task:cancelled`) and
 *   on reconnect.
 * - Releases the scope subscription immediately on unmount or when `enabled`
 *   flips false.
 */
export function useRunTranscriptRealtime(
  issueId: string,
  taskId: string | undefined,
  enabled = true,
) {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => {
      if (!enabled || !taskId) return;

      const refresh = () => {
        void refreshTaskMessages(qc, taskId);
        if (issueId) {
          void qc.invalidateQueries({
            queryKey: issueKeys.tasks(wsId, issueId),
          });
          void qc.invalidateQueries({
            queryKey: issueKeys.activeTasks(wsId, issueId),
          });
        }
      };

      const onTerminal = (payload: { issue_id?: string; task_id: string }) => {
        if (isTargetRunEvent(payload, issueId, taskId)) {
          refresh();
        }
      };

      return [
        ws.subscribeTask(taskId, () => {
          void refreshTaskMessages(qc, taskId);
        }),
        ws.on("task:message", (payload) => {
          if (isTargetRunEvent(payload, issueId, taskId)) {
            appendTaskMessage(qc, payload);
          }
        }),
        ws.on("task:completed", onTerminal),
        ws.on("task:failed", onTerminal),
        // Cancellation precedes the daemon's final transcript flush; keep
        // accepting frames and backfill on the cancellation event as well.
        ws.on("task:cancelled", onTerminal),
        ws.onReconnect(refresh),
      ];
    },
    [issueId, taskId, enabled, qc],
  );
}
