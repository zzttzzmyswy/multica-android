import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { ChatMessage, ChatPendingTask } from "@multica/core/types";
import {
  composerActions,
  resolveCanSteerDraft,
  type ComposerActionInput,
} from "./composer-actions";
import { reconcileAcceptedChatSend } from "@/data/realtime/chat-ws-updaters";
import { chatKeys } from "@/data/queries/chat";
import {
  isSteeredMessageId,
  resetChatWorkLogMemory,
} from "./chat-worklog-memory";

vi.mock("@/data/api", () => ({ api: {} }));

function actionInput(
  overrides: Partial<ComposerActionInput> = {},
): ComposerActionInput {
  return {
    isSending: true,
    allowSubmitWhileSending: true,
    canSteerWhileSending: true,
    defaultReplyMode: "steer",
    hasStop: true,
    hasQueueAction: true,
    hasContent: true,
    hasInFlightUpload: false,
    submitting: false,
    disabled: false,
    ...overrides,
  };
}

describe("composerActions & resolveCanSteerDraft", () => {
  it("defaults primary action to steer and alternate to queue while running", () => {
    const actions = composerActions(actionInput({ defaultReplyMode: "steer" }));
    expect(actions.canSend).toBe(true);
    expect(actions.primaryQueues).toBe(false);
    expect(actions.offersAlternate).toBe(true);
    expect(actions.alternateQueues).toBe(true);
  });

  it("flips primary/alternate when defaultReplyMode is after_run", () => {
    const actions = composerActions(
      actionInput({ defaultReplyMode: "after_run" }),
    );
    expect(actions.canSend).toBe(true);
    expect(actions.primaryQueues).toBe(true);
    expect(actions.offersAlternate).toBe(true);
    expect(actions.alternateQueues).toBe(false);
  });

  it("locks to queue (no steer) when draft contains an active $skill or /skill ref", () => {
    expect(
      resolveCanSteerDraft(true, "Please run [$deploy](slash://skill/sk-1) now"),
    ).toBe(false);
    expect(
      resolveCanSteerDraft(true, "Use [/deploy](slash://skill/sk-1)"),
    ).toBe(false);
    // Code block mention is NOT an active skill ref -> steer stays allowed.
    expect(
      resolveCanSteerDraft(true, "```\n[$deploy](slash://skill/sk-1)\n```"),
    ).toBe(true);
    expect(resolveCanSteerDraft(true, "Just focus on tests")).toBe(true);
    expect(resolveCanSteerDraft(false, "Just focus on tests")).toBe(false);
    expect(resolveCanSteerDraft(undefined, "Just focus on tests")).toBe(false);
  });

  it("locks to queue-only without alternate when canSteerWhileSending is false", () => {
    const actions = composerActions(
      actionInput({ canSteerWhileSending: false, defaultReplyMode: "steer" }),
    );
    expect(actions.canSend).toBe(true);
    expect(actions.primaryQueues).toBe(true);
    expect(actions.offersAlternate).toBe(false);
  });

  it("keeps Stop reachable when active run has empty draft", () => {
    const actions = composerActions(actionInput({ hasContent: false }));
    expect(actions.showStop).toBe(true);
    expect(actions.canSend).toBe(false);
    expect(actions.offersAlternate).toBe(false);
  });
});

describe("reconcileAcceptedChatSend (Steer vs Queue)", () => {
  it("attributes steered message to running task, cleans optimistic queue, and marks steered id", () => {
    resetChatWorkLogMemory();
    const qc = new QueryClient();
    const sessionId = "sess-1";
    const optimisticMsg: ChatMessage = {
      id: "opt-1",
      chat_session_id: sessionId,
      task_id: null,
      role: "user",
      content: "Actually skip lint",
      created_at: "2026-12-28T00:00:05Z",
    };
    const pending: ChatPendingTask = {
      task_id: "task-run-1",
      status: "running",
      created_at: "2026-12-28T00:00:01Z",
      queued_tasks: [
        {
          task_id: "opt-task-1",
          status: "queued",
          content: "Actually skip lint",
          created_at: "2026-12-28T00:00:05Z",
        },
      ],
    };
    qc.setQueryData(chatKeys.messages(sessionId), [optimisticMsg]);
    qc.setQueryData(chatKeys.pendingTask(sessionId), pending);

    reconcileAcceptedChatSend(qc, {
      chat_session_id: sessionId,
      optimistic_message_id: "opt-1",
      optimistic_task_id: "opt-task-1",
      content: "Actually skip lint",
      result: {
        message_id: "msg-server-9",
        task_id: "task-run-1",
        message_task_id: "task-run-1",
        created_at: "2026-12-28T00:00:06Z",
        message_created_at: "2026-12-28T00:00:06Z",
        steered: true,
      },
    });

    const nextPending = qc.getQueryData<ChatPendingTask>(
      chatKeys.pendingTask(sessionId),
    );
    expect(nextPending?.task_id).toBe("task-run-1");
    expect(nextPending?.status).toBe("running");
    expect(nextPending?.queued_tasks ?? []).toHaveLength(0);

    const nextMessages =
      qc.getQueryData<ChatMessage[]>(chatKeys.messages(sessionId)) ?? [];
    const serverMsg = nextMessages.find((m) => m.id === "msg-server-9");
    expect(serverMsg).toBeDefined();
    expect(serverMsg?.task_id).toBe("task-run-1");
    expect(isSteeredMessageId("msg-server-9")).toBe(true);
  });

  it("seeds queued task when steered is false", () => {
    resetChatWorkLogMemory();
    const qc = new QueryClient();
    const sessionId = "sess-2";
    qc.setQueryData<ChatMessage[]>(chatKeys.messages(sessionId), [
      {
        id: "opt-2",
        chat_session_id: sessionId,
        task_id: null,
        role: "user",
        content: "Next task after this",
        created_at: "2026-12-28T00:00:05Z",
      },
    ]);

    reconcileAcceptedChatSend(qc, {
      chat_session_id: sessionId,
      optimistic_message_id: "opt-2",
      optimistic_task_id: "opt-task-2",
      content: "Next task after this",
      result: {
        message_id: "msg-server-10",
        task_id: "task-queued-2",
        created_at: "2026-12-28T00:00:06Z",
        steered: false,
      },
    });

    const nextPending = qc.getQueryData<ChatPendingTask>(
      chatKeys.pendingTask(sessionId),
    );
    expect(nextPending?.task_id).toBe("task-queued-2");
    expect(isSteeredMessageId("msg-server-10")).toBe(false);
  });

  it("wires api.sendChatMessage steer flag and settings runningAgentReply store", () => {
    const apiSrc = readFileSync(
      path.resolve(__dirname, "../data/api.ts"),
      "utf8",
    );
    expect(apiSrc).toContain("steer: opts?.queue !== true");

    const storeSrc = readFileSync(
      path.resolve(__dirname, "../data/stores/running-agent-reply-store.ts"),
      "utf8",
    );
    expect(storeSrc).toContain('runningAgentReply: "steer"');
    expect(storeSrc).toContain("RUNNING_AGENT_REPLY_STORAGE_KEY");

    const settingsSrc = readFileSync(
      path.resolve(__dirname, "../app/(app)/[workspace]/more/settings.tsx"),
      "utf8",
    );
    expect(settingsSrc).toContain("useMobileRunningAgentReplyStore");
    expect(settingsSrc).toContain("settings.preferences.runningAgentReplyTitle");
  });
});
