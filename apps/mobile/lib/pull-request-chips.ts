/**
 * Pure presentation helpers for compact Issue list/board PR status chips.
 *
 * Mirrors web `packages/views/issues/components/pull-request-chips.tsx`:
 *   - Unknown future PR states fall back to `"open"` rather than crashing.
 *   - Repo prefix (`repo_name#number`) appears ONLY when an issue's linked PRs
 *     span more than one `repo_owner/repo_name` repository.
 *   - Caps visible chips at `max` (at least 1) and reports the overflow count
 *     for the trailing `+N` indicator.
 *   - Validates URL scheme (`https:` / `http:`) before handing to `Linking`.
 */
import type {
  GitHubPullRequestState,
  IssuePullRequestSummary,
} from "@multica/core/types";

export const KNOWN_PULL_REQUEST_STATES: readonly GitHubPullRequestState[] = [
  "open",
  "draft",
  "merged",
  "closed",
];

export function normalizePullRequestState(
  state: string,
): GitHubPullRequestState {
  if (
    state === "open" ||
    state === "draft" ||
    state === "merged" ||
    state === "closed"
  ) {
    return state;
  }
  return "open";
}

export interface PullRequestChipItem {
  pr: IssuePullRequestSummary;
  state: GitHubPullRequestState;
  repoPrefix: string | null;
  numberLabel: string;
}

export interface PullRequestChipsModel {
  visible: PullRequestChipItem[];
  hiddenCount: number;
  showRepo: boolean;
}

export function formatPullRequestChipsModel(
  pullRequests: readonly IssuePullRequestSummary[],
  max: number,
): PullRequestChipsModel {
  if (pullRequests.length === 0) {
    return { visible: [], hiddenCount: 0, showRepo: false };
  }
  const limit = Math.max(1, Math.floor(max));
  const repos = new Set(
    pullRequests.map((pr) => `${pr.repo_owner}/${pr.repo_name}`),
  );
  const showRepo = repos.size > 1;
  const sliced = pullRequests.slice(0, limit);
  return {
    visible: sliced.map((pr) => ({
      pr,
      state: normalizePullRequestState(pr.state),
      repoPrefix: showRepo ? pr.repo_name : null,
      numberLabel: `#${pr.number}`,
    })),
    hiddenCount: Math.max(0, pullRequests.length - sliced.length),
    showRepo,
  };
}

export function isSafePullRequestUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export type IssuePullRequestSummariesByIssue = Readonly<
  Record<string, readonly IssuePullRequestSummary[]>
>;

/** Group flat workspace PR summary rows by `issue_id`, preserving server order (newest first). */
export function groupPullRequestSummariesByIssue(
  pullRequests: readonly IssuePullRequestSummary[],
): IssuePullRequestSummariesByIssue {
  const byIssue: Record<string, IssuePullRequestSummary[]> = {};
  for (const pr of pullRequests) {
    (byIssue[pr.issue_id] ??= []).push(pr);
  }
  return byIssue;
}
