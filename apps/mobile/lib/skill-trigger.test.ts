import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  hasActiveSkillRef,
  isDollarSkillQueryValid,
  isMentionBoundaryAfter,
} from "@multica/core/markdown";
import {
  buildSkillPickerItems,
  isInsideCodeContext,
  matchSkillTrigger,
  replaceSkillTrigger,
  serializeSkillRef,
} from "./skill-trigger";
import { preprocessSkillLinks } from "./markdown/preprocess";

describe("hasActiveSkillRef (Goldmark AST parity)", () => {
  it("detects active $skill and legacy /skill references", () => {
    expect(hasActiveSkillRef("Run [$deploy](slash://skill/sk-1) please")).toBe(
      true,
    );
    expect(hasActiveSkillRef("Run [/deploy](slash://skill/sk-1)")).toBe(true);
    expect(hasActiveSkillRef("Normal text without skill refs")).toBe(false);
  });

  it("ignores skill references inside fenced code, inline code, and blockquotes", () => {
    expect(
      hasActiveSkillRef("```md\n[$deploy](slash://skill/sk-1)\n```"),
    ).toBe(false);
    expect(
      hasActiveSkillRef("~~~\n[$deploy](slash://skill/sk-1)\n~~~"),
    ).toBe(false);
    expect(hasActiveSkillRef("Use `[$deploy](slash://skill/sk-1)`")).toBe(
      false,
    );
    expect(hasActiveSkillRef("> [$deploy](slash://skill/sk-1)")).toBe(false);
  });
});

describe("matchSkillTrigger & skill picker", () => {
  it("respects trigger boundaries, CJK boundaries, and guest gating", () => {
    expect(matchSkillTrigger("$dep")).toEqual({
      from: 0,
      query: "dep",
    });
    expect(matchSkillTrigger("请运行$dep")).toEqual({
      from: 3,
      query: "dep",
    });
    // Guest cannot trigger $skill
    expect(matchSkillTrigger("$dep", { isGuest: true })).toBeNull();
    // Currency and math must be rejected
    expect(matchSkillTrigger("costs $100")).toBeNull();
    expect(matchSkillTrigger("$$x + y")).toBeNull();
    expect(isDollarSkillQueryValid("100")).toBe(false);
    expect(isDollarSkillQueryValid("deploy-prod")).toBe(true);
    expect(isMentionBoundaryAfter("中")).toBe(true);
    expect(isMentionBoundaryAfter("a")).toBe(false);
  });

  it("suppresses $skill inside code fences and inline code", () => {
    expect(isInsideCodeContext("```ts\n$foo")).toBe(true);
    expect(isInsideCodeContext("inline `$foo")).toBe(true);
    expect(isInsideCodeContext("inline `code` $foo")).toBe(false);
    expect(matchSkillTrigger("```\n$foo")).toBeNull();
    expect(matchSkillTrigger("`$foo")).toBeNull();
  });

  it("groups agent-enabled skills ahead of workspace skills and serializes cleanly", () => {
    const items = buildSkillPickerItems(
      [{ id: "s1", name: "deploy", description: "Ship build" }],
      [
        { id: "s1", name: "deploy", description: "Ship build" },
        { id: "s2", name: "design-review", description: "Review UI" },
      ],
      "de",
    );
    expect(items.map((i) => `${i.group}:${i.id}`)).toEqual([
      "agent:s1",
      "workspace:s2",
    ]);

    const ref = serializeSkillRef("s1", "deploy");
    expect(ref).toBe("[$deploy](slash://skill/s1)");
    const replaced = replaceSkillTrigger("Run $de", 4, "de", {
      id: "s1",
      label: "deploy",
    });
    expect(replaced).toBe("Run [$deploy](slash://skill/s1) ");
  });

  it("renders both $label and legacy /label slash://skill links in markdown", () => {
    const out = preprocessSkillLinks(
      "Try [$deploy](slash://skill/sk-1) and [/legacy](slash://skill/sk-2)",
    );
    expect(out).toContain("[`$deploy`](slash://skill/sk-1)");
    expect(out).toContain("[`$legacy`](slash://skill/sk-2)");

    const mdSrc = readFileSync(
      path.resolve(__dirname, "./markdown/markdown.tsx"),
      "utf8",
    );
    expect(mdSrc).toContain("slash://skill/");
    expect(mdSrc).toContain("/more/skills/");

    const chatComposerSrc = readFileSync(
      path.resolve(__dirname, "../components/chat/chat-composer.tsx"),
      "utf8",
    );
    expect(chatComposerSrc).toContain("skillPicker");
    expect(chatComposerSrc).not.toContain("slashSkills=");
  });
});
