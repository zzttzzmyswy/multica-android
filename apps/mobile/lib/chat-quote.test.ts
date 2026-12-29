process.env.EXPO_PUBLIC_API_URL = "https://api.test";

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@multica/core/types";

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
  extractQuoteExcerpt,
  isQuotableChatMessage,
  isQuotedMessageUnavailableError,
  loadOlderUntilMessageFound,
  toQuotedMessage,
} from "./chat-quote";
import {
  ChatMessageSchema,
  ChatQueuedTaskSchema,
  ChatQuotedMessageSchema,
} from "@/data/schemas";
import {
  DRAFT_NEW_SESSION,
  useChatDraftsStore,
} from "@/data/stores/chat-drafts-store";

let api: typeof import("@/data/api").api;
let ApiError: typeof import("@/data/api").ApiError;

beforeAll(async () => {
  ({ api, ApiError } = await import("@/data/api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
  useChatDraftsStore.setState({ drafts: {}, quotedMessages: {} });
});

function msg(over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m-1",
    chat_session_id: "sess-1",
    role: "assistant",
    content: "Here is the summary.",
    task_id: "t-1",
    created_at: "2026-12-29T10:00:00Z",
    ...over,
  };
}

describe("ChatQuotedMessageSchema tolerance", () => {
  it("parses valid quoted_message on ChatMessage and ChatQueuedTask", () => {
    const parsedMsg = ChatMessageSchema.parse({
      id: "m-2",
      chat_session_id: "sess-1",
      role: "user",
      content: "Clarify point 2",
      quoted_message: {
        id: "m-1",
        role: "assistant",
        content: "1. Build\n2. Release",
        attachment_name: "spec.md",
      },
    });
    expect(parsedMsg.quoted_message).toEqual({
      id: "m-1",
      role: "assistant",
      content: "1. Build\n2. Release",
      attachment_name: "spec.md",
    });

    const parsedQueue = ChatQueuedTaskSchema.parse({
      task_id: "t-9",
      status: "queued",
      created_at: "2026-12-29T10:01:00Z",
      content: "Follow up",
      quoted_message: { id: "m-1", unavailable: true },
    });
    expect(parsedQueue.quoted_message?.unavailable).toBe(true);
  });

  it("drops malformed quoted_message without breaking parent message", () => {
    expect(ChatQuotedMessageSchema.parse({ id: "" })).toBeUndefined();
    const parsedMsg = ChatMessageSchema.parse({
      id: "m-3",
      chat_session_id: "sess-1",
      role: "user",
      content: "Still renders",
      quoted_message: { bad: true },
    });
    expect(parsedMsg.content).toBe("Still renders");
    expect(parsedMsg.quoted_message).toBeUndefined();
  });
});

describe("sendChatMessage quoted_message_id & 409 detection", () => {
  const fetchSpy = () =>
    vi.spyOn(
      api as unknown as { fetch: (path: string, init?: RequestInit) => Promise<unknown> },
      "fetch",
    );

  it("sends quoted_message_id only when provided", async () => {
    const spy = fetchSpy().mockResolvedValue({
      message_id: "m-10",
      task_id: "t-10",
      created_at: "2026-12-29T10:05:00Z",
    });

    await api.sendChatMessage("sess-1", "About that", {
      quotedMessageId: "m-1",
    });
    const [, init] = spy.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      content: "About that",
      steer: true,
      quoted_message_id: "m-1",
    });

    await api.sendChatMessage("sess-1", "Plain send");
    const [, init2] = spy.mock.calls[1]!;
    expect(JSON.parse(String(init2?.body))).toEqual({
      content: "Plain send",
      steer: true,
    });
  });

  it("recognizes 409 quoted_message_unavailable via code or reason_code", () => {
    expect(
      isQuotedMessageUnavailableError(
        new ApiError("conflict", 409, { code: "quoted_message_unavailable" }),
      ),
    ).toBe(true);
    expect(
      isQuotedMessageUnavailableError(
        new ApiError("conflict", 409, { reason_code: "quoted_message_unavailable" }),
      ),
    ).toBe(true);
    expect(
      isQuotedMessageUnavailableError(
        new ApiError("conflict", 409, { code: "other_conflict" }),
      ),
    ).toBe(false);
    expect(isQuotedMessageUnavailableError(new Error("boom"))).toBe(false);
  });
});

describe("isQuotableChatMessage, toQuotedMessage, and extractQuoteExcerpt", () => {
  it("allows delivered user/assistant messages with text or attachments and rejects ineligible rows", () => {
    expect(isQuotableChatMessage(msg())).toBe(true);
    expect(isQuotableChatMessage(msg({ role: "user", content: "Hi" }))).toBe(true);
    expect(
      isQuotableChatMessage(
        msg({
          content: "   ",
          attachments: [{ id: "a-1", filename: "report.pdf" } as never],
        }),
      ),
    ).toBe(true);

    expect(isQuotableChatMessage(msg({ id: "optimistic-1" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ id: "optimistic:1" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ failure_reason: "timeout" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ message_kind: "project_notice" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ message_kind: "onboarding_kickoff" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ message_kind: "wakeup" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ message_kind: "no_response" }))).toBe(false);
    expect(isQuotableChatMessage(msg({ content: "   ", attachments: [] }))).toBe(false);
  });

  it("extracts concise single-line excerpt and falls back to attachment_name", () => {
    const q = toQuotedMessage(
      msg({
        content: "```ts\nconst x = 1;\n```\nSee [spec](https://example.com) **now**",
        attachments: [{ id: "a-1", filename: "diagram.png" } as never],
      }),
    );
    expect(q.attachment_name).toBe("diagram.png");
    expect(extractQuoteExcerpt(q)).toBe("const x = 1; See spec now");

    expect(
      extractQuoteExcerpt({ content: "  ", attachment_name: "invoice.pdf" }),
    ).toBe("invoice.pdf");

    const long = extractQuoteExcerpt({ content: "a".repeat(200) }, 20);
    expect(long.length).toBeLessThanOrEqual(20);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("loadOlderUntilMessageFound pagination helper", () => {
  it("returns true immediately when target is already in the loaded window", async () => {
    const loadOlder = vi.fn(async () => true);
    const found = await loadOlderUntilMessageFound({
      messageId: "m-2",
      getMessages: () => [{ id: "m-1" }, { id: "m-2" }],
      hasMore: () => true,
      loadOlder,
    });
    expect(found).toBe(true);
    expect(loadOlder).not.toHaveBeenCalled();
  });

  it("pages backwards until the target message arrives", async () => {
    const pages = [[{ id: "m-5" }], [{ id: "m-3" }, { id: "m-4" }], [{ id: "m-1" }, { id: "m-2" }]];
    let loaded = [...pages[0]!];
    let cursor = 1;

    const found = await loadOlderUntilMessageFound({
      messageId: "m-1",
      getMessages: () => loaded,
      hasMore: () => cursor < pages.length,
      loadOlder: async () => {
        loaded = [...pages[cursor]!, ...loaded];
        cursor += 1;
        return true;
      },
    });
    expect(found).toBe(true);
    expect(cursor).toBe(3);
  });

  it("returns false when exhausted or aborted mid-walk", async () => {
    let aborted = false;
    const foundAborted = await loadOlderUntilMessageFound({
      messageId: "missing",
      getMessages: () => [{ id: "m-5" }],
      hasMore: () => true,
      isAborted: () => aborted,
      loadOlder: async () => {
        aborted = true;
        return true;
      },
    });
    expect(foundAborted).toBe(false);
  });
});

describe("useChatDraftsStore quote persistence", () => {
  it("keeps typed draft text when clearing quote and promotes both on new session", () => {
    const store = useChatDraftsStore.getState();
    store.setDraft(DRAFT_NEW_SESSION, "My draft body");
    store.setQuotedMessage(DRAFT_NEW_SESSION, { id: "m-1", role: "assistant", content: "Old" });
    store.promoteNewDraft("sess-9");

    expect(useChatDraftsStore.getState().drafts["sess-9"]).toBe("My draft body");
    expect(useChatDraftsStore.getState().quotedMessages["sess-9"]?.id).toBe("m-1");

    useChatDraftsStore.getState().clearQuotedMessage("sess-9");
    expect(useChatDraftsStore.getState().quotedMessages["sess-9"]).toBeUndefined();
    expect(useChatDraftsStore.getState().drafts["sess-9"]).toBe("My draft body");
  });
});
