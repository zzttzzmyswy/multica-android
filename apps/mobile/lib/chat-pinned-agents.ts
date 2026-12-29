/**
 * Pure Chat pinned-agent helpers: ordering, partitioning, permission gating,
 * optimistic cache patchers, and recent-session resolution.
 */
import type {
  Agent,
  ChatPinnedAgent,
  ChatSession,
  MemberRole,
} from "@multica/core/types";

function sessionActivityMs(s: Pick<ChatSession, "last_message" | "updated_at">): number {
  return Date.parse(s.last_message?.created_at ?? s.updated_at);
}

/** Server gates POST/DELETE /api/chat/pinned-agents with RequireTrigger;
 *  guests are read-only and must not see pin-write toggles. */
export function canManagePinnedAgents(
  role: MemberRole | string | null | undefined,
): boolean {
  return role === "owner" || role === "admin" || role === "member";
}

/** Optimistically append an agent at `maxPos + 1` (idempotent if already pinned). */
export function optimisticallyPinChatAgent(
  old: readonly ChatPinnedAgent[] | undefined,
  agentId: string,
): ChatPinnedAgent[] {
  if (old?.some((p) => p.agent_id === agentId)) return [...old];
  const maxPos = old?.reduce((m, p) => Math.max(m, p.position), 0) ?? 0;
  return [...(old ?? []), { agent_id: agentId, position: maxPos + 1 }];
}

/** Optimistically remove an agent from the pinned list. */
export function optimisticallyUnpinChatAgent(
  old: readonly ChatPinnedAgent[] | undefined,
  agentId: string,
): ChatPinnedAgent[] {
  return (old ?? []).filter((p) => p.agent_id !== agentId);
}

/**
 * Partition an eligible agent list into `{ pinned, unpinned }`, preserving the
 * server's `position ASC` order for pinned agents while gracefully ignoring
 * stale/archived/inaccessible pinned IDs.
 */
export function partitionPinnedAgents<T extends Pick<Agent, "id">>(
  agents: readonly T[],
  pinnedAgents: readonly ChatPinnedAgent[],
): { pinned: T[]; unpinned: T[] } {
  if (pinnedAgents.length === 0) {
    return { pinned: [], unpinned: [...agents] };
  }
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const sortedPins = [...pinnedAgents].sort((a, b) => a.position - b.position);
  const pinned: T[] = [];
  const pinnedIds = new Set<string>();
  for (const pin of sortedPins) {
    const agent = byId.get(pin.agent_id);
    if (!agent || pinnedIds.has(agent.id)) continue;
    pinned.push(agent);
    pinnedIds.add(agent.id);
  }
  const unpinned = agents.filter((agent) => !pinnedIds.has(agent.id));
  return { pinned, unpinned };
}

/**
 * Find the most recently active non-archived direct chat session for `agentId`
 * (excluding canonical project main sessions so tapping a pinned agent in the
 * Chat tab stays in regular Chat threads).
 */
export function findLatestSessionForAgent(
  sessions: readonly ChatSession[],
  agentId: string,
): ChatSession | null {
  let best: ChatSession | null = null;
  let bestTime = -Infinity;
  for (const session of sessions) {
    if (session.agent_id !== agentId) continue;
    if (session.status === "archived") continue;
    if (session.is_project_main) continue;
    const t = sessionActivityMs(session);
    if (t > bestTime) {
      bestTime = t;
      best = session;
    }
  }
  return best;
}
