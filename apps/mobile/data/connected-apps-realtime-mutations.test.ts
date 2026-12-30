import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { AgentApp, AppsOverview } from "@multica/core/types";
import { ApiError } from "./api-error";
import {
  applyOptimisticAgentApps,
  connectedAppsKeys,
  handleAppCallCreated,
  handleAppRequestChanged,
  rollbackOptimisticAgentApps,
} from "./realtime/connected-apps-ws-updaters";
import {
  isComposioAvailableState,
  isFeatureLockedError,
} from "@/lib/connected-apps";

describe("Connected Apps realtime invalidation, optimistic mutations & availability gating", () => {
  it("handleAppRequestChanged invalidates requests, targeted issue/chat requests, and overview", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");

    handleAppRequestChanged(qc, "ws-1", {
      request_id: "req-1",
      issue_id: "issue-9",
      chat_session_id: "chat-7",
      status: "approved",
    });

    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(connectedAppsKeys.requests("ws-1"));
    expect(keys).toContainEqual(
      connectedAppsKeys.issueRequests("ws-1", "issue-9"),
    );
    expect(keys).toContainEqual(
      connectedAppsKeys.chatRequests("ws-1", "chat-7"),
    );
    expect(keys).toContainEqual(connectedAppsKeys.overview("ws-1"));

    // No-op when workspace id is missing
    spy.mockClear();
    handleAppRequestChanged(qc, null, { request_id: "req-2" });
    expect(spy).not.toHaveBeenCalled();

    // app_call:created invalidates calls and issue-specific calls
    handleAppCallCreated(qc, "ws-1", { issue_id: "issue-9" });
    const callKeys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(callKeys).toContainEqual(connectedAppsKeys.calls("ws-1"));
    expect(callKeys).toContainEqual(
      connectedAppsKeys.issueCalls("ws-1", "issue-9"),
    );
  });

  it("applyOptimisticAgentApps updates one agent without clobbering others and rolls back cleanly per-agent", () => {
    const qc = new QueryClient();
    const wsId = "ws-1";
    const initialOverview: AppsOverview = {
      catalog_mode: "all",
      allowed_toolkits: [],
      can_manage: true,
      team: [],
      personal: [],
      agent_apps: [
        {
          agent_id: "agent-a",
          toolkit_slug: "github",
          account_scope: "team",
          level: "write",
        },
        {
          agent_id: "agent-b",
          toolkit_slug: "slack",
          account_scope: "personal",
          level: "read",
        },
      ],
      team_requests: [],
    };
    const initialAgentA: AgentApp[] = [
      {
        agent_id: "agent-a",
        toolkit_slug: "github",
        account_scope: "team",
        level: "write",
      },
    ];

    qc.setQueryData(connectedAppsKeys.overview(wsId), initialOverview);
    qc.setQueryData(connectedAppsKeys.agentApps(wsId, "agent-a"), initialAgentA);

    // Optimistically update agent-a
    const prevA = applyOptimisticAgentApps(qc, wsId, "agent-a", {
      apps: [
        { toolkit_slug: "github", account_scope: "personal", level: "read" },
        { toolkit_slug: "feishu", account_scope: "personal", level: "write" },
      ],
    });

    // Concurrently update agent-b (succeeds!)
    applyOptimisticAgentApps(qc, wsId, "agent-b", {
      apps: [
        { toolkit_slug: "slack", account_scope: "personal", level: "write" },
      ],
    });

    expect(
      qc.getQueryData<AgentApp[]>(connectedAppsKeys.agentApps(wsId, "agent-a")),
    ).toHaveLength(2);
    expect(
      qc
        .getQueryData<AppsOverview>(connectedAppsKeys.overview(wsId))
        ?.agent_apps.filter((a) => a.agent_id === "agent-a"),
    ).toHaveLength(2);

    // Roll back ONLY agent-a on failure; agent-b's optimistic state MUST remain intact
    rollbackOptimisticAgentApps(qc, wsId, "agent-a", prevA);

    expect(
      qc.getQueryData<AgentApp[]>(connectedAppsKeys.agentApps(wsId, "agent-a")),
    ).toEqual(initialAgentA);

    const overviewAfter = qc.getQueryData<AppsOverview>(
      connectedAppsKeys.overview(wsId),
    );
    expect(
      overviewAfter?.agent_apps.filter((a) => a.agent_id === "agent-a"),
    ).toEqual(initialAgentA);
    expect(
      overviewAfter?.agent_apps.filter((a) => a.agent_id === "agent-b"),
    ).toEqual([
      {
        agent_id: "agent-b",
        toolkit_slug: "slack",
        account_scope: "personal",
        level: "write",
      },
    ]);
  });

  it("gates useComposioAvailable: transient errors stay visible, 503 or composio_not_configured or flag off hides", () => {
    expect(isComposioAvailableState(false, null)).toBe(false);
    expect(isComposioAvailableState(true, null)).toBe(true);
    // Transient network error or HTTP 500 must NOT hide Connected Apps
    expect(isComposioAvailableState(true, new Error("Network timeout"))).toBe(
      true,
    );
    expect(isComposioAvailableState(true, new ApiError("Server error", 500))).toBe(
      true,
    );
    // Explicit 503 or composio_not_configured hides Connected Apps
    expect(
      isComposioAvailableState(true, new ApiError("Service unavailable", 503)),
    ).toBe(false);
    expect(
      isComposioAvailableState(
        true,
        new ApiError("Not configured", 400, {
          code: "composio_not_configured",
        }),
      ),
    ).toBe(false);

    // Paid feature lock error detection
    expect(
      isFeatureLockedError(
        new ApiError("Locked", 403, { code: "feature_locked" }),
      ),
    ).toBe(true);
    expect(
      isFeatureLockedError(new ApiError("Forbidden", 403, { code: "other" })),
    ).toBe(false);
    expect(
      isFeatureLockedError(
        new ApiError("Locked", 402, { code: "feature_locked" }),
      ),
    ).toBe(false);
  });
});
