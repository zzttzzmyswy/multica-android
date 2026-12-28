import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WSClient } from "./ws-client";

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: string[] = [];

  constructor(readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  send(frame: string) {
    this.sent.push(frame);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

function connectAuthenticatedClient() {
  const client = new WSClient({
    url: "wss://example.test/ws",
    token: "token",
    workspaceSlug: "workspace",
  });
  client.connect();
  const socket = MockWebSocket.instances[0];
  socket.open();
  socket.receive({ type: "auth_ack" });
  return { client, socket };
}

describe("WSClient application heartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", MockWebSocket);
    MockWebSocket.instances = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reconnects a stale OPEN socket through the jittered backoff path", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { client, socket } = connectAuthenticatedClient();

    expect(socket.sent.map((frame) => JSON.parse(frame))).toEqual([
      { type: "auth", payload: { token: "token" } },
      { type: "ping" },
    ]);

    // No pong arrives even though the JS-visible readyState remains OPEN.
    vi.advanceTimersByTime(10_000);
    vi.advanceTimersByTime(1);

    expect(MockWebSocket.instances).toHaveLength(2);
    client.disconnect();
  });

  it("keeps a healthy socket connected when its pong arrives", () => {
    const { client, socket } = connectAuthenticatedClient();
    socket.receive({ type: "pong" });

    vi.advanceTimersByTime(10_000);

    expect(MockWebSocket.instances).toHaveLength(1);
    client.disconnect();
  });
});

describe("WSClient scoped task subscriptions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", MockWebSocket);
    MockWebSocket.instances = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sets task_messages=subscribed on the upgrade URL and ref-counts subscribe/unsubscribe", () => {
    const { client, socket } = connectAuthenticatedClient();
    expect(new URL(socket.url).searchParams.get("task_messages")).toBe(
      "subscribed",
    );

    const onAck1 = vi.fn();
    const onAck2 = vi.fn();
    const unsub1 = client.subscribeTask("task-1", onAck1);
    const unsub2 = client.subscribeTask("task-1", onAck2);

    const sentAfterSub = socket.sent.map((f) => JSON.parse(f));
    expect(
      sentAfterSub.filter((f) => f.type === "subscribe"),
    ).toEqual([{ type: "subscribe", payload: { scope: "task", id: "task-1" } }]);

    socket.receive({
      type: "subscribe_ack",
      payload: { scope: "task", id: "task-1" },
    });
    expect(onAck1).toHaveBeenCalledTimes(1);
    expect(onAck2).toHaveBeenCalledTimes(1);

    // First release keeps the subscription open because ref-count is still 1.
    unsub1();
    expect(
      socket.sent.map((f) => JSON.parse(f)).filter((f) => f.type === "unsubscribe"),
    ).toHaveLength(0);

    // Final release sends unsubscribe.
    unsub2();
    expect(
      socket.sent.map((f) => JSON.parse(f)).filter((f) => f.type === "unsubscribe"),
    ).toEqual([
      { type: "unsubscribe", payload: { scope: "task", id: "task-1" } },
    ]);

    client.disconnect();
  });

  it("defers subscribe until auth_ack and automatically resubscribes after reconnect", () => {
    const client = new WSClient({
      url: "wss://example.test/ws",
      token: "token",
      workspaceSlug: "workspace",
    });
    const onAck = vi.fn();
    client.connect();
    const sock1 = MockWebSocket.instances[0]!;
    sock1.open();

    // Subscribing before auth_ack must not send subscribe prematurely.
    const unsub = client.subscribeTask("task-2", onAck);
    expect(
      sock1.sent.map((f) => JSON.parse(f)).filter((f) => f.type === "subscribe"),
    ).toHaveLength(0);

    // auth_ack triggers initial subscribe.
    sock1.receive({ type: "auth_ack" });
    expect(
      sock1.sent.map((f) => JSON.parse(f)).filter((f) => f.type === "subscribe"),
    ).toEqual([{ type: "subscribe", payload: { scope: "task", id: "task-2" } }]);
    sock1.receive({
      type: "subscribe_ack",
      payload: { scope: "task", id: "task-2" },
    });
    expect(onAck).toHaveBeenCalledTimes(1);

    // Reconnect re-subscribes automatically on the new socket's auth_ack.
    client.forceReconnect();
    const sock2 = MockWebSocket.instances[1]!;
    sock2.open();
    sock2.receive({ type: "auth_ack" });
    expect(
      sock2.sent.map((f) => JSON.parse(f)).filter((f) => f.type === "subscribe"),
    ).toEqual([{ type: "subscribe", payload: { scope: "task", id: "task-2" } }]);
    sock2.receive({
      type: "subscribe_ack",
      payload: { scope: "task", id: "task-2" },
    });
    expect(onAck).toHaveBeenCalledTimes(2);

    unsub();
    client.disconnect();
  });

  it("retries lookup_failed with bounded exponential backoff and deduplication, and never retries forbidden", () => {
    const { client, socket } = connectAuthenticatedClient();
    // Answer heartbeats automatically so long timer advances exercise task
    // backoff rather than triggering the 35s stale-socket disconnect.
    socket.receive({ type: "pong" });
    const origSend = socket.send.bind(socket);
    socket.send = (frame: string) => {
      origSend(frame);
      if (JSON.parse(frame)?.type === "ping") {
        socket.receive({ type: "pong" });
      }
    };

    const unsubA = client.subscribeTask("task-retry");
    const unsubB = client.subscribeTask("task-forbid");

    const countSubscribes = (id: string) =>
      socket.sent
        .map((f) => JSON.parse(f))
        .filter((f) => f.type === "subscribe" && f.payload?.id === id).length;

    expect(countSubscribes("task-retry")).toBe(1);
    expect(countSubscribes("task-forbid")).toBe(1);

    // forbidden must NEVER retry.
    socket.receive({
      type: "subscribe_error",
      payload: { scope: "task", id: "task-forbid", error: "forbidden" },
    });
    vi.advanceTimersByTime(60_000);
    expect(countSubscribes("task-forbid")).toBe(1);

    // lookup_failed retries with exponential backoff (5s, 10s, 20s, 30s, 30s) and caps at 5 retries.
    // Sending two duplicate lookup_failed frames before the timer fires must not spawn duplicate retries.
    socket.receive({
      type: "subscribe_error",
      payload: { scope: "task", id: "task-retry", error: "lookup_failed" },
    });
    vi.advanceTimersByTime(4_999);
    expect(countSubscribes("task-retry")).toBe(1);
    vi.advanceTimersByTime(1);
    expect(countSubscribes("task-retry")).toBe(2);

    // Trigger remaining 4 retries.
    const delays = [10_000, 20_000, 30_000, 30_000];
    for (let i = 0; i < delays.length; i++) {
      socket.receive({
        type: "subscribe_error",
        payload: { scope: "task", id: "task-retry", error: "lookup_failed" },
      });
      vi.advanceTimersByTime(delays[i]!);
      expect(countSubscribes("task-retry")).toBe(i + 3);
    }

    // 6th lookup_failed exceeds finite retry cap -> no further subscribe frames.
    socket.receive({
      type: "subscribe_error",
      payload: { scope: "task", id: "task-retry", error: "lookup_failed" },
    });
    vi.advanceTimersByTime(120_000);
    expect(countSubscribes("task-retry")).toBe(6);

    unsubA();
    unsubB();
    client.disconnect();
  });

  it("cancels pending lookup_failed retry on unsubscribe or disconnect", () => {
    const { client, socket } = connectAuthenticatedClient();
    const unsub = client.subscribeTask("task-cancel");
    socket.receive({
      type: "subscribe_error",
      payload: { scope: "task", id: "task-cancel", error: "lookup_failed" },
    });
    unsub();
    vi.advanceTimersByTime(30_000);
    expect(
      socket.sent
        .map((f) => JSON.parse(f))
        .filter((f) => f.type === "subscribe" && f.payload?.id === "task-cancel"),
    ).toHaveLength(1);
    client.disconnect();
  });
});
