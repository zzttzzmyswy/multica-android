/**
 * Workspace-scoped shared actor lookup, agent presence, status catalog, and
 * issue-activity provider.
 *
 * Without this provider, every row in a long list (comment cards, activity
 * rows, sub-issue rows, inbox items) mounts its own `useActorLookup()` (3
 * TanStack Query observers + 3 `new Map` builds), `useAgentPresence()` (3 more
 * observers + a 30s `setInterval` + `AppState` listener), `useIssueStatuses()`,
 * and `useQuery(agentTaskSnapshotOptions)`. On MYS-2293 (97 sub-issues + 249
 * timeline entries) that mounted hundreds of redundant query observers on the
 * hot scroll path.
 *
 * Mounting `<ActorDisplayProvider>` once at the workspace layout gives every
 * descendant `ActorAvatar`, `IssueRow`, `IssueAgentActivityIndicator`, and
 * timeline row O(1) reads against a single shared subscription. Consumers
 * outside the provider fall back to standalone hooks unchanged.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AgentPresenceDetail } from "@multica/core/agents";
import type { AgentTask } from "@multica/core/types";
import {
  selectIssueTasks,
  summarizeIssueActivity,
} from "@multica/core/issues/surface/issue-activity";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import { workspaceListOptions } from "@/data/queries/workspaces";

export type IssueActivitySummary = ReturnType<typeof summarizeIssueActivity>;

export type ActorLookupValue = ReturnType<typeof useActorLookup>;
export type IssueStatusesValue = ReturnType<typeof useIssueStatuses>;

export interface WorkspacePresenceValue {
  byAgent: Map<string, AgentPresenceDetail>;
  loading: boolean;
}

export interface ActorDisplayValue {
  lookup: ActorLookupValue;
  presence: WorkspacePresenceValue;
  statusCatalog: IssueStatusesValue;
  activityByIssue: ReadonlyMap<string, IssueActivitySummary>;
  issuePrefix: string | null | undefined;
}

const EMPTY_ACTIVITY_MAP: ReadonlyMap<string, IssueActivitySummary> = new Map();

const ActorDisplayContext = createContext<ActorDisplayValue | null>(null);

function buildActivityByIssue(
  snapshot: AgentTask[] | undefined,
): ReadonlyMap<string, IssueActivitySummary> {
  if (!snapshot || snapshot.length === 0) return EMPTY_ACTIVITY_MAP;
  const grouped = new Map<string, AgentTask[]>();
  for (const task of snapshot) {
    if (!task.issue_id) continue;
    const list = grouped.get(task.issue_id);
    if (list) list.push(task);
    else grouped.set(task.issue_id, [task]);
  }
  if (grouped.size === 0) return EMPTY_ACTIVITY_MAP;
  const out = new Map<string, IssueActivitySummary>();
  for (const [issueId, tasks] of grouped) {
    const summary = summarizeIssueActivity(selectIssueTasks(tasks, issueId));
    if (summary.agentIds.length > 0) {
      out.set(issueId, summary);
    }
  }
  return out;
}

export function ActorDisplayProvider({ children }: { children: ReactNode }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { getName, getAvatarUrl, resolveActorName, resolved, resolvedBy } =
    useActorLookup();
  const { byAgent, loading } = useWorkspacePresenceMap(wsId);
  const statusCatalog = useIssueStatuses(wsId);
  const { data: taskSnapshot } = useQuery({
    ...agentTaskSnapshotOptions(wsId),
    enabled: !!wsId,
  });
  const { data: workspaces } = useQuery(workspaceListOptions());
  const issuePrefix = useMemo(
    () => workspaces?.find((w) => w.slug === wsSlug)?.issue_prefix,
    [workspaces, wsSlug],
  );

  const lookup = useMemo<ActorLookupValue>(
    () => ({ getName, getAvatarUrl, resolveActorName, resolved, resolvedBy }),
    [getName, getAvatarUrl, resolveActorName, resolved, resolvedBy],
  );

  const presence = useMemo<WorkspacePresenceValue>(
    () => ({ byAgent, loading }),
    [byAgent, loading],
  );

  const activityByIssue = useMemo(
    () => buildActivityByIssue(taskSnapshot),
    [taskSnapshot],
  );

  const value = useMemo<ActorDisplayValue>(
    () => ({ lookup, presence, statusCatalog, activityByIssue, issuePrefix }),
    [lookup, presence, statusCatalog, activityByIssue, issuePrefix],
  );

  return (
    <ActorDisplayContext.Provider value={value}>
      {children}
    </ActorDisplayContext.Provider>
  );
}

/**
 * Returns the workspace-shared actor lookup, presence, status catalog, and
 * issue activity maps when mounted inside `<ActorDisplayProvider>`, or `null`
 * otherwise.
 */
export function useActorDisplayContext(): ActorDisplayValue | null {
  return useContext(ActorDisplayContext);
}
