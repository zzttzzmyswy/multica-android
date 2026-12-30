/**
 * Pure Connected Apps realtime cache updaters and key helpers — zero React
 * Native / Expo imports so the Node vitest lane tests them directly.
 */
import type { QueryClient } from "@tanstack/react-query";
import type {
  AgentApp,
  AppAccountScope,
  AppRequestChangedPayload,
  AppsOverview,
  UpdateAgentAppsRequest,
} from "@multica/core/types";

export const connectedAppsKeys = {
  root: () => ["connected-apps"] as const,
  all: (wsId: string | null) => ["connected-apps", wsId] as const,
  overview: (wsId: string | null) =>
    [...connectedAppsKeys.all(wsId), "overview"] as const,
  catalog: (wsId: string | null) =>
    [...connectedAppsKeys.all(wsId), "catalog"] as const,
  issueCalls: (wsId: string | null, issueId: string) =>
    [...connectedAppsKeys.all(wsId), "calls", issueId] as const,
  calls: (wsId: string | null) =>
    [...connectedAppsKeys.all(wsId), "calls"] as const,
  activity: (wsId: string | null, slug: string, scope: AppAccountScope) =>
    [...connectedAppsKeys.all(wsId), "activity", slug, scope] as const,
  impact: (wsId: string | null, slug: string) =>
    [...connectedAppsKeys.all(wsId), "impact", slug] as const,
  personalImpact: (wsId: string | null, connectionId: string) =>
    [...connectedAppsKeys.all(wsId), "personal-impact", connectionId] as const,
  agentApps: (wsId: string | null, agentId: string) =>
    [...connectedAppsKeys.all(wsId), "agent", agentId] as const,
  requests: (wsId: string | null) =>
    [...connectedAppsKeys.all(wsId), "requests"] as const,
  myPendingRequests: (wsId: string | null) =>
    [...connectedAppsKeys.requests(wsId), "mine"] as const,
  issueRequests: (wsId: string | null, issueId: string) =>
    [...connectedAppsKeys.requests(wsId), "issue", issueId] as const,
  chatRequests: (wsId: string | null, sessionId: string) =>
    [...connectedAppsKeys.requests(wsId), "chat", sessionId] as const,
  composioToolkits: () => ["composio", "toolkits"] as const,
  appCallUsage: (wsId: string | null) =>
    ["workspace-app-call-usage", wsId] as const,
  workspaceFeatures: (wsId: string | null) =>
    ["workspace-features", wsId] as const,
};

export function handleAppRequestChanged(
  qc: QueryClient,
  wsId: string | null,
  payload?: Partial<AppRequestChangedPayload> | null,
): void {
  if (!wsId) return;
  void qc.invalidateQueries({ queryKey: connectedAppsKeys.requests(wsId) });
  if (payload?.issue_id) {
    void qc.invalidateQueries({
      queryKey: connectedAppsKeys.issueRequests(wsId, payload.issue_id),
    });
  }
  if (payload?.chat_session_id) {
    void qc.invalidateQueries({
      queryKey: connectedAppsKeys.chatRequests(wsId, payload.chat_session_id),
    });
  }
  void qc.invalidateQueries({ queryKey: connectedAppsKeys.overview(wsId) });
}

export function handleAppCallCreated(
  qc: QueryClient,
  wsId: string | null,
  payload?: { issue_id?: string | null } | null,
): void {
  if (!wsId) return;
  void qc.invalidateQueries({ queryKey: connectedAppsKeys.calls(wsId) });
  if (payload?.issue_id) {
    void qc.invalidateQueries({
      queryKey: connectedAppsKeys.issueCalls(wsId, payload.issue_id),
    });
  }
}

export function applyOptimisticAgentApps(
  qc: QueryClient,
  wsId: string | null,
  agentId: string,
  body: UpdateAgentAppsRequest,
): { overview?: AgentApp[]; apps?: AgentApp[] } {
  const overviewKey = connectedAppsKeys.overview(wsId);
  const appsKey = connectedAppsKeys.agentApps(wsId, agentId);
  const prev = {
    overview: qc
      .getQueryData<AppsOverview>(overviewKey)
      ?.agent_apps.filter((a) => a.agent_id === agentId),
    apps: qc.getQueryData<AgentApp[]>(appsKey),
  };
  const next: AgentApp[] = body.apps.map((a) => ({ agent_id: agentId, ...a }));
  qc.setQueryData<AppsOverview>(overviewKey, (old) =>
    old
      ? {
          ...old,
          agent_apps: [
            ...old.agent_apps.filter((a) => a.agent_id !== agentId),
            ...next,
          ],
        }
      : old,
  );
  if (prev.apps !== undefined) {
    qc.setQueryData(appsKey, next);
  }
  return prev;
}

export function rollbackOptimisticAgentApps(
  qc: QueryClient,
  wsId: string | null,
  agentId: string,
  prev: { overview?: AgentApp[]; apps?: AgentApp[] } | undefined,
): void {
  const overviewKey = connectedAppsKeys.overview(wsId);
  const appsKey = connectedAppsKeys.agentApps(wsId, agentId);
  if (prev?.overview) {
    qc.setQueryData<AppsOverview>(overviewKey, (old) =>
      old
        ? {
            ...old,
            agent_apps: [
              ...old.agent_apps.filter((a) => a.agent_id !== agentId),
              ...prev.overview!,
            ],
          }
        : old,
    );
  }
  if (prev?.apps !== undefined) {
    qc.setQueryData(appsKey, prev.apps);
  }
}
