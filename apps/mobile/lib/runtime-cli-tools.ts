/**
 * Companion CLI tool readiness (`lark-cli`) derivation for local runtimes
 * (iteration 333).
 *
 * Mirrors web `packages/core/runtimes/cli-tools.ts` + machine grouping from
 * `packages/views/apps/components/lark-cli-readiness.tsx` in a pure Node-safe
 * module so vitest exercises timeout detection, permission gating, and
 * grouping directly.
 */
import type { Agent, AgentRuntime, AppsOverview } from "@multica/core/types";
import { runtimeDisplayLabel } from "@multica/core/runtimes";

export const CLI_TOOL_LARK_CLI = "lark-cli";

export type RuntimeCLIToolState =
  | "not_installed"
  | "downloading"
  | "verifying"
  | "ready"
  | "failed";

export interface RuntimeCLIToolStatus {
  status: RuntimeCLIToolState;
  version?: string;
  source?: string;
  step?: string;
  error?: string;
  updated_at?: string;
}

export const LARK_CLI_MANUAL_COMMAND =
  "MULTICA_LARK_CLI_DOWNLOAD_BASE_URL=https://registry.npmmirror.com/-/binary/lark-cli multica daemon ensure-lark-cli";

export const CLI_TOOL_QUEUED_ACK_TIMEOUT_MS = 30_000;
export const CLI_TOOL_ACTIVE_TIMEOUT_MS = 180_000;
export const CLI_TOOL_TIMEOUT_ERROR =
  "install request timed out waiting for daemon; retry or run the manual command";

const VALID_STATES: ReadonlySet<string> = new Set([
  "not_installed",
  "downloading",
  "verifying",
  "ready",
  "failed",
]);

function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = obj[key];
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : undefined;
}

/**
 * Extracts a daemon-reported companion CLI tool status from
 * `runtime.metadata.cli_tools`. Returns null for older daemons that do not
 * report `cli_tools`.
 */
export function getRuntimeCLIToolStatus(
  metadata: Record<string, unknown> | null | undefined,
  tool: string = CLI_TOOL_LARK_CLI,
): RuntimeCLIToolStatus | null {
  if (!metadata || typeof metadata !== "object") return null;
  const tools = metadata.cli_tools;
  if (!tools || typeof tools !== "object" || Array.isArray(tools)) return null;
  const raw = (tools as Record<string, unknown>)[tool];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const status = typeof entry.status === "string" ? entry.status : "";
  if (!VALID_STATES.has(status)) return null;
  return {
    status: status as RuntimeCLIToolState,
    version: readOptionalString(entry, "version"),
    source: readOptionalString(entry, "source"),
    step: readOptionalString(entry, "step"),
    error: readOptionalString(entry, "error"),
    updated_at: readOptionalString(entry, "updated_at"),
  };
}

/**
 * Reports whether an in-progress companion CLI install has exceeded its
 * acknowledgement (30s) or active-download (180s) timeout.
 */
export function isRuntimeCLIToolTimedOut(
  tool: RuntimeCLIToolStatus | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (
    !tool ||
    (tool.status !== "downloading" && tool.status !== "verifying")
  ) {
    return false;
  }
  if (!tool.updated_at) return false;
  const ts = Date.parse(tool.updated_at);
  if (Number.isNaN(ts)) return false;
  const limit =
    tool.status === "downloading" && tool.step === "queued"
      ? CLI_TOOL_QUEUED_ACK_TIMEOUT_MS
      : CLI_TOOL_ACTIVE_TIMEOUT_MS;
  return nowMs - ts > limit;
}

/**
 * Reads `runtime.metadata.cli_tools[tool]` and converts stale unconfirmed or
 * stalled in-progress states into a retryable `failed` state.
 */
export function resolveRuntimeCLIToolStatus(
  metadata: Record<string, unknown> | null | undefined,
  tool: string = CLI_TOOL_LARK_CLI,
  nowMs: number = Date.now(),
): RuntimeCLIToolStatus | null {
  const parsed = getRuntimeCLIToolStatus(metadata, tool);
  if (!parsed) return null;
  if (!isRuntimeCLIToolTimedOut(parsed, nowMs)) return parsed;
  return {
    ...parsed,
    status: "failed",
    step: undefined,
    error: parsed.error || CLI_TOOL_TIMEOUT_ERROR,
  };
}

export function canManageRuntimeForCliTool(
  runtime: Pick<AgentRuntime, "owner_id" | "visibility">,
  currentUserId: string | null,
  isAdmin: boolean,
): boolean {
  if (!currentUserId) return false;
  if (runtime.owner_id === currentUserId) return true;
  return isAdmin && runtime.visibility === "public";
}

export function runtimeMachineTitleForCliTool(runtime: AgentRuntime): string {
  const custom = runtime.custom_name?.trim();
  if (custom) return custom;
  const host = runtime.device_info?.split(" · ")[0]?.trim();
  if (host) return host;
  return runtimeDisplayLabel(runtime);
}

export type LarkMachineReadinessStatus =
  | "ready"
  | "installing"
  | "not_installed"
  | "failed"
  | "offline";

export interface LarkMachineReadinessRow {
  key: string;
  runtime: AgentRuntime;
  machineName: string;
  agentNames: string[];
  tool: RuntimeCLIToolStatus | null;
  status: LarkMachineReadinessStatus;
  canInstall: boolean;
}

const STATUS_PRIORITY: Record<LarkMachineReadinessStatus, number> = {
  failed: 0,
  installing: 1,
  not_installed: 2,
  offline: 3,
  ready: 4,
};

/**
 * Groups local runtimes (prioritizing those bound to Feishu agents, plus any
 * other local runtimes when no agent is bound yet) by machine (`daemon_id || id`)
 * and resolves each machine's `lark-cli` readiness state.
 */
export function buildLarkCliReadinessRows(input: {
  runtimes: readonly AgentRuntime[];
  agents: readonly Agent[];
  overview: AppsOverview | undefined;
  currentUserId: string | null;
  isAdmin: boolean;
  nowMs?: number;
}): LarkMachineReadinessRow[] {
  const { runtimes, agents, overview, currentUserId, isAdmin, nowMs = Date.now() } = input;
  const localRuntimes = runtimes.filter((rt) => rt.runtime_mode === "local");
  if (localRuntimes.length === 0) return [];

  const feishuAgentIds = new Set(
    (overview?.agent_apps ?? [])
      .filter((a) => a.toolkit_slug === "feishu")
      .map((a) => a.agent_id),
  );

  // Map machine key -> bound Feishu agent names
  const runtimeById = new Map(localRuntimes.map((rt) => [rt.id, rt]));
  const agentsByMachineKey = new Map<string, string[]>();
  for (const agent of agents) {
    if (agent.archived_at || !agent.runtime_id || !feishuAgentIds.has(agent.id)) {
      continue;
    }
    const rt = runtimeById.get(agent.runtime_id);
    if (!rt) continue;
    const key = rt.daemon_id || rt.id;
    const names = agentsByMachineKey.get(key) ?? [];
    if (!names.includes(agent.name)) names.push(agent.name);
    agentsByMachineKey.set(key, names);
  }

  const grouped = new Map<string, LarkMachineReadinessRow>();
  for (const rt of localRuntimes) {
    const key = rt.daemon_id || rt.id;
    const tool = resolveRuntimeCLIToolStatus(rt.metadata, CLI_TOOL_LARK_CLI, nowMs);
    const canInstall =
      rt.status === "online" &&
      canManageRuntimeForCliTool(rt, currentUserId, isAdmin);
    const status: LarkMachineReadinessStatus =
      rt.status !== "online"
        ? "offline"
        : !tool || tool.status === "not_installed"
          ? "not_installed"
          : tool.status === "ready"
            ? "ready"
            : tool.status === "failed"
              ? "failed"
              : "installing";

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        key,
        runtime: rt,
        machineName: runtimeMachineTitleForCliTool(rt),
        agentNames: agentsByMachineKey.get(key) ?? [],
        tool,
        status,
        canInstall,
      });
      continue;
    }

    // Prefer an online, manageable runtime as the machine's command channel,
    // and prefer any runtime reporting `cli_tools` metadata.
    const preferNext =
      (rt.status === "online" && existing.runtime.status !== "online") ||
      (canInstall && !existing.canInstall) ||
      (tool !== null && existing.tool === null);
    if (preferNext) {
      grouped.set(key, {
        key,
        runtime: rt,
        machineName: runtimeMachineTitleForCliTool(rt),
        agentNames: existing.agentNames,
        tool: tool ?? existing.tool,
        status,
        canInstall: canInstall || existing.canInstall,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    // Bound machines surface before unbound ones, then by urgency (failed -> installing -> not_installed -> offline -> ready).
    const aBound = a.agentNames.length > 0 ? 0 : 1;
    const bBound = b.agentNames.length > 0 ? 0 : 1;
    if (aBound !== bBound) return aBound - bBound;
    const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (pDiff !== 0) return pDiff;
    return a.machineName.localeCompare(b.machineName);
  });
}
