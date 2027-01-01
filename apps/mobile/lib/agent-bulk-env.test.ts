import { describe, expect, it } from "vitest";
import {
  KEY_PATTERN,
  buildBulkEnvApplyRequest,
  buildBulkEnvDryRunRequest,
  classifyBulkEnvOutcome,
  isEnvFilePaste,
  parseEnvFile,
  parseEnvFileResult,
  summarizeBulkEnvResults,
  validateBulkEnvKeys,
} from "./agent-bulk-env";
import {
  isGeneratedAgentAvatarPath,
  resolveAgentAvatarUri,
} from "./agent-avatar";

describe("agent-bulk-env dotenv parser", () => {
  it("parses plain, exported, quoted, and inline-commented lines", () => {
    const input = [
      "# comment line",
      "",
      "FOO=bar",
      "export BAZ=qux # trailing comment",
      'QUOTED="hello # not a comment"',
      "SINGLE='single value' # after quote",
      "EMPTY=",
      "HASH_INLINE=abc#123",
    ].join("\n");
    expect(parseEnvFile(input)).toEqual([
      { key: "FOO", value: "bar" },
      { key: "BAZ", value: "qux" },
      { key: "QUOTED", value: "hello # not a comment" },
      { key: "SINGLE", value: "single value" },
      { key: "EMPTY", value: "" },
      { key: "HASH_INLINE", value: "abc#123" },
    ]);
  });

  it("reports malformed and duplicate lines with 1-based line numbers", () => {
    expect(parseEnvFileResult("# ok\n\nBAD LINE")).toEqual({
      ok: false,
      error: { kind: "malformed", line: 3 },
    });
    expect(parseEnvFileResult('A="unterminated')).toEqual({
      ok: false,
      error: { kind: "malformed", line: 1 },
    });
    expect(parseEnvFileResult("FOO=1\n# note\nFOO=2")).toEqual({
      ok: false,
      error: { kind: "duplicate", line: 3, key: "FOO" },
    });
  });

  it("detects .env paste intent accurately", () => {
    expect(isEnvFilePaste("API_KEY=secret")).toBe(true);
    expect(isEnvFilePaste("# header\nexport TOKEN=abc")).toBe(true);
    expect(isEnvFilePaste("API_KEY")).toBe(false);
    expect(isEnvFilePaste("   \n# comment only")).toBe(false);
  });
});

describe("agent-bulk-env validation, payloads, and summaries", () => {
  it("validates key pattern and duplicate keys", () => {
    expect(KEY_PATTERN.test("OPENAI_API_KEY")).toBe(true);
    expect(KEY_PATTERN.test("_PRIVATE_1")).toBe(true);
    expect(KEY_PATTERN.test("1BAD")).toBe(false);
    expect(KEY_PATTERN.test("HAS-DASH")).toBe(false);

    expect(validateBulkEnvKeys(["  FOO ", "BAR", ""])).toEqual({
      keys: ["FOO", "BAR"],
      invalidKey: null,
      duplicateKey: null,
      ready: true,
    });
    expect(validateBulkEnvKeys(["FOO", "1BAD"])).toMatchObject({
      invalidKey: "1BAD",
      ready: false,
    });
    expect(validateBulkEnvKeys(["FOO", "FOO"])).toMatchObject({
      duplicateKey: "FOO",
      ready: false,
    });
  });

  it("never sends secret values in dry_run requests", () => {
    expect(buildBulkEnvDryRunRequest(["a1", "a2"], "set", ["SECRET"])).toEqual({
      agent_ids: ["a1", "a2"],
      set: { SECRET: "" },
      dry_run: true,
    });
    expect(buildBulkEnvDryRunRequest(["a1"], "unset", ["OLD_KEY"])).toEqual({
      agent_ids: ["a1"],
      unset: ["OLD_KEY"],
      dry_run: true,
    });
  });

  it("builds apply requests for set and unset modes", () => {
    expect(
      buildBulkEnvApplyRequest(["a1"], "set", [
        { key: " TOKEN ", value: "s3cr3t" },
        { key: "  ", value: "ignored" },
      ]),
    ).toEqual({
      agent_ids: ["a1"],
      set: { TOKEN: "s3cr3t" },
    });
    expect(
      buildBulkEnvApplyRequest(["a1", "a2"], "unset", [
        { key: "OLD", value: "ignored" },
      ]),
    ).toEqual({
      agent_ids: ["a1", "a2"],
      unset: ["OLD"],
    });
  });

  it("summarizes preview results and classifies apply outcomes", () => {
    const totals = summarizeBulkEnvResults([
      {
        agent_id: "a1",
        status: "updated",
        added: ["K1"],
        overwritten: ["K2"],
        removed: [],
      },
      {
        agent_id: "a2",
        status: "unchanged",
        added: [],
        overwritten: [],
        removed: [],
      },
      {
        agent_id: "a3",
        status: "skipped",
        reason: "forbidden",
        added: [],
        overwritten: [],
        removed: [],
      },
      {
        agent_id: "a4",
        status: "failed",
        reason: "error",
        added: [],
        overwritten: [],
        removed: [],
      },
    ]);
    expect(totals).toEqual({
      agents: 1,
      added: 1,
      overwritten: 1,
      removed: 0,
      skipped: 2,
      unchanged: 1,
      failed: 1,
    });

    expect(
      classifyBulkEnvOutcome({ dry_run: false, results: [], unconfirmed: true }),
    ).toEqual({ kind: "unconfirmed" });
    expect(
      classifyBulkEnvOutcome({
        dry_run: false,
        results: [
          { agent_id: "a1", status: "updated", added: ["K1"], overwritten: [], removed: [] },
          { agent_id: "a2", status: "failed", added: [], overwritten: [], removed: [] },
        ],
      }),
    ).toEqual({ kind: "partial", updated: 1, failed: 1 });
    expect(
      classifyBulkEnvOutcome({
        dry_run: false,
        results: [
          { agent_id: "a1", status: "updated", added: ["K1"], overwritten: [], removed: [] },
        ],
      }),
    ).toEqual({ kind: "applied", updated: 1 });
  });
});

describe("agent-avatar suggestion URI resolution", () => {
  it("recognizes valid server-generated avatar paths and resolves against baseUrl", () => {
    expect(isGeneratedAgentAvatarPath("/api/agent-avatars/v1/0.png")).toBe(true);
    expect(isGeneratedAgentAvatarPath("/api/agent-avatars/v2/42.png")).toBe(true);
    expect(isGeneratedAgentAvatarPath("/api/agent-avatars/v0/1.png")).toBe(false);
    expect(isGeneratedAgentAvatarPath("/api/agent-avatars/v1/01.png")).toBe(false);
    expect(isGeneratedAgentAvatarPath("emoji:🦊")).toBe(false);

    expect(
      resolveAgentAvatarUri("/api/agent-avatars/v1/12.png", "https://mu.zztweb.top/"),
    ).toBe("https://mu.zztweb.top/api/agent-avatars/v1/12.png");
    expect(resolveAgentAvatarUri("https://cdn.example.com/a.png", null)).toBe(
      "https://cdn.example.com/a.png",
    );
    expect(resolveAgentAvatarUri("emoji:🦊", "https://mu.zztweb.top")).toBeNull();
    expect(resolveAgentAvatarUri("/api/agent-avatars/v1/12.png", "")).toBeNull();
  });
});
