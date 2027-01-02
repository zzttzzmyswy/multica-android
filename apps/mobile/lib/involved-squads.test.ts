import { describe, expect, it } from "vitest";
import type { Issue } from "@multica/core/types";
import {
  EMPTY_ISSUE_FILTER,
  applyIssueFilters,
  issueMatchesMyAgents,
  parseMyIssuesScopeParam,
} from "./filter-issues";

function makeIssue(
  overrides: Partial<Issue> & { id: string },
): Issue {
  return {
    workspace_id: "ws-1",
    number: 1,
    identifier: "MYS-1",
    title: "Test issue",
    description: null,
    status: "todo",
    priority: "medium",
    assignee_type: null,
    assignee_id: null,
    creator_type: "member",
    creator_id: "u-1",
    parent_issue_id: null,
    project_id: null,
    position: 0,
    start_date: null,
    due_date: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  } as Issue;
}

describe("issueMatchesMyAgents", () => {
  const myAgentIds = new Set(["ag-mine"]);
  const mySquadIds = new Set(["sq-involved"]);

  it("matches owned agents and involved squads, and rejects others", () => {
    expect(
      issueMatchesMyAgents(
        { assignee_type: "agent", assignee_id: "ag-mine" },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(true);
    expect(
      issueMatchesMyAgents(
        { assignee_type: "agent", assignee_id: "ag-other" },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(false);
    expect(
      issueMatchesMyAgents(
        { assignee_type: "squad", assignee_id: "sq-involved" },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(true);
    expect(
      issueMatchesMyAgents(
        { assignee_type: "squad", assignee_id: "sq-unrelated" },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(false);
    expect(
      issueMatchesMyAgents(
        { assignee_type: "member", assignee_id: "u-1" },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(false);
    expect(
      issueMatchesMyAgents(
        { assignee_type: null, assignee_id: null },
        { myAgentIds, mySquadIds },
      ),
    ).toBe(false);
  });

  it("returns undefined while agent or squad membership set is still unloaded", () => {
    expect(
      issueMatchesMyAgents(
        { assignee_type: "agent", assignee_id: "ag-1" },
        { mySquadIds },
      ),
    ).toBeUndefined();
    expect(
      issueMatchesMyAgents(
        { assignee_type: "squad", assignee_id: "sq-1" },
        { myAgentIds },
      ),
    ).toBeUndefined();
  });
});

describe("applyIssueFilters with my_agents relation guard", () => {
  const issues = [
    makeIssue({ id: "i-my-agent", assignee_type: "agent", assignee_id: "ag-mine" }),
    makeIssue({ id: "i-other-agent", assignee_type: "agent", assignee_id: "ag-other" }),
    makeIssue({ id: "i-my-squad", assignee_type: "squad", assignee_id: "sq-involved" }),
    makeIssue({ id: "i-other-squad", assignee_type: "squad", assignee_id: "sq-other" }),
    makeIssue({ id: "i-member", assignee_type: "member", assignee_id: "u-1" }),
    makeIssue({ id: "i-unassigned", assignee_type: null, assignee_id: null }),
  ];

  it("drops drifted non-matching rows while keeping owned-agent and involved-squad issues", () => {
    const kept = applyIssueFilters(issues, EMPTY_ISSUE_FILTER, {
      relationFilter: "my_agents",
      myAgentIds: new Set(["ag-mine"]),
      mySquadIds: new Set(["sq-involved"]),
    });
    expect(kept.map((i) => i.id)).toEqual(["i-my-agent", "i-my-squad"]);
  });

  it("never drops squad issues while involvedSquadIds is still loading (undefined)", () => {
    const kept = applyIssueFilters(issues, EMPTY_ISSUE_FILTER, {
      relationFilter: "my_agents",
      myAgentIds: new Set(["ag-mine"]),
      mySquadIds: undefined,
    });
    expect(kept.map((i) => i.id)).toEqual([
      "i-my-agent",
      "i-my-squad",
      "i-other-squad",
    ]);
  });
});

describe("parseMyIssuesScopeParam", () => {
  it("parses valid My Issues scope params and rejects unknown ones", () => {
    expect(parseMyIssuesScopeParam("agents")).toBe("agents");
    expect(parseMyIssuesScopeParam("assigned")).toBe("assigned");
    expect(parseMyIssuesScopeParam("created")).toBe("created");
    expect(parseMyIssuesScopeParam("all")).toBe("all");
    expect(parseMyIssuesScopeParam(["agents", "assigned"])).toBe("agents");
    expect(parseMyIssuesScopeParam("invalid")).toBeNull();
    expect(parseMyIssuesScopeParam(undefined)).toBeNull();
    expect(parseMyIssuesScopeParam("")).toBeNull();
  });
});
