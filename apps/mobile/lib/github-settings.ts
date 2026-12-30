/**
 * Mirror of web's deriveGitHubSettings (packages/core/github/settings.ts).
 * Pure derivation, default-all-on for workspaces predating MUL-2414, and the
 * implied-disable semantics (every sub-flag requires the master switch).
 *
 * Mirrored per apps/mobile/CLAUDE.md — the same flags must derive to the same
 * values on web and mobile, so a flipped workspace setting can't show one
 * state on web and another on the phone. Mobile re-implements (importing from
 * @multica/core is allowed for pure functions, but keeping a local mirror lets
 * mobile tests pin the exact semantics without a packages build).
 */
import type { IssueStatusEntry } from "@multica/core/types";

export interface GitHubSettings {
  /** Master switch — false hides every UI affordance and stops side-effects. */
  enabled: boolean;
  /** Issue-detail PR sidebar visibility. Implies `enabled`. */
  prSidebar: boolean;
  /** Co-authored-by trailer in agent commits. Implies `enabled`. */
  coAuthor: boolean;
  /** Auto-link issues ↔ PRs from webhook payloads. Implies `enabled`. */
  autoLinkPRs: boolean;
}

/** The four workspace-settings keys the GitHub features section writes. */
export type GitHubSettingsKey =
  | "github_enabled"
  | "github_pr_sidebar_enabled"
  | "co_authored_by_enabled"
  | "github_auto_link_prs_enabled";

/** The `pr_merge_status` value that leaves an issue's status alone. */
export const PR_MERGE_STATUS_NONE = "none";

export function deriveGitHubSettings(
  workspace: { settings?: Record<string, unknown> | null } | null | undefined,
): GitHubSettings {
  const s = workspace?.settings ?? {};
  const enabled = s.github_enabled !== false;
  return {
    enabled,
    prSidebar: enabled && s.github_pr_sidebar_enabled !== false,
    coAuthor: enabled && s.co_authored_by_enabled !== false,
    autoLinkPRs: enabled && s.github_auto_link_prs_enabled !== false,
  };
}

/**
 * What merging every PR linked to an issue does (MUL-7726): `"none"`, or the
 * lowercase key of the status the issue moves to. Without `pr_merge_status`
 * it falls back to the retired `pr_auto_complete_enabled` boolean (off → none,
 * else `"done"`), matching `packages/core/github/settings.ts` and the server.
 * Provider-agnostic: ignores the GitHub master switch so self-hosted VCS
 * workspaces follow the same rule.
 */
export function derivePRMergeStatus(
  workspace: { settings?: Record<string, unknown> | null } | null | undefined,
): string {
  const s = (workspace?.settings ?? {}) as Record<string, unknown>;
  const value = s.pr_merge_status;
  if (value === undefined || value === null) {
    const legacy = s.pr_auto_complete_enabled;
    return legacy === undefined || legacy === null || legacy === true
      ? "done"
      : PR_MERGE_STATUS_NONE;
  }
  if (typeof value !== "string") return PR_MERGE_STATUS_NONE;
  return value.trim().toLowerCase() || PR_MERGE_STATUS_NONE;
}

/** PATCH body for flipping one boolean GitHub setting — spreads the existing
 *  bag so unrelated workspace settings survive. */
export function mergeGitHubSetting(
  settings: Record<string, unknown> | null | undefined,
  key: GitHubSettingsKey,
  value: boolean,
): Record<string, unknown> {
  return { ...(settings ?? {}), [key]: value };
}

/** PATCH body for updating workspace `pr_merge_status`. */
export function mergePRMergeStatusSetting(
  settings: Record<string, unknown> | null | undefined,
  statusKey: string,
): Record<string, unknown> {
  return { ...(settings ?? {}), pr_merge_status: statusKey };
}

export interface PRMergeStatusGroup {
  groupKey: "started" | "done";
  keys: string[];
}

/**
 * Target statuses offered by the workspace `pr_merge_status` picker:
 * started (`in_progress`, `in_review`, plus custom statuses in those
 * categories) and done (`done` plus custom done statuses). Explicitly excludes
 * `blocked` and archived entries, matching web's `pr-merge-status-row.tsx`.
 */
export function prMergeStatusGroups(
  activeStatuses: readonly IssueStatusEntry[],
): PRMergeStatusGroup[] {
  const startedListed = activeStatuses
    .filter(
      (e) =>
        !e.archived_at &&
        (e.category === "in_progress" || e.category === "in_review") &&
        e.key !== "blocked",
    )
    .map((e) => e.key);
  const startedBuiltIns = ["in_progress", "in_review"].filter(
    (k) => !startedListed.includes(k),
  );

  const doneListed = activeStatuses
    .filter((e) => !e.archived_at && e.category === "done" && e.key !== "blocked")
    .map((e) => e.key);
  const doneBuiltIns = ["done"].filter((k) => !doneListed.includes(k));

  return [
    { groupKey: "started", keys: [...startedBuiltIns, ...startedListed] },
    { groupKey: "done", keys: [...doneBuiltIns, ...doneListed] },
  ];
}
