process.env.EXPO_PUBLIC_API_URL = "https://api.test";

import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatPendingTask, ChatQueuedTask } from "@multica/core/types";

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
  INLINE_QUEUE_COLLAPSE_LIMIT,
  applyQueuedTasksReorder,
  applyQueuedTaskUpdate,
  canReorderQueuedTasks,
  reorderQueuedTaskIds,
  sliceVisibleQueuedTasks,
} from "./chat-queue";
import { ReorderQueuedChatTasksResponseSchema } from "@/data/schemas";

let api: typeof import("@/data/api").api;

beforeAll(async () => {
  ({ api } = await import("@/data/api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

function qtask(id: string, over: Partial<ChatQueuedTask> = {}): ChatQueuedTask {
  return {
    task_id: id,
    status: "queued",
    created_at: "2026-12-29T10:00:00Z",
    content: `msg-${id}`,
    ...over,
  };
}

describe("updateQueuedChatTask & reorderQueuedChatTasks API + schema", () => {
  const fetchSpy = () =>
    vi.spyOn(
      api as unknown as { fetch: (path: string, init?: RequestInit) => Promise<unknown> },
      "fetch",
    );

  it("sends PATCH for updateQueuedChatTask and validates response", async () => {
    const spy = fetchSpy().mockResolvedValue({
      task_id: "t-2",
      status: "queued",
      created_at: "2026-12-29T10:00:00Z",
      content: "Updated content",
      quoted_message: { id: "m-1", role: "assistant", content: "Original" },
    });
    const res = await api.updateQueuedChatTask("sess-1", "t-2", "Updated content");
    expect(spy).toHaveBeenCalledWith("/api/chat/sessions/sess-1/queued-tasks/t-2", {
      method: "PATCH",
      body: JSON.stringify({ content: "Updated content" }),
    });
    expect(res.content).toBe("Updated content");
    expect(res.quoted_message?.id).toBe("m-1");
  });

  it("sends POST for reorderQueuedChatTasks and tolerates malformed rows", async () => {
    const spy = fetchSpy().mockResolvedValue({
      queued_tasks: [
        { task_id: "t-2", status: "queued", content: "Second" },
        { invalid: true },
        { task_id: "t-1", status: "queued", content: "First" },
      ],
    });
    const res = await api.reorderQueuedChatTasks("sess-1", ["t-2", "t-1"]);
    expect(spy).toHaveBeenCalledWith("/api/chat/sessions/sess-1/queued-tasks/reorder", {
      method: "POST",
      body: JSON.stringify({ task_ids: ["t-2", "t-1"] }),
    });
    expect(res.queued_tasks.map((t) => t.task_id)).toEqual(["t-2", "t-1"]);

    const direct = ReorderQueuedChatTasksResponseSchema.parse({ queued_tasks: [] });
    expect(direct.queued_tasks).toEqual([]);
  });
});

describe("chat-queue pure reorder / in-place update / 3-item collapse logic", () => {
  it("computes adjacent swaps and blocks optimistic or out-of-bounds moves", () => {
    const tasks = [qtask("t-1"), qtask("t-2"), qtask("t-3"), qtask("optimistic-4")];
    expect(canReorderQueuedTasks(tasks)).toBe(true);
    expect(canReorderQueuedTasks([qtask("t-1"), qtask("optimistic-2")])).toBe(false);

    expect(reorderQueuedTaskIds(tasks, "t-1", "up")).toBeNull();
    expect(reorderQueuedTaskIds(tasks, "t-2", "up")).toEqual(["t-2", "t-1", "t-3"]);
    expect(reorderQueuedTaskIds(tasks, "t-2", "down")).toEqual(["t-1", "t-3", "t-2"]);
    // Neighbor is optimistic -> cannot swap with it.
    expect(reorderQueuedTaskIds(tasks, "t-3", "down")).toBeNull();
    expect(reorderQueuedTaskIds(tasks, "optimistic-4", "up")).toBeNull();
  });

  it("patches in-place updates preserving quoted_message and reorders preserving optimistic tail", () => {
    const pending: ChatPendingTask = {
      task_id: "head",
      status: "running",
      queued_tasks: [
        qtask("t-1", { quoted_message: { id: "m-1", content: "hi" } }),
        qtask("t-2"),
        qtask("optimistic-3"),
      ],
    };

    const updated = applyQueuedTaskUpdate(pending, qtask("t-1", { content: "Edited" }));
    expect(updated.queued_tasks?.[0]?.content).toBe("Edited");
    expect(updated.queued_tasks?.[0]?.quoted_message?.id).toBe("m-1");

    const reordered = applyQueuedTasksReorder(pending, [qtask("t-2"), qtask("t-1")]);
    expect(reordered.queued_tasks?.map((t) => t.task_id)).toEqual([
      "t-2",
      "t-1",
      "optimistic-3",
    ]);
  });

  it("collapses queues longer than 3 items unless expanded or editing an overflow row", () => {
    const five = [qtask("t-1"), qtask("t-2"), qtask("t-3"), qtask("t-4"), qtask("t-5")];
    expect(INLINE_QUEUE_COLLAPSE_LIMIT).toBe(3);

    const collapsed = sliceVisibleQueuedTasks(five, false, null);
    expect(collapsed.hasOverflow).toBe(true);
    expect(collapsed.isCollapsed).toBe(true);
    expect(collapsed.visibleTasks.map((t) => t.task_id)).toEqual(["t-1", "t-2", "t-3"]);
    expect(collapsed.hiddenCount).toBe(2);

    const expanded = sliceVisibleQueuedTasks(five, true, null);
    expect(expanded.isCollapsed).toBe(false);
    expect(expanded.visibleTasks).toHaveLength(5);

    const editingOverflow = sliceVisibleQueuedTasks(five, false, "t-5");
    expect(editingOverflow.isCollapsed).toBe(false);
    expect(editingOverflow.visibleTasks).toHaveLength(5);
  });

  it("keeps single concurrency ref lock in ChatQueue component", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../components/chat/chat-queue.tsx"),
      "utf8",
    );
    expect(src).toContain("if (inFlight.current) return;");
    expect(src).toContain("inFlight.current = true;");
    expect(src).toContain("inFlight.current = false;");
  });
});
