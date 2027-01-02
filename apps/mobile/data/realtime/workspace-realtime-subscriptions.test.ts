import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { Issue, WSMessage, Workspace, WSEventType } from "@multica/core/types";
import { issueKeys } from "@/data/queries/issue-keys";
import { chatKeys } from "@/data/queries/chat";
import { planChatSessionsSubscriptions } from "./chat-sessions-subscriptions";
import {
  TASK_USAGE_COALESCE_MS,
  planWorkspaceRealtimeSubscriptions,
  type WorkspaceRealtimeSocket,
} from "./workspace-realtime-subscriptions";

vi.mock("@/data/api", () => ({ api: {} }));

const WS_ID = "ws-330";

function createFakeSocket() {
  const typed = new Map<string, ((payload: unknown) => void)[]>();
  const anyHandlers: ((msg: WSMessage) => void)[] = [];
  const reconnectHandlers: (() => void)[] = [];

  const socket: WorkspaceRealtimeSocket = {
    on(event, handler) {
      const list = typed.get(event) ?? [];
      list.push(handler as (payload: unknown) => void);
      typed.set(event, list);
      return () => {
        const cur = typed.get(event);
        if (!cur) return;
        const idx = cur.indexOf(handler as (payload: unknown) => void);
        if (idx >= 0) cur.splice(idx, 1);
      };
    },
    onAny(handler) {
      anyHandlers.push(handler);
      return () => {
        const idx = anyHandlers.indexOf(handler);
        if (idx >= 0) anyHandlers.splice(idx, 1);
      };
    },
    onReconnect(cb) {
      reconnectHandlers.push(cb);
      return () => {
        const idx = reconnectHandlers.indexOf(cb);
        if (idx >= 0) reconnectHandlers.splice(idx, 1);
      };
    },
  };

  const emit = (type: string, payload: unknown = {}) => {
    for (const h of typed.get(type) ?? []) h(payload);
    for (const h of anyHandlers) {
      h({ type: type as WSEventType, payload });
    }
  };

  const triggerReconnect = () => {
    for (const cb of reconnectHandlers) cb();
  };

  return { socket, emit, triggerReconnect };
}

describe("planWorkspaceRealtimeSubscriptions", () => {
  let qc: QueryClient;
  let unsubs: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    unsubs = [];
  });

  afterEach(() => {
    for (const u of unsubs) u();
    qc.clear();
    vi.useRealTimers();
  });

  it("invalidates all 7 channel installation namespaces and vcs_connection on *_installation:* events", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    const cases: Array<[string, string]> = [
      ["github_installation:created", "github"],
      ["github_installation:deleted", "github"],
      ["lark_installation:created", "lark"],
      ["lark_installation:revoked", "lark"],
      ["slack_installation:created", "slack"],
      ["dingtalk_installation:binding_updated", "dingtalk"],
      ["wecom_installation:created", "wecom"],
      ["weixin_installation:created", "weixin"],
      ["weixin_installation:revoked", "weixin"],
      ["telegram_installation:created", "telegram"],
      ["telegram_installation:revoked", "telegram"],
      ["vcs_connection:created", "vcs"],
      ["vcs_connection:deleted", "vcs"],
    ];

    for (const [event, rootKey] of cases) {
      invalidateSpy.mockClear();
      emit(event, {});
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [rootKey, WS_ID],
      });
    }
  });

  it("handles pull_request:linked|updated|unlinked and project_resource:created|updated|deleted", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    for (const ev of [
      "pull_request:linked",
      "pull_request:updated",
      "pull_request:unlinked",
    ]) {
      invalidateSpy.mockClear();
      emit(ev, { issue_id: "iss-1" });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["github", "pull-requests", "iss-1"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: issueKeys.detail(WS_ID, "iss-1"),
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["github", "pull-requests", "summaries", WS_ID],
      });
    }

    for (const ev of ["agent:created", "agent:updated", "agent:deleted"]) {
      invalidateSpy.mockClear();
      emit(ev, {});
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["squads", WS_ID, "involved"],
      });
    }

    for (const ev of [
      "project_resource:created",
      "project_resource:updated",
      "project_resource:deleted",
    ]) {
      invalidateSpy.mockClear();
      emit(ev, { project_id: "proj-1" });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["projects", WS_ID, "resources", "proj-1"],
      });
    }
  });

  it("patches issue_metadata:changed & issue_properties:changed inline and invalidates properties on property:created|updated", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    const detailKey = issueKeys.detail(WS_ID, "iss-2");
    qc.setQueryData<Issue>(detailKey, {
      id: "iss-2",
      metadata: { old: true },
      properties: {},
    } as unknown as Issue);

    emit("issue_metadata:changed", {
      issue_id: "iss-2",
      metadata: { env: "prod" },
    });
    expect(qc.getQueryData<Issue>(detailKey)?.metadata).toEqual({
      env: "prod",
    });

    emit("issue_properties:changed", {
      issue_id: "iss-2",
      properties: { severity: "high" },
    });
    expect(qc.getQueryData<Issue>(detailKey)?.properties).toEqual({
      severity: "high",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: issueKeys.list(WS_ID),
    });

    invalidateSpy.mockClear();
    emit("property:created", {});
    emit("property:updated", {});
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["properties", WS_ID],
    });
  });

  it("invalidates skills+agents, members, invitations, and patches workspace:updated|deleted", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    emit("skill:updated", {});
    emit("skill:deleted", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["skills", WS_ID] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["agents", WS_ID] });

    invalidateSpy.mockClear();
    emit("member:added", {});
    emit("member:removed", {});
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["members", WS_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["workspaces"] });

    invalidateSpy.mockClear();
    emit("invitation:created", {});
    emit("invitation:accepted", {});
    emit("invitation:declined", {});
    emit("invitation:revoked", {});
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["invitations", WS_ID],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["invitations"] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["members", WS_ID],
    });

    qc.setQueryData<Workspace[]>(["workspaces"], [
      { id: WS_ID, name: "Old Name", slug: "ws" } as Workspace,
      { id: "ws-other", name: "Other", slug: "other" } as Workspace,
    ]);
    emit("workspace:updated", {
      workspace: { id: WS_ID, name: "New Name", slug: "ws" },
    });
    expect(
      qc.getQueryData<Workspace[]>(["workspaces"])?.find((w) => w.id === WS_ID)
        ?.name,
    ).toBe("New Name");

    emit("workspace:deleted", { workspace_id: WS_ID });
    expect(
      qc.getQueryData<Workspace[]>(["workspaces"])?.map((w) => w.id),
    ).toEqual(["ws-other"]);
  });

  it("handles task:owner_completed immediately and coalesces task:usage bursts per issue", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    emit("task:owner_completed", {
      task_id: "t1",
      agent_id: "a1",
      issue_id: "iss-9",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: issueKeys.tasks(WS_ID, "iss-9"),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["agent-tasks", WS_ID],
    });

    invalidateSpy.mockClear();
    // Fire 5 rapid task:usage ticks — must coalesce into ONE refresh after 3s
    for (let i = 0; i < 5; i++) {
      emit("task:usage", { task_id: "t1", issue_id: "iss-9" });
    }
    expect(invalidateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(TASK_USAGE_COALESCE_MS);
    expect(invalidateSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: issueKeys.tasks(WS_ID, "iss-9"),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: issueKeys.activeTasks(WS_ID, "iss-9"),
    });
  });

  it("handles chat:session_created in planChatSessionsSubscriptions with cancel-before-invalidate", async () => {
    const { socket, emit } = createFakeSocket();
    const cancelSpy = vi.spyOn(qc, "cancelQueries");
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planChatSessionsSubscriptions(qc, socket, WS_ID);

    // Other workspace ignored
    emit("chat:session_created", {
      workspace_id: "ws-other",
      chat_session_id: "s-other",
    });
    expect(cancelSpy).not.toHaveBeenCalled();

    // Active workspace cancels in-flight fetch then invalidates sessions
    emit("chat:session_created", {
      workspace_id: WS_ID,
      chat_session_id: "s-new",
    });
    expect(cancelSpy).toHaveBeenCalledWith({
      queryKey: chatKeys.sessions(WS_ID),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: chatKeys.sessions(WS_ID),
    });
  });

  it("handles iter333 workspace events: squad, label, issue_status (no issue storm), issue_workflow, issue_view, issue_view_preference, github_installation, and project:members_changed", () => {
    const { socket, emit } = createFakeSocket();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    unsubs = planWorkspaceRealtimeSubscriptions(qc, socket, WS_ID);

    // squad:created / squad:updated → squads only; squad:deleted → squads + issues
    emit("squad:created", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["squads", WS_ID] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: issueKeys.all(WS_ID) });

    invalidateSpy.mockClear();
    emit("squad:updated", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["squads", WS_ID] });

    invalidateSpy.mockClear();
    emit("squad:deleted", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["squads", WS_ID] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: issueKeys.all(WS_ID) });

    // label:created / updated / deleted → labels, issues, agents, skills
    for (const ev of ["label:created", "label:updated", "label:deleted"]) {
      invalidateSpy.mockClear();
      emit(ev, {});
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["labels", WS_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: issueKeys.all(WS_ID) });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["agents", WS_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["skills", WS_ID] });
    }

    // issue_status:changed → statuses + workflows ONLY (never storm issue lists)
    invalidateSpy.mockClear();
    emit("issue_status:changed", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["issue-statuses", WS_ID] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["issue-workflows", WS_ID] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: issueKeys.all(WS_ID) });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: issueKeys.list(WS_ID) });

    // issue_workflow:changed
    invalidateSpy.mockClear();
    emit("issue_workflow:changed", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["issue-workflows", WS_ID] });

    // issue_view:changed & issue_view_preference:changed
    invalidateSpy.mockClear();
    emit("issue_view:changed", {});
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["issue-views", WS_ID] });

    invalidateSpy.mockClear();
    emit("issue_view_preference:changed", {});
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: ["issue-view-prefs", WS_ID],
        predicate: expect.any(Function),
      }),
    );

    // github_installation:created|deleted fire exactly once (no double invalidation)
    for (const ev of ["github_installation:created", "github_installation:deleted"]) {
      invalidateSpy.mockClear();
      emit(ev, {});
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["github", WS_ID] });
    }

    // project:members_changed → project members, project detail, list, privateOverview
    invalidateSpy.mockClear();
    emit("project:members_changed", { project_id: "proj-42" });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["projects", WS_ID, "members", "proj-42"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["projects", WS_ID, "detail", "proj-42"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["projects", WS_ID, "list"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["projects", WS_ID, "private-overview"],
    });
  });
});
