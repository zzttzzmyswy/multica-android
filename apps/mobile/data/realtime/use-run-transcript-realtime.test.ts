import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { TaskMessagePayload } from "@multica/core/types";

vi.mock("@/lib/use-ws-subscriptions", () => ({
  useWSSubscriptions: vi.fn(),
}));
vi.mock("@/data/api", () => ({
  api: {
    getTaskMessages: vi.fn(),
  },
}));

import { chatKeys, taskMessagesOptions } from "@/data/queries/chat";
import {
  appendTaskMessage,
  refreshTaskMessages,
} from "./chat-ws-updaters";
import { isTargetRunEvent } from "./use-run-transcript-realtime";

function makeMsg(
  overrides: Partial<TaskMessagePayload> & { seq: number },
): TaskMessagePayload {
  return {
    task_id: "11111111-1111-4111-8111-111111111111",
    issue_id: "issue-1",
    type: "text",
    content: `chunk-${overrides.seq}`,
    ...overrides,
  };
}

describe("useRunTranscriptRealtime helpers & cache patching", () => {
  it("matches events by task_id and optional issue_id", () => {
    expect(
      isTargetRunEvent(
        { task_id: "t1", issue_id: "i1" },
        "i1",
        "t1",
      ),
    ).toBe(true);
    expect(
      isTargetRunEvent(
        { task_id: "t1", issue_id: "i2" },
        "i1",
        "t1",
      ),
    ).toBe(false);
    expect(
      isTargetRunEvent(
        { task_id: "t2", issue_id: "i1" },
        "i1",
        "t1",
      ),
    ).toBe(false);
    // Autopilot / chat callers with empty issueId match solely by task_id.
    expect(
      isTargetRunEvent(
        { task_id: "t1", issue_id: "" },
        "",
        "t1",
      ),
    ).toBe(true);
  });

  it("appends task messages sorted by seq, dedupes, and upgrades details_hidden rows", () => {
    const qc = new QueryClient();
    const taskId = "11111111-1111-4111-8111-111111111111";

    appendTaskMessage(qc, makeMsg({ seq: 2, type: "tool_use", tool: "bash", details_hidden: true }));
    appendTaskMessage(qc, makeMsg({ seq: 1, content: "first" }));
    // Duplicate with details_hidden is ignored; full copy replaces hidden copy.
    appendTaskMessage(qc, makeMsg({ seq: 2, type: "tool_use", tool: "bash", details_hidden: true }));
    appendTaskMessage(
      qc,
      makeMsg({ seq: 2, type: "tool_use", tool: "bash", input: { command: "ls" } }),
    );
    // Once full copy is stored, a late details_hidden copy must not downgrade it.
    appendTaskMessage(qc, makeMsg({ seq: 2, type: "tool_use", tool: "bash", details_hidden: true }));

    const rows = qc.getQueryData<TaskMessagePayload[]>(chatKeys.taskMessages(taskId));
    expect(rows?.map((r) => r.seq)).toEqual([1, 2]);
    expect(rows?.[1]?.details_hidden).toBeUndefined();
    expect(rows?.[1]?.input).toEqual({ command: "ls" });
  });

  it("structuralSharing merges backfill with live WS tail without losing newer seqs", () => {
    const taskId = "11111111-1111-4111-8111-111111111111";
    const opts = taskMessagesOptions(taskId);
    const share = opts.structuralSharing as (
      prev: unknown,
      next: unknown,
    ) => TaskMessagePayload[];

    const existing = [
      makeMsg({ seq: 1, content: "old" }),
      makeMsg({ seq: 3, content: "live-tail" }),
    ];
    const backfill = [
      makeMsg({ seq: 1, content: "old" }),
      makeMsg({ seq: 2, content: "backfilled-middle" }),
    ];
    const merged = share(existing, backfill);
    expect(merged.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(merged[2]?.content).toBe("live-tail");
  });

  it("refreshTaskMessages cancels in-flight fetches without reverting WS rows and invalidates", async () => {
    const qc = new QueryClient();
    const taskId = "11111111-1111-4111-8111-111111111111";
    const cancelSpy = vi.spyOn(qc, "cancelQueries");
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    await refreshTaskMessages(qc, taskId);

    expect(cancelSpy).toHaveBeenCalledWith(
      { queryKey: chatKeys.taskMessages(taskId) },
      { revert: false, silent: true },
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: chatKeys.taskMessages(taskId),
    });
  });

  it("wires useRunTranscriptRealtime into the route, dialog, and live RunLog", () => {
    const root = path.resolve(__dirname, "../..");
    const hookSrc = readFileSync(
      path.join(root, "data/realtime/use-run-transcript-realtime.ts"),
      "utf8",
    );
    expect(hookSrc).toContain("ws.subscribeTask(");
    expect(hookSrc).toContain('ws.on("task:message"');
    expect(hookSrc).toContain('ws.on("task:completed"');
    expect(hookSrc).toContain('ws.on("task:failed"');
    expect(hookSrc).toContain('ws.on("task:cancelled"');
    expect(hookSrc).toContain("ws.onReconnect(");

    for (const rel of [
      "app/(app)/[workspace]/issue/[id]/run/[taskId].tsx",
      "components/agent/run-transcript-dialog.tsx",
      "components/issue/run-log.tsx",
    ]) {
      const src = readFileSync(path.join(root, rel), "utf8");
      expect(src, `${rel} should wire useRunTranscriptRealtime`).toContain(
        "useRunTranscriptRealtime(",
      );
    }
  });
});
