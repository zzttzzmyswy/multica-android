/**
 * Squad-dimension dashboard aggregation & filter helpers (iteration 330).
 *
 * Mirrors `web/main:packages/views/dashboard/utils.ts` and `dashboard-shared.tsx`
 * for the Squad filter, Squad-grouped Leaderboard (with inline member
 * breakdown), Squad-grouped Errors Top Offenders, and KPI Squad cost share hint.
 *
 * ES2023 array methods (.toSorted) are avoided for Hermes compatibility.
 * Pure & React-free so the Node vitest lane pins every branch.
 */
import type {
  DashboardAgentRunTime,
  DashboardFailureBySquad,
  DashboardSquadRunTime,
  DashboardUsageByAgent,
  DashboardUsageBySquad,
  Squad,
} from "@multica/core/types";
import { classForReason } from "@/lib/failure-class";
import { aggregateByAgent } from "@/lib/usage-format";
import {
  bucketAgentDashboardRows,
  mergeAgentDashboardRows,
  type AgentDashboardRow,
} from "@/lib/usage-time";
import {
  emptyClassCounts,
  MIN_RATE_SAMPLE,
  type FailureClassCounts,
  type OffenderSort,
} from "@/lib/usage-errors";

/** Filter sentinel: include all squads and standalone runs (maps to squad_id=null). */
export const ALL_SQUADS = "__all__";

/** Filter sentinel: standalone (non-squad-triggered) runs only (`squad_id=standalone`). */
export const STANDALONE_SQUAD = "standalone";

/** Synthetic squadId bucket for hard-deleted squads on the leaderboard & Errors tab. */
export const DELETED_SQUADS_ROW_ID = "__deleted_squads__";

export function isSyntheticSquadRow(squadId: string): boolean {
  return squadId === DELETED_SQUADS_ROW_ID;
}

export interface SquadDashboardRow {
  squadId: string;
  tokens: number;
  cost: number;
  seconds: number;
  taskCount: number;
  members: AgentDashboardRow[];
}

export interface SquadFailureRow {
  squadId: string;
  failed: number;
  total: number;
  rate: number;
  classes: FailureClassCounts;
}

/**
 * Resolve the UI filter value into the API `squad_id` query parameter:
 *   - `ALL_SQUADS` → `null` (no filter)
 *   - `STANDALONE_SQUAD` → `"standalone"`
 *   - a known squad UUID → that UUID; an unknown/stale UUID falls back to `null`
 *     so deleting a squad never strands the screen on an empty filter.
 */
export function resolveSquadFilterParam(
  squadValue: string,
  squads: readonly Pick<Squad, "id">[],
): string | null {
  if (squadValue === ALL_SQUADS) return null;
  if (squadValue === STANDALONE_SQUAD) return STANDALONE_SQUAD;
  return squads.some((s) => s.id === squadValue) ? squadValue : null;
}

// Empty `squad_id` identifies standalone runs: the Squad grouping ranks squads
// only, and the Agent grouping already covers standalone runs.
function normalizeSquadBucketId(
  rawSquadId: string,
  knownSquadIds: ReadonlySet<string> | null,
): string | null {
  if (!rawSquadId) return null;
  if (knownSquadIds && !knownSquadIds.has(rawSquadId)) {
    return DELETED_SQUADS_ROW_ID;
  }
  return rawSquadId;
}

/**
 * Aggregate per-(squad, agent, model) usage and per-(squad, agent) runtime
 * rows into squad-overall rows, each carrying its per-member breakdown so the
 * Leaderboard can expand any squad inline without an extra fetch.
 *
 * Non-squad-triggered runs (`squad_id === ""`) are left out, so the rows sum
 * to squad-attributed usage rather than to the workspace KPIs.
 */
export function aggregateSquadDashboardRows(
  usageRows: DashboardUsageBySquad[],
  runTimeRows: DashboardSquadRunTime[],
  knownAgentIds: ReadonlySet<string> | null,
  knownSquadIds: ReadonlySet<string> | null,
): SquadDashboardRow[] {
  const usageBySquad = new Map<string, DashboardUsageByAgent[]>();
  for (const r of usageRows) {
    const key = normalizeSquadBucketId(r.squad_id, knownSquadIds);
    if (key === null) continue;
    const list = usageBySquad.get(key) ?? [];
    list.push(r);
    usageBySquad.set(key, list);
  }

  const runTimeBySquad = new Map<string, Map<string, DashboardAgentRunTime>>();
  for (const r of runTimeRows) {
    const key = normalizeSquadBucketId(r.squad_id, knownSquadIds);
    if (key === null) continue;
    let agentMap = runTimeBySquad.get(key);
    if (!agentMap) {
      agentMap = new Map();
      runTimeBySquad.set(key, agentMap);
    }
    const existing = agentMap.get(r.agent_id);
    if (existing) {
      existing.total_seconds += r.total_seconds;
      existing.task_count += r.task_count;
      existing.failed_count += r.failed_count;
      existing.cancelled_count += r.cancelled_count;
      if (
        existing.metered_task_count !== undefined ||
        r.metered_task_count !== undefined
      ) {
        existing.metered_task_count =
          (existing.metered_task_count ?? 0) + (r.metered_task_count ?? 0);
      }
    } else {
      agentMap.set(r.agent_id, {
        agent_id: r.agent_id,
        total_seconds: r.total_seconds,
        task_count: r.task_count,
        metered_task_count: r.metered_task_count,
        failed_count: r.failed_count,
        cancelled_count: r.cancelled_count,
      });
    }
  }

  const allSquadKeys = new Set<string>([
    ...usageBySquad.keys(),
    ...runTimeBySquad.keys(),
  ]);

  const rows: SquadDashboardRow[] = [];
  for (const squadId of allSquadKeys) {
    const tokenRows = aggregateByAgent(usageBySquad.get(squadId) ?? []);
    const rtRows = Array.from(runTimeBySquad.get(squadId)?.values() ?? []);
    const mergedMembers = mergeAgentDashboardRows(tokenRows, rtRows);
    const members = bucketAgentDashboardRows(mergedMembers, knownAgentIds);

    let tokens = 0;
    let cost = 0;
    let seconds = 0;
    let taskCount = 0;
    for (const m of members) {
      tokens += m.tokens;
      cost += m.cost;
      seconds += m.seconds;
      taskCount += m.taskCount;
    }

    rows.push({
      squadId,
      tokens,
      cost,
      seconds,
      taskCount,
      members,
    });
  }

  return rows.sort((a, b) => {
    if (b.cost !== a.cost) return b.cost - a.cost;
    if (b.seconds !== a.seconds) return b.seconds - a.seconds;
    return a.squadId.localeCompare(b.squadId);
  });
}

/**
 * Aggregate per-(squad, agent, failure_reason) rows into per-squad failure
 * totals. Mirrors `web/main:packages/views/dashboard/utils.ts:aggregateSquadFailures`.
 */
export function aggregateSquadFailures(
  rows: DashboardFailureBySquad[],
  knownSquadIds: ReadonlySet<string> | null,
): SquadFailureRow[] {
  const map = new Map<
    string,
    { failed: number; total: number; classes: FailureClassCounts }
  >();
  for (const r of rows) {
    const key = normalizeSquadBucketId(r.squad_id, knownSquadIds);
    if (key === null) continue;
    let entry = map.get(key);
    if (!entry) {
      entry = { failed: 0, total: 0, classes: emptyClassCounts() };
      map.set(key, entry);
    }
    entry.total += r.task_count;
    if (r.failure_reason === "") continue;
    entry.failed += r.task_count;
    entry.classes[classForReason(r.failure_reason)] += r.task_count;
  }

  return Array.from(map.entries())
    .filter(([, v]) => v.failed > 0)
    .map(([squadId, v]) => ({
      squadId,
      failed: v.failed,
      total: v.total,
      rate: v.total > 0 ? v.failed / v.total : 0,
      classes: v.classes,
    }))
    .sort((a, b) => b.failed - a.failed || b.rate - a.rate);
}

export function sortSquadFailures(
  rows: SquadFailureRow[],
  sortBy: OffenderSort,
): SquadFailureRow[] {
  const copy = rows.slice();
  if (sortBy === "failed") {
    return copy.sort((a, b) => b.failed - a.failed || b.rate - a.rate);
  }
  const sample = (r: SquadFailureRow) => (r.total >= MIN_RATE_SAMPLE ? 0 : 1);
  return copy.sort(
    (a, b) => sample(a) - sample(b) || b.rate - a.rate || b.failed - a.failed,
  );
}

/**
 * KPI Cost tile squad-share summary when viewing All squads (no squad filter).
 * Mirrors `dashboard-page.tsx:squadCostSummary`: sums named (non-synthetic)
 * squad costs and returns formatted USD string + rounded integer percentage
 * capped at 100%, or `null` when filtered or zero.
 */
export function computeSquadCostSummary(
  squadFilterParam: string | null,
  squadRows: readonly SquadDashboardRow[],
  totalCost: number,
): { cost: string; pct: number } | null {
  if (squadFilterParam !== null || totalCost <= 0) return null;
  const squadCost = squadRows
    .filter((r) => !isSyntheticSquadRow(r.squadId))
    .reduce((sum, r) => sum + r.cost, 0);
  if (squadCost <= 0) return null;
  const pct = Math.min(100, Math.round((squadCost / totalCost) * 100));
  return { cost: `$${squadCost.toFixed(2)}`, pct };
}
