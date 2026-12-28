import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentTask, TaskMessagePayload } from "@multica/core/types";
import {
  buildRunTranscript,
  buildRunTranscriptEntries,
  clipTranscriptOutput,
  deriveCancelButtonState,
  getRunDiagnostics,
  isCancellableRunStatus,
  isRunTranscriptTaskId,
  runToolContext,
  runTranscriptRoute,
} from "./run-transcript";

const TASK_ID = "11111111-1111-4111-8111-111111111111";

function msg(
  overrides: Partial<TaskMessagePayload> & { seq: number },
): TaskMessagePayload {
  return {
    task_id: TASK_ID,
    issue_id: "issue-1",
    type: "text",
    ...overrides,
  };
}

describe("run-transcript pure helpers", () => {
  it("validates UUID task ids and builds typed route objects", () => {
    expect(isRunTranscriptTaskId(TASK_ID)).toBe(true);
    expect(isRunTranscriptTaskId("optimistic-1")).toBe(false);
    expect(isRunTranscriptTaskId(undefined)).toBe(false);

    expect(runTranscriptRoute("acme", "issue-42", TASK_ID)).toEqual({
      pathname: "/[workspace]/issue/[id]/run/[taskId]",
      params: { workspace: "acme", id: "issue-42", taskId: TASK_ID },
    });
  });

  it("classifies every cancellable status including deferred and waiting_local_directory", () => {
    const expected: Record<AgentTask["status"], boolean> = {
      queued: true,
      deferred: true,
      dispatched: true,
      waiting_local_directory: true,
      running: true,
      completed: false,
      failed: false,
      cancelled: false,
    };
    for (const [status, cancellable] of Object.entries(expected)) {
      expect(
        isCancellableRunStatus(status as AgentTask["status"]),
        status,
      ).toBe(cancellable);
    }
  });

  it("coalesces adjacent streaming text/thinking fragments and redacts secrets spanning flushes", () => {
    const tokenPart1 = "ghp_1234567890abcdef";
    const tokenPart2 = "1234567890abcdef1234";
    const out = buildRunTranscript([
      msg({ seq: 3, type: "text", content: `Token=${tokenPart1}` }),
      msg({ seq: 4, type: "text", content: tokenPart2, created_at: "2026-12-28T10:00:02Z" }),
      msg({ seq: 1, type: "thinking", content: "Plan: " }),
      msg({ seq: 2, type: "thinking", content: "inspect repo" }),
    ]);

    expect(out).toHaveLength(2);
    expect(out[0]?.type).toBe("thinking");
    expect(out[0]?.content).toBe("Plan: inspect repo");
    expect(out[1]?.type).toBe("text");
    expect(out[1]?.content).not.toContain(tokenPart1 + tokenPart2);
    expect(out[1]?.created_at).toBe("2026-12-28T10:00:02Z");
  });

  it("pairs tool_use and tool_result strictly by call_id and keeps missing IDs unpaired", () => {
    const entries = buildRunTranscriptEntries([
      msg({ seq: 1, type: "tool_use", tool: "bash", call_id: "c-a", input: { command: "echo a" } }),
      msg({ seq: 2, type: "tool_use", tool: "bash", call_id: "c-b", input: { command: "echo b" } }),
      // c-b completes before c-a: must pair with c-b, never by completion order.
      msg({ seq: 3, type: "tool_result", tool: "bash", call_id: "c-b", output: "b" }),
      msg({ seq: 4, type: "tool_result", tool: "bash", call_id: "c-a", output: "a" }),
      // Unpaired missing call_id must stay separate.
      msg({ seq: 5, type: "tool_use", tool: "read", input: { file_path: "a.ts" } }),
      msg({ seq: 6, type: "tool_result", tool: "read", output: "contents" }),
    ]);

    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({ kind: "tool", seq: 1 });
    if (entries[0]?.kind === "tool") {
      expect(entries[0].call?.call_id).toBe("c-a");
      expect(entries[0].result?.output).toBe("a");
    }
    if (entries[1]?.kind === "tool") {
      expect(entries[1].call?.call_id).toBe("c-b");
      expect(entries[1].result?.output).toBe("b");
    }
    if (entries[2]?.kind === "tool") {
      expect(entries[2].call?.tool).toBe("read");
      expect(entries[2].result).toBeUndefined();
    }
    if (entries[3]?.kind === "tool") {
      expect(entries[3].call).toBeUndefined();
      expect(entries[3].result?.output).toBe("contents");
    }
  });

  it("extracts and redacts tool context, clips oversized output, and builds diagnostics", () => {
    const secret = "ghp_1234567890abcdef1234567890abcdef1234";
    const ctx = runToolContext(
      msg({ seq: 1, type: "tool_use", input: { command: `curl -H ${secret}` } }),
    );
    expect(ctx).toBeDefined();
    expect(ctx).not.toContain(secret);

    const longOut = "x".repeat(9_000);
    const clipped = clipTranscriptOutput(longOut, false, 8_000);
    expect(clipped.clipped).toBe(true);
    expect(clipped.text.length).toBe(8_003);
    const expanded = clipTranscriptOutput(longOut, true, 8_000);
    expect(expanded.clipped).toBe(true);
    expect(expanded.text.length).toBe(9_000);

    const diag = getRunDiagnostics(
      {
        status: "failed",
        failure_reason: "timeout",
        error: `Failed with ${secret}`,
      },
      (key) => (key === "failureReason.timeout" ? "Timed out" : key),
    );
    expect(diag?.reasonLabel).toBe("Timed out");
    expect(diag?.error).not.toContain(secret);
    expect(
      getRunDiagnostics({ status: "completed", failure_reason: "", error: null }),
    ).toBeNull();
  });

  it("derives RunCancelButton state cleanly across pending, paused, success, and error", () => {
    expect(
      deriveCancelButtonState({
        isPending: false,
        isSuccess: false,
        isPaused: false,
        isError: false,
      }),
    ).toEqual({ disabled: false, labelKey: "runs.cancel", showError: false });

    expect(
      deriveCancelButtonState({
        isPending: true,
        isSuccess: false,
        isPaused: true,
        isError: false,
      }),
    ).toEqual({
      disabled: true,
      labelKey: "runs.cancelWaitingConnection",
      showError: false,
    });

    expect(
      deriveCancelButtonState({
        isPending: false,
        isSuccess: true,
        isPaused: false,
        isError: false,
      }),
    ).toEqual({ disabled: true, labelKey: "runs.cancelling", showError: false });

    expect(
      deriveCancelButtonState({
        isPending: false,
        isSuccess: false,
        isPaused: false,
        isError: true,
      }),
    ).toEqual({ disabled: false, labelKey: "runs.cancel", showError: true });
  });

  it("registers the run transcript route in [workspace]/_layout.tsx and wires RunCancelButton", () => {
    const root = path.resolve(__dirname, "..");
    const layout = readFileSync(
      path.join(root, "app/(app)/[workspace]/_layout.tsx"),
      "utf8",
    );
    expect(layout).toContain('name="issue/[id]/run/[taskId]"');

    for (const rel of [
      "components/issue/run-row.tsx",
      "components/agent/run-transcript-dialog.tsx",
      "app/(app)/[workspace]/issue/[id]/run/[taskId].tsx",
    ]) {
      const src = readFileSync(path.join(root, rel), "utf8");
      expect(src, `${rel} should wire RunCancelButton`).toContain(
        "<RunCancelButton",
      );
    }
  });
});
