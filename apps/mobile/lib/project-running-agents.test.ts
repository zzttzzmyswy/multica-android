import { describe, expect, it, vi, beforeEach } from "vitest";
import type { AgentTask, WorkspaceWorkingAgent } from "@multica/core/types";

const getWorkspaceWorkingAgents = vi.fn();
vi.mock("@/data/api", () => ({
  api: {
    getWorkspaceWorkingAgents: (...args: unknown[]) =>
      getWorkspaceWorkingAgents(...args),
  },
}));

import {
  buildRunningAgentIssueEntries,
  formatRunningElapsed,
  uniqueRunningAgentIds,
  uniqueRunningIssueCount,
} from "./project-running-agents";
import {
  projectWorkingAgentsOptions,
  workingAgentsKeys,
} from "@/data/queries/working-agents";

function makeTask(over: Partial<AgentTask> = {}): AgentTask {
  return {
    id: "task-1",
    agent_id: "agent-1",
    runtime_id: "rt-1",
    issue_id: "issue-1",
    status: "running",
    priority: 0,
    dispatched_at: null,
    started_at: "2026-12-27T01:00:00Z",
    completed_at: null,
    result: null,
    error: null,
    created_at: "2026-12-27T00:59:50Z",
    ...over,
  };
}

describe("buildRunningAgentIssueEntries", () => {
  it("returns empty array when no working agents exist", () => {
    expect(buildRunningAgentIssueEntries([], [makeTask()])).toEqual([]);
  });

  it("deduplicates repeated (agent, issue) pairs and picks the earliest running start time", () => {
    const working: WorkspaceWorkingAgent[] = [
      {
        id: "agent-1",
        name: "Coder",
        avatar_url: null,
        running_task_count: 2,
        issue_ids: ["issue-1", "issue-1", "issue-2", ""],
      },
      {
        id: "agent-2",
        name: "Reviewer",
        avatar_url: null,
        running_task_count: 1,
        issue_ids: ["issue-2"],
      },
    ];

    const snapshot: AgentTask[] = [
      makeTask({
        id: "t-later",
        agent_id: "agent-1",
        issue_id: "issue-1",
        status: "running",
        started_at: "2026-12-27T01:05:00Z",
      }),
      makeTask({
        id: "t-earliest",
        agent_id: "agent-1",
        issue_id: "issue-1",
        status: "running",
        started_at: "2026-12-27T01:01:00Z",
      }),
      makeTask({
        id: "t-completed-earlier",
        agent_id: "agent-1",
        issue_id: "issue-1",
        status: "completed",
        started_at: "2026-12-27T00:30:00Z",
      }),
      makeTask({
        id: "t-fallback-created",
        agent_id: "agent-2",
        issue_id: "issue-2",
        status: "running",
        started_at: null,
        created_at: "2026-12-27T01:02:00Z",
      }),
    ];

    const entries = buildRunningAgentIssueEntries(working, snapshot);
    expect(entries).toEqual([
      {
        key: "agent-1:issue-1",
        agentId: "agent-1",
        agentName: "Coder",
        issueId: "issue-1",
        startedAt: "2026-12-27T01:01:00Z",
      },
      {
        key: "agent-1:issue-2",
        agentId: "agent-1",
        agentName: "Coder",
        issueId: "issue-2",
        startedAt: null,
      },
      {
        key: "agent-2:issue-2",
        agentId: "agent-2",
        agentName: "Reviewer",
        issueId: "issue-2",
        startedAt: "2026-12-27T01:02:00Z",
      },
    ]);

    expect(uniqueRunningAgentIds(entries)).toEqual(["agent-1", "agent-2"]);
    expect(uniqueRunningIssueCount(entries)).toBe(2);
  });

  it("formats elapsed running time safely", () => {
    const start = "2026-12-27T01:00:00Z";
    const nowMs = Date.parse("2026-12-27T01:02:15Z");
    expect(formatRunningElapsed(start, nowMs)).toBe("2m 15s");
    expect(formatRunningElapsed(null, nowMs)).toBeNull();
    expect(formatRunningElapsed("invalid", nowMs)).toBeNull();
  });
});

describe("projectWorkingAgentsOptions wire contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getWorkspaceWorkingAgents.mockResolvedValue([]);
  });

  it("calls getWorkspaceWorkingAgents with type='issue' and 4th arg projectId (no scope/parent)", async () => {
    const opts = projectWorkingAgentsOptions("ws-1", "proj-9");
    expect(opts.enabled).toBe(true);
    expect(opts.queryKey).toEqual(workingAgentsKeys.project("ws-1", "proj-9"));

    await opts.queryFn!({ signal: new AbortController().signal } as never);
    const args = getWorkspaceWorkingAgents.mock.calls[0] as unknown[];
    expect(args[0]).toBe("issue");
    expect(args[1]).toBeUndefined();
    expect(args[2]).toBeUndefined();
    expect(args[3]).toBe("proj-9");
  });

  it("stays disabled when projectId is missing or enabled=false", () => {
    expect(projectWorkingAgentsOptions("ws-1", null).enabled).toBe(false);
    expect(
      projectWorkingAgentsOptions("ws-1", "proj-9", { enabled: false }).enabled,
    ).toBe(false);
  });
});
