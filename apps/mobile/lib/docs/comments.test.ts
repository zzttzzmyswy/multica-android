import { describe, expect, it } from "vitest";
import type { DocComment, DocTaskRun } from "@multica/core/types";
import {
  docThreadRuns,
  groupDocThreads,
  isActiveDocRun,
  partitionDocThreads,
} from "./comments";

function comment(
  partial: Partial<DocComment> & { id: string; content: string },
): DocComment {
  return {
    docId: "doc-1",
    parentId: null,
    authorType: "member",
    authorId: "u-1",
    anchorQuote: "",
    anchorPrefix: "",
    anchorSuffix: "",
    resolvedAt: null,
    resolvedByType: null,
    resolvedById: null,
    createdAt: "2026-12-08T10:00:00Z",
    updatedAt: "2026-12-08T10:00:00Z",
    ...partial,
  };
}

function run(
  partial: Partial<DocTaskRun> & { id: string; status: string },
): DocTaskRun {
  return {
    agentId: "agent-1",
    docThreadId: "t-1",
    failureReason: "",
    error: null,
    createdAt: "2026-12-08T10:00:00Z",
    completedAt: null,
    canCancel: true,
    ...partial,
  };
}

describe("doc comments grouping & thread runs", () => {
  it("groups replies under root threads and partitions open vs resolved", () => {
    const threads = groupDocThreads([
      comment({ id: "t-1", content: "Open root", anchorQuote: "line 1" }),
      comment({
        id: "t-2",
        content: "Resolved root",
        resolvedAt: "2026-12-08T11:00:00Z",
      }),
      comment({ id: "r-1", parentId: "t-1", content: "Reply 1" }),
      comment({ id: "orphan", parentId: "missing", content: "Ignored" }),
    ]);

    expect(threads).toHaveLength(2);
    expect(threads[0]?.replies.map((r) => r.id)).toEqual(["r-1"]);

    const { open, resolved } = partitionDocThreads(threads);
    expect(open.map((t) => t.root.id)).toEqual(["t-1"]);
    expect(resolved.map((t) => t.root.id)).toEqual(["t-2"]);
  });

  it("selects active runs and latest failed run per agent, ordered oldest first", () => {
    expect(isActiveDocRun({ status: "deferred" })).toBe(true);
    expect(isActiveDocRun({ status: "completed" })).toBe(false);

    // Newest first (server order)
    const runs: DocTaskRun[] = [
      run({ id: "r-new-running", agentId: "a-1", status: "running" }),
      run({ id: "r-old-failed", agentId: "a-1", status: "failed" }),
      run({ id: "r-a2-failed", agentId: "a-2", status: "failed" }),
      run({ id: "r-a3-done", agentId: "a-3", status: "completed" }),
      run({
        id: "r-other-thread",
        agentId: "a-4",
        docThreadId: "t-2",
        status: "running",
      }),
    ];

    const shown = docThreadRuns(runs, "t-1");
    expect(shown.map((r) => r.id)).toEqual(["r-a2-failed", "r-new-running"]);
  });
});
