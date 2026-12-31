/**
 * Pure logic for switching a queued issue run to another agent & checking
 * transcript purge eligibility. Mirrors web
 * `packages/views/issues/components/queued-agent-switch.ts` and
 * `agent-transcript-dialog.tsx`.
 */
import {
  deriveAgentPresenceDetail,
  type AgentPresenceDetail,
} from "@multica/core/agents";
import { dispatchReasonCode, errorCode } from "@multica/core/api";
import type {
  Agent,
  AgentRuntime,
  AgentTask,
  Issue,
  MemberRole,
} from "@multica/core/types";
import { canManageRole } from "@/lib/member-guards";

export type SwitchCandidateBucket = "available" | "busy" | "offline";
export type SwitchBusyReason = "agent_full" | "runtime_full" | "busy_on_issue";

export interface SwitchAgentCandidate {
  agent: Agent;
  presence: AgentPresenceDetail;
  bucket: SwitchCandidateBucket;
  busyReason?: SwitchBusyReason;
}

export interface GroupedSwitchCandidates {
  available: SwitchAgentCandidate[];
  busy: SwitchAgentCandidate[];
  offline: SwitchAgentCandidate[];
}

const ACTIVE_NON_QUEUED_STATUSES: ReadonlySet<AgentTask["status"]> = new Set([
  "running",
  "dispatched",
  "waiting_local_directory",
]);

export const PURGEABLE_TASK_STATUSES: ReadonlySet<AgentTask["status"]> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

/** Only queued issue tasks (excluding quick-create/chat/autopilot/doc/wakeup) can be switched. */
export function canSwitchQueuedTask(task: AgentTask): boolean {
  return (
    task.status === "queued" &&
    Boolean(task.issue_id) &&
    !task.chat_session_id &&
    !task.autopilot_run_id &&
    !task.doc_id &&
    !task.wakeup_id &&
    task.kind !== "quick_create"
  );
}

/**
 * Mirrors backend `isDirectAssignQueuedTask`: direct-assign queued runs (no
 * triggering comments, no wakeup) belonging to the current issue assignee also
 * update the issue's assignee when switched to another agent.
 */
export function willSwitchUpdateIssueAssignee(
  task: AgentTask,
  issue?: Pick<Issue, "assignee_type" | "assignee_id"> | null,
): boolean {
  if (!issue) return false;
  if (
    task.trigger_comment_id ||
    (task.coalesced_comment_ids?.length ?? 0) > 0 ||
    task.wakeup_id
  ) {
    return false;
  }
  if (issue.assignee_type === "agent" && issue.assignee_id === task.agent_id) {
    return true;
  }
  if (
    issue.assignee_type === "squad" &&
    Boolean(task.squad_id) &&
    issue.assignee_id === task.squad_id
  ) {
    return true;
  }
  return false;
}

export function countActiveRuntimeTasks(
  snapshot: readonly AgentTask[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i < snapshot.length; i++) {
    const task = snapshot[i]!;
    if (!task.runtime_id || !ACTIVE_NON_QUEUED_STATUSES.has(task.status)) {
      continue;
    }
    counts.set(task.runtime_id, (counts.get(task.runtime_id) ?? 0) + 1);
  }
  return counts;
}

export function classifySwitchCandidates(args: {
  agents: readonly Agent[];
  runtimes: readonly AgentRuntime[];
  snapshot: readonly AgentTask[];
  issueTasks: readonly AgentTask[];
  currentAgentId: string;
  issueId: string;
  presenceByAgent?: ReadonlyMap<string, AgentPresenceDetail>;
  now?: number;
}): GroupedSwitchCandidates {
  const now = args.now ?? Date.now();
  const runtimesById = new Map<string, AgentRuntime>();
  for (const r of args.runtimes) runtimesById.set(r.id, r);

  const runtimeActiveCounts = countActiveRuntimeTasks(args.snapshot);
  const busyOnIssueAgents = new Set<string>();
  for (const t of args.issueTasks) {
    if (
      t.issue_id === args.issueId &&
      ACTIVE_NON_QUEUED_STATUSES.has(t.status)
    ) {
      busyOnIssueAgents.add(t.agent_id);
    }
  }

  const available: SwitchAgentCandidate[] = [];
  const busy: SwitchAgentCandidate[] = [];
  const offline: SwitchAgentCandidate[] = [];

  for (const agent of args.agents) {
    if (agent.id === args.currentAgentId) continue;
    const runtime = runtimesById.get(agent.runtime_id) ?? null;
    const presence =
      args.presenceByAgent?.get(agent.id) ??
      deriveAgentPresenceDetail({
        agent,
        runtime,
        tasks: args.snapshot.filter((t) => t.agent_id === agent.id),
        now,
      });

    if (
      presence.availability === "offline" ||
      presence.availability === "archived"
    ) {
      offline.push({ agent, presence, bucket: "offline" });
      continue;
    }

    if (busyOnIssueAgents.has(agent.id)) {
      busy.push({ agent, presence, bucket: "busy", busyReason: "busy_on_issue" });
      continue;
    }

    if (presence.capacity > 0 && presence.runningCount >= presence.capacity) {
      busy.push({ agent, presence, bucket: "busy", busyReason: "agent_full" });
      continue;
    }

    const runtimeCap = runtime?.max_concurrent_tasks;
    if (
      runtime &&
      typeof runtimeCap === "number" &&
      runtimeCap > 0 &&
      (runtimeActiveCounts.get(runtime.id) ?? 0) >= runtimeCap
    ) {
      busy.push({ agent, presence, bucket: "busy", busyReason: "runtime_full" });
      continue;
    }

    available.push({ agent, presence, bucket: "available" });
  }

  available.sort((a, b) => {
    const availRank = (v: SwitchAgentCandidate) =>
      v.presence.availability === "online" ? 0 : 1;
    return (
      availRank(a) - availRank(b) ||
      a.presence.runningCount - b.presence.runningCount ||
      a.agent.name.localeCompare(b.agent.name)
    );
  });

  busy.sort(
    (a, b) =>
      a.presence.queuedCount - b.presence.queuedCount ||
      a.agent.name.localeCompare(b.agent.name),
  );

  offline.sort((a, b) => a.agent.name.localeCompare(b.agent.name));

  return { available, busy, offline };
}

export type SwitchErrorKind =
  | "task_no_longer_queued"
  | "target_already_pending"
  | "invocation_not_allowed"
  | "generic";

/** Extracts the semantic conflict/permission bucket from a reassignTask failure. */
export function classifySwitchError(err: unknown): SwitchErrorKind {
  const code = readErrorCode(err);
  if (code === "task_no_longer_queued") return "task_no_longer_queued";
  if (code === "target_already_pending") return "target_already_pending";
  const reason = readDispatchReasonCode(err);
  if (reason === "invocation_not_allowed") return "invocation_not_allowed";
  return "generic";
}

function readErrorCode(err: unknown): string | undefined {
  const fromCore = errorCode(err);
  if (fromCore) return fromCore;
  if (err && typeof err === "object") {
    const rec = err as { code?: unknown; body?: { code?: unknown } };
    if (typeof rec.code === "string") return rec.code;
    if (rec.body && typeof rec.body.code === "string") return rec.body.code;
  }
  return undefined;
}

function readDispatchReasonCode(err: unknown): string | undefined {
  const fromCore = dispatchReasonCode(err);
  if (fromCore) return fromCore;
  if (err && typeof err === "object") {
    const rec = err as {
      reason_code?: unknown;
      body?: { reason_code?: unknown };
    };
    if (typeof rec.reason_code === "string") return rec.reason_code;
    if (rec.body && typeof rec.body.reason_code === "string") {
      return rec.body.reason_code;
    }
  }
  return undefined;
}

/**
 * Mirrors web `canPurgeRunLog` + terminal/unpurged gate: only workspace owners
 * and admins can purge a terminal, non-live, not-yet-purged run's transcript.
 */
export function canPurgeTaskTranscript(args: {
  task: Pick<AgentTask, "status" | "transcript_purged_at"> | null | undefined;
  role: MemberRole | null | undefined;
  isLive?: boolean;
  locallyPurged?: boolean;
}): boolean {
  const { task, role, isLive = false, locallyPurged = false } = args;
  if (!task || isLive || locallyPurged) return false;
  if (task.transcript_purged_at) return false;
  if (!PURGEABLE_TASK_STATUSES.has(task.status)) return false;
  return canManageRole(role);
}
