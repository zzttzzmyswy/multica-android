import { describe, expect, it } from "vitest";
import type { Agent, AgentRuntime, AgentTask } from "@multica/core/types";
import type { AgentPresenceDetail } from "@multica/core/agents";
import {
  canPurgeTaskTranscript,
  canSwitchQueuedTask,
  classifySwitchCandidates,
  classifySwitchError,
  willSwitchUpdateIssueAssignee,
} from "./queued-agent-switch";
import {
  ReassignTaskResponseSchema,
  TaskTranscriptPurgeSchema,
  TaskUsageResponseSchema,
} from "@/data/schemas";

function makeTask(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id: "t1",
    agent_id: "a1",
    runtime_id: "r1",
    issue_id: "i1",
    status: "queued",
    priority: 0,
    dispatched_at: null,
    started_at: null,
    completed_at: null,
    result: null,
    error: null,
    created_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeAgent(id: string, name: string, runtimeId = "r1"): Agent {
  return {
    id,
    workspace_id: "w1",
    runtime_id: runtimeId,
    name,
    description: "",
    instructions: "",
    avatar_url: null,
    runtime_mode: "local",
    runtime_config: {},
    custom_args: [],
    status: "idle",
    max_concurrent_tasks: 2,
    owner_id: "u1",
    visibility: "workspace",
    permission_mode: "public_to",
    invocation_targets: [],
    model: "",
    archived_at: null,
    archived_by: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    skills: [],
  };
}

function makePresence(
  overrides: Partial<AgentPresenceDetail> = {},
): AgentPresenceDetail {
  return {
    availability: "online",
    workload: "idle",
    runningCount: 0,
    queuedCount: 0,
    capacity: 2,
    ...overrides,
  };
}

describe("canSwitchQueuedTask", () => {
  it("allows plain queued issue tasks and rejects chat/autopilot/doc/wakeup/quick_create/non-queued", () => {
    expect(canSwitchQueuedTask(makeTask())).toBe(true);
    expect(canSwitchQueuedTask(makeTask({ status: "running" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ issue_id: "" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ chat_session_id: "cs1" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ autopilot_run_id: "ar1" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ doc_id: "d1" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ wakeup_id: "w1" }))).toBe(false);
    expect(canSwitchQueuedTask(makeTask({ kind: "quick_create" }))).toBe(false);
  });
});

describe("willSwitchUpdateIssueAssignee", () => {
  it("returns true for direct-assign queued runs of current agent or squad assignee", () => {
    expect(
      willSwitchUpdateIssueAssignee(makeTask({ agent_id: "a1" }), {
        assignee_type: "agent",
        assignee_id: "a1",
      }),
    ).toBe(true);
    expect(
      willSwitchUpdateIssueAssignee(makeTask({ agent_id: "a1", squad_id: "sq1" }), {
        assignee_type: "squad",
        assignee_id: "sq1",
      }),
    ).toBe(true);
    expect(
      willSwitchUpdateIssueAssignee(
        makeTask({ agent_id: "a1", trigger_comment_id: "c1" }),
        { assignee_type: "agent", assignee_id: "a1" },
      ),
    ).toBe(false);
    expect(
      willSwitchUpdateIssueAssignee(makeTask({ agent_id: "a2" }), {
        assignee_type: "agent",
        assignee_id: "a1",
      }),
    ).toBe(false);
  });
});

describe("classifySwitchCandidates", () => {
  it("buckets candidates into available, busy (agent_full/runtime_full/busy_on_issue), and offline", () => {
    const aCurrent = makeAgent("a0", "Current", "r1");
    const aIdle = makeAgent("a1", "Alpha", "r1");
    const aBusyIssue = makeAgent("a2", "Beta", "r1");
    const aFull = makeAgent("a3", "Gamma", "r1");
    const aRuntimeFull = makeAgent("a4", "Delta", "rFull");
    const aOffline = makeAgent("a5", "Omega", "r1");

    const runtimes: AgentRuntime[] = [
      {
        id: "r1",
        workspace_id: "w1",
        daemon_id: null,
        name: "R1",
        runtime_mode: "local",
        provider: "claude",
        launch_header: "",
        status: "online",
        device_info: "",
        metadata: {},
        owner_id: "u1",
        visibility: "public",
        last_seen_at: "2027-01-01T00:00:00Z",
        created_at: "2027-01-01T00:00:00Z",
        updated_at: "2027-01-01T00:00:00Z",
        max_concurrent_tasks: 5,
      },
      {
        id: "rFull",
        workspace_id: "w1",
        daemon_id: null,
        name: "RFull",
        runtime_mode: "local",
        provider: "claude",
        launch_header: "",
        status: "online",
        device_info: "",
        metadata: {},
        owner_id: "u1",
        visibility: "public",
        last_seen_at: "2027-01-01T00:00:00Z",
        created_at: "2027-01-01T00:00:00Z",
        updated_at: "2027-01-01T00:00:00Z",
        max_concurrent_tasks: 1,
      },
    ];

    const presenceByAgent = new Map<string, AgentPresenceDetail>([
      ["a1", makePresence({ runningCount: 0, capacity: 2 })],
      ["a2", makePresence({ runningCount: 1, capacity: 2 })],
      ["a3", makePresence({ runningCount: 2, capacity: 2 })],
      ["a4", makePresence({ runningCount: 0, capacity: 2 })],
      ["a5", makePresence({ availability: "offline" })],
    ]);

    const res = classifySwitchCandidates({
      agents: [aCurrent, aIdle, aBusyIssue, aFull, aRuntimeFull, aOffline],
      runtimes,
      snapshot: [
        makeTask({ id: "rt-busy", agent_id: "other", runtime_id: "rFull", status: "running" }),
      ],
      issueTasks: [
        makeTask({ id: "iss-busy", agent_id: "a2", issue_id: "i1", status: "running" }),
      ],
      currentAgentId: "a0",
      issueId: "i1",
      presenceByAgent,
    });

    expect(res.available.map((c) => c.agent.id)).toEqual(["a1"]);
    expect(
      res.busy.map((c) => [c.agent.id, c.busyReason]),
    ).toEqual([
      ["a2", "busy_on_issue"],
      ["a4", "runtime_full"],
      ["a3", "agent_full"],
    ]);
    expect(res.offline.map((c) => c.agent.id)).toEqual(["a5"]);
  });
});

describe("classifySwitchError & canPurgeTaskTranscript & schemas", () => {
  it("classifies conflict and permission error shapes", () => {
    expect(classifySwitchError({ code: "task_no_longer_queued" })).toBe(
      "task_no_longer_queued",
    );
    expect(classifySwitchError({ body: { code: "target_already_pending" } })).toBe(
      "target_already_pending",
    );
    expect(classifySwitchError({ reason_code: "invocation_not_allowed" })).toBe(
      "invocation_not_allowed",
    );
    expect(classifySwitchError(new Error("network"))).toBe("generic");
  });

  it("gates transcript purge to admin/owner on terminal unpurged tasks", () => {
    expect(
      canPurgeTaskTranscript({
        task: { status: "completed", transcript_purged_at: null },
        role: "admin",
      }),
    ).toBe(true);
    expect(
      canPurgeTaskTranscript({
        task: { status: "failed", transcript_purged_at: null },
        role: "member",
      }),
    ).toBe(false);
    expect(
      canPurgeTaskTranscript({
        task: { status: "running", transcript_purged_at: null },
        role: "owner",
      }),
    ).toBe(false);
    expect(
      canPurgeTaskTranscript({
        task: { status: "completed", transcript_purged_at: "2027-01-01T00:00:00Z" },
        role: "owner",
      }),
    ).toBe(false);
  });

  it("parses ReassignTaskResponse, TaskTranscriptPurge, and TaskUsageResponse schemas leniently", () => {
    const reassigned = ReassignTaskResponseSchema.parse({
      cancelled_task: { id: "t1", status: "cancelled", reassigned_to_task_id: "t2" },
      task: { id: "t2", status: "queued" },
      coalesced: true,
      assignee_updated: true,
    });
    expect(reassigned.coalesced).toBe(true);
    expect(reassigned.cancelled_task.reassigned_to_task_id).toBe("t2");

    const purged = TaskTranscriptPurgeSchema.parse({
      transcript_purged_at: "2027-01-01T00:05:00Z",
      transcript_purged_by: "u1",
      messages_deleted: 42,
    });
    expect(purged.messages_deleted).toBe(42);

    const usage = TaskUsageResponseSchema.parse({
      usage: [{ model: "claude-sonnet-4-6", input_tokens: 1000, output_tokens: 200 }],
    });
    expect(usage.usage[0]!.input_tokens).toBe(1000);
  });
});
