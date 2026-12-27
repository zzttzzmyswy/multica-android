/**
 * Pure aggregation helpers for the Project Chat "Running Agents" pill.
 * Mirrors web's `buildRunningAgentIssueEntries`
 * (`packages/views/projects/components/project-running-agents-pill.tsx`).
 */
import type { AgentTask, WorkspaceWorkingAgent } from "@multica/core/types";
import { formatElapsedSecs } from "@/lib/format-elapsed";

export interface RunningAgentIssueEntry {
  key: string;
  agentId: string;
  agentName: string;
  issueId: string;
  startedAt: string | null;
}

/**
 * Flatten project-scoped working agents into one navigable row per
 * `(agent, issue)` pair so an agent running multiple issues in parallel
 * exposes a direct jump target for each issue.
 *
 * When multiple running tasks exist in `snapshot` for the same `(agent, issue)`
 * pair, keeps the earliest active start timestamp so elapsed duration reflects
 * continuous work without jumping forward on retries/sub-steps.
 */
export function buildRunningAgentIssueEntries(
  workingAgents: readonly WorkspaceWorkingAgent[],
  snapshot: readonly AgentTask[],
): RunningAgentIssueEntry[] {
  if (workingAgents.length === 0) return [];

  const startedAtByPair = new Map<string, string>();
  for (const task of snapshot) {
    if (task.status !== "running" || !task.agent_id || !task.issue_id) continue;
    const timestamp = task.started_at ?? task.created_at;
    if (!timestamp) continue;
    const pairKey = `${task.agent_id}:${task.issue_id}`;
    const existing = startedAtByPair.get(pairKey);
    if (!existing || timestamp < existing) {
      startedAtByPair.set(pairKey, timestamp);
    }
  }

  const seenKeys = new Set<string>();
  const entries: RunningAgentIssueEntry[] = [];
  for (const agent of workingAgents) {
    if (!Array.isArray(agent.issue_ids)) continue;
    for (const issueId of agent.issue_ids) {
      if (!issueId) continue;
      const key = `${agent.id}:${issueId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      entries.push({
        key,
        agentId: agent.id,
        agentName: agent.name,
        issueId,
        startedAt: startedAtByPair.get(key) ?? null,
      });
    }
  }
  return entries;
}

/** Deduplicated participating agent ids in first-seen order. */
export function uniqueRunningAgentIds(
  entries: readonly RunningAgentIssueEntry[],
): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const entry of entries) {
    if (seen.has(entry.agentId)) continue;
    seen.add(entry.agentId);
    ids.push(entry.agentId);
  }
  return ids;
}

/** Deduplicated running issue count across all participating agents. */
export function uniqueRunningIssueCount(
  entries: readonly RunningAgentIssueEntry[],
): number {
  const seen = new Set<string>();
  for (const entry of entries) seen.add(entry.issueId);
  return seen.size;
}

/** Format running duration (`38s`, `2m 15s`) from an ISO start timestamp. */
export function formatRunningElapsed(
  startedAt: string | null,
  nowMs: number,
): string | null {
  if (!startedAt) return null;
  const startedMs = Date.parse(startedAt);
  if (Number.isNaN(startedMs)) return null;
  const elapsedSecs = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return formatElapsedSecs(elapsedSecs);
}
