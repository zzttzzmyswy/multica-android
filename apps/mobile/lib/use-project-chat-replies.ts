/**
 * Workspace-scoped project chat unread replies hook (`GET /api/chat/project-activity`).
 * Enabled strictly when `multica_v1` is active on the current workspace and
 * the signed-in user is not a guest — zero requests on older workspaces or
 * guest accounts.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProjectChatActivity } from "@multica/core/types";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { memberListOptions } from "@/data/queries/members";
import { projectChatActivityOptions } from "@/data/queries/projects";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { isProjectWorkbenchEnabled } from "@/lib/project-chat";
import { buildProjectReplyStatusMap } from "@/lib/project-chat-activity";

const EMPTY_ACTIVITIES: ProjectChatActivity[] = [];

export function useProjectChatReplies() {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const { data: members = [] } = useQuery(memberListOptions(wsId));

  const currentWorkspace = useMemo(
    () => workspaces.find((w) => w.id === wsId),
    [workspaces, wsId],
  );
  const isGuest = useMemo(
    () => members.find((m) => m.user_id === userId)?.role === "guest",
    [members, userId],
  );
  const enabled =
    Boolean(wsId && userId) &&
    !isGuest &&
    isProjectWorkbenchEnabled(currentWorkspace);

  const query = useQuery(projectChatActivityOptions(wsId, { enabled }));
  const activities =
    enabled && query.isSuccess ? query.data : EMPTY_ACTIVITIES;

  const statusByProject = useMemo(
    () => buildProjectReplyStatusMap(activities),
    [activities],
  );

  return { activities, statusByProject, enabled };
}
