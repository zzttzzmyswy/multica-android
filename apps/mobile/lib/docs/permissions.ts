/**
 * Deletion and visibility-reclaim permission checks for Workspace Docs.
 *
 * Mirrors `packages/core/docs/deletion-permissions.ts` and
 * `packages/views/docs/components/doc-comments-panel.tsx` from web
 * (`v0.17.4-myswy.1`). The server stays authoritative; these decide which
 * actions are offered in the mobile UI.
 */
import type {
  Agent,
  DocComment,
  DocVisibility,
  MemberRole,
} from "@multica/core/types";

export function canDeleteDoc(
  item: {
    createdByType: "member" | "agent";
    createdById: string;
    visibility?: DocVisibility;
    ownerId?: string | null;
  },
  userId: string | null | undefined,
  role: MemberRole | null | undefined,
  agents: readonly Pick<Agent, "id" | "owner_id">[],
): boolean {
  if (!userId || !role || role === "guest") return false;
  if (item.visibility === "private") {
    return item.ownerId === userId;
  }
  if (role === "owner" || role === "admin") return true;
  if (item.createdByType === "member") return item.createdById === userId;
  return agents.some(
    (agent) => agent.id === item.createdById && agent.owner_id === userId,
  );
}

export function canReclaimDoc(
  item: {
    createdByType: "member" | "agent";
    createdById: string;
    visibility?: DocVisibility;
  },
  userId: string | null | undefined,
  role: MemberRole | null | undefined,
  agents: readonly Pick<Agent, "id" | "owner_id">[],
): boolean {
  if (!userId || !role || role === "guest") return false;
  if (item.visibility === "private") return false;
  if (role === "owner" || role === "admin") return true;
  if (item.createdByType === "member") return item.createdById === userId;
  return agents.some(
    (agent) => agent.id === item.createdById && agent.owner_id === userId,
  );
}

export function canDeleteDocComment(
  comment: Pick<DocComment, "authorType" | "authorId">,
  userId: string | null | undefined,
): boolean {
  return !!userId && comment.authorType === "member" && comment.authorId === userId;
}
