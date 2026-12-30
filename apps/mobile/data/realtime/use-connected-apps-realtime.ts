/**
 * Connected Apps realtime + AppState foreground return sync.
 *
 * Subscribes to:
 *   - `app_request:changed` → invalidates all workspace app-request queries,
 *     specific issue/chat request caches, and the apps overview (team_requests
 *     and newly connected status can shift as requests resolve).
 *   - `app_call:created` → invalidates issue app call caches so comment tool
 *     chips and the issue Apps section update live.
 *   - WS reconnect → refreshes requests, calls, and overview.
 *   - AppState returning to `active` from background/inactive → invalidates
 *     `connectedAppsKeys.all(wsId)` so returning from an external browser OAuth
 *     flow immediately reflects the new connection.
 */
import { useEffect, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import {
  connectedAppsKeys,
  handleAppCallCreated,
  handleAppRequestChanged,
} from "@/data/realtime/connected-apps-ws-updaters";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";

export { handleAppCallCreated, handleAppRequestChanged };

export function useConnectedAppsRealtime() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const lastStateRef = useRef<AppStateStatus>(AppState.currentState);

  useWSSubscriptions(
    (ws, activeWsId) => [
      ws.on("app_request:changed", (payload) => {
        handleAppRequestChanged(qc, activeWsId, payload);
      }),
      ws.on("app_call:created", (payload) => {
        handleAppCallCreated(qc, activeWsId, payload);
      }),
      ws.onReconnect(() => {
        void qc.invalidateQueries({
          queryKey: connectedAppsKeys.all(activeWsId),
        });
      }),
    ],
    [qc],
  );

  useEffect(() => {
    if (!wsId) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = lastStateRef.current;
      lastStateRef.current = nextState;
      if (prev !== "active" && nextState === "active") {
        void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
      }
    });
    return () => sub.remove();
  }, [qc, wsId]);
}
