/**
 * Workspace-level realtime WS subscriptions (iteration 330).
 *
 * Aligns mobile's realtime coverage with `web/main:packages/core/realtime/use-realtime-sync.ts`
 * for the workspace entity, installation, PR, property, skill, membership,
 * invitation, project-resource, and task-usage event families that were not
 * yet wired on mobile:
 *
 *   - `*_installation:*` (github, lark, slack, dingtalk, wecom, weixin,
 *     telegram) & `vcs_connection:*` → invalidates the matching integration
 *     query namespace via `ws.onAny` prefix dispatch (mirrors web lines 1238-1268).
 *   - `pull_request:linked|updated|unlinked` → invalidates linked PR caches.
 *   - `issue_metadata:changed` / `issue_properties:changed` → patches cached
 *     issue detail inline when present and invalidates detail (+ lists for
 *     properties so filtered views stay current).
 *   - `property:created|updated` → invalidates workspace custom properties.
 *   - `project_resource:created|updated|deleted` → invalidates project
 *     resources cache.
 *   - `skill:created|updated|deleted` → invalidates skills & agents caches
 *     (agent records embed skill summaries).
 *   - `member:added|updated|removed` → invalidates workspace members (+
 *     workspaces list on add/remove).
 *   - `invitation:created|accepted|declined|revoked` → invalidates both
 *     workspace invitations and personal pending invitations (+ members on
 *     accept).
 *   - `workspace:updated|deleted` → patches/removes the cached workspace row
 *     and invalidates `["workspaces"]`.
 *   - `task:owner_completed` → refreshes issue tasks/activeTasks & agent tasks.
 *   - `task:usage` → coalesced per-issue refresh (3s window) of tasks /
 *     activeTasks so live token counters update without storming requests.
 *
 * Split from `use-workspace-realtime.ts` (React shell) so the pure Node vitest
 * lane exercises every subscription directly.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Issue, Workspace } from "@multica/core/types";
import type { WSClient } from "@/data/realtime/ws-client";
import { issueKeys } from "@/data/queries/issue-keys";

export type WorkspaceRealtimeSocket = Pick<
  WSClient,
  "on" | "onAny" | "onReconnect"
>;

/** Coalescing window for repeated `task:usage` ticks per issue. */
export const TASK_USAGE_COALESCE_MS = 3000;

const INSTALLATION_PREFIX_TO_ROOT: Readonly<Record<string, string>> = {
  github_installation: "github",
  lark_installation: "lark",
  slack_installation: "slack",
  dingtalk_installation: "dingtalk",
  wecom_installation: "wecom",
  weixin_installation: "weixin",
  telegram_installation: "telegram",
  vcs_connection: "vcs",
};

function extractIssueId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { issue_id?: unknown; pull_request?: { issue_id?: unknown } };
  if (typeof p.issue_id === "string" && p.issue_id) return p.issue_id;
  if (
    p.pull_request &&
    typeof p.pull_request.issue_id === "string" &&
    p.pull_request.issue_id
  ) {
    return p.pull_request.issue_id;
  }
  return null;
}

function extractProjectId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as {
    project_id?: unknown;
    resource?: { project_id?: unknown };
  };
  if (typeof p.project_id === "string" && p.project_id) return p.project_id;
  if (
    p.resource &&
    typeof p.resource.project_id === "string" &&
    p.resource.project_id
  ) {
    return p.resource.project_id;
  }
  return null;
}

/**
 * Register workspace-level WS handlers and return their cleanup functions.
 */
export function planWorkspaceRealtimeSubscriptions(
  qc: QueryClient,
  ws: WorkspaceRealtimeSocket,
  wsId: string,
): (() => void)[] {
  const usageTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const scheduleTaskUsageRefresh = (issueId: string) => {
    if (usageTimers.has(issueId)) return;
    const timer = setTimeout(() => {
      usageTimers.delete(issueId);
      void qc.invalidateQueries({ queryKey: issueKeys.tasks(wsId, issueId) });
      void qc.invalidateQueries({
        queryKey: issueKeys.activeTasks(wsId, issueId),
      });
    }, TASK_USAGE_COALESCE_MS);
    usageTimers.set(issueId, timer);
  };

  const invalidatePullRequest = (payload: unknown) => {
    const issueId = extractIssueId(payload);
    if (issueId) {
      void qc.invalidateQueries({
        queryKey: ["github", "pull-requests", issueId],
      });
      void qc.invalidateQueries({ queryKey: issueKeys.detail(wsId, issueId) });
    } else {
      void qc.invalidateQueries({ queryKey: ["github", "pull-requests"] });
    }
    void qc.invalidateQueries({
      queryKey: ["github", "pull-requests", "summaries", wsId],
    });
  };

  const invalidateProjectResource = (payload: unknown) => {
    const projectId = extractProjectId(payload);
    if (projectId) {
      void qc.invalidateQueries({
        queryKey: ["projects", wsId, "resources", projectId],
      });
    } else {
      void qc.invalidateQueries({ queryKey: ["projects", wsId] });
    }
  };

  const invalidateSkillsAndAgents = () => {
    void qc.invalidateQueries({ queryKey: ["skills", wsId] });
    void qc.invalidateQueries({ queryKey: ["agents", wsId] });
  };

  const invalidateInvitations = () => {
    void qc.invalidateQueries({ queryKey: ["invitations", wsId] });
    void qc.invalidateQueries({ queryKey: ["invitations"] });
  };

  const invalidateSquads = () => {
    void qc.invalidateQueries({ queryKey: ["squads", wsId] });
  };

  const invalidateInvolvedSquads = () => {
    void qc.invalidateQueries({ queryKey: ["squads", wsId, "involved"] });
  };

  const invalidateLabels = () => {
    void qc.invalidateQueries({ queryKey: ["labels", wsId] });
    void qc.invalidateQueries({ queryKey: issueKeys.all(wsId) });
    void qc.invalidateQueries({ queryKey: ["agents", wsId] });
    void qc.invalidateQueries({ queryKey: ["skills", wsId] });
  };

  const invalidateGitHubInstallations = () => {
    void qc.invalidateQueries({ queryKey: ["github", wsId] });
  };

  return [
    // ── Channel installations & VCS connections (prefix dispatch) ─────────
    ws.onAny((msg) => {
      // `github_installation:created` and `github_installation:deleted` are
      // explicitly subscribed below; skip them here to avoid double invalidation.
      if (
        msg.type === "github_installation:created" ||
        msg.type === "github_installation:deleted"
      ) {
        return;
      }
      // Agent lifecycle updates (including server-emitted `agent:updated` /
      // `agent:deleted` outside the narrow WS union) can change which squads
      // the viewer's owned agents lead or belong to.
      if (
        (msg.type as string) === "agent:updated" ||
        (msg.type as string) === "agent:deleted"
      ) {
        invalidateInvolvedSquads();
        void qc.invalidateQueries({ queryKey: ["agents", wsId] });
        return;
      }
      const colonIdx = msg.type.indexOf(":");
      if (colonIdx <= 0) return;
      const prefix = msg.type.slice(0, colonIdx);
      const rootKey = INSTALLATION_PREFIX_TO_ROOT[prefix];
      if (!rootKey) return;
      void qc.invalidateQueries({ queryKey: [rootKey, wsId] });
    }),

    // ── Explicit GitHub App installation lifecycle ────────────────────────
    ws.on("github_installation:created", invalidateGitHubInstallations),
    ws.on("github_installation:deleted", invalidateGitHubInstallations),

    // ── Squads (delete also transfers assignees → refresh issues) ─────────
    ws.on("squad:created", invalidateSquads),
    ws.on("squad:updated", invalidateSquads),
    ws.on("squad:deleted", () => {
      invalidateSquads();
      void qc.invalidateQueries({ queryKey: issueKeys.all(wsId) });
    }),

    // ── Agent lifecycle → refresh involved squad membership ───────────────
    ws.on("agent:created", invalidateInvolvedSquads),
    ws.on("agent:archived", invalidateInvolvedSquads),
    ws.on("agent:restored", invalidateInvolvedSquads),

    // ── Labels (scoped across issues, agents, and skills) ─────────────────
    ws.on("label:created", invalidateLabels),
    ws.on("label:updated", invalidateLabels),
    ws.on("label:deleted", invalidateLabels),

    // ── Issue status catalog & workflows (MUL-6458: never storm issue lists)
    ws.on("issue_status:changed", () => {
      void qc.invalidateQueries({ queryKey: ["issue-statuses", wsId] });
      void qc.invalidateQueries({ queryKey: ["issue-workflows", wsId] });
    }),
    ws.on("issue_workflow:changed", () => {
      void qc.invalidateQueries({ queryKey: ["issue-workflows", wsId] });
    }),

    // ── Saved views & view-bar preferences ────────────────────────────────
    ws.on("issue_view:changed", () => {
      void qc.invalidateQueries({ queryKey: ["issue-views", wsId] });
    }),
    ws.on("issue_view_preference:changed", () => {
      void qc.invalidateQueries({
        queryKey: ["issue-view-prefs", wsId],
        predicate: (query) =>
          qc.isMutating({ mutationKey: query.queryKey, exact: true }) === 0,
      });
    }),

    // ── Private project membership changes (MUL-8472) ─────────────────────
    ws.on("project:members_changed", (payload) => {
      const projectId = extractProjectId(payload);
      if (projectId) {
        void qc.invalidateQueries({
          queryKey: ["projects", wsId, "members", projectId],
        });
        void qc.invalidateQueries({
          queryKey: ["projects", wsId, "detail", projectId],
        });
      }
      void qc.invalidateQueries({ queryKey: ["projects", wsId, "list"] });
      void qc.invalidateQueries({
        queryKey: ["projects", wsId, "private-overview"],
      });
    }),

    // ── Pull requests linked to issues ────────────────────────────────────
    ws.on("pull_request:linked", invalidatePullRequest),
    ws.on("pull_request:updated", invalidatePullRequest),
    ws.on("pull_request:unlinked", invalidatePullRequest),

    // ── Issue metadata & custom properties ────────────────────────────────
    ws.on("issue_metadata:changed", (payload) => {
      if (!payload?.issue_id) return;
      const detailKey = issueKeys.detail(wsId, payload.issue_id);
      const existing = qc.getQueryData<Issue>(detailKey);
      if (existing && payload.metadata) {
        qc.setQueryData<Issue>(detailKey, {
          ...existing,
          metadata: payload.metadata,
        });
      }
      void qc.invalidateQueries({ queryKey: detailKey });
    }),
    ws.on("issue_properties:changed", (payload) => {
      if (!payload?.issue_id) return;
      const detailKey = issueKeys.detail(wsId, payload.issue_id);
      const existing = qc.getQueryData<Issue>(detailKey);
      if (existing && payload.properties) {
        qc.setQueryData<Issue>(detailKey, {
          ...existing,
          properties: payload.properties,
        });
      }
      void qc.invalidateQueries({ queryKey: detailKey });
      void qc.invalidateQueries({ queryKey: issueKeys.list(wsId) });
    }),
    ws.on("property:created", () => {
      void qc.invalidateQueries({ queryKey: ["properties", wsId] });
    }),
    ws.on("property:updated", () => {
      void qc.invalidateQueries({ queryKey: ["properties", wsId] });
    }),

    // ── Project resources ─────────────────────────────────────────────────
    ws.on("project_resource:created", invalidateProjectResource),
    ws.on("project_resource:updated", invalidateProjectResource),
    ws.on("project_resource:deleted", invalidateProjectResource),

    // ── Skills (also invalidate agents because agents embed skill summaries)
    ws.on("skill:created", invalidateSkillsAndAgents),
    ws.on("skill:updated", invalidateSkillsAndAgents),
    ws.on("skill:deleted", invalidateSkillsAndAgents),

    // ── Workspace members & invitations ───────────────────────────────────
    ws.on("member:added", () => {
      void qc.invalidateQueries({ queryKey: ["members", wsId] });
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    }),
    ws.on("member:updated", () => {
      void qc.invalidateQueries({ queryKey: ["members", wsId] });
    }),
    ws.on("member:removed", () => {
      void qc.invalidateQueries({ queryKey: ["members", wsId] });
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    }),
    ws.on("invitation:created", invalidateInvitations),
    ws.on("invitation:accepted", () => {
      invalidateInvitations();
      void qc.invalidateQueries({ queryKey: ["members", wsId] });
    }),
    ws.on("invitation:declined", invalidateInvitations),
    ws.on("invitation:revoked", invalidateInvitations),

    // ── Workspace lifecycle ───────────────────────────────────────────────
    ws.on("workspace:updated", (payload) => {
      if (payload?.workspace) {
        qc.setQueryData<Workspace[]>(["workspaces"], (old) =>
          old
            ? old.map((w) =>
                w.id === payload.workspace.id ? payload.workspace : w,
              )
            : old,
        );
      }
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    }),
    ws.on("workspace:deleted", (payload) => {
      if (payload?.workspace_id) {
        qc.setQueryData<Workspace[]>(["workspaces"], (old) =>
          old ? old.filter((w) => w.id !== payload.workspace_id) : old,
        );
      }
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    }),

    // ── Task completion attribution & live usage ticks ────────────────────
    ws.on("task:owner_completed", (payload) => {
      if (payload?.issue_id) {
        void qc.invalidateQueries({
          queryKey: issueKeys.tasks(wsId, payload.issue_id),
        });
        void qc.invalidateQueries({
          queryKey: issueKeys.activeTasks(wsId, payload.issue_id),
        });
      }
      void qc.invalidateQueries({ queryKey: ["agent-tasks", wsId] });
    }),
    ws.on("task:usage", (payload) => {
      if (!payload?.issue_id) return;
      scheduleTaskUsageRefresh(payload.issue_id);
    }),

    // ── Reconnect catch-up ────────────────────────────────────────────────
    ws.onReconnect(() => {
      for (const rootKey of Object.values(INSTALLATION_PREFIX_TO_ROOT)) {
        void qc.invalidateQueries({ queryKey: [rootKey, wsId] });
      }
      void qc.invalidateQueries({
        queryKey: ["github", "pull-requests", "summaries", wsId],
      });
      void qc.invalidateQueries({ queryKey: ["squads", wsId] });
      void qc.invalidateQueries({ queryKey: ["labels", wsId] });
      void qc.invalidateQueries({ queryKey: ["issue-statuses", wsId] });
      void qc.invalidateQueries({ queryKey: ["issue-workflows", wsId] });
      void qc.invalidateQueries({ queryKey: ["issue-views", wsId] });
      void qc.invalidateQueries({ queryKey: ["issue-view-prefs", wsId] });
      void qc.invalidateQueries({ queryKey: ["properties", wsId] });
      void qc.invalidateQueries({ queryKey: ["skills", wsId] });
      void qc.invalidateQueries({ queryKey: ["members", wsId] });
      void qc.invalidateQueries({ queryKey: ["invitations", wsId] });
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    }),

    // ── Cleanup pending usage timers on unmount ───────────────────────────
    () => {
      for (const timer of usageTimers.values()) {
        clearTimeout(timer);
      }
      usageTimers.clear();
    },
  ];
}
