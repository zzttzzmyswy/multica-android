import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "../..");
const en = JSON.parse(
  readFileSync(path.join(__dirname, "locales/en.json"), "utf8"),
) as Record<string, string>;
const zh = JSON.parse(
  readFileSync(path.join(__dirname, "locales/zh.json"), "utf8"),
) as Record<string, string>;

const PLACEHOLDER_RE = /\{\{([a-zA-Z0-9_]+)\}\}/g;

function placeholders(s: string): string[] {
  return [...s.matchAll(PLACEHOLDER_RE)].map((m) => m[1]!).sort();
}

describe("Agent Question Cards i18n & wiring", () => {
  const questionKeys = Object.keys(en)
    .filter((k) => k.startsWith("comment.question."))
    .sort();

  it("defines complete en/zh parity and matching placeholders for all comment.question.* keys", () => {
    expect(questionKeys.length).toBeGreaterThanOrEqual(35);
    const zhQuestionKeys = Object.keys(zh)
      .filter((k) => k.startsWith("comment.question."))
      .sort();
    expect(zhQuestionKeys).toEqual(questionKeys);

    for (const key of questionKeys) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(zh[key], `zh ${key}`).toBeTruthy();
      expect(zh[key], `zh ${key} should be translated`).not.toBe(en[key]);
      expect(placeholders(zh[key]!), `placeholders for ${key}`).toEqual(
        placeholders(en[key]!),
      );
    }
  });

  it("labels agent_question and question_follow_up inbox types in both locales", () => {
    expect(en["inbox.type.agent_question"]).toBe("Waiting for your answer");
    expect(zh["inbox.type.agent_question"]).toBe("等你回答");
    expect(en["inbox.type.question_follow_up"]).toBe("Follow up");
    expect(zh["inbox.type.question_follow_up"]).toBe("待跟进");
  });

  it("wires AgentQuestionBody, AgentQuestionAnswerBody, OpenQuestionJumpPill, delete reopen, and realtime sync", () => {
    const commentCard = readFileSync(
      path.join(APP_ROOT, "components/issue/comment-card.tsx"),
      "utf8",
    );
    expect(commentCard).toContain("<AgentQuestionBody");
    expect(commentCard).toContain("<AgentQuestionAnswerBody");
    expect(commentCard).toContain("!entry.question");
    expect(commentCard).toContain("!entry.question_answer");

    const issueScreen = readFileSync(
      path.join(APP_ROOT, "app/(app)/[workspace]/issue/[id].tsx"),
      "utf8",
    );
    expect(issueScreen).toContain("<OpenQuestionJumpPill");
    expect(issueScreen).toContain("onOffscreenOpenQuestionChange");

    const issuesMutations = readFileSync(
      path.join(APP_ROOT, "data/mutations/issues.ts"),
      "utf8",
    );
    expect(issuesMutations).toContain("onInboxQuestionReopened");
    expect(issuesMutations).toContain("question_answer?.question_comment_id");

    const inboxRealtime = readFileSync(
      path.join(APP_ROOT, "data/realtime/use-inbox-realtime.ts"),
      "utf8",
    );
    expect(inboxRealtime).toContain("handleCommentUpdatedQuestionSync");

    const issueRealtime = readFileSync(
      path.join(APP_ROOT, "data/realtime/use-issue-realtime.ts"),
      "utf8",
    );
    expect(issueRealtime).toContain("handleCommentUpdatedQuestionSync");

    const questionCard = readFileSync(
      path.join(APP_ROOT, "components/issue/agent-question-card.tsx"),
      "utf8",
    );
    expect(questionCard).toMatch(/=\s*memo\(/);
  });
});
