// @vitest-environment node
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type {
  ChatMessage,
  ChatPendingTask,
  ChatQueuedTask,
  Project,
} from "@multica/core/types";

const mockApi = vi.hoisted(() => ({
  listChatMessagesPage: vi.fn(),
  getPendingChatTask: vi.fn(),
}));

vi.mock("@/data/api", () => ({ api: mockApi }));

import {
  canActivateProjectChat,
  canUseProjectChat,
  filterProjectPendingTaskQueue,
  filterVisibleChatMessages,
  hasPendingProjectChatInput,
  hasProjectChat,
  isHiddenSystemChatMessage,
  isLeadSwapToUnboundBlocked,
  isPendingChatTurnVisible,
  isProjectChatOwner,
  isProjectUserQueuedTask,
  isProjectWorkbenchEnabled,
  projectChatDraftKey,
  shouldShowChatEmptyState,
} from "./project-chat";
import {
  chatMessagesOptions,
  pendingChatTaskOptions,
  syncChatSessionQueries,
} from "@/data/queries/chat";

function makeProject(over: Partial<Project> = {}): Project {
  return {
    id: "proj-1",
    workspace_id: "ws-1",
    title: "Launch Plan",
    description: null,
    icon: null,
    status: "in_progress",
    priority: "none",
    lead_type: null,
    lead_id: null,
    lead_agent_id: "agent-1",
    chat_session_id: "sess-1",
    chat_session_owner_id: "user-1",
    archived_at: null,
    start_date: null,
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    issue_count: 2,
    done_count: 0,
    resource_count: 0,
    ...over,
  };
}

describe("project-chat helpers", () => {
  it("checks the workspace multica_v1 feature flag", () => {
    expect(isProjectWorkbenchEnabled(undefined)).toBe(false);
    expect(isProjectWorkbenchEnabled({})).toBe(false);
    expect(
      isProjectWorkbenchEnabled({ feature_flags: { multica_v1: false } }),
    ).toBe(false);
    expect(
      isProjectWorkbenchEnabled({ feature_flags: { multica_v1: true } }),
    ).toBe(true);
  });

  it("allows Project Chat only for non-guest owners when multica_v1 is enabled", () => {
    const project = makeProject();

    expect(
      canUseProjectChat(project, {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: false,
      }),
    ).toBe(true);

    expect(
      canUseProjectChat(project, {
        workbenchEnabled: false,
        userId: "user-1",
        isGuest: false,
      }),
    ).toBe(false);

    expect(
      canUseProjectChat(project, {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: true,
      }),
    ).toBe(false);

    expect(
      canUseProjectChat(project, {
        workbenchEnabled: true,
        userId: "user-2",
        isGuest: false,
      }),
    ).toBe(false);

    // Archived projects still allow read-only chat access for the owner
    expect(
      canUseProjectChat(makeProject({ archived_at: "2026-12-10T00:00:00Z" }), {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: false,
      }),
    ).toBe(true);
  });

  it("allows activating Project Chat only on non-archived legacy projects for non-guest owners", () => {
    const legacy = makeProject({
      lead_agent_id: null,
      chat_session_id: null,
      chat_session_owner_id: null,
    });

    expect(hasProjectChat(legacy)).toBe(false);
    expect(isProjectChatOwner(legacy, "user-1")).toBe(true);
    expect(
      canActivateProjectChat(legacy, {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: false,
      }),
    ).toBe(true);

    expect(
      canActivateProjectChat(makeProject(), {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: false,
      }),
    ).toBe(false);

    expect(
      canActivateProjectChat(
        makeProject({
          lead_agent_id: null,
          chat_session_id: null,
          chat_session_owner_id: null,
          archived_at: "2026-12-10T00:00:00Z",
        }),
        { workbenchEnabled: true, userId: "user-1", isGuest: false },
      ),
    ).toBe(false);

    expect(
      canActivateProjectChat(legacy, {
        workbenchEnabled: true,
        userId: "user-1",
        isGuest: true,
      }),
    ).toBe(false);
  });

  it("filters hidden system-triggered messages while keeping project_notice and normal replies", () => {
    const msgs: Pick<ChatMessage, "id" | "message_kind">[] = [
      { id: "m1", message_kind: "project_kickoff" },
      { id: "m2", message_kind: "message" },
      { id: "m3", message_kind: "project_checkin" },
      { id: "m4", message_kind: "wakeup" },
      { id: "m5", message_kind: "project_notice" },
      { id: "m6" },
    ];
    expect(isHiddenSystemChatMessage(msgs[0]!)).toBe(true);
    expect(isHiddenSystemChatMessage(msgs[4]!)).toBe(false);
    expect(filterVisibleChatMessages(msgs).map((m) => m.id)).toEqual([
      "m2",
      "m5",
      "m6",
    ]);
  });

  it("filters out wakeup, kickoff, and check-in system turns from user queued tasks", () => {
    const humanTask: ChatQueuedTask = {
      task_id: "t-1",
      status: "queued",
      created_at: "2026-12-22T00:00:00Z",
      message_id: "m-1",
      message_kind: "message",
      content: "Follow up on API",
    };
    const legacyHumanTask: ChatQueuedTask = {
      task_id: "t-2",
      status: "queued",
      created_at: "2026-12-22T00:00:00Z",
      message_id: "m-2",
      content: "Legacy server without message_kind",
    };
    const wakeupTask: ChatQueuedTask = {
      task_id: "t-3",
      status: "queued",
      created_at: "2026-12-22T00:00:00Z",
      message_id: "m-3",
      wakeup_id: "wk-1",
      content: "Check status",
    };
    const checkinTask: ChatQueuedTask = {
      task_id: "t-4",
      status: "queued",
      created_at: "2026-12-22T00:00:00Z",
      message_id: "m-4",
      message_kind: "project_checkin",
    };
    const kickoffTask: ChatQueuedTask = {
      task_id: "t-5",
      status: "queued",
      created_at: "2026-12-22T00:00:00Z",
      message_id: "m-5",
      message_kind: "project_kickoff",
    };

    expect(isProjectUserQueuedTask(humanTask)).toBe(true);
    expect(isProjectUserQueuedTask(legacyHumanTask)).toBe(true);
    expect(isProjectUserQueuedTask(wakeupTask)).toBe(false);
    expect(isProjectUserQueuedTask(checkinTask)).toBe(false);
    expect(isProjectUserQueuedTask(kickoffTask)).toBe(false);

    const filtered = filterProjectPendingTaskQueue({
      task_id: "head",
      status: "running",
      queued_tasks: [humanTask, wakeupTask, checkinTask, kickoffTask, legacyHumanTask],
    });
    expect(filtered?.queued_tasks?.map((t) => t.task_id)).toEqual(["t-1", "t-2"]);
  });

  it("namespaces project chat drafts per project", () => {
    expect(projectChatDraftKey("proj-42")).toBe("project-workbench:proj-42");
  });

  it("hides empty state during kickoff or when queued follow-ups exist", () => {
    const runningKickoff: ChatPendingTask = {
      task_id: "task-kickoff",
      status: "running",
      supports_queue: true,
    };

    expect(isPendingChatTurnVisible([], runningKickoff)).toBe(true);
    expect(
      shouldShowChatEmptyState({
        visibleMessages: [],
        pendingTask: runningKickoff,
        queuedCount: 0,
      }),
    ).toBe(false);

    expect(
      shouldShowChatEmptyState({
        visibleMessages: [],
        pendingTask: {},
        queuedCount: 1,
      }),
    ).toBe(false);

    const persistedAssistant: ChatMessage = {
      id: "msg-a1",
      chat_session_id: "sess-1",
      role: "assistant",
      content: "Welcome!",
      task_id: "task-kickoff",
      created_at: "2026-12-22T00:00:00Z",
    };
    expect(isPendingChatTurnVisible([persistedAssistant], runningKickoff)).toBe(
      false,
    );

    expect(
      shouldShowChatEmptyState({
        visibleMessages: [],
        pendingTask: {},
        queuedCount: 0,
      }),
    ).toBe(true);
  });

  it("blocks swapping to an unbound Lead Agent unless pending status is confirmed idle", async () => {
    const activeTurn: ChatPendingTask = {
      task_id: "task-1",
      status: "running",
    };
    const queuedOnly: ChatPendingTask = {
      queued_tasks: [
        {
          task_id: "task-2",
          status: "queued",
          created_at: "2026-12-22T00:00:00Z",
          message_id: "msg-2",
          content: "Follow up",
        },
      ],
    };

    expect(hasPendingProjectChatInput(activeTurn)).toBe(true);
    expect(hasPendingProjectChatInput(queuedOnly)).toBe(true);
    expect(hasPendingProjectChatInput({})).toBe(false);

    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: true,
        pendingTask: activeTurn,
        pendingTaskStatus: "success",
        pendingTaskFetching: false,
      }),
    ).toBe(false);

    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: false,
        pendingTask: activeTurn,
        pendingTaskStatus: "success",
        pendingTaskFetching: false,
      }),
    ).toBe(true);
    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: false,
        pendingTask: queuedOnly,
        pendingTaskStatus: "success",
        pendingTaskFetching: false,
      }),
    ).toBe(true);
    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: false,
        pendingTask: {},
        pendingTaskStatus: "success",
        pendingTaskFetching: true,
      }),
    ).toBe(true);

    // Real QueryObserver timeout/error recovery case
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockApi.getPendingChatTask
      .mockReset()
      .mockRejectedValueOnce(new Error("Request timed out"))
      .mockResolvedValueOnce({});

    const observer = new QueryObserver(qc, pendingChatTaskOptions("sess-err"));
    const unsubscribe = observer.subscribe(() => {});
    await observer.refetch();
    const errored = observer.getCurrentResult();
    expect(errored.status).toBe("error");
    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: false,
        pendingTask: errored.data,
        pendingTaskStatus: errored.status,
        pendingTaskFetching: errored.isFetching,
      }),
    ).toBe(true);

    await observer.refetch();
    const recovered = observer.getCurrentResult();
    expect(recovered.status).toBe("success");
    expect(
      isLeadSwapToUnboundBlocked({
        targetRuntimeBound: false,
        pendingTask: recovered.data,
        pendingTaskStatus: recovered.status,
        pendingTaskFetching: recovered.isFetching,
      }),
    ).toBe(false);

    unsubscribe();
    qc.clear();
  });

  it("syncChatSessionQueries refetches staleTime:Infinity messages and pendingTask on re-entry", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const sessionId = "sess-resync";
    const userMsg: ChatMessage = {
      id: "msg-u1",
      chat_session_id: sessionId,
      role: "user",
      content: "Status?",
      task_id: "task-1",
      created_at: "2026-12-22T00:00:00Z",
    };
    const replyMsg: ChatMessage = {
      id: "msg-a1",
      chat_session_id: sessionId,
      role: "assistant",
      content: "All green.",
      task_id: "task-1",
      created_at: "2026-12-22T00:00:05Z",
    };

    mockApi.listChatMessagesPage
      .mockReset()
      .mockResolvedValueOnce({
        messages: [userMsg],
        limit: 50,
        has_more: false,
        next_cursor: null,
      })
      .mockResolvedValueOnce({
        messages: [userMsg, replyMsg],
        limit: 50,
        has_more: false,
        next_cursor: null,
      });
    mockApi.getPendingChatTask
      .mockReset()
      .mockResolvedValueOnce({ task_id: "task-1", status: "running" })
      .mockResolvedValueOnce({});

    await qc.fetchQuery(chatMessagesOptions(sessionId));
    await qc.fetchQuery(pendingChatTaskOptions(sessionId));
    expect(mockApi.listChatMessagesPage).toHaveBeenCalledTimes(1);

    // Without resync, staleTime: Infinity returns cached list.
    const cachedBefore = await qc.fetchQuery(chatMessagesOptions(sessionId));
    expect(cachedBefore).toHaveLength(1);
    expect(mockApi.listChatMessagesPage).toHaveBeenCalledTimes(1);

    await syncChatSessionQueries(qc, sessionId);
    const refreshedMessages = await qc.fetchQuery(chatMessagesOptions(sessionId));
    const refreshedPending = await qc.fetchQuery(pendingChatTaskOptions(sessionId));

    expect(mockApi.listChatMessagesPage).toHaveBeenCalledTimes(2);
    expect(mockApi.getPendingChatTask).toHaveBeenCalledTimes(2);
    expect(refreshedMessages).toHaveLength(2);
    expect(refreshedPending).toEqual({});

    qc.clear();
  });
});
