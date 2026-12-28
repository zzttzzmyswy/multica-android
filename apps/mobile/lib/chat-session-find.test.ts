import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@multica/core/types";
import {
  chatFindCounter,
  extractChatFindSnippet,
  findInChatMessages,
  isChatCheckinMessage,
  stepChatFindIndex,
  tokenizeChatFindQuery,
} from "./chat-session-find";

function msg(
  id: string,
  content: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    chat_session_id: "sess-1",
    task_id: null,
    role: "assistant",
    content,
    created_at: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

describe("chat-session-find", () => {
  it("tokenizes multi-term queries including CJK, identifiers, and symbols", () => {
    expect(tokenizeChatFindQuery("  MYS-3890  $skill  中文  ")).toEqual([
      "mys-3890",
      "$skill",
      "中文",
    ]);
    expect(tokenizeChatFindQuery("   ")).toEqual([]);
  });

  it("matches multi-term AND queries across CJK, symbols, and issue identifiers", () => {
    const messages = [
      msg("m1", "正在处理 MYS-3890 的 $skill 触发边界"),
      msg("m2", "MYS-3890 已完成，但没有提到那个词"),
      msg("m3", "Checking v0.17.4-myswy.1 docx preview"),
    ];
    const matches = findInChatMessages(messages, "MYS-3890 $skill");
    expect(matches.map((m) => m.messageId)).toEqual(["m1"]);

    const cjkMatches = findInChatMessages(messages, "触发 边界");
    expect(cjkMatches.map((m) => m.messageId)).toEqual(["m1"]);

    const versionMatches = findInChatMessages(messages, "v0.17.4-myswy.1");
    expect(versionMatches.map((m) => m.messageId)).toEqual(["m3"]);
  });

  it("filters out project check-in messages when excludeCheckins is enabled", () => {
    const messages = [
      msg("m1", "Weekly check-in: all systems green", {
        message_kind: "project_checkin",
      }),
      msg("m2", "Manual update: all systems green"),
    ];
    expect(isChatCheckinMessage(messages[0]!)).toBe(true);
    expect(isChatCheckinMessage(messages[1]!)).toBe(false);

    expect(
      findInChatMessages(messages, "systems green", { excludeCheckins: false }),
    ).toHaveLength(2);
    expect(
      findInChatMessages(messages, "systems green", { excludeCheckins: true }).map(
        (m) => m.messageId,
      ),
    ).toEqual(["m2"]);
  });

  it("extracts snippets with highlight offsets and steps counter with wrap-around", () => {
    const snippet = extractChatFindSnippet(
      "Prefix text before MYS-3890 and more suffix text after it.",
      ["mys-3890"],
    );
    expect(snippet.text).toContain("MYS-3890");
    expect(snippet.matchStart).toBeGreaterThanOrEqual(0);
    expect(snippet.matchLength).toBe("mys-3890".length);
    expect(
      snippet.text
        .slice(snippet.matchStart, snippet.matchStart + snippet.matchLength)
        .toLowerCase(),
    ).toBe("mys-3890");

    expect(stepChatFindIndex(0, 3, "prev")).toBe(2);
    expect(stepChatFindIndex(2, 3, "next")).toBe(0);
    expect(chatFindCounter("mys", 3, 1)).toEqual({
      kind: "count",
      current: 2,
      total: 3,
    });
    expect(chatFindCounter("mys", 0, 0)).toEqual({
      kind: "no_matches",
      current: 0,
      total: 0,
    });
    expect(chatFindCounter("", 0, 0)).toEqual({
      kind: "none",
      current: 0,
      total: 0,
    });
  });

  it("respects protocol boundary: never calls /api/chat/history/search", () => {
    const findBarSrc = readFileSync(
      path.resolve(__dirname, "../components/chat/chat-find-bar.tsx"),
      "utf8",
    );
    const chatSrc = readFileSync(
      path.resolve(__dirname, "../app/(app)/[workspace]/(tabs)/chat.tsx"),
      "utf8",
    );
    const projectChatSrc = readFileSync(
      path.resolve(__dirname, "../components/project/project-chat-view.tsx"),
      "utf8",
    );
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const src of [findBarSrc, chatSrc, projectChatSrc]) {
      expect(stripComments(src)).not.toContain("/api/chat/history/search");
    }
    expect(chatSrc).toContain("ChatFindBar");
    expect(projectChatSrc).toContain("ChatFindBar");
    expect(projectChatSrc).toContain("showExcludeCheckins");
  });
});
