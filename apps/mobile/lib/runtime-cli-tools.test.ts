import { describe, expect, it } from "vitest";
import type { Agent, AgentRuntime, AppsOverview } from "@multica/core/types";
import {
  CLI_TOOL_ACTIVE_TIMEOUT_MS,
  CLI_TOOL_LARK_CLI,
  CLI_TOOL_QUEUED_ACK_TIMEOUT_MS,
  CLI_TOOL_TIMEOUT_ERROR,
  buildLarkCliReadinessRows,
  canManageRuntimeForCliTool,
  getRuntimeCLIToolStatus,
  isRuntimeCLIToolTimedOut,
  resolveRuntimeCLIToolStatus,
} from "./runtime-cli-tools";

function makeRuntime(overrides: Partial<AgentRuntime> = {}): AgentRuntime {
  return {
    id: "rt-1",
    workspace_id: "ws-1",
    daemon_id: "daemon-1",
    name: "Claude Code",
    runtime_mode: "local",
    provider: "claude",
    status: "online",
    device_info: "MacBook · darwin",
    launch_header: "",
    metadata: {},
    owner_id: "u-1",
    visibility: "private",
    last_seen_at: "2027-01-01T00:00:00Z",
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("runtime-cli-tools status parsing & timeouts", () => {
  const baseMs = Date.parse("2027-01-01T00:00:00Z");

  it("extracts lark-cli status from metadata and ignores malformed or older daemons", () => {
    expect(getRuntimeCLIToolStatus(null)).toBeNull();
    expect(getRuntimeCLIToolStatus({ cli_tools: { "lark-cli": { status: "bogus" } } })).toBeNull();
    expect(
      getRuntimeCLIToolStatus({
        cli_tools: {
          "lark-cli": {
            status: "ready",
            version: "1.2.3",
            source: "managed",
            step: "npmmirror",
          },
        },
      }),
    ).toEqual({
      status: "ready",
      version: "1.2.3",
      source: "managed",
      step: "npmmirror",
      error: undefined,
      updated_at: undefined,
    });
  });

  it("enforces 30s queued ack timeout and 180s active download timeout", () => {
    const queued = {
      status: "downloading" as const,
      step: "queued",
      updated_at: "2027-01-01T00:00:00Z",
    };
    expect(
      isRuntimeCLIToolTimedOut(queued, baseMs + CLI_TOOL_QUEUED_ACK_TIMEOUT_MS),
    ).toBe(false);
    expect(
      isRuntimeCLIToolTimedOut(queued, baseMs + CLI_TOOL_QUEUED_ACK_TIMEOUT_MS + 1),
    ).toBe(true);

    const active = {
      status: "downloading" as const,
      step: "npmmirror",
      updated_at: "2027-01-01T00:00:00Z",
    };
    expect(
      isRuntimeCLIToolTimedOut(active, baseMs + CLI_TOOL_ACTIVE_TIMEOUT_MS),
    ).toBe(false);
    expect(
      isRuntimeCLIToolTimedOut(active, baseMs + CLI_TOOL_ACTIVE_TIMEOUT_MS + 1),
    ).toBe(true);

    const resolved = resolveRuntimeCLIToolStatus(
      { cli_tools: { [CLI_TOOL_LARK_CLI]: queued } },
      CLI_TOOL_LARK_CLI,
      baseMs + CLI_TOOL_QUEUED_ACK_TIMEOUT_MS + 5_000,
    );
    expect(resolved).toMatchObject({
      status: "failed",
      error: CLI_TOOL_TIMEOUT_ERROR,
    });
  });

  it("gates install permissions to owner or admin on public runtimes", () => {
    expect(
      canManageRuntimeForCliTool({ owner_id: "u-1", visibility: "private" }, "u-1", false),
    ).toBe(true);
    expect(
      canManageRuntimeForCliTool({ owner_id: "u-2", visibility: "private" }, "u-1", true),
    ).toBe(false);
    expect(
      canManageRuntimeForCliTool({ owner_id: "u-2", visibility: "public" }, "u-1", true),
    ).toBe(true);
    expect(
      canManageRuntimeForCliTool({ owner_id: "u-2", visibility: "public" }, "u-1", false),
    ).toBe(false);
  });

  it("groups local runtimes by daemon_id, attaches Feishu agent names, and sorts by bound + urgency", () => {
    const rtReady = makeRuntime({
      id: "rt-ready",
      daemon_id: "d-ready",
      custom_name: "Ready Box",
      metadata: { cli_tools: { "lark-cli": { status: "ready", version: "1.0.0" } } },
    });
    const rtFailed = makeRuntime({
      id: "rt-failed",
      daemon_id: "d-failed",
      custom_name: "Failed Box",
      metadata: { cli_tools: { "lark-cli": { status: "failed", error: "blocked" } } },
    });
    const rtOffline = makeRuntime({
      id: "rt-offline",
      daemon_id: "d-offline",
      custom_name: "Offline Box",
      status: "offline",
      metadata: { cli_tools: { "lark-cli": { status: "not_installed" } } },
    });
    const rtCloud = makeRuntime({
      id: "rt-cloud",
      runtime_mode: "cloud",
    });

    const agents = [
      { id: "ag-1", name: "Lark Bot", runtime_id: "rt-failed", archived_at: null },
      { id: "ag-2", name: "Ready Bot", runtime_id: "rt-ready", archived_at: null },
    ] as unknown as Agent[];

    const overview = {
      agent_apps: [
        { agent_id: "ag-1", toolkit_slug: "feishu", account_scope: "personal" },
        { agent_id: "ag-2", toolkit_slug: "feishu", account_scope: "personal" },
      ],
    } as unknown as AppsOverview;

    const rows = buildLarkCliReadinessRows({
      runtimes: [rtReady, rtOffline, rtFailed, rtCloud],
      agents,
      overview,
      currentUserId: "u-1",
      isAdmin: false,
      nowMs: baseMs,
    });

    expect(rows.map((r) => [r.machineName, r.status, r.agentNames, r.canInstall])).toEqual([
      ["Failed Box", "failed", ["Lark Bot"], true],
      ["Ready Box", "ready", ["Ready Bot"], true],
      ["Offline Box", "offline", [], false],
    ]);
  });
});
