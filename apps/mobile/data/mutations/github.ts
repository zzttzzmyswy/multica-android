/**
 * GitHub App installation & issue PR automation mutations.
 *
 * Mirrors `packages/core/github/mutations.ts`:
 *   - `useDisconnectGitHubInstallation`: revokes an installation and
 *     invalidates `githubKeys.all(wsId)`.
 *   - `useLinkIssuePullRequest` / `useUnlinkIssuePullRequest` /
 *     `useSetIssuePRAutoComplete`: each endpoint responds with the fresh
 *     `IssuePullRequestsResponse`, so onSuccess writes it directly into
 *     `githubKeys.pullRequests(issueId)` and invalidates the issue's timeline
 *     (activity entries such as `pr_auto_complete_changed`) and detail.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IssuePullRequestsResponse } from "@multica/core/types";
import { api } from "@/data/api";
import { githubKeys } from "@/data/queries/github";
import { issueKeys } from "@/data/queries/issue-keys";
import { useWorkspaceStore } from "@/data/workspace-store";

export function useDisconnectGitHubInstallation() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (installationId: string) =>
      api.deleteGitHubInstallation(wsId ?? "", installationId),
    onSuccess: () => qc.invalidateQueries({ queryKey: githubKeys.all(wsId) }),
  });
}

function useWriteIssuePullRequests(issueId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return (data: IssuePullRequestsResponse) => {
    qc.setQueryData(githubKeys.pullRequests(issueId), data);
    if (wsId) {
      void qc.invalidateQueries({
        queryKey: githubKeys.pullRequestSummaries(wsId),
      });
      void qc.invalidateQueries({
        queryKey: issueKeys.timeline(wsId, issueId),
      });
      void qc.invalidateQueries({
        queryKey: issueKeys.detail(wsId, issueId),
      });
    }
  };
}

export function useLinkIssuePullRequest(issueId: string) {
  const write = useWriteIssuePullRequests(issueId);
  return useMutation({
    mutationFn: (body: { url: string } | { pull_request_id: string }) =>
      api.linkIssuePullRequest(issueId, body),
    onSuccess: write,
  });
}

export function useUnlinkIssuePullRequest(issueId: string) {
  const write = useWriteIssuePullRequests(issueId);
  return useMutation({
    mutationFn: (pullRequestId: string) =>
      api.unlinkIssuePullRequest(issueId, pullRequestId),
    onSuccess: write,
  });
}

export function useSetIssuePRAutoComplete(issueId: string) {
  const write = useWriteIssuePullRequests(issueId);
  return useMutation({
    mutationFn: (disabled: boolean) =>
      api.setIssuePRAutoComplete(issueId, disabled),
    onSuccess: write,
  });
}
