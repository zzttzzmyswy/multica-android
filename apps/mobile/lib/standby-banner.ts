/**
 * Pure domain logic for `StandbyBanner` (aligns with v0.17.4-myswy.1
 * `apps/mobile/components/issue/standby-banner.tsx`).
 *
 * Kept free of React Native so every visibility gate, handoff preview branch,
 * and 404 rolling-deploy fallback runs directly in the Node vitest lane.
 */
import type { Issue, WorkflowHandoffPreview } from "@multica/core/types";

export type StandbyMovePlan =
  | { kind: "direct" }
  | {
      kind: "confirm-handoff";
      handlerType: "agent" | "squad" | "member" | null;
      handlerId: string | null;
      workflowName: string;
    };

/**
 * Show the standby banner only when an issue is assigned to an agent or squad,
 * currently sits in a parked status (`backlog` category), has no active runs,
 * and the current viewer is not a guest.
 */
export function isStandbyBannerCandidate(
  issue: Pick<Issue, "assignee_type" | "assignee_id" | "status">,
  isParked: (status: string) => boolean,
  isGuest = false,
): boolean {
  if (isGuest) return false;
  const isAgentLike =
    (issue.assignee_type === "agent" || issue.assignee_type === "squad") &&
    Boolean(issue.assignee_id);
  return isAgentLike && isParked(issue.status);
}

export function shouldShowStandbyBanner(
  issue: Pick<Issue, "assignee_type" | "assignee_id" | "status">,
  isParked: (status: string) => boolean,
  activeTasksCount: number,
  isGuest = false,
): boolean {
  return (
    isStandbyBannerCandidate(issue, isParked, isGuest) &&
    activeTasksCount === 0
  );
}

/**
 * Decide whether moving from parked to `todo` can run directly or must prompt
 * the user because a project workflow hands off on `todo`.
 */
export function planStandbyMoveToTodo(
  preview: Pick<
    WorkflowHandoffPreview,
    "handoff" | "handler_type" | "handler_id" | "workflow_name"
  >,
): StandbyMovePlan {
  if (preview.handoff) {
    return {
      kind: "confirm-handoff",
      handlerType: preview.handler_type,
      handlerId: preview.handler_id,
      workflowName: preview.workflow_name,
    };
  }
  return { kind: "direct" };
}

/**
 * Rolling-deploy fallback: an older server without `GET /api/issues/{id}/workflow-handoff`
 * responds 404, which gracefully degrades to moving directly to `todo`. Any
 * other failure (5xx, 403, network timeout) must block silent reassignment and
 * surface an error alert.
 */
export function isStandbyPreviewNotSupportedError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as { status?: unknown }).status === 404;
}
