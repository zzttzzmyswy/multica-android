import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { TimelineItem } from "@multica/core/task-transcript";
import {
  buildThinkingEntries,
  extractWebSources,
  formatInspectableStepDetail,
  splitCommandLabel,
  splitTurnWorkLog,
  summarizeShellCommand,
  VISIBLE_SOURCE_CHIPS,
  type ThinkingStepLabels,
} from "./chat-thinking-steps";
import {
  getSavedWorkLogOpen,
  isSteeredMessageId,
  markSteeredMessageId,
  resetChatWorkLogMemory,
  resolveWorkLogInitialOpen,
  saveWorkLogOpen,
  unmarkSteeredMessageId,
} from "./chat-worklog-memory";

const LABELS: ThinkingStepLabels = {
  morePaths: (p, extra) => `${p} +${extra} more`,
  searchWeb: (q) => `Searched web for ${q}`,
  searchWebActive: (q) => `Searching web for ${q}`,
  searchWebFallback: "Searching web",
  readFiles: (c) => `Read ${c} files`,
  readFile: (target) => `Read ${target}`,
  searchCode: (q) => `Searched ${q}`,
  runCommand: (cmd) => `Ran ${cmd}`,
  editTarget: (target) => `Edited ${target}`,
};

function toolUse(
  seq: number,
  tool: string,
  input: Record<string, unknown>,
  callId = "call-1",
): TimelineItem {
  return {
    type: "tool_use",
    seq,
    tool,
    call_id: callId,
    input,
  };
}

function toolResult(
  seq: number,
  output: string,
  callId = "call-1",
): TimelineItem {
  return {
    type: "tool_result",
    seq,
    call_id: callId,
    output,
  };
}

describe("chat-thinking-steps", () => {
  it("extracts deduplicated web sources with zero external icon URLs", () => {
    const sources = extractWebSources(
      undefined,
      JSON.stringify([
        { title: "Multica Docs", url: "https://docs.multica.ai/guide" },
        { title: "Duplicate", url: "https://docs.multica.ai/guide" },
        { title: "GitHub Repo", url: "https://github.com/zzttzzmyswy/multica" },
        { title: "Expo SDK", url: "https://docs.expo.dev/versions/latest" },
        { title: "React Native", url: "https://reactnative.dev/docs/getting-started" },
        { title: "MDN", url: "https://developer.mozilla.org/en-US/" },
      ]),
    );
    expect(sources).toHaveLength(5);
    expect(sources[0]?.href).toBe("https://docs.multica.ai/guide");
    expect(sources[0]?.kind).toBe("web");
    // Zero external favicon URLs in any source chip object.
    for (const s of sources) {
      expect(JSON.stringify(s)).not.toContain("favicon");
      expect(JSON.stringify(s)).not.toContain("google.com/s2");
    }
  });

  it("aggregates web search sources into inline chips + overflow (+N more)", () => {
    const items: TimelineItem[] = [
      toolUse(1, "WebSearch", { query: "multica docx preview" }),
      toolResult(
        2,
        [
          "https://a.example.com/1",
          "https://b.example.com/2",
          "https://c.example.com/3",
          "https://d.example.com/4",
          "https://e.example.com/5",
        ].join("\n"),
      ),
    ];
    const { entries, stepCount } = buildThinkingEntries(items, LABELS);
    expect(stepCount).toBeGreaterThanOrEqual(1);
    const search = entries.find((e) => e.kind === "search");
    expect(search).toBeDefined();
    if (search && search.kind === "search") {
      expect(search.sources).toHaveLength(VISIBLE_SOURCE_CHIPS);
      expect(search.moreSources).toHaveLength(5 - VISIBLE_SOURCE_CHIPS);
      expect(search.label).toBe("Searched web for multica docx preview");
    }
  });

  it("summarizes and splits shell commands cleanly", () => {
    const summary = summarizeShellCommand(
      '/bin/zsh -lc "cd /repo && pnpm --filter @multica/mobile test"',
    );
    expect(summary).toContain("pnpm");
    const split = splitCommandLabel(LABELS.runCommand, "pnpm test");
    expect(split).toEqual({
      prefix: "Ran",
      command: "pnpm test",
      suffix: "",
    });
  });

  it("redacts secrets in inspectable step details", () => {
    const items: TimelineItem[] = [
      toolUse(1, "Bash", {
        command:
          "curl -H 'Authorization: Bearer secret_token_1234567890' https://api.example.com",
      }),
      toolResult(
        2,
        "ghp_abcdefghijklmnopqrstuvwxyz1234567890\nAPI_KEY=supersecret999\nsk-1234567890abcdefghijklmnop\ngithub_pat_1234567890abcdefghijklmnop",
      ),
    ];
    const { entries } = buildThinkingEntries(items, LABELS);
    const step = entries.find((e) => e.kind === "step");
    expect(step).toBeDefined();
    const detail = formatInspectableStepDetail(step!);
    expect(detail).not.toBeNull();
    const combined = detail!.sections.map((s) => s.content).join("\n");
    expect(combined).not.toContain("secret_token_1234567890");
    expect(combined).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz1234567890");
    expect(combined).not.toContain("supersecret999");
    expect(combined).not.toContain("sk-1234567890abcdefghijklmnop");
    expect(combined).not.toContain("github_pat_1234567890abcdefghijklmnop");
    expect(combined).toContain("[REDACTED");
  });

  it("splits preface prose outside WorkLog and marks streaming answer phase", () => {
    const items: TimelineItem[] = [
      { type: "text", seq: 1, content: "Let me check that file first." },
      toolUse(2, "Read", { file_path: "apps/mobile/app.config.ts" }),
      toolResult(3, "export default ..."),
      { type: "text", seq: 4, content: "All done!" },
    ];
    const liveWithAnswer = splitTurnWorkLog(items, {
      extractTrailingAnswer: true,
    });
    expect(liveWithAnswer.prefaceProse).toBe("Let me check that file first.");
    expect(liveWithAnswer.workLogItems.some((i) => i.type === "tool_use")).toBe(
      true,
    );
    expect(liveWithAnswer.trailingAnswer).toBe("All done!");
    expect(liveWithAnswer.isActivePhase).toBe(false);

    const failed = splitTurnWorkLog(
      [
        toolUse(1, "Bash", { command: "pnpm build" }),
        toolResult(2, "exit code 1"),
      ],
      { extractTrailingAnswer: false },
    );
    expect(failed.workLogItems.length).toBe(2);
    expect(failed.prefaceProse).toBe("");
  });
});

describe("chat-worklog-memory", () => {
  beforeEach(() => {
    resetChatWorkLogMemory();
  });

  it("expands active turns, collapses answered turns, and preserves manual toggles", () => {
    expect(
      resolveWorkLogInitialOpen({
        sessionId: "sess-1",
        foldKey: "t1",
        isActivePhase: true,
        hasSteps: true,
      }),
    ).toBe(true);

    expect(
      resolveWorkLogInitialOpen({
        sessionId: "sess-1",
        foldKey: "t1",
        isActivePhase: false,
        hasSteps: true,
      }),
    ).toBe(false);

    // User manually expands settled turn -> survives re-mount.
    saveWorkLogOpen("sess-1", "t1", true);
    expect(getSavedWorkLogOpen("sess-1", "t1")).toBe(true);
    expect(
      resolveWorkLogInitialOpen({
        sessionId: "sess-1",
        foldKey: "t1",
        isActivePhase: false,
        hasSteps: true,
      }),
    ).toBe(true);

    // User manually collapses active turn -> stays collapsed.
    saveWorkLogOpen("sess-1", "t2", false);
    expect(
      resolveWorkLogInitialOpen({
        sessionId: "sess-1",
        foldKey: "t2",
        isActivePhase: true,
        hasSteps: true,
      }),
    ).toBe(false);
  });

  it("tracks steered message IDs cleanly", () => {
    expect(isSteeredMessageId("msg-1")).toBe(false);
    markSteeredMessageId("msg-1");
    expect(isSteeredMessageId("msg-1")).toBe(true);
    unmarkSteeredMessageId("msg-1");
    expect(isSteeredMessageId("msg-1")).toBe(false);
  });

  it("wires ChatThinkingStream in chat-message-list without StatusPill or ChatTimeline", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../components/chat/chat-message-list.tsx"),
      "utf8",
    );
    expect(src).toContain("ChatThinkingStream");
    expect(src).not.toContain("<StatusPill");
    expect(src).not.toContain("<ChatTimeline");
  });
});
