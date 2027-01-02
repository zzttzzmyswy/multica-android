import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";
import {
  groupPullRequestSummariesByIssue,
  type IssuePullRequestSummariesByIssue,
} from "@/lib/pull-request-chips";

export {
  groupPullRequestSummariesByIssue,
  type IssuePullRequestSummariesByIssue,
};

// GitHub integration queries (iteration-52) — mirrors packages/core/github/
// queries.ts bound to mobile's ApiClient. Installations gate the integration
// status view and the "import from GitHub" repository browser.
export const githubKeys = {
  all: (wsId: string | null) => ["github", wsId] as const,
  installations: (wsId: string | null) =>
    [...githubKeys.all(wsId), "installations"] as const,
  repositories: (wsId: string | null, installationId: string) =>
    [...githubKeys.all(wsId), "installations", installationId, "repositories"] as const,
  // Issue-scoped PR listing — same key shape as web's githubKeys.pullRequests
  // (packages/core/github/queries.ts:9) so cache scoping matches across clients.
  pullRequests: (issueId: string) => ["github", "pull-requests", issueId] as const,
  /** Workspace-wide PR summaries backing list/board chips. Shares the
   *  `["github", "pull-requests"]` prefix and refreshes independently on WS
   *  `pull_request:*` events and link/unlink mutations. */
  pullRequestSummaries: (wsId: string | null) =>
    ["github", "pull-requests", "summaries", wsId] as const,
};

export const githubInstallationsOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: githubKeys.installations(wsId),
    queryFn: () => api.listGitHubInstallations(wsId ?? ""),
    enabled: !!wsId,
  });

/**
 * Every linked PR in the workspace, grouped by issue id (newest first).
 * Mirrors web `issuePullRequestSummariesOptions` (`packages/core/github/queries.ts:48`).
 * Callers must gate `enabled` on the surface's `cardProperties.pullRequests`
 * switch so no request fires when PR chips are turned off.
 */
export const issuePullRequestSummariesOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: githubKeys.pullRequestSummaries(wsId),
    queryFn: async ({ signal }): Promise<IssuePullRequestSummariesByIssue> => {
      const { pull_requests } = await api.listIssuePullRequestSummaries({
        signal,
      });
      return groupPullRequestSummariesByIssue(pull_requests);
    },
    enabled: !!wsId,
    staleTime: 30 * 1000,
  });

/** Linked pull requests of an issue — mirrors web's `issuePullRequestsOptions`
 *  (packages/core/github/queries.ts:35): GET /api/issues/:id/pull-requests.
 *  Issue-scoped (not workspace-scoped) because the endpoint resolves the
 *  workspace server-side from the row itself. */
export const issuePullRequestsOptions = (issueId: string) =>
  queryOptions({
    queryKey: githubKeys.pullRequests(issueId),
    queryFn: ({ signal }) => api.listIssuePullRequests(issueId, { signal }),
    enabled: !!issueId,
  });