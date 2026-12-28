import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  describeRateLimitWindow,
  hasActiveRateLimitCredits,
  orderRateLimitWindowViews,
  parseRateLimitWindowLabel,
  runtimeReportsRateLimits,
  summarizeRateLimitViews,
} from "@multica/core/runtimes";
import type { AgentRuntime, RuntimeRateLimits } from "@multica/core/types";
import {
  RuntimeRateLimitsResponseSchema,
  WorkspaceRuntimeRateLimitsResponseSchema,
} from "@/data/schemas";
import {
  INITIAL_RUNTIME_GROUP_COLLAPSED,
  latestQuotaObservedAt,
  partitionRuntimeMachinesByGroup,
  partitionRuntimeQuotas,
  toggleRuntimeGroupCollapsed,
} from "./runtime-groups";
import { buildRuntimeMachines } from "./runtime-machines";
import {
  invalidateRuntimeRateLimits,
  runtimeRateLimitsKeys,
} from "@/data/queries/runtime-rate-limits";

vi.mock("@/data/api", () => ({ api: {} }));

function makeRuntime(overrides: Partial<AgentRuntime> = {}): AgentRuntime {
  return {
    id: "rt-1",
    workspace_id: "ws-1",
    daemon_id: "d-1",
    name: "macbook (claude)",
    runtime_mode: "local",
    provider: "claude",
    status: "online",
    device_info: "macOS",
    launch_header: "",
    metadata: {},
    owner_id: "user-1",
    visibility: "private",
    last_seen_at: "2026-12-28T00:00:00Z",
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

describe("@multica/core/runtimes multi-pool rate limits", () => {
  it("identifies providers that report rate limits and parses pool labels", () => {
    expect(runtimeReportsRateLimits("claude")).toBe(true);
    expect(runtimeReportsRateLimits("codex")).toBe(true);
    expect(runtimeReportsRateLimits("unknown_provider")).toBe(false);

    expect(
      parseRateLimitWindowLabel({
        kind: "session",
        label: "Codex Spark · 5h",
      }),
    ).toEqual({
      pool: "Codex Spark",
      period: "session",
      customSuffix: null,
    });
  });

  it("computes pace, tone, multi-pool ordering, and calm partial_limit summary", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    const observed = "2026-12-28T11:59:00Z";
    const limitedPool = describeRateLimitWindow(
      {
        kind: "session",
        label: "Opus · 5h",
        used_percent: 100,
        status: "rejected",
        window_minutes: 300,
        resets_at: "2026-12-28T14:00:00Z",
      },
      observed,
      now,
    );
    const healthyPool = describeRateLimitWindow(
      {
        kind: "session",
        label: "Sonnet · 5h",
        used_percent: 25,
        status: "allowed",
        window_minutes: 300,
        resets_at: "2026-12-28T14:00:00Z",
      },
      observed,
      now,
    );

    const ordered = orderRateLimitWindowViews([limitedPool, healthyPool]);
    const summary = summarizeRateLimitViews(ordered);
    expect(summary?.kind).toBe("partial_limit");
    expect(summary?.tone).toBe("warning");
    expect(
      hasActiveRateLimitCredits({
        has_credits: true,
        unlimited: false,
        balance: "12.50",
      }),
    ).toBe(true);
    expect(hasActiveRateLimitCredits(null)).toBe(false);
  });

  it("validates RuntimeRateLimits schemas resiliently on partial/null payloads", () => {
    const single = RuntimeRateLimitsResponseSchema.parse({
      rate_limits: {
        plan_type: "max",
        observed_at: "2026-12-28T12:00:00Z",
        windows: [{ kind: "session", used_percent: 55, window_minutes: 300 }],
      },
    });
    expect(single.rate_limits?.windows).toHaveLength(1);

    const emptySingle = RuntimeRateLimitsResponseSchema.parse({
      rate_limits: null,
    });
    expect(emptySingle.rate_limits).toBeNull();

    const wsRes = WorkspaceRuntimeRateLimitsResponseSchema.parse({
      rate_limits: {
        "rt-1": {
          plan_type: "pro",
          observed_at: "2026-12-28T12:00:00Z",
          windows: [],
        },
      },
    });
    expect(wsRes.rate_limits["rt-1"]?.plan_type).toBe("pro");
  });
});

describe("runtime-groups: Machines vs Cloud collapse & quota sheet", () => {
  it("toggles Machines and Cloud collapse state independently", () => {
    const s0 = INITIAL_RUNTIME_GROUP_COLLAPSED;
    const s1 = toggleRuntimeGroupCollapsed(s0, "machines");
    expect(s1).toEqual({ machines: true, cloud: false });
    const s2 = toggleRuntimeGroupCollapsed(s1, "cloud");
    expect(s2).toEqual({ machines: true, cloud: true });
    const s3 = toggleRuntimeGroupCollapsed(s2, "machines");
    expect(s3).toEqual({ machines: false, cloud: true });
  });

  it("partitions local/remote machines vs cloud services and sorts quotas", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    const runtimes: AgentRuntime[] = [
      makeRuntime({
        id: "rt-local",
        runtime_mode: "local",
        owner_id: "user-1",
        status: "online",
        last_seen_at: "2026-12-28T11:59:30Z",
      }),
      makeRuntime({
        id: "rt-cloud",
        daemon_id: "d-cloud",
        name: "cloud-box (claude)",
        runtime_mode: "cloud",
        owner_id: "user-2",
        status: "online",
        last_seen_at: "2026-12-28T11:59:30Z",
      }),
    ];
    const machines = buildRuntimeMachines(runtimes, {
      now,
      currentUserId: "user-1",
    });
    const groups = partitionRuntimeMachinesByGroup(machines);
    expect(groups.machines).toHaveLength(1);
    expect(groups.cloud).toHaveLength(1);

    const limits: Record<string, RuntimeRateLimits> = {
      "rt-local": {
        plan_type: "max",
        status: "allowed",
        observed_at: "2026-12-28T11:58:00Z",
        windows: [
          {
            kind: "session",
            status: "allowed",
            used_percent: 82,
            window_minutes: 300,
            resets_at: "2026-12-28T15:00:00Z",
          },
        ],
      },
      "rt-cloud": {
        plan_type: "pro",
        status: "allowed",
        observed_at: "2026-12-28T11:59:00Z",
        windows: [
          {
            kind: "weekly",
            status: "allowed",
            used_percent: 30,
            window_minutes: 10080,
            resets_at: "2027-01-01T00:00:00Z",
          },
        ],
      },
    };
    const quotas = partitionRuntimeQuotas(runtimes, limits, "user-1", now);
    expect(quotas.myOnline.map((e) => e.runtime.id)).toEqual(["rt-local"]);
    expect(quotas.shared.map((e) => e.runtime.id)).toEqual(["rt-cloud"]);
    expect(latestQuotaObservedAt([...quotas.myOnline, ...quotas.shared])).toBe(
      "2026-12-28T11:59:00Z",
    );
  });

  it("invalidates workspace & single runtime rate limits and subscribes to WS updates", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    invalidateRuntimeRateLimits(qc, "ws-1", "rt-1");
    expect(spy).toHaveBeenCalledWith({
      queryKey: runtimeRateLimitsKeys.workspace("ws-1"),
    });
    expect(spy).toHaveBeenCalledWith({
      queryKey: runtimeRateLimitsKeys.detail("ws-1", "rt-1"),
    });

    const presenceSrc = readFileSync(
      path.resolve(__dirname, "../data/realtime/use-presence-realtime.ts"),
      "utf8",
    );
    expect(presenceSrc).toContain("runtime:rate_limits_updated");
    expect(presenceSrc).toContain("invalidateRuntimeRateLimits");
  });
});
