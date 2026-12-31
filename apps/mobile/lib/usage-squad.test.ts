import { describe, expect, it } from "vitest";
import type {
  DashboardFailureBySquad,
  DashboardSquadRunTime,
  DashboardUsageBySquad,
} from "@multica/core/types";
import { DELETED_AGENTS_ROW_ID } from "./usage-format";
import {
  ALL_SQUADS,
  DELETED_SQUADS_ROW_ID,
  STANDALONE_SQUAD,
  aggregateSquadDashboardRows,
  aggregateSquadFailures,
  computeSquadCostSummary,
  isSyntheticSquadRow,
  resolveSquadFilterParam,
  sortSquadFailures,
} from "./usage-squad";

describe("resolveSquadFilterParam", () => {
  const squads = [{ id: "sq-1" }, { id: "sq-2" }];

  it("maps ALL_SQUADS to null and STANDALONE_SQUAD to 'standalone'", () => {
    expect(resolveSquadFilterParam(ALL_SQUADS, squads)).toBeNull();
    expect(resolveSquadFilterParam(STANDALONE_SQUAD, squads)).toBe("standalone");
  });

  it("keeps known squad ids and drops stale/deleted ids back to null", () => {
    expect(resolveSquadFilterParam("sq-1", squads)).toBe("sq-1");
    expect(resolveSquadFilterParam("sq-deleted", squads)).toBeNull();
  });
});

describe("aggregateSquadDashboardRows", () => {
  const usageRows: DashboardUsageBySquad[] = [
    // Standalone (empty squad_id) — excluded from squad grouping
    {
      squad_id: "",
      agent_id: "a1",
      provider: "anthropic",
      model: "claude-sonnet-4",
      input_tokens: 1000,
      output_tokens: 500,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      cost_usd_ticks: 50_000_000_000, // $5
      task_count: 1,
    },
    {
      squad_id: "sq-1",
      agent_id: "a1",
      provider: "anthropic",
      model: "claude-sonnet-4",
      input_tokens: 2000,
      output_tokens: 1000,
      cache_read_tokens: 500,
      cache_write_tokens: 0,
      cost_usd_ticks: 15_000_000_000, // $1.50
      task_count: 2,
    },
    {
      squad_id: "sq-1",
      agent_id: "a-gone",
      provider: "anthropic",
      model: "claude-sonnet-4",
      input_tokens: 500,
      output_tokens: 500,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      cost_usd_ticks: 5_000_000_000, // $0.50
      task_count: 1,
    },
    {
      squad_id: "sq-deleted",
      agent_id: "a2",
      provider: "openai",
      model: "gpt-5",
      input_tokens: 3000,
      output_tokens: 1000,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      cost_usd_ticks: 30_000_000_000, // $3.00
      task_count: 1,
    },
  ];

  const runTimeRows: DashboardSquadRunTime[] = [
    {
      squad_id: "",
      agent_id: "a1",
      total_seconds: 999,
      task_count: 5,
      failed_count: 0,
      cancelled_count: 0,
    },
    {
      squad_id: "sq-1",
      agent_id: "a1",
      total_seconds: 120,
      task_count: 4,
      failed_count: 1,
      cancelled_count: 0,
    },
    {
      squad_id: "sq-2",
      agent_id: "a2",
      total_seconds: 300,
      task_count: 2,
      failed_count: 0,
      cancelled_count: 0,
    },
  ];

  it("drops standalone runs, folds deleted squads & deleted members, and keeps runtime-only squads", () => {
    const knownAgents = new Set(["a1", "a2"]);
    const knownSquads = new Set(["sq-1", "sq-2"]);
    const rows = aggregateSquadDashboardRows(
      usageRows,
      runTimeRows,
      knownAgents,
      knownSquads,
    );

    expect(rows.map((r) => r.squadId)).toEqual([
      DELETED_SQUADS_ROW_ID,
      "sq-1",
      "sq-2",
    ]);

    const deleted = rows[0]!;
    expect(isSyntheticSquadRow(deleted.squadId)).toBe(true);
    expect(deleted.cost).toBeCloseTo(3.0, 2);
    expect(deleted.tokens).toBe(4000);

    const sq1 = rows[1]!;
    expect(isSyntheticSquadRow(sq1.squadId)).toBe(false);
    expect(sq1.cost).toBeCloseTo(2.0, 2);
    expect(sq1.tokens).toBe(4500);
    expect(sq1.seconds).toBe(120);
    expect(sq1.taskCount).toBe(4);
    expect(sq1.members.map((m) => m.agentId)).toEqual([
      "a1",
      DELETED_AGENTS_ROW_ID,
    ]);

    const sq2 = rows[2]!;
    expect(sq2.tokens).toBe(0);
    expect(sq2.seconds).toBe(300);
    expect(sq2.taskCount).toBe(2);
  });

  it("passes unknown squad ids through while knownSquadIds is null (loading)", () => {
    const rows = aggregateSquadDashboardRows(usageRows, [], null, null);
    expect(rows.map((r) => r.squadId)).toEqual(["sq-deleted", "sq-1"]);
  });
});

describe("aggregateSquadFailures & sortSquadFailures", () => {
  const rows: DashboardFailureBySquad[] = [
    { squad_id: "", agent_id: "a1", failure_reason: "timeout", task_count: 10 },
    { squad_id: "sq-1", agent_id: "a1", failure_reason: "", task_count: 18 },
    { squad_id: "sq-1", agent_id: "a1", failure_reason: "timeout", task_count: 2 },
    { squad_id: "sq-2", agent_id: "a2", failure_reason: "", task_count: 1 },
    { squad_id: "sq-2", agent_id: "a2", failure_reason: "rate_limit", task_count: 3 },
    { squad_id: "sq-gone", agent_id: "a2", failure_reason: "auth_failed", task_count: 1 },
  ];

  it("excludes standalone rows, folds deleted squads, and ranks by failed or rate with sample floor", () => {
    const knownSquads = new Set(["sq-1", "sq-2"]);
    const aggregated = aggregateSquadFailures(rows, knownSquads);
    expect(aggregated.map((r) => r.squadId)).toEqual([
      "sq-2",
      "sq-1",
      DELETED_SQUADS_ROW_ID,
    ]);
    expect(aggregated[0]?.failed).toBe(3);
    expect(aggregated[0]?.total).toBe(4);
    expect(aggregated[1]?.failed).toBe(2);
    expect(aggregated[1]?.total).toBe(20);
    expect(aggregated[1]?.rate).toBeCloseTo(0.1, 4);

    // Under rate sort, sq-1 (>= 10 runs) beats both small-sample rows; among
    // small-sample rows, 100% (__deleted_squads__) sorts ahead of 75% (sq-2).
    const byRate = sortSquadFailures(aggregated, "rate");
    expect(byRate.map((r) => r.squadId)).toEqual([
      "sq-1",
      DELETED_SQUADS_ROW_ID,
      "sq-2",
    ]);
  });
});

describe("computeSquadCostSummary", () => {
  it("computes named-squad share of total cost only when unfiltered", () => {
    const squadRows = [
      { squadId: "sq-1", tokens: 100, cost: 3.5, seconds: 10, taskCount: 1, members: [] },
      { squadId: DELETED_SQUADS_ROW_ID, tokens: 100, cost: 5.0, seconds: 0, taskCount: 0, members: [] },
    ];
    expect(computeSquadCostSummary(null, squadRows, 10)).toEqual({
      cost: "$3.50",
      pct: 35,
    });
    expect(computeSquadCostSummary("sq-1", squadRows, 10)).toBeNull();
    expect(computeSquadCostSummary(STANDALONE_SQUAD, squadRows, 10)).toBeNull();
    expect(computeSquadCostSummary(null, squadRows, 0)).toBeNull();
  });
});
