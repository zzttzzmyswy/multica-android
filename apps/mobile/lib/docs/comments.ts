/**
 * Discussion grouping, filtering, and thread-run selection for Workspace Docs.
 *
 * Mirrors `groupDocThreads` (`packages/views/docs/components/doc-comments-panel.tsx`)
 * and `docThreadRuns` / `isActiveDocRun` (`packages/views/docs/components/doc-thread-runs.tsx`).
 */
import type { DocComment, DocTaskRun } from "@multica/core/types";

export interface DocThread {
  root: DocComment;
  replies: DocComment[];
}

/** Discussions in creation order, each with its replies in order. */
export function groupDocThreads(comments: readonly DocComment[]): DocThread[] {
  const threads = new Map<string, DocThread>();
  for (const c of comments) {
    if (!c.parentId) threads.set(c.id, { root: c, replies: [] });
  }
  for (const c of comments) {
    if (c.parentId) threads.get(c.parentId)?.replies.push(c);
  }
  return [...threads.values()];
}

export function partitionDocThreads(threads: readonly DocThread[]): {
  open: DocThread[];
  resolved: DocThread[];
} {
  const open: DocThread[] = [];
  const resolved: DocThread[] = [];
  for (const th of threads) {
    if (th.root.resolvedAt) resolved.push(th);
    else open.push(th);
  }
  return { open, resolved };
}

const ACTIVE_DOC_RUN_STATUSES = new Set([
  "queued",
  "dispatched",
  "waiting_local_directory",
  "running",
  "deferred",
]);

export function isActiveDocRun(run: Pick<DocTaskRun, "status">): boolean {
  return ACTIVE_DOC_RUN_STATUSES.has(run.status);
}

/**
 * Runs shown on one discussion, oldest first: every active run plus an agent's
 * failed run while it is that agent's latest on the discussion.
 * Input `runs` is newest first (matching `GET /api/docs/{id}/task-runs`).
 */
export function docThreadRuns(
  runs: readonly DocTaskRun[],
  threadId: string,
): DocTaskRun[] {
  const seen = new Set<string>();
  const shown: DocTaskRun[] = [];
  for (const run of runs) {
    if (run.docThreadId !== threadId) continue;
    const latest = !seen.has(run.agentId);
    seen.add(run.agentId);
    if (isActiveDocRun(run) || (latest && run.status === "failed")) {
      shown.push(run);
    }
  }
  return shown.reverse();
}
