/**
 * Workspace-scoped shared actor lookup, agent presence, status catalog,
 * workspace issue prefix, and issue-activity provider.
 *
 * Each slice is provided through its own independent React Context (see
 * `data/actor-display-contexts.ts`) AND hosted in an isolated provider
 * component so a volatile update (like a 30s presence tick or an unrelated
 * background `task:queued` WS event) never re-renders static consumers
 * (`CommentCard`, `CommentBody`, `ActivityRow`, `IssueRow`, `InboxRow`,
 * `<Markdown>`, member avatars).
 *
 * Consumers outside `<ActorDisplayProvider>` fall back to standalone hooks
 * unchanged.
 */
import { useMemo, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AgentTask } from "@multica/core/types";
import {
  selectIssueTasks,
  summarizeIssueActivity,
} from "@multica/core/issues/surface/issue-activity";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import { pausedWakeupsOptions } from "@/data/queries/issue-wakeups";
import {
  ActorLookupContext,
  IssueActivityContext,
  PausedWakeupIssuesContext,
  StatusCatalogContext,
  WorkspaceIssuePrefixContext,
  WorkspacePresenceContext,
  useActorLookupContext,
  useIssueActivityContext,
  usePausedWakeupIssuesContext,
  useStatusCatalogContext,
  useWorkspaceIssuePrefixContext,
  useWorkspacePresenceContext,
  type ActorLookupValue,
  type IssueActivitySummary,
  type IssueStatusesValue,
  type WorkspacePresenceValue,
} from "./actor-display-contexts";

export {
  useActorLookupContext,
  useIssueActivityContext,
  usePausedWakeupIssuesContext,
  useStatusCatalogContext,
  useWorkspaceIssuePrefixContext,
  useWorkspacePresenceContext,
  type ActorLookupValue,
  type IssueActivitySummary,
  type IssueStatusesValue,
  type WorkspacePresenceValue,
} from "./actor-display-contexts";

export interface ActorDisplayValue {
  lookup: ActorLookupValue;
  presence: WorkspacePresenceValue;
  statusCatalog: IssueStatusesValue;
  activityByIssue: ReadonlyMap<string, IssueActivitySummary>;
  issuePrefix: string | null | undefined;
}

const EMPTY_ACTIVITY_MAP: ReadonlyMap<string, IssueActivitySummary> = new Map();
const EMPTY_PAUSED_SET: ReadonlySet<string> = new Set();

function sameStringSet(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

function sameActivitySummary(
  a: IssueActivitySummary,
  b: IssueActivitySummary,
): boolean {
  if (a.state !== b.state || a.agentIds.length !== b.agentIds.length) {
    return false;
  }
  for (let i = 0; i < a.agentIds.length; i++) {
    if (a.agentIds[i] !== b.agentIds[i]) return false;
  }
  return true;
}

function buildActivityByIssue(
  snapshot: AgentTask[] | undefined,
  prev: ReadonlyMap<string, IssueActivitySummary>,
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
  let unchanged = grouped.size === prev.size;
  for (const [issueId, tasks] of grouped) {
    const summary = summarizeIssueActivity(selectIssueTasks(tasks, issueId));
    if (summary.agentIds.length > 0) {
      const prevSummary = prev.get(issueId);
      if (prevSummary && sameActivitySummary(prevSummary, summary)) {
        out.set(issueId, prevSummary);
      } else {
        out.set(issueId, summary);
        unchanged = false;
      }
    }
  }
  if (unchanged && out.size === prev.size) {
    return prev;
  }
  return out;
}

function StaticDisplayProviders({ children }: { children: ReactNode }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { getName, getAvatarUrl, resolveActorName, resolved, resolvedBy } =
    useActorLookup();
  const statusCatalog = useIssueStatuses(wsId);
  const { data: workspaces } = useQuery(workspaceListOptions());

  const lookup = useMemo<ActorLookupValue>(
    () => ({ getName, getAvatarUrl, resolveActorName, resolved, resolvedBy }),
    [getName, getAvatarUrl, resolveActorName, resolved, resolvedBy],
  );

  const statusValue = useMemo(
    () => ({ wsId, catalog: statusCatalog }),
    [wsId, statusCatalog],
  );

  const issuePrefix = useMemo(
    () => workspaces?.find((w) => w.slug === wsSlug)?.issue_prefix,
    [workspaces, wsSlug],
  );
  const prefixValue = useMemo(
    () => ({ wsId, issuePrefix }),
    [wsId, issuePrefix],
  );

  return (
    <ActorLookupContext.Provider value={lookup}>
      <StatusCatalogContext.Provider value={statusValue}>
        <WorkspaceIssuePrefixContext.Provider value={prefixValue}>
          {children}
        </WorkspaceIssuePrefixContext.Provider>
      </StatusCatalogContext.Provider>
    </ActorLookupContext.Provider>
  );
}

function VolatilePresenceProvider({ children }: { children: ReactNode }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { byAgent, loading } = useWorkspacePresenceMap(wsId);
  const presence = useMemo<WorkspacePresenceValue>(
    () => ({ byAgent, loading }),
    [byAgent, loading],
  );
  return (
    <WorkspacePresenceContext.Provider value={presence}>
      {children}
    </WorkspacePresenceContext.Provider>
  );
}

function VolatileActivityProvider({ children }: { children: ReactNode }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { data: taskSnapshot } = useQuery({
    ...agentTaskSnapshotOptions(wsId),
    enabled: !!wsId,
  });
  const prevRef = useRef<ReadonlyMap<string, IssueActivitySummary>>(
    EMPTY_ACTIVITY_MAP,
  );
  const activityByIssue = useMemo(() => {
    const next = buildActivityByIssue(taskSnapshot, prevRef.current);
    prevRef.current = next;
    return next;
  }, [taskSnapshot]);
  return (
    <IssueActivityContext.Provider value={activityByIssue}>
      {children}
    </IssueActivityContext.Provider>
  );
}

function VolatilePausedWakeupsProvider({ children }: { children: ReactNode }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { data: paused } = useQuery({
    ...pausedWakeupsOptions(wsId),
    enabled: !!wsId,
  });
  const prevRef = useRef<ReadonlySet<string>>(EMPTY_PAUSED_SET);
  const pausedIssueIds = useMemo(() => {
    if (!paused || paused.length === 0) {
      prevRef.current = EMPTY_PAUSED_SET;
      return EMPTY_PAUSED_SET;
    }
    const next = new Set(paused.map((row) => row.issue_id));
    if (sameStringSet(prevRef.current, next)) {
      return prevRef.current;
    }
    prevRef.current = next;
    return next;
  }, [paused]);
  return (
    <PausedWakeupIssuesContext.Provider value={pausedIssueIds}>
      {children}
    </PausedWakeupIssuesContext.Provider>
  );
}

export function ActorDisplayProvider({ children }: { children: ReactNode }) {
  return (
    <StaticDisplayProviders>
      <VolatilePresenceProvider>
        <VolatileActivityProvider>
          <VolatilePausedWakeupsProvider>
            {children}
          </VolatilePausedWakeupsProvider>
        </VolatileActivityProvider>
      </VolatilePresenceProvider>
    </StaticDisplayProviders>
  );
}

/**
 * Combined reader kept for backwards compatibility. Prefer the granular slice
 * hooks (`useActorLookupContext`, `useStatusCatalogContext`,
 * `useWorkspaceIssuePrefixContext`, `useWorkspacePresenceContext`,
 * `useIssueActivityContext`) in hot list rows so volatile task/presence
 * updates do not trigger unnecessary re-renders.
 */
export function useActorDisplayContext(): ActorDisplayValue | null {
  const lookup = useActorLookupContext();
  const statusCatalog = useStatusCatalogContext();
  const presence = useWorkspacePresenceContext();
  const activityByIssue = useIssueActivityContext();
  const prefixCtx = useWorkspaceIssuePrefixContext();
  if (!lookup || !statusCatalog || !presence || !activityByIssue) return null;
  return {
    lookup,
    presence,
    statusCatalog,
    activityByIssue,
    issuePrefix: prefixCtx?.issuePrefix,
  };
}
