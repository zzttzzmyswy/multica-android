/**
 * Pure top-level Runtime grouping (Machines vs Cloud services with independent
 * collapse state — MUL-11836) and multi-pool quota partitioning (MUL-11840).
 *
 * Zero React Native imports so vitest exercises every branch in Node.
 */
import {
  deriveRuntimeHealth,
  describeRateLimitWindow,
  hasActiveRateLimitCredits,
  orderRateLimitWindowViews,
  tightestRateLimitWindow,
  type RateLimitWindowView,
} from "@multica/core/runtimes";
import type { AgentRuntime, RuntimeRateLimits } from "@multica/core/types";
import {
  runtimeRowLabel,
  sharedCustomName,
  splitRuntimeName,
  type RuntimeMachine,
} from "@/lib/runtime-machines";

export type RuntimeTopGroupKey = "machines" | "cloud";

export type RuntimeGroupCollapsedState = Record<RuntimeTopGroupKey, boolean>;

export const INITIAL_RUNTIME_GROUP_COLLAPSED: RuntimeGroupCollapsedState = {
  machines: false,
  cloud: false,
};

export function toggleRuntimeGroupCollapsed(
  state: RuntimeGroupCollapsedState,
  key: RuntimeTopGroupKey,
): RuntimeGroupCollapsedState {
  return {
    ...state,
    [key]: !state[key],
  };
}

export interface PartitionedRuntimeMachines {
  machines: RuntimeMachine[];
  cloud: RuntimeMachine[];
}

/**
 * Splits machines into Web's two collapsible top-level groups:
 *   - `machines`: local + remote machines
 *   - `cloud`: cloud services (`mode === "cloud"` or `section === "cloud"`)
 */
export function partitionRuntimeMachinesByGroup(
  allMachines: readonly RuntimeMachine[],
): PartitionedRuntimeMachines {
  const machines: RuntimeMachine[] = [];
  const cloud: RuntimeMachine[] = [];
  for (const machine of allMachines) {
    if (machine.section === "cloud" || machine.mode === "cloud") {
      cloud.push(machine);
    } else {
      machines.push(machine);
    }
  }
  return { machines, cloud };
}

/* -------------------------------------------------------------------------- */
/* Multi-pool Quota Sheet Partitioning (mirrors runtime-quota-popover.tsx)    */
/* -------------------------------------------------------------------------- */

export interface RuntimeQuotaEntry {
  runtime: AgentRuntime;
  rateLimits: RuntimeRateLimits;
  views: RateLimitWindowView[];
  tightest: RateLimitWindowView | undefined;
  online: boolean;
  isMine: boolean;
  label: string;
  machine: string | null;
}

export interface PartitionedRuntimeQuotas {
  myOnline: RuntimeQuotaEntry[];
  myOffline: RuntimeQuotaEntry[];
  shared: RuntimeQuotaEntry[];
}

function urgencyScore(view: RateLimitWindowView | undefined): number {
  if (!view || view.hasReset) return -1;
  if (view.limited) return 1000;
  return view.used ?? -1;
}

function machineGroupingKey(runtime: AgentRuntime): string {
  if (runtime.daemon_id) return `${runtime.runtime_mode}:${runtime.daemon_id}`;
  const host = splitRuntimeName(runtime.name).hostname;
  if (host) return `${runtime.runtime_mode}:device:${host}`;
  return `${runtime.runtime_mode}:runtime:${runtime.id}`;
}

function resolveMachineTitle(group: AgentRuntime[]): string | null {
  const shared = sharedCustomName(group);
  if (shared) return shared;
  for (const rt of group) {
    const host = splitRuntimeName(rt.name).hostname;
    if (host) return host;
    const device = rt.device_info?.split(" · ")[0]?.trim();
    if (device) return device;
  }
  return null;
}

export function partitionRuntimeQuotas(
  runtimes: readonly AgentRuntime[],
  rateLimitsByRuntimeId: Readonly<Record<string, RuntimeRateLimits>>,
  currentUserId: string | null,
  now: number,
): PartitionedRuntimeQuotas {
  const myOnline: RuntimeQuotaEntry[] = [];
  const myOffline: RuntimeQuotaEntry[] = [];
  const shared: RuntimeQuotaEntry[] = [];

  const runtimesByMachine = new Map<string, AgentRuntime[]>();
  for (const runtime of runtimes) {
    const mid = machineGroupingKey(runtime);
    const list = runtimesByMachine.get(mid);
    if (list) list.push(runtime);
    else runtimesByMachine.set(mid, [runtime]);
  }
  const machineTitleById = new Map<string, string | null>();
  for (const [mid, group] of runtimesByMachine) {
    machineTitleById.set(mid, resolveMachineTitle(group));
  }

  for (const runtime of runtimes) {
    const rateLimits = rateLimitsByRuntimeId[runtime.id];
    if (!rateLimits) continue;
    const views = orderRateLimitWindowViews(
      rateLimits.windows.map((w) =>
        describeRateLimitWindow(w, rateLimits.observed_at, now),
      ),
    );
    const hasCredits = hasActiveRateLimitCredits(rateLimits.credits);
    if (views.length === 0 && !hasCredits) continue;
    const tightest = tightestRateLimitWindow(views);
    const online = deriveRuntimeHealth(runtime, now) === "online";
    const isMine = Boolean(currentUserId && runtime.owner_id === currentUserId);
    const machineTitle =
      machineTitleById.get(machineGroupingKey(runtime)) ?? null;
    const label = runtimeRowLabel(runtime, machineTitle ?? "");
    const entry: RuntimeQuotaEntry = {
      runtime,
      rateLimits,
      views,
      tightest,
      online,
      isMine,
      label,
      machine: machineTitle && machineTitle !== label ? machineTitle : null,
    };
    if (isMine && online) myOnline.push(entry);
    else if (isMine) myOffline.push(entry);
    else shared.push(entry);
  }

  const byUrgency = (a: RuntimeQuotaEntry, b: RuntimeQuotaEntry) => {
    const delta = urgencyScore(b.tightest) - urgencyScore(a.tightest);
    if (delta !== 0) return delta;
    return a.label.localeCompare(b.label);
  };
  myOnline.sort(byUrgency);
  myOffline.sort(byUrgency);
  shared.sort(byUrgency);

  return { myOnline, myOffline, shared };
}

export function latestQuotaObservedAt(
  entries: readonly RuntimeQuotaEntry[],
): string | null {
  let latestMs = -Infinity;
  let latestIso: string | null = null;
  for (const entry of entries) {
    const ms = Date.parse(entry.rateLimits.observed_at);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = entry.rateLimits.observed_at;
    }
  }
  return latestIso;
}
