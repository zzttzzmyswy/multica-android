import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { Agent, ChatPinnedAgent, ChatSession } from "@multica/core/types";

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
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

import {
  canManagePinnedAgents,
  findLatestSessionForAgent,
  optimisticallyPinChatAgent,
  optimisticallyUnpinChatAgent,
  partitionPinnedAgents,
} from "./chat-pinned-agents";
import { ChatPinnedAgentListSchema, ChatPinnedAgentSchema } from "@/data/schemas";
import { chatKeys } from "@/data/queries/chat";

let api: typeof import("@/data/api").api;
let ApiError: typeof import("@/data/api").ApiError;

beforeAll(async () => {
  ({ api, ApiError } = await import("@/data/api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("ChatPinnedAgentSchema & API", () => {
  const fetchSpy = () =>
    vi.spyOn(
      api as unknown as { fetch: (path: string, init?: RequestInit) => Promise<unknown> },
      "fetch",
    );

  it("drops malformed pinned-agent rows cleanly", () => {
    const parsed = ChatPinnedAgentListSchema.parse([
      { agent_id: "a-1", position: 1 },
      { agent_id: "" },
      null,
      { agent_id: "a-2", position: 2 },
    ]);
    expect(parsed).toEqual([
      { agent_id: "a-1", position: 1 },
      { agent_id: "a-2", position: 2 },
    ]);
    expect(ChatPinnedAgentSchema.safeParse({ agent_id: "a-1" }).success).toBe(true);
  });

  it("degrades 404 on listChatPinnedAgents to [] and dispatches POST / DELETE", async () => {
    const spy = fetchSpy().mockRejectedValueOnce(new ApiError("not found", 404));
    await expect(api.listChatPinnedAgents()).resolves.toEqual([]);

    spy.mockResolvedValueOnce({ agent_id: "a-1", position: 3 });
    const pinned = await api.pinChatAgent("a-1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/pinned-agents", {
      method: "POST",
      body: JSON.stringify({ agent_id: "a-1" }),
    });
    expect(pinned).toEqual({ agent_id: "a-1", position: 3 });

    spy.mockResolvedValueOnce(undefined);
    await api.unpinChatAgent("a-1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/pinned-agents/a-1", {
      method: "DELETE",
    });
  });
});

describe("partitionPinnedAgents, permissions, optimistic updates, and latest session lookup", () => {
  const agents = [
    { id: "a-1", name: "Alpha" },
    { id: "a-2", name: "Beta" },
    { id: "a-3", name: "Gamma" },
  ] as Agent[];

  it("partitions agents honoring server position order and ignoring stale/duplicate ids", () => {
    const pins: ChatPinnedAgent[] = [
      { agent_id: "a-3", position: 2 },
      { agent_id: "a-1", position: 1 },
      { agent_id: "a-deleted", position: 0 },
      { agent_id: "a-1", position: 5 },
    ];
    const { pinned, unpinned } = partitionPinnedAgents(agents, pins);
    expect(pinned.map((a) => a.id)).toEqual(["a-1", "a-3"]);
    expect(unpinned.map((a) => a.id)).toEqual(["a-2"]);
  });

  it("gates pin writes off for guests", () => {
    expect(canManagePinnedAgents("owner")).toBe(true);
    expect(canManagePinnedAgents("admin")).toBe(true);
    expect(canManagePinnedAgents("member")).toBe(true);
    expect(canManagePinnedAgents("guest")).toBe(false);
    expect(canManagePinnedAgents(undefined)).toBe(false);
  });

  it("applies optimistic pin/unpin and cleanly rolls back on failure", () => {
    const qc = new QueryClient();
    const key = chatKeys.pinnedAgents("ws-1");
    const initial: ChatPinnedAgent[] = [{ agent_id: "a-1", position: 1 }];
    qc.setQueryData(key, initial);

    const prev = qc.getQueryData<ChatPinnedAgent[]>(key);
    qc.setQueryData<ChatPinnedAgent[]>(key, (old) =>
      optimisticallyPinChatAgent(old, "a-2"),
    );
    expect(qc.getQueryData<ChatPinnedAgent[]>(key)).toEqual([
      { agent_id: "a-1", position: 1 },
      { agent_id: "a-2", position: 2 },
    ]);

    // Idempotent duplicate pin
    expect(
      optimisticallyPinChatAgent(qc.getQueryData<ChatPinnedAgent[]>(key), "a-2"),
    ).toHaveLength(2);

    // Simulate rollback on error
    qc.setQueryData(key, prev);
    expect(qc.getQueryData<ChatPinnedAgent[]>(key)).toEqual(initial);

    // Unpin
    qc.setQueryData<ChatPinnedAgent[]>(key, (old) =>
      optimisticallyUnpinChatAgent(old, "a-1"),
    );
    expect(qc.getQueryData<ChatPinnedAgent[]>(key)).toEqual([]);
  });

  it("finds most recent active non-project session for a pinned agent", () => {
    const sessions: ChatSession[] = [
      {
        id: "s-archived",
        workspace_id: "ws-1",
        agent_id: "a-1",
        creator_id: "u-1",
        title: "Old",
        status: "archived",
        has_unread: false,
        created_at: "2026-12-29T12:00:00Z",
        updated_at: "2026-12-29T12:00:00Z",
      },
      {
        id: "s-proj",
        workspace_id: "ws-1",
        agent_id: "a-1",
        creator_id: "u-1",
        title: "Proj",
        status: "active",
        is_project_main: true,
        has_unread: false,
        created_at: "2026-12-29T13:00:00Z",
        updated_at: "2026-12-29T13:00:00Z",
      },
      {
        id: "s-older",
        workspace_id: "ws-1",
        agent_id: "a-1",
        creator_id: "u-1",
        title: "Older",
        status: "active",
        has_unread: false,
        created_at: "2026-12-29T09:00:00Z",
        updated_at: "2026-12-29T09:00:00Z",
      },
      {
        id: "s-newest",
        workspace_id: "ws-1",
        agent_id: "a-1",
        creator_id: "u-1",
        title: "Newest",
        status: "active",
        has_unread: false,
        created_at: "2026-12-29T10:00:00Z",
        updated_at: "2026-12-29T10:00:00Z",
        last_message: {
          content: "Latest reply",
          role: "assistant",
          created_at: "2026-12-29T11:00:00Z",
        },
      },
    ];
    expect(findLatestSessionForAgent(sessions, "a-1")?.id).toBe("s-newest");
    expect(findLatestSessionForAgent(sessions, "a-2")).toBeNull();
  });
});
