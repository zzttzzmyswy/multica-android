/**
 * Granular workspace-scoped display contexts.
 *
 * Kept in a leaf module (types + `createContext` only) so hooks and row
 * components can read the exact slice they depend on without circular imports
 * and WITHOUT re-rendering when an unrelated high-frequency slice updates:
 *
 *   - `ActorLookupContext`         — members / agents / squads (rarely changes)
 *   - `StatusCatalogContext`       — workspace issue statuses (rarely changes)
 *   - `WorkspaceIssuePrefixContext`— workspace `issue_prefix` (static per ws)
 *   - `WorkspacePresenceContext`   — agent presence map (30s tick + task events)
 *   - `IssueActivityContext`       — per-issue running/queued tasks (task events)
 *
 * Splitting static slices from volatile slices ensures background `task:*` WS
 * bursts and 30s presence ticks never cascade re-renders into `CommentCard`,
 * `CommentBody`, `ActivityRow`, `IssueRow`, `InboxRow`, or member avatars.
 */
import { createContext, useContext } from "react";
import type { AgentPresenceDetail } from "@multica/core/agents";
import type { summarizeIssueActivity } from "@multica/core/issues/surface/issue-activity";
import type {
  ActorNameState,
  ActorReadiness,
  ActorType,
} from "@/lib/actor-name-state";
import type { IssueStatusCatalog } from "@/lib/issue-status-catalog";

export type IssueActivitySummary = ReturnType<typeof summarizeIssueActivity>;
export interface ActorLookupValue {
  getName: (
    type: "member" | "agent" | "squad" | null | undefined,
    id: string | null | undefined,
  ) => string;
  getAvatarUrl: (
    type: "member" | "agent" | "squad" | null | undefined,
    id: string | null | undefined,
  ) => string | null;
  resolveActorName: (
    type: ActorType | string | null | undefined,
    id: string | null | undefined,
  ) => ActorNameState;
  resolved: boolean;
  resolvedBy: ActorReadiness;
}
export type IssueStatusesValue = IssueStatusCatalog;

export interface WorkspacePresenceValue {
  byAgent: Map<string, AgentPresenceDetail>;
  loading: boolean;
}

export interface StatusCatalogContextValue {
  wsId: string | null;
  catalog: IssueStatusesValue;
}

export interface WorkspaceIssuePrefixValue {
  wsId: string | null;
  issuePrefix: string | undefined;
}

export const ActorLookupContext = createContext<ActorLookupValue | null>(null);
export const StatusCatalogContext =
  createContext<StatusCatalogContextValue | null>(null);
export const WorkspaceIssuePrefixContext =
  createContext<WorkspaceIssuePrefixValue | null>(null);
export const WorkspacePresenceContext =
  createContext<WorkspacePresenceValue | null>(null);
export const IssueActivityContext =
  createContext<ReadonlyMap<string, IssueActivitySummary> | null>(null);
export const PausedWakeupIssuesContext =
  createContext<ReadonlySet<string> | null>(null);

export function useActorLookupContext(): ActorLookupValue | null {
  return useContext(ActorLookupContext);
}

export function useStatusCatalogContext(
  wsId?: string | null,
): IssueStatusesValue | null {
  const ctx = useContext(StatusCatalogContext);
  if (!ctx) return null;
  if (wsId !== undefined && wsId !== null && wsId !== ctx.wsId) return null;
  return ctx.catalog;
}

export function useWorkspaceIssuePrefixContext(
  wsId?: string | null,
): WorkspaceIssuePrefixValue | null {
  const ctx = useContext(WorkspaceIssuePrefixContext);
  if (!ctx) return null;
  if (wsId !== undefined && wsId !== null && wsId !== ctx.wsId) return null;
  return ctx;
}

export function useWorkspacePresenceContext(): WorkspacePresenceValue | null {
  return useContext(WorkspacePresenceContext);
}

export function useIssueActivityContext(): ReadonlyMap<
  string,
  IssueActivitySummary
> | null {
  return useContext(IssueActivityContext);
}

export function usePausedWakeupIssuesContext(): ReadonlySet<string> | null {
  return useContext(PausedWakeupIssuesContext);
}
