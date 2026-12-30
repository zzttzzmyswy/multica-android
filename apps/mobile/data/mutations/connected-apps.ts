/**
 * TanStack Mutation hooks for Connected Apps, Agent App bindings, and App
 * Request approvals/rejections.
 */
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  AppAccountScope,
  AppActionClass,
  AppsOverview,
  UpdateAgentAppsRequest,
} from "@multica/core/types";
import { api } from "@/data/api";
import { useWorkspaceStore } from "@/data/workspace-store";
import { agentKeys } from "@/data/queries/agents";
import { connectedAppsKeys } from "@/data/queries/connected-apps";
import {
  applyOptimisticAgentApps,
  rollbackOptimisticAgentApps,
} from "@/data/realtime/connected-apps-ws-updaters";
import {
  APP_ACTION_CLASSES,
  isFeatureLockedError,
} from "@/lib/connected-apps";
import { WRITE_FAILURE_TITLE_KEY } from "@/lib/write-failure";

export { applyOptimisticAgentApps, rollbackOptimisticAgentApps };

export function refreshFeaturesOnLockedError(
  qc: QueryClient,
  wsId: string | null,
  error: unknown,
): void {
  if (wsId && isFeatureLockedError(error)) {
    void qc.invalidateQueries({
      queryKey: connectedAppsKeys.workspaceFeatures(wsId),
    });
  }
}

export function useRestoreAppAccess() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: async (
      target: { slug: string; scope: AppAccountScope } | { catalog: true },
    ) => {
      if ("catalog" in target) {
        await api.updateAppSettings({
          catalog_mode: "all",
          allowed_toolkits: [],
        });
      } else {
        await api.updateAppRules(
          target.slug,
          target.scope,
          APP_ACTION_CLASSES.map((action_class: AppActionClass) => ({
            action_class,
            policy: "allow" as const,
          })),
        );
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
    },
  });
}

export function useDisconnectTeamApp() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (connectionId: string) => api.disconnectTeamApp(connectionId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
    },
  });
}

export function useDisconnectPersonalApp() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (connectionId: string) =>
      api.deleteComposioConnection(connectionId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
    },
  });
}

export function useRequestTeamApp() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (input: { slug: string; agentId?: string }) =>
      api.requestTeamApp(input.slug, input.agentId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
    },
  });
}

export function useDismissTeamAppRequests() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (slug: string) => api.dismissTeamAppRequests(slug),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
    },
  });
}

/**
 * Replaces an agent's connected apps with optimistic updates, concurrent save
 * coalescing, and per-agent rollback on error.
 */
export function useUpdateAgentApps(agentId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const overviewKey = connectedAppsKeys.overview(wsId);
  const appsKey = connectedAppsKeys.agentApps(wsId, agentId);

  return useMutation({
    mutationKey: ["agent-apps", wsId],
    meta: { [WRITE_FAILURE_TITLE_KEY]: "apps.agentTab.saveFailed" },
    mutationFn: (body: UpdateAgentAppsRequest) =>
      api.updateAgentApps(agentId, body),
    onMutate: async (body) => {
      await Promise.all([
        qc.cancelQueries({ queryKey: overviewKey }),
        qc.cancelQueries({ queryKey: appsKey }),
      ]);
      return applyOptimisticAgentApps(qc, wsId, agentId, body);
    },
    onError: (err, _body, prev) => {
      rollbackOptimisticAgentApps(qc, wsId, agentId, prev);
      refreshFeaturesOnLockedError(qc, wsId, err);
    },
    onSuccess: (data) => {
      if (data) {
        qc.setQueryData(appsKey, data.apps);
        qc.setQueryData<AppsOverview>(overviewKey, (old) =>
          old
            ? {
                ...old,
                agent_apps: [
                  ...old.agent_apps.filter((a) => a.agent_id !== agentId),
                  ...data.apps,
                ],
              }
            : old,
        );
      } else {
        void qc.invalidateQueries({ queryKey: appsKey });
      }
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["agent-apps", wsId] }) > 1) return;
      void qc.invalidateQueries({ queryKey: overviewKey });
      if (wsId) {
        void qc.invalidateQueries({ queryKey: agentKeys.list(wsId) });
        void qc.invalidateQueries({ queryKey: agentKeys.listAll(wsId) });
      }
    },
  });
}

export function useDecideAppRequest() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (
      input:
        | { id: string; decision: "approve"; arguments?: Record<string, unknown> }
        | { id: string; decision: "reject"; reason?: string },
    ) =>
      input.decision === "approve"
        ? api.approveAppRequest(input.id, input.arguments)
        : api.rejectAppRequest(input.id, input.reason),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.requests(wsId) });
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.overview(wsId) });
    },
  });
}
