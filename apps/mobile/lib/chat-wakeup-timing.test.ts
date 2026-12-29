import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { ChatWakeup, WSEventPayload, WSEventType } from "@multica/core/types";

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
  DAY_MS,
  HOUR_MS,
  KEEP,
  MINUTE_MS,
  WAKEUP_MAX_CHECKS,
  activeWakeupsByDeadline,
  checkTiming,
  clampPickedWakeupTime,
  deadlinePresets,
  formatWakeupDeadlineClock,
  formatWakeupInterval,
  formatWakeupRelativeTime,
  hasActiveWakeups,
  includeWakeupDividerMessages,
  isWakeupRunningOut,
  openWakeups,
  reminderPresets,
  resolveWakeupDividerReason,
  resolveWakeupFailureReasonKey,
  timingChange,
  wakeupReportState,
} from "./chat-wakeup-timing";
import {
  ChatMessageSchema,
  ChatWakeupListSchema,
  ChatWakeupSchema,
} from "@/data/schemas";
import { optimisticallyCancelChatWakeup } from "@/data/mutations/chat-wakeups";
import { applyChatWakeupChangedToCache } from "@/data/realtime/chat-ws-updaters";
import { planChatSessionsSubscriptions } from "@/data/realtime/chat-sessions-subscriptions";
import { chatKeys } from "@/data/queries/chat";

let api: typeof import("@/data/api").api;
let ApiError: typeof import("@/data/api").ApiError;

beforeAll(async () => {
  ({ api, ApiError } = await import("@/data/api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

function makeWakeup(over: Partial<ChatWakeup> = {}): ChatWakeup {
  return {
    id: "wk-1",
    chat_session_id: "sess-1",
    agent_id: "agent-1",
    title: "Watch PR CI",
    instruction: "Report back when ready",
    kind: "condition",
    condition: { type: "issues", issue_ids: ["i-1", "i-2"] },
    progress: null,
    interval_seconds: null,
    fire_at: null,
    next_eval_at: "2026-12-29T12:00:00.000Z",
    expires_at: "2026-12-29T18:00:00.000Z",
    status: "active",
    end_reason: null,
    ended_at: null,
    check_count: 0,
    last_check_note: null,
    last_checked_at: null,
    last_task_id: null,
    last_fired_at: null,
    last_error: null,
    source_message_id: null,
    source_task_id: null,
    created_at: "2026-12-29T08:00:00.000Z",
    updated_at: "2026-12-29T08:00:00.000Z",
    ...over,
  };
}

describe("ChatWakeupSchema & ChatWakeupListSchema tolerance", () => {
  it("parses valid wakeups with condition progress and drops malformed rows without failing the list", () => {
    const raw = [
      {
        id: "wk-1",
        chat_session_id: "sess-1",
        kind: "condition",
        status: "active",
        title: "Wait for tasks",
        expires_at: "2026-12-30T00:00:00Z",
        progress: {
          ready: 1,
          total: 2,
          items: [
            {
              issue_id: "i-1",
              identifier: "MYS-1",
              title: "First",
              status: "done",
              satisfied: true,
            },
            {
              issue_id: "i-2",
              identifier: "MYS-2",
              title: "Second",
              status: "blocked",
              satisfied: false,
              blocked: true,
            },
          ],
        },
      },
      { id: "", chat_session_id: "sess-1", kind: "at", status: "active" },
      { id: "wk-bad-kind", chat_session_id: "sess-1", kind: "unknown", status: "active" },
      null,
    ];

    const parsed = ChatWakeupListSchema.parse(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.id).toBe("wk-1");
    expect(parsed[0]!.progress?.ready).toBe(1);
    expect(parsed[0]!.progress?.items[1]?.blocked).toBe(true);
    expect(ChatWakeupSchema.safeParse(raw[0]).success).toBe(true);
  });

  it("tolerates wakeup_id on ChatMessageSchema", () => {
    const msg = ChatMessageSchema.parse({
      id: "m-1",
      chat_session_id: "sess-1",
      role: "user",
      content: "",
      message_kind: "wakeup",
      wakeup_id: "wk-1",
      created_at: "2026-12-29T10:00:00Z",
    });
    expect(msg.message_kind).toBe("wakeup");
    expect(msg.wakeup_id).toBe("wk-1");

    const badWakeupId = ChatMessageSchema.parse({
      id: "m-2",
      chat_session_id: "sess-1",
      role: "user",
      content: "hi",
      wakeup_id: 12345,
    });
    expect(badWakeupId.wakeup_id).toBeUndefined();
  });
});

describe("Chat Wakeups API & 404 degradation", () => {
  const fetchSpy = () =>
    vi.spyOn(
      api as unknown as { fetch: (path: string, init?: RequestInit) => Promise<unknown> },
      "fetch",
    );

  it("degrades 404 on listChatSessionWakeups and listMyChatWakeups to empty array", async () => {
    fetchSpy().mockRejectedValue(new ApiError("not found", 404));
    await expect(api.listChatSessionWakeups("sess-1")).resolves.toEqual([]);
    await expect(api.listMyChatWakeups()).resolves.toEqual([]);
  });

  it("propagates non-404 errors on wakeup list endpoints", async () => {
    fetchSpy().mockRejectedValue(new ApiError("server error", 500));
    await expect(api.listChatSessionWakeups("sess-1")).rejects.toThrow("server error");
  });

  it("dispatches reschedule / cancel / restore / retry / fire to exact endpoints", async () => {
    const spy = fetchSpy().mockResolvedValue(undefined);
    await api.rescheduleChatWakeup("s1", "w1", { interval_seconds: 900 });
    expect(spy).toHaveBeenLastCalledWith("/api/chat/sessions/s1/wakeups/w1", {
      method: "PATCH",
      body: JSON.stringify({ interval_seconds: 900 }),
    });

    await api.cancelChatWakeup("s1", "w1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/sessions/s1/wakeups/w1/cancel", {
      method: "POST",
    });

    await api.restoreChatWakeup("s1", "w1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/sessions/s1/wakeups/w1/restore", {
      method: "POST",
    });

    await api.retryChatWakeup("s1", "w1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/sessions/s1/wakeups/w1/retry", {
      method: "POST",
    });

    await api.fireChatWakeup("s1", "w1");
    expect(spy).toHaveBeenLastCalledWith("/api/chat/sessions/s1/wakeups/w1/fire", {
      method: "POST",
    });
  });
});

describe("chat-wakeup-timing pure logic", () => {
  const now = Date.parse("2026-12-29T10:00:00.000Z");

  it("computes deadline and reminder presets", () => {
    expect(deadlinePresets(now).map((p) => p.inMs)).toEqual([
      4 * HOUR_MS,
      DAY_MS,
      3 * DAY_MS,
    ]);
    const reminders = reminderPresets(now);
    expect(reminders.length).toBeGreaterThanOrEqual(3);
    expect(reminders[0]?.inMs).toBe(HOUR_MS);
    expect(reminders[1]?.inMs).toBe(3 * HOUR_MS);
  });

  it("caps periodic check deadlines at WAKEUP_MAX_CHECKS * interval", () => {
    const wakeup = makeWakeup({
      kind: "check",
      interval_seconds: 600,
      expires_at: new Date(now + 5 * DAY_MS).toISOString(),
    });
    const capped = checkTiming(wakeup, 600, KEEP, now);
    expect(capped.limited).toBe(true);
    expect(capped.deadline).toBe(now + WAKEUP_MAX_CHECKS * 600 * 1000);

    const uncapped = checkTiming(wakeup, 3600, { kind: "at", at: now + 4 * HOUR_MS }, now);
    expect(uncapped.limited).toBe(false);
    expect(uncapped.deadline).toBe(now + 4 * HOUR_MS);
  });

  it("builds minimal PATCH timingChange diffs for at / condition / check", () => {
    const reminder = makeWakeup({ kind: "at", fire_at: new Date(now + HOUR_MS).toISOString() });
    expect(timingChange(reminder, { interval: null, deadline: KEEP, reminder: KEEP }, now)).toBeNull();
    expect(
      timingChange(
        reminder,
        { interval: null, deadline: KEEP, reminder: { kind: "at", at: now + 2 * HOUR_MS } },
        now,
      ),
    ).toEqual({ at: new Date(now + 2 * HOUR_MS).toISOString() });

    const cond = makeWakeup({ kind: "condition" });
    expect(timingChange(cond, { interval: null, deadline: KEEP, reminder: KEEP }, now)).toBeNull();
    expect(
      timingChange(
        cond,
        { interval: null, deadline: { kind: "at", at: now + 4 * HOUR_MS }, reminder: KEEP },
        now,
      ),
    ).toEqual({ expires_at: new Date(now + 4 * HOUR_MS).toISOString() });

    const check = makeWakeup({
      kind: "check",
      interval_seconds: 1800,
      expires_at: new Date(now + 5 * DAY_MS).toISOString(),
    });
    expect(timingChange(check, { interval: 1800, deadline: KEEP, reminder: KEEP }, now)).toEqual({
      // 1800s * 100 = 50h < 5d → limited expires_at is emitted automatically
      expires_at: new Date(now + WAKEUP_MAX_CHECKS * 1800 * 1000).toISOString(),
    });
    expect(timingChange(check, { interval: 600, deadline: KEEP, reminder: KEEP }, now)).toEqual({
      interval_seconds: 600,
      expires_at: new Date(now + WAKEUP_MAX_CHECKS * 600 * 1000).toISOString(),
    });
  });

  it("detects running-out urgency (<30m or last 20% of window) and ignores reminders", () => {
    const under30m = makeWakeup({
      kind: "condition",
      created_at: new Date(now - 5 * HOUR_MS).toISOString(),
      expires_at: new Date(now + 20 * MINUTE_MS).toISOString(),
    });
    expect(isWakeupRunningOut(under30m, now)).toBe(true);

    const lastFifth = makeWakeup({
      kind: "check",
      created_at: new Date(now - 9 * HOUR_MS).toISOString(),
      expires_at: new Date(now + 1 * HOUR_MS).toISOString(),
    });
    expect(isWakeupRunningOut(lastFifth, now)).toBe(true);

    const plenty = makeWakeup({
      kind: "condition",
      created_at: new Date(now - HOUR_MS).toISOString(),
      expires_at: new Date(now + 5 * HOUR_MS).toISOString(),
    });
    expect(isWakeupRunningOut(plenty, now)).toBe(false);

    const reminder = makeWakeup({
      kind: "at",
      expires_at: new Date(now + 5 * MINUTE_MS).toISOString(),
    });
    expect(isWakeupRunningOut(reminder, now)).toBe(false);
  });

  it("derives wakeupReportState and sorts openWakeups with failed reports first", () => {
    const activeSoon = makeWakeup({
      id: "w-soon",
      status: "active",
      expires_at: new Date(now + HOUR_MS).toISOString(),
    });
    const activeLater = makeWakeup({
      id: "w-later",
      status: "active",
      expires_at: new Date(now + 5 * HOUR_MS).toISOString(),
    });
    const failedReport = makeWakeup({
      id: "w-failed",
      status: "fired",
      last_task_id: "t-1",
      last_task_status: "failed",
      expires_at: new Date(now + 10 * HOUR_MS).toISOString(),
    });
    const runningReport = makeWakeup({
      id: "w-running",
      status: "expired",
      last_task_id: "t-2",
      last_task_status: "running",
      expires_at: new Date(now + 2 * HOUR_MS).toISOString(),
    });
    const completedReport = makeWakeup({
      id: "w-done",
      status: "fired",
      last_task_id: "t-3",
      last_task_status: "completed",
    });

    expect(wakeupReportState(failedReport)).toBe("failed");
    expect(wakeupReportState(runningReport)).toBe("running");
    expect(wakeupReportState(completedReport)).toBeNull();
    expect(wakeupReportState(makeWakeup({ status: "fired", last_task_id: "t-4", last_task_status: "queued" }))).toBe("waiting");

    expect(activeWakeupsByDeadline([activeLater, activeSoon, failedReport]).map((w) => w.id)).toEqual([
      "w-soon",
      "w-later",
    ]);
    expect(
      openWakeups([activeLater, completedReport, runningReport, activeSoon, failedReport]).map((w) => w.id),
    ).toEqual(["w-failed", "w-soon", "w-running", "w-later"]);
    expect(hasActiveWakeups([failedReport])).toBe(false);
    expect(hasActiveWakeups([failedReport, activeSoon])).toBe(true);
  });

  it("clamps custom times, resolves divider/failure keys, formats clocks, and keeps wakeup dividers", () => {
    expect(clampPickedWakeupTime(now - 1000, now, DAY_MS)).toBeNull();
    expect(clampPickedWakeupTime(now + 2 * DAY_MS, now, DAY_MS)).toBeNull();
    expect(clampPickedWakeupTime(now + HOUR_MS, now, DAY_MS)).toBe(now + HOUR_MS);

    expect(
      resolveWakeupDividerReason(
        { task_id: "t-1", message_kind: "wakeup" },
        makeWakeup({ last_task_id: "t-1", end_reason: "manual" }),
      ),
    ).toBe("manual");
    expect(
      resolveWakeupDividerReason(
        { task_id: "t-1", message_kind: "wakeup" },
        makeWakeup({ last_task_id: "t-1", status: "expired" }),
      ),
    ).toBe("expired");
    expect(
      resolveWakeupDividerReason({ task_id: "t-9", message_kind: "wakeup" }, undefined),
    ).toBe("generic");

    expect(resolveWakeupFailureReasonKey({ status: "failed", end_reason: "access_lost" })).toBe("access_lost");
    expect(resolveWakeupFailureReasonKey({ status: "active", end_reason: "access_lost" })).toBeNull();

    expect(formatWakeupInterval(600, "zh-CN")).toBe("10 分钟");
    expect(formatWakeupInterval(3600, "en-US")).toBe("1 hour");
    expect(formatWakeupRelativeTime("en-US", new Date(now + 2 * HOUR_MS).toISOString(), now)).toBeTruthy();
    expect(formatWakeupDeadlineClock(new Date(now + HOUR_MS).toISOString(), now, "en-US")).toMatch(/\d\d:\d\d/);

    const all = [
      { id: "m1", message_kind: "message" as const },
      { id: "m2", message_kind: "wakeup" as const },
      { id: "m3", message_kind: "project_kickoff" as const },
      { id: "m4", message_kind: "message" as const },
    ];
    const filtered = [all[0]!, all[3]!];
    expect(includeWakeupDividerMessages(all, filtered).map((m) => m.id)).toEqual([
      "m1",
      "m2",
      "m4",
    ]);
  });
});

describe("chat:wakeup_changed realtime invalidation & optimistic cancel", () => {
  it("optimistically marks cancelled wakeup without touching others", () => {
    const rows = [makeWakeup({ id: "w1" }), makeWakeup({ id: "w2" })];
    const next = optimisticallyCancelChatWakeup(rows, "w1", "2026-12-29T11:00:00Z");
    expect(next?.[0]?.status).toBe("cancelled");
    expect(next?.[0]?.end_reason).toBe("cancelled_by_user");
    expect(next?.[1]?.status).toBe("active");
  });

  it("invalidates session wakeups, myWakeups, and when task_id is present also messages + pendingTask", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    applyChatWakeupChangedToCache(qc, "ws-1", {
      chat_session_id: "sess-1",
      wakeup_id: "wk-1",
      status: "cancelled",
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.wakeups("sess-1") });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.myWakeups("ws-1") });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: chatKeys.messages("sess-1") });

    invalidate.mockClear();
    applyChatWakeupChangedToCache(qc, "ws-1", {
      chat_session_id: "sess-1",
      wakeup_id: "wk-1",
      status: "fired",
      task_id: "task-99",
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.messages("sess-1") });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.pendingTask("sess-1") });
  });

  it("subscribes to chat:wakeup_changed in planChatSessionsSubscriptions", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const handlers = new Map<string, ((payload: unknown) => void)[]>();
    const socket = {
      on(event: WSEventType, cb: (payload: never) => void) {
        const list = handlers.get(event) ?? [];
        list.push(cb as (payload: unknown) => void);
        handlers.set(event, list);
        return () => {};
      },
      onReconnect() {
        return () => {};
      },
    };
    planChatSessionsSubscriptions(qc, socket, "ws-1");
    const payload: WSEventPayload<"chat:wakeup_changed"> = {
      chat_session_id: "sess-42",
      wakeup_id: "wk-7",
      status: "fired",
      task_id: "t-7",
    };
    for (const h of handlers.get("chat:wakeup_changed") ?? []) h(payload);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.wakeups("sess-42") });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.myWakeups("ws-1") });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: chatKeys.sessions("ws-1") });
  });
});
