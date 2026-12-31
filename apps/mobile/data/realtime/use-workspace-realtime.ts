import { useQueryClient } from "@tanstack/react-query";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import { planWorkspaceRealtimeSubscriptions } from "./workspace-realtime-subscriptions";

/**
 * Mounts workspace-wide realtime WS subscriptions for integrations, PRs,
 * properties, project resources, skills, members, invitations, workspace
 * updates, and task usage ticks inside `[workspace]/_layout.tsx`.
 */
export function useWorkspaceRealtime() {
  const qc = useQueryClient();

  useWSSubscriptions(
    (ws, wsId) => planWorkspaceRealtimeSubscriptions(qc, ws, wsId),
    [qc],
  );
}
