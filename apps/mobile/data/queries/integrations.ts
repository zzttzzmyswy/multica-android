import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { ListDingTalkGroupsResponse } from "@multica/core/types";
import { api } from "@/data/api";
import { disconnectTarget } from "@/lib/integration-bind";
// External-channel installs (iteration-98 / A14) — Lark / Slack / DingTalk /
// WeCom per-agent bindings. Mirrors packages/core/{lark,slack,dingtalk,wecom}/
// queries.ts bound to mobile's ApiClient. Each key namespace is scoped under
// the workspace id and follows the web key shape so cache semantics match
// across clients.
export const larkKeys = {
  all: (wsId: string | null) => ["lark", wsId] as const,
  installations: (wsId: string | null) =>
    [...larkKeys.all(wsId), "installations"] as const,
};

export const larkInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: larkKeys.installations(wsId),
    queryFn: () => api.listLarkInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

export const slackKeys = {
  all: (wsId: string | null) => ["slack", wsId] as const,
  installations: (wsId: string | null) =>
    [...slackKeys.all(wsId), "installations"] as const,
};

export const slackInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: slackKeys.installations(wsId),
    queryFn: () => api.listSlackInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

export const dingtalkKeys = {
  all: (wsId: string | null) => ["dingtalk", wsId] as const,
  installations: (wsId: string | null) =>
    [...dingtalkKeys.all(wsId), "installations"] as const,
  /** Every group read for this workspace. Nested under `all` so the existing
   *  `dingtalkKeys.all(wsId)` invalidation (channel binds/disconnects) reaches
   *  the inventory too — a revoke drops that bot's groups with it. */
  groups: (wsId: string | null) => [...dingtalkKeys.all(wsId), "groups"] as const,
  /** Agent-scoped inventory, in its OWN subtree rather than under
   *  `installations`. The agent endpoint applies the Agent's view gate, so its
   *  rows are not a slice of the workspace inventory — sharing a key would let
   *  one surface's refetch overwrite the other's differently-filtered answer. */
  agentGroups: (wsId: string | null, agentId: string | null) =>
    [...dingtalkKeys.groups(wsId), "agent", agentId] as const,
  /** One installation's long-inactive page list. Keyed by installation because
   *  the server requires it, so the cache cannot be shared across bots. */
  inactiveGroups: (wsId: string | null, installationId: string | null) =>
    [...dingtalkKeys.groups(wsId), "inactive", installationId] as const,
  agentInactiveGroups: (
    wsId: string | null,
    agentId: string | null,
    installationId: string | null,
  ) =>
    [...dingtalkKeys.agentGroups(wsId, agentId), "inactive", installationId] as const,
};

export const dingtalkInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: dingtalkKeys.installations(wsId),
    queryFn: () => api.listDingTalkInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

/** Group discovery arrives through DingTalk Stream callbacks rather than an
 *  HTTP mutation, so the inventory polls lightly while it is open.
 *
 *  Two conditions, both required:
 *    * the last read succeeded — a failed cycle must need an explicit user
 *      retry instead of producing a request every 5s against a broken server;
 *    * the server said `group_discovery_supported === true` — an exact-true
 *      check, because a backend that predates discovery omits the field and
 *      404s the route. Polling it would be a request that can never succeed.
 */
const GROUP_POLL_MS = 5_000;

function groupPollInterval(query: {
  state: { status: string; data?: ListDingTalkGroupsResponse };
}): number | false {
  if (query.state.status !== "success") return false;
  return query.state.data?.group_discovery_supported === true ? GROUP_POLL_MS : false;
}

export const dingtalkGroupsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: dingtalkKeys.groups(wsId),
    queryFn: () => api.listDingTalkGroups(wsId ?? ""),
    enabled: !!wsId,
    refetchInterval: groupPollInterval,
  });

export const dingtalkAgentGroupsOptions = (
  wsId: string | null,
  agentId: string | null,
) =>
  queryOptions({
    queryKey: dingtalkKeys.agentGroups(wsId, agentId),
    queryFn: () => api.listAgentDingTalkGroups(agentId ?? ""),
    enabled: !!wsId && !!agentId,
    refetchInterval: groupPollInterval,
  });

/** Which server endpoint the inventory reads from.
 *
 *  Both scopes return the SAME body shape but answer different questions —
 *  `workspace` is filtered per-member (a member only sees bots of Agents they
 *  can open), `agent` reuses the Agent-detail view gate and therefore returns
 *  the whole truth about one bot. Callers pick one explicitly rather than
 *  passing a nullable agentId, so "no agent id" can never silently mean "fall
 *  back to the workspace list" and hand a member a silently-filtered inventory.
 */
export type DingTalkGroupScope =
  | { kind: "workspace" }
  | { kind: "agent"; agentId: string };

/** One call site for both scopes.
 *
 *  Built as a SINGLE `queryOptions` whose key and fetcher are chosen first,
 *  rather than as `scope.kind === "agent" ? A : B`. Returning two different
 *  `queryOptions` results from a ternary gives TypeScript a union of two
 *  incompatible key tuples, and `useQuery` cannot accept that union — the
 *  runtime would be fine, but nothing would typecheck. */
export function dingtalkGroupInventoryOptions(
  wsId: string | null,
  scope: DingTalkGroupScope,
) {
  const agentId = scope.kind === "agent" ? scope.agentId : null;
  return queryOptions({
    queryKey: agentId
      ? dingtalkKeys.agentGroups(wsId, agentId)
      : dingtalkKeys.groups(wsId),
    queryFn: () =>
      agentId
        ? api.listAgentDingTalkGroups(agentId)
        : api.listDingTalkGroups(wsId ?? ""),
    enabled: agentId ? !!wsId && !!agentId : !!wsId,
    refetchInterval: groupPollInterval,
  });
}

/** Same pairing for the paged "long inactive" tail. */
export function dingtalkInactiveInventoryOptions(
  wsId: string | null,
  scope: DingTalkGroupScope,
  installationId: string | null,
) {
  const agentId = scope.kind === "agent" ? scope.agentId : null;
  return infiniteQueryOptions({
    queryKey: agentId
      ? dingtalkKeys.agentInactiveGroups(wsId, agentId, installationId)
      : dingtalkKeys.inactiveGroups(wsId, installationId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const params = {
        activity: "inactive" as const,
        installationId: installationId ?? "",
        offset: pageParam,
      };
      return agentId
        ? api.listAgentDingTalkGroups(agentId, params)
        : api.listDingTalkGroups(wsId ?? "", params);
    },
    getNextPageParam: (page) => page.next_offset,
    enabled: !!wsId && !!installationId,
  });
}

/** Paged "long inactive" list for one installation — the tail the inventory
 *  hides behind its "long inactive (N)" toggle. `getNextPageParam` reads the
 *  server's own `next_offset`, so the phone never guesses a page size (the
 *  server clamps `limit` to 1..100 and defaults to 20). */
export const dingtalkInactiveGroupsOptions = (
  wsId: string | null,
  installationId: string | null,
) =>
  infiniteQueryOptions({
    queryKey: dingtalkKeys.inactiveGroups(wsId, installationId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.listDingTalkGroups(wsId ?? "", {
        activity: "inactive",
        installationId: installationId ?? "",
        offset: pageParam,
      }),
    getNextPageParam: (page) => page.next_offset,
    enabled: !!wsId && !!installationId,
  });

export const dingtalkAgentInactiveGroupsOptions = (
  wsId: string | null,
  agentId: string | null,
  installationId: string | null,
) =>
  infiniteQueryOptions({
    queryKey: dingtalkKeys.agentInactiveGroups(wsId, agentId, installationId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.listAgentDingTalkGroups(agentId ?? "", {
        activity: "inactive",
        installationId: installationId ?? "",
        offset: pageParam,
      }),
    getNextPageParam: (page) => page.next_offset,
    enabled: !!wsId && !!agentId && !!installationId,
  });

export const wecomKeys = {
  all: (wsId: string | null) => ["wecom", wsId] as const,
  installations: (wsId: string | null) =>
    [...wecomKeys.all(wsId), "installations"] as const,
};

export const wecomInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: wecomKeys.installations(wsId),
    queryFn: () => api.listWecomInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

export const weixinKeys = {
  all: (wsId: string | null) => ["weixin", wsId] as const,
  installations: (wsId: string | null) =>
    [...weixinKeys.all(wsId), "installations"] as const,
  login: (wsId: string | null, id: string) =>
    [...weixinKeys.all(wsId), "login", id] as const,
};

export const weixinInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: weixinKeys.installations(wsId),
    queryFn: () => api.listWeixinInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

export const telegramKeys = {
  all: (wsId: string | null) => ["telegram", wsId] as const,
  installations: (wsId: string | null) =>
    [...telegramKeys.all(wsId), "installations"] as const,
};

export const telegramInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: telegramKeys.installations(wsId),
    queryFn: () => api.listTelegramInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

/** Listing shape shared by the six channel endpoints. Kept structural so the
 *  per-channel schemas stay interchangeable here. */
export interface ChannelListing<T> {
  installations: T[];
  configured?: boolean;
  install_supported?: boolean;
  scan_install_supported?: boolean;
}

/** Derived per-agent channel state used by the agent Integrations page to pick
 *  copy per channel. Mirrors web's integrations-tab.tsx branch order:
 *  `configured` gates everything (false → "ask the operator"); `install_supported`
 *  gates NEW installs only — an already-bound agent still renders its connected
 *  card, so an unbound agent with install_supported=false surfaces "coming soon".
 *  `activeInstall` is the first ACTIVE installation bound to `agentId` (revoked
 *  rows are kept for audit but never render as connected) — the same pick the
 *  card's Disconnect action revokes, so the two cannot disagree. Each flag
 *  defaults to the safe read-only value when an older backend omits it. */
export function channelState<
  T extends { id: string; agent_id: string; status: string },
>(
  listing: ChannelListing<T> | undefined,
  agentId: string,
): {
  configured: boolean;
  installSupported: boolean;
  scanInstallSupported: boolean;
  activeInstall: T | null;
} {
  return {
    configured: listing?.configured === true,
    installSupported: listing?.install_supported === true,
    scanInstallSupported: listing?.scan_install_supported === true,
    activeInstall: disconnectTarget(listing?.installations, agentId),
  };
}