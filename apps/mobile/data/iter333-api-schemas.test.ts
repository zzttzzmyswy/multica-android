import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-error";
import {
  ActiveRuntimeUpdateResponseSchema,
  AgentAvatarSuggestionSchema,
  BatchUpdateAgentEnvResponseSchema,
  InboxDeleteSchema,
  InboxReadSchema,
  IssueWakeupSummaryRowSchema,
  PausedWakeupSchema,
  RuntimeRestartSchema,
  UNCONFIRMED_BATCH_AGENT_ENV,
} from "./schemas";
import { nextIssueInboxReadDecision } from "@/lib/issue-inbox-read-state";
import { issueKeys } from "./queries/issue-keys";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    exists = false;
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`;
    }
  },
  Directory: class {
    uri: string;
    exists = false;
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`;
    }
    create() {
      this.exists = true;
    }
    delete() {
      this.exists = false;
    }
  },
  Paths: {
    document: { uri: "file:///doc" },
    cache: { uri: "file:///cache" },
  },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

vi.mock("@/data/workspace-store", () => ({
  useWorkspaceStore: (selector: (s: { currentWorkspaceId: string }) => unknown) =>
    selector({ currentWorkspaceId: "ws-1" }),
}));

type ApiClient = typeof import("./api").api;
type UndoUnsubscribeFn = typeof import("./mutations/inbox").undoUnsubscribeArchiveInbox;
type InboxKeys = typeof import("./queries/inbox").inboxKeys;
type SubscribedIssueKeys = typeof import("./queries/subscribed-issues").subscribedIssueKeys;
let api: ApiClient;
let undoUnsubscribeArchiveInbox: UndoUnsubscribeFn;
let inboxKeys: InboxKeys;
let subscribedIssueKeys: SubscribedIssueKeys;

beforeAll(async () => {
  ({ api } = await import("./api"));
  ({ undoUnsubscribeArchiveInbox } = await import("./mutations/inbox"));
  ({ inboxKeys } = await import("./queries/inbox"));
  ({ subscribedIssueKeys } = await import("./queries/subscribed-issues"));
});

function fetchSpy() {
  return vi.spyOn(
    api as unknown as { fetch: (...args: unknown[]) => Promise<unknown> },
    "fetch",
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("iter333 Zod schemas", () => {
  it("validates AgentAvatarSuggestionSchema and BatchUpdateAgentEnvResponseSchema", () => {
    expect(
      AgentAvatarSuggestionSchema.parse({
        avatar_url: "/api/agent-avatars/v1/7.png",
      }),
    ).toEqual({ avatar_url: "/api/agent-avatars/v1/7.png" });
    expect(
      AgentAvatarSuggestionSchema.safeParse({
        avatar_url: "https://evil.example/x.png",
      }).success,
    ).toBe(false);

    const parsed = BatchUpdateAgentEnvResponseSchema.parse({
      dry_run: true,
      results: [
        { agent_id: "a1", status: "updated", added: ["K1"] },
        { agent_id: "a2", status: "future_status", reason: "forbidden" },
      ],
    });
    expect(parsed).toEqual({
      dry_run: true,
      results: [
        {
          agent_id: "a1",
          status: "updated",
          added: ["K1"],
          overwritten: [],
          removed: [],
        },
        {
          agent_id: "a2",
          status: "skipped",
          reason: "forbidden",
          added: [],
          overwritten: [],
          removed: [],
        },
      ],
    });
  });

  it("validates ActiveRuntimeUpdateResponseSchema and RuntimeRestartSchema", () => {
    expect(
      ActiveRuntimeUpdateResponseSchema.parse({
        update: {
          id: "upd-1",
          runtime_id: "rt-1",
          status: "scheduled",
          target_version: "v0.18.0",
          active_tasks: 2,
          cancellable: true,
        },
      }).update,
    ).toMatchObject({
      id: "upd-1",
      status: "scheduled",
      active_tasks: 2,
      cancellable: true,
    });

    const restart = RuntimeRestartSchema.parse({
      instance: { id: "inst-1", profile: "default_1", pid: 4321, active_tasks: 1 },
      ambiguous: false,
      operation: {
        id: "0123456789abcdef0123456789abcdef",
        status: "queued",
        source: { id: "inst-1", profile: "", pid: 4321, active_tasks: 1 },
        updated_at: "2027-01-01T00:00:00Z",
      },
    });
    expect(restart.operation?.status).toBe("queued");
    expect(restart.instance?.pid).toBe(4321);
  });

  it("validates PausedWakeupSchema, IssueWakeupSummaryRowSchema, InboxReadSchema, and InboxDeleteSchema", () => {
    expect(
      PausedWakeupSchema.parse({
        issue_id: "i-1",
        id: "w-1",
        agent_id: "a-1",
        paused_reason: "loop",
      }),
    ).toEqual({
      issue_id: "i-1",
      id: "w-1",
      agent_id: "a-1",
      paused_reason: "loop",
    });

    expect(
      IssueWakeupSummaryRowSchema.parse({
        id: "w-1",
        issue_id: "i-1",
        agent_id: "a-1",
        agent_name: "Bot",
        kind: "event",
        mode: "once",
        event_types: ["comment:created"],
        filter_task_id: null,
        interval_seconds: null,
        cron_expression: null,
        timezone: "UTC",
        next_fire_at: null,
        active_count: 2,
        event_count: 1,
      }),
    ).toMatchObject({ active_count: 2, event_count: 1 });

    expect(InboxReadSchema.parse({ count: 3 })).toEqual({ count: 3 });
    expect(InboxDeleteSchema.parse({ count: 1 })).toEqual({ count: 1 });
  });
});

describe("iter333 ApiClient methods", () => {
  it("suggestAgentAvatar returns path and degrades 404 to null", async () => {
    fetchSpy().mockResolvedValueOnce({
      avatar_url: "/api/agent-avatars/v1/9.png",
    });
    await expect(api.suggestAgentAvatar()).resolves.toBe(
      "/api/agent-avatars/v1/9.png",
    );

    fetchSpy().mockRejectedValueOnce(new ApiError("not found", 404));
    await expect(api.suggestAgentAvatar()).resolves.toBeNull();
  });

  it("batchUpdateAgentEnv POSTs /api/agents/env/batch and degrades unparseable response to unconfirmed", async () => {
    const spy = fetchSpy().mockResolvedValueOnce({
      dry_run: true,
      results: [{ agent_id: "a1", status: "updated", added: ["FOO"] }],
    });
    const res = await api.batchUpdateAgentEnv({
      agent_ids: ["a1"],
      set: { FOO: "" },
      dry_run: true,
    });
    expect(spy).toHaveBeenCalledWith(
      "/api/agents/env/batch",
      expect.objectContaining({ method: "POST" }),
    );
    expect(res.results[0]?.added).toEqual(["FOO"]);

    fetchSpy().mockResolvedValueOnce({ garbage: true });
    await expect(
      api.batchUpdateAgentEnv({ agent_ids: ["a1"], unset: ["FOO"] }),
    ).resolves.toEqual(UNCONFIRMED_BATCH_AGENT_ENV);
  });

  it("getActiveUpdate, cancelUpdate, runtimeRestart, and ensureRuntimeCLITool hit exact endpoints", async () => {
    const spy = fetchSpy()
      .mockResolvedValueOnce({ update: null })
      .mockResolvedValueOnce({
        id: "upd-1",
        runtime_id: "rt-1",
        status: "cancelled",
        target_version: "v0.18.0",
      })
      .mockResolvedValueOnce({ instance: null, ambiguous: false, operation: null })
      .mockResolvedValueOnce({ instance: null, ambiguous: false, operation: null })
      .mockResolvedValueOnce({ instance: null, ambiguous: false, operation: null })
      .mockResolvedValueOnce({ status: "queued" });

    await expect(api.getActiveUpdate("rt-1")).resolves.toBeNull();
    expect(spy).toHaveBeenNthCalledWith(1, "/api/runtimes/rt-1/update");

    await expect(api.cancelUpdate("rt-1", "upd-1")).resolves.toMatchObject({
      status: "cancelled",
    });
    expect(spy).toHaveBeenNthCalledWith(
      2,
      "/api/runtimes/rt-1/update/upd-1/cancel",
      { method: "POST" },
    );

    await api.runtimeRestart("rt-1");
    expect(spy).toHaveBeenNthCalledWith(3, "/api/runtimes/rt-1/restart", undefined);

    await api.runtimeRestart("rt-1", { instance_id: "i1", previous_id: "" });
    expect(spy).toHaveBeenNthCalledWith(4, "/api/runtimes/rt-1/restart", {
      method: "POST",
      body: JSON.stringify({ instance_id: "i1", previous_id: "" }),
    });

    await api.runtimeRestart("rt-1", { cancel: "0123456789abcdef0123456789abcdef" });
    expect(spy).toHaveBeenNthCalledWith(
      5,
      "/api/runtimes/rt-1/restart/0123456789abcdef0123456789abcdef/cancel",
      { method: "POST", body: undefined },
    );

    await expect(api.ensureRuntimeCLITool("rt-1", "lark-cli")).resolves.toEqual({
      status: "queued",
    });
    expect(spy).toHaveBeenNthCalledWith(
      6,
      "/api/runtimes/rt-1/cli-tools/lark-cli/ensure",
      { method: "POST" },
    );
  });

  it("wires unsubscribe undo, paused wakeups, wakeup summaries, restore, retry-source-context, deleteInbox, and markIssueInboxRead", async () => {
    const spy = fetchSpy()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ issue_id: "i-1", id: "w-1", agent_id: "a-1", paused_reason: "rate" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        id: "t-1",
        workspace_id: "ws-1",
        agent_id: "a-1",
        runtime_id: "rt-1",
        issue_id: null,
        status: "queued",
        priority: 0,
        created_at: "2027-01-01T00:00:00Z",
        updated_at: "2027-01-01T00:00:00Z",
      })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 2 });

    await api.undoUnsubscribeFromIssue("i-1");
    expect(spy).toHaveBeenNthCalledWith(1, "/api/issues/i-1/unsubscribe/undo", {
      method: "POST",
    });

    const paused = await api.listPausedWakeups();
    expect(paused).toHaveLength(1);
    expect(paused[0]?.paused_reason).toBe("rate");

    await expect(api.listIssueWakeupSummaries()).resolves.toEqual([]);

    await api.restoreIssueWakeup("i-1", "w-1", { revision: 3 });
    expect(spy).toHaveBeenNthCalledWith(
      4,
      "/api/issues/i-1/wakeups/w-1/restore",
      { method: "POST", body: JSON.stringify({ revision: 3 }) },
    );

    const retried = await api.retrySourceContextQuickCreate("t-1");
    expect(retried.id).toBe("t-1");
    expect(spy).toHaveBeenNthCalledWith(
      5,
      "/api/tasks/t-1/retry-source-context",
      { method: "POST" },
    );

    await expect(api.deleteInbox("in-1")).resolves.toEqual({ count: 1 });
    expect(spy).toHaveBeenNthCalledWith(6, "/api/inbox/in-1", {
      method: "DELETE",
    });

    await expect(api.markIssueInboxRead("i-1")).resolves.toEqual({ count: 2 });
    expect(spy).toHaveBeenNthCalledWith(7, "/api/inbox/issues/i-1/read", {
      method: "POST",
    });
  });

  it("undoUnsubscribeArchiveInbox calls undo then unarchive and invalidates caches", async () => {
    const calls: string[] = [];
    vi.spyOn(api, "undoUnsubscribeFromIssue").mockImplementation(async (id) => {
      calls.push(`undo:${id}`);
    });
    vi.spyOn(api, "unarchiveInbox").mockImplementation(async (id) => {
      calls.push(`unarchive:${id}`);
      return {} as never;
    });
    const qc = new QueryClient();
    const invSpy = vi.spyOn(qc, "invalidateQueries");

    await undoUnsubscribeArchiveInbox(qc, "ws-1", {
      id: "item-1",
      issueId: "iss-1",
    });

    expect(calls).toEqual(["undo:iss-1", "unarchive:item-1"]);
    expect(invSpy).toHaveBeenCalledWith({
      queryKey: issueKeys.subscribersAll("ws-1"),
    });
    expect(invSpy).toHaveBeenCalledWith({
      queryKey: subscribedIssueKeys.all("ws-1"),
    });
    expect(invSpy).toHaveBeenCalledWith({ queryKey: inboxKeys.all("ws-1") });
    expect(invSpy).toHaveBeenCalledWith({ queryKey: inboxKeys.unreadSummary() });
  });
});

describe("nextIssueInboxReadDecision", () => {
  it("writes once per (wsId, issueId, generation) when enabled and active, and resets when disabled", () => {
    const s0 = { lastWrittenKey: null };
    const r1 = nextIssueInboxReadDecision(s0, {
      enabled: true,
      wsId: "ws-1",
      issueId: "i-1",
      active: true,
      generation: 0,
    });
    expect(r1.shouldMarkRead).toBe(true);

    // Same generation does not re-fire
    const r2 = nextIssueInboxReadDecision(r1.nextState, {
      enabled: true,
      wsId: "ws-1",
      issueId: "i-1",
      active: true,
      generation: 0,
    });
    expect(r2.shouldMarkRead).toBe(false);

    // Backgrounded does not fire even when generation bumps
    const r3 = nextIssueInboxReadDecision(r2.nextState, {
      enabled: true,
      wsId: "ws-1",
      issueId: "i-1",
      active: false,
      generation: 1,
    });
    expect(r3.shouldMarkRead).toBe(false);

    // Returning to foreground fires for generation 1
    const r4 = nextIssueInboxReadDecision(r3.nextState, {
      enabled: true,
      wsId: "ws-1",
      issueId: "i-1",
      active: true,
      generation: 1,
    });
    expect(r4.shouldMarkRead).toBe(true);

    // Disabled (opened from Inbox) never fires and resets key
    const r5 = nextIssueInboxReadDecision(r4.nextState, {
      enabled: false,
      wsId: "ws-1",
      issueId: "i-1",
      active: true,
      generation: 1,
    });
    expect(r5.shouldMarkRead).toBe(false);
    expect(r5.nextState.lastWrittenKey).toBeNull();
  });
});
