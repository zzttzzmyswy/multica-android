import { describe, expect, it } from "vitest";
import type { AgentRuntime, RuntimeRestartOperation } from "@multica/core/types";
import {
  CLI_RESTART_ACTIVE_POLL_MS,
  CLI_RESTART_IDLE_POLL_MS,
  CLI_RESTART_TIMEOUT_MS,
  buildManualRestartCommands,
  cliRestartRuntime,
  deriveCliRestartDisplayState,
  isRestartTimedOut,
  isValidRestartProfileName,
  restartPollIntervalMs,
} from "./runtime-cli-restart";

function makeRuntime(overrides: Partial<AgentRuntime> = {}): AgentRuntime {
  return {
    id: "rt-1",
    workspace_id: "ws-1",
    daemon_id: "daemon-1",
    name: "Claude Code",
    runtime_mode: "local",
    provider: "claude",
    status: "online",
    device_info: "zztArch · Linux",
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

function makeOp(
  overrides: Partial<RuntimeRestartOperation> = {},
): RuntimeRestartOperation {
  return {
    id: "0123456789abcdef0123456789abcdef",
    status: "restarting",
    source: { id: "inst-1", profile: "", pid: 100, active_tasks: 0 },
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("cliRestartRuntime eligibility", () => {
  it("picks an owned online local CLI runtime, rejecting cloud, desktop, qoder, and non-owner runtimes", () => {
    const ownedOffline = makeRuntime({ id: "rt-off", status: "offline" });
    const ownedOnline = makeRuntime({ id: "rt-on", status: "online" });
    const otherOwner = makeRuntime({ id: "rt-other", owner_id: "u-2" });
    const qoder = makeRuntime({ id: "rt-qoder", provider: "qoder_cloud" });
    const qoderManaged = makeRuntime({
      id: "rt-qm",
      daemon_id: "qoder-managed-123",
    });

    expect(
      cliRestartRuntime(
        {
          mode: "local",
          launchedBy: "cli",
          runtimes: [otherOwner, ownedOffline, qoder, qoderManaged, ownedOnline],
        },
        "u-1",
      )?.id,
    ).toBe("rt-on");

    expect(
      cliRestartRuntime(
        { mode: "cloud", runtimes: [ownedOnline] },
        "u-1",
      ),
    ).toBeNull();

    expect(
      cliRestartRuntime(
        { mode: "local", launchedBy: "desktop", runtimes: [ownedOnline] },
        "u-1",
      ),
    ).toBeNull();

    expect(
      cliRestartRuntime(
        { mode: "local", runtimes: [otherOwner, qoder, qoderManaged] },
        "u-1",
      ),
    ).toBeNull();
  });
});

describe("restart timeout, polling cadence, and display state", () => {
  const baseMs = Date.parse("2027-01-01T00:00:00Z");

  it("times out restarting operations at 60s and switches polling accordingly", () => {
    const op = makeOp({ status: "restarting" });
    expect(isRestartTimedOut(op, baseMs + CLI_RESTART_TIMEOUT_MS - 1)).toBe(false);
    expect(isRestartTimedOut(op, baseMs + CLI_RESTART_TIMEOUT_MS)).toBe(true);

    expect(
      restartPollIntervalMs(
        { instance: null, ambiguous: false, operation: makeOp({ status: "queued" }) },
        false,
        baseMs,
      ),
    ).toBe(CLI_RESTART_ACTIVE_POLL_MS);

    expect(
      restartPollIntervalMs(
        { instance: null, ambiguous: false, operation: op },
        false,
        baseMs + 5_000,
      ),
    ).toBe(CLI_RESTART_ACTIVE_POLL_MS);

    expect(
      restartPollIntervalMs(
        { instance: null, ambiguous: false, operation: op },
        false,
        baseMs + CLI_RESTART_TIMEOUT_MS,
      ),
    ).toBe(false);

    expect(
      restartPollIntervalMs(
        { instance: null, ambiguous: false, operation: null },
        false,
        baseMs,
      ),
    ).toBe(CLI_RESTART_IDLE_POLL_MS);
  });

  it("derives every restart UI state cleanly", () => {
    const instance = { id: "inst-1", profile: "", pid: 100, active_tasks: 0 };
    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: { instance, ambiguous: false, operation: null },
        queryError: false,
      }),
    ).toBe("ready");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: { instance, ambiguous: false, operation: makeOp({ status: "queued" }) },
        queryError: false,
      }),
    ).toBe("waiting");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: { instance, ambiguous: false, operation: makeOp({ status: "restarting" }) },
        queryError: false,
        nowMs: baseMs + CLI_RESTART_TIMEOUT_MS,
      }),
    ).toBe("uncertain");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: { instance, ambiguous: false, operation: null },
        queryError: false,
        actionErrored: true,
        actionErrorStatus: 409,
      }),
    ).toBe("conflict");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: {
          instance,
          ambiguous: false,
          operation: makeOp({
            status: "completed",
            successor: { id: "inst-2", profile: "", pid: 200, active_tasks: 0 },
            registration: { registered: 3, failed: [], fallback: [], incomplete: false },
          }),
        },
        queryError: false,
      }),
    ).toBe("completed");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: {
          instance,
          ambiguous: false,
          operation: makeOp({
            status: "completed",
            successor: { id: "inst-2", profile: "", pid: 200, active_tasks: 0 },
            registration: { registered: 2, failed: ["codex"], fallback: [], incomplete: false },
          }),
        },
        queryError: false,
      }),
    ).toBe("completed_warning");

    expect(
      deriveCliRestartDisplayState({
        online: true,
        data: { instance: null, ambiguous: true, operation: null },
        queryError: false,
      }),
    ).toBe("ambiguous");
  });

  it("validates profile names and refuses shell injection in manual guide commands", () => {
    expect(isValidRestartProfileName("work_1.prod-a")).toBe(true);
    expect(isValidRestartProfileName("bad; rm -rf /")).toBe(false);
    expect(isValidRestartProfileName("-leading-dash")).toBe(false);

    expect(buildManualRestartCommands("default", "")).toEqual({
      statusCmd: "multica daemon status --output json",
      restartCmd: "multica daemon restart",
      profileLabel: '""',
    });
    expect(buildManualRestartCommands("named", "staging")).toEqual({
      statusCmd: "multica daemon status --profile staging --output json",
      restartCmd: "multica daemon restart --profile staging",
      profileLabel: "staging",
    });
    expect(buildManualRestartCommands("named", "$(whoami)")).toBeNull();
  });
});
