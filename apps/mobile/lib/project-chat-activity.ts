/**
 * Pure Project Chat unread reply state selectors (`GET /api/chat/project-activity`).
 * Kept free of React / React Native / API imports so Node unit tests import it directly.
 */
import type { ProjectChatActivity } from "@multica/core/types";

export type ProjectReplyStatus = "unread" | "failed";

/** Map each project_id with an unread Lead Agent reply to its badge tone. */
export function buildProjectReplyStatusMap(
  rows: readonly ProjectChatActivity[],
): Map<string, ProjectReplyStatus> {
  const map = new Map<string, ProjectReplyStatus>();
  for (const row of rows) {
    if (!row.project_id) continue;
    const prev = map.get(row.project_id);
    if (row.unread_failure || prev === "failed") {
      map.set(row.project_id, "failed");
    } else {
      map.set(row.project_id, "unread");
    }
  }
  return map;
}

export function projectReplyActivityForSession(
  rows: readonly ProjectChatActivity[],
  sessionId: string | null | undefined,
): ProjectChatActivity | undefined {
  if (!sessionId) return undefined;
  return rows.find((row) => row.session_id === sessionId);
}
