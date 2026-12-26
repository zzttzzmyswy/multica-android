import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

type Api = typeof import("./api").api;
let api: Api;

beforeAll(async () => {
  const mod = await import("./api");
  api = mod.api;
});

beforeEach(() => {
  vi.restoreAllMocks();
  api.setToken("test-token");
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Agent Question API client", () => {
  it("POSTs answers, optional note, and optional annotations to question-answer", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          question: {
            id: "q-1",
            issue_id: "iss-1",
            question_answered_at: "2026-12-27T01:00:00Z",
            question_answer_comment_id: "a-1",
          },
          answer: {
            id: "a-1",
            issue_id: "iss-1",
            parent_id: "q-1",
            question_answer: {
              question_comment_id: "q-1",
              answers: [{ question_id: "step-1", option_ids: ["opt-a"] }],
              note: "Please verify Android 16",
            },
          },
          agent_started: false,
        },
        201,
      ),
    );

    const res = await api.answerCommentQuestion(
      "q-1",
      [{ question_id: "step-1", option_ids: ["opt-a"] }],
      "Please verify Android 16",
      [{ quote: "target line", note: "Keep this" }],
    );

    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0]!;
    expect(String(url)).toBe("https://api.test/api/comments/q-1/question-answer");
    expect((init as RequestInit).method).toBe("POST");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      answers: [{ question_id: "step-1", option_ids: ["opt-a"] }],
      note: "Please verify Android 16",
      annotations: [{ quote: "target line", note: "Keep this" }],
    });
    expect(res.agent_started).toBe(false);
    expect(res.question.id).toBe("q-1");
    expect(res.answer.id).toBe("a-1");
  });

  it("omits empty note and annotations on question-answer", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          question: { id: "q-1" },
          answer: { id: "a-1" },
          agent_started: true,
        },
        201,
      ),
    );

    await api.answerCommentQuestion("q-1", [
      { question_id: "step-1", option_ids: ["opt-a"] },
    ]);

    const [, init] = spy.mock.calls[0]!;
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      answers: [{ question_id: "step-1", option_ids: ["opt-a"] }],
    });
  });

  it("POSTs to question-dismiss and parses the dismissed comment", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        id: "q-1",
        issue_id: "iss-1",
        question_answered_at: "2026-12-27T01:00:00Z",
        question_dismissed: true,
      }),
    );

    const res = await api.dismissCommentQuestion("q-1");
    const [url, init] = spy.mock.calls[0]!;
    expect(String(url)).toBe("https://api.test/api/comments/q-1/question-dismiss");
    expect((init as RequestInit).method).toBe("POST");
    expect(res.id).toBe("q-1");
    expect(res.question_dismissed).toBe(true);
  });

  it("appends ?fresh=1 on listInbox and getInboxUnreadSummary only when fresh is true", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]));

    await api.listInbox();
    await api.listInbox({ fresh: true });
    await api.getInboxUnreadSummary();
    await api.getInboxUnreadSummary({ fresh: true });

    expect(String(spy.mock.calls[0]![0])).toBe("https://api.test/api/inbox");
    expect(String(spy.mock.calls[1]![0])).toBe("https://api.test/api/inbox?fresh=1");
    expect(String(spy.mock.calls[2]![0])).toBe(
      "https://api.test/api/inbox/unread-summary",
    );
    expect(String(spy.mock.calls[3]![0])).toBe(
      "https://api.test/api/inbox/unread-summary?fresh=1",
    );
  });
});
