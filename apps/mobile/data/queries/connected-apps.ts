/**
 * TanStack Query options and gating hooks for Connected Apps, App Requests,
 * Issue App Calls, Paid Features, and Monthly App Call Quota.
 */
import { useMemo } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { COMPOSIO_MCP_APPS_FLAG } from "@multica/core/feature-flags";
import type {
  AppAccountScope,
  AppsOverview,
  PaidFeature,
} from "@multica/core/types";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useFeatureEnabled } from "@/data/queries/config";
import { agentListAllOptions } from "@/data/queries/agents";
import { memberListOptions } from "@/data/queries/members";
import { connectedAppsKeys } from "@/data/realtime/connected-apps-ws-updaters";
import {
  accountFor,
  agentAppsForViewer,
  isComposioAvailableState,
  resolvePaidFeatureAccess,
  type PaidFeatureAccessState,
} from "@/lib/connected-apps";

export { connectedAppsKeys };

export const composioToolkitsOptions = () =>
  queryOptions({
    queryKey: connectedAppsKeys.composioToolkits(),
    queryFn: ({ signal }) => api.listComposioToolkits({ signal }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

export const appsOverviewOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: connectedAppsKeys.overview(wsId),
    queryFn: ({ signal }) => api.getAppsOverview({ signal }),
    enabled: !!wsId,
  });

export const appCatalogOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: connectedAppsKeys.catalog(wsId),
    queryFn: ({ signal }) => api.listAppCatalog(undefined, { signal }),
    enabled: !!wsId,
    staleTime: 5 * 60 * 1000,
  });

export const issueAppCallsOptions = (wsId: string | null, issueId: string) =>
  queryOptions({
    queryKey: connectedAppsKeys.issueCalls(wsId, issueId),
    queryFn: ({ signal }) =>
      api.listIssueAppCalls(issueId, { signal }).then((r) => r.calls),
    enabled: !!wsId && !!issueId,
  });

export const appActivityOptions = (
  wsId: string | null,
  slug: string,
  scope: AppAccountScope,
) =>
  queryOptions({
    queryKey: connectedAppsKeys.activity(wsId, slug, scope),
    queryFn: ({ signal }) =>
      api.listAppActivity(slug, scope, { signal }).then((r) => r.calls),
    enabled: !!wsId && !!slug,
  });

export const teamAppImpactOptions = (wsId: string | null, slug: string) =>
  queryOptions({
    queryKey: connectedAppsKeys.impact(wsId, slug),
    queryFn: ({ signal }) => api.getTeamAppImpact(slug, { signal }),
    enabled: !!wsId && !!slug,
  });

export const personalAppImpactOptions = (
  wsId: string | null,
  connectionId: string,
) =>
  queryOptions({
    queryKey: connectedAppsKeys.personalImpact(wsId, connectionId),
    queryFn: ({ signal }) =>
      api.getPersonalAppImpact(connectionId, { signal }),
    enabled: !!wsId && !!connectionId,
  });

export const myPendingAppRequestsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: connectedAppsKeys.myPendingRequests(wsId),
    queryFn: ({ signal }) =>
      api.listAppRequests({}, { signal }).then((r) => r.requests),
    enabled: !!wsId,
  });

export const agentAppsOptions = (wsId: string | null, agentId: string) =>
  queryOptions({
    queryKey: connectedAppsKeys.agentApps(wsId, agentId),
    queryFn: ({ signal }) =>
      api.listAgentApps(agentId, { signal }).then((r) => r.apps),
    enabled: !!wsId && !!agentId,
  });

export const issueAppRequestsOptions = (wsId: string | null, issueId: string) =>
  queryOptions({
    queryKey: connectedAppsKeys.issueRequests(wsId, issueId),
    queryFn: ({ signal }) =>
      api.listAppRequests({ issueId }, { signal }).then((r) => r.requests),
    enabled: !!wsId && !!issueId,
  });

export const chatAppRequestsOptions = (
  wsId: string | null,
  sessionId: string,
) =>
  queryOptions({
    queryKey: connectedAppsKeys.chatRequests(wsId, sessionId),
    queryFn: ({ signal }) =>
      api
        .listAppRequests({ chatSessionId: sessionId }, { signal })
        .then((r) => r.requests),
    enabled: !!wsId && !!sessionId,
  });

export const appCallUsageOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: connectedAppsKeys.appCallUsage(wsId),
    queryFn: ({ signal }) =>
      api.getAppCallUsage(wsId ?? "", { signal }),
    enabled: !!wsId,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
  });

export const workspaceFeaturesOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: connectedAppsKeys.workspaceFeatures(wsId),
    queryFn: ({ signal }) =>
      api.getWorkspaceFeatures(wsId ?? "", { signal }),
    enabled: !!wsId,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
  });

/**
 * Whether Connected Apps exist on this server. A pending or transient catalog
 * error still counts as available — only `composio_mcp_apps` off, HTTP 503,
 * or explicit `composio_not_configured` hides the surfaces.
 */
export function useComposioAvailable(): boolean {
  const enabled = useFeatureEnabled(COMPOSIO_MCP_APPS_FLAG, false);
  const toolkits = useQuery({ ...composioToolkitsOptions(), enabled });
  return isComposioAvailableState(enabled, toolkits.error);
}

export interface PaidFeatureAccess {
  state: PaidFeatureAccessState | null;
  isPending: boolean;
  isError: boolean;
  canAdd: boolean;
  canReduce: true;
}

export function usePaidFeatureAccess(
  wsId: string | null,
  feature: PaidFeature,
  { hasExistingConfig }: { hasExistingConfig: boolean },
): PaidFeatureAccess {
  const query = useQuery(workspaceFeaturesOptions(wsId));
  if (query.isPending) {
    return {
      state: null,
      isPending: true,
      isError: false,
      canAdd: false,
      canReduce: true,
    };
  }
  if (query.isError) {
    return {
      state: null,
      isPending: false,
      isError: true,
      canAdd: true,
      canReduce: true,
    };
  }
  const state = resolvePaidFeatureAccess(
    query.data?.features?.[feature] ?? "available",
    hasExistingConfig,
  );
  return {
    state,
    isPending: false,
    isError: false,
    canAdd: state === "available",
    canReduce: true,
  };
}

export function useTeamAppAccess(
  wsId: string | null,
  overview: AppsOverview | undefined,
) {
  const access = usePaidFeatureAccess(wsId, "team_app_accounts", {
    hasExistingConfig: (overview?.team ?? []).some(
      (c) => c.status !== "revoked",
    ),
  });
  const locked =
    access.state === "read_only" || access.state === "unavailable";
  return {
    ...access,
    needsUpgrade: (slug: string) =>
      locked && !accountFor(overview, "team", slug),
  };
}

/**
 * Narrows `overview.agent_apps` to live agents the viewer may run (or team
 * apps), matching web's `useViewerAppsOverview`.
 */
export function useViewerAppsOverview(
  wsId: string | null,
  overview: AppsOverview | undefined,
): AppsOverview | undefined {
  const agents = useQuery(agentListAllOptions(wsId));
  const members = useQuery(memberListOptions(wsId));
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const currentMember = members.data?.find((m) => m.user_id === userId) ?? null;
  const role = currentMember?.role ?? null;
  return useMemo(() => {
    if (!overview) return undefined;
    const agentApps =
      agents.data && !members.isLoading
        ? agentAppsForViewer(overview.agent_apps, agents.data, {
            userId,
            role,
          })
        : [];
    return { ...overview, agent_apps: agentApps };
  }, [overview, agents.data, members.isLoading, userId, role]);
}
