import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextReceipt } from "@multica/core/types";
import { TaskContextReceiptResponseSchema } from "@/data/schemas";
import {
  formatReceiptSourcePath,
  loadTone,
  receiptDeliveryBytes,
  receiptWarnings,
  topLevelSources,
} from "./context-receipt";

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

let api: typeof import("@/data/api").api;

beforeAll(async () => {
  api = (await import("@/data/api")).api;
});

beforeEach(() => {
  vi.restoreAllMocks();
});

const SAMPLE_RECEIPT: ContextReceipt = {
  schema_version: 1,
  runtime: "claude",
  runtime_version: "1.2.3",
  model: "claude-opus-4-6",
  prompt_bytes: 400,
  brief_bytes: 1200,
  brief_delivery: "file",
  resumed_session: false,
  mcp_servers: ["github"],
  sources: [
    {
      kind: "task_prompt",
      bytes: 400,
      delivery: "prompt",
      load: "delivered",
    },
    {
      kind: "runtime_brief",
      bytes: 1200,
      delivery: "file",
      path: "AGENTS.md",
      load: "verified",
    },
    {
      kind: "agent_instructions",
      bytes: 500,
      delivery: "embedded",
      parent: "runtime_brief",
      load: "delivered",
    },
    {
      kind: "skill",
      name: "multica-platform",
      bytes: 3200,
      delivery: "file",
      path: ".agents/skills/multica-platform/SKILL.md",
      load: "unverified",
    },
    {
      kind: "custom_blob",
      bytes: 128,
      delivery: "file",
      path: ".agents/extra.txt",
      load: "not_delivered",
    },
  ],
};

describe("TaskContextReceiptResponseSchema lenient parsing", () => {
  it("drops malformed source rows without discarding the receipt", () => {
    const parsed = TaskContextReceiptResponseSchema.parse({
      receipt: {
        runtime: "codex",
        sources: [
          { kind: "task_prompt", bytes: 200, delivery: "prompt", load: "delivered" },
          { not_a_kind: 123 },
          null,
        ],
      },
      recorded_at: "2026-12-30T00:00:00Z",
    });

    expect(parsed.receipt?.runtime).toBe("codex");
    expect(parsed.receipt?.sources).toHaveLength(1);
    expect(parsed.receipt?.sources[0]?.kind).toBe("task_prompt");
  });

  it("handles null receipt cleanly", () => {
    const parsed = TaskContextReceiptResponseSchema.parse({ receipt: null });
    expect(parsed.receipt).toBeNull();
  });
});

describe("context-receipt pure helpers", () => {
  it("maps load statuses to tones", () => {
    expect(loadTone("delivered")).toBe("ok");
    expect(loadTone("verified")).toBe("ok");
    expect(loadTone("not_delivered")).toBe("warn");
    expect(loadTone("unverified")).toBe("muted");
    expect(loadTone("verified_other_version")).toBe("muted");
    expect(loadTone("future_load_state")).toBe("muted");
  });

  it("filters top-level sources, computes byte totals without double counting, and isolates warnings", () => {
    const top = topLevelSources(SAMPLE_RECEIPT);
    expect(top).toHaveLength(4);
    expect(top.some((s) => s.kind === "agent_instructions")).toBe(false);

    expect(receiptDeliveryBytes(SAMPLE_RECEIPT)).toEqual({
      direct: 400,
      files: 1200 + 3200 + 128,
      instructionFiles: 1200,
      skillPackages: 3200,
      otherFiles: 128,
    });

    const warnings = receiptWarnings(SAMPLE_RECEIPT);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.kind).toBe("custom_blob");
  });

  it("normalizes skill SKILL.md paths to package directories while preserving URI schemes", () => {
    expect(
      formatReceiptSourcePath({
        kind: "skill",
        delivery: "file",
        bytes: 100,
        load: "unverified",
        path: ".agents/skills/multica/SKILL.md",
      }),
    ).toBe(".agents/skills/multica/");

    expect(
      formatReceiptSourcePath({
        kind: "skill",
        delivery: "file",
        bytes: 100,
        load: "unverified",
        path: "C:\\skills\\multica\\SKILL.md",
      }),
    ).toBe("C:\\skills\\multica\\");

    expect(
      formatReceiptSourcePath({
        kind: "skill",
        delivery: "file",
        bytes: 100,
        load: "unverified",
        path: "SKILL.md",
      }),
    ).toBe(".");

    expect(
      formatReceiptSourcePath({
        kind: "skill",
        delivery: "file",
        bytes: 100,
        load: "unverified",
        path: "https://example.com/skills/demo/SKILL.md",
      }),
    ).toBe("https://example.com/skills/demo/SKILL.md");

    expect(
      formatReceiptSourcePath({
        kind: "runtime_brief",
        delivery: "file",
        bytes: 100,
        load: "verified",
        path: "AGENTS.md",
      }),
    ).toBe("AGENTS.md");
  });
});

describe("api.getTaskContextReceipt", () => {
  it("fetches GET /api/tasks/:id/context-receipt", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ receipt: SAMPLE_RECEIPT }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const res = await api.getTaskContextReceipt("task-99");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.test/api/tasks/task-99/context-receipt",
    );
    expect(res.receipt?.runtime).toBe("claude");
  });
});
