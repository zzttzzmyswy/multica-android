/**
 * ChatQueue 纯逻辑：从 pendingTask 提取排队任务行、判断 head 是否允许
 * Steer、解析编辑回填草稿、相邻调序、就地更新、以及超 3 条折叠计算。
 *
 * UI 层之外的纯逻辑都在这里，对齐 web `chat-inline-queue.tsx`（MUL-11734）。
 */
import type { ChatPendingTask, ChatQueuedTask } from "@multica/core/types";

/** Maximum queued items visible before collapsing behind "+N more" (web parity). */
export const INLINE_QUEUE_COLLAPSE_LIMIT = 3;

/** Head 状态允许「立即发送」（Steer）的集合 —— 对齐 web chat-queue.tsx
 *  `canSendNow = headStatus === dispatched|running|waiting_local_directory`。 */
const STEERABLE_HEAD_STATUSES = new Set([
  "dispatched",
  "running",
  "waiting_local_directory",
]);

export function queueRows(
  pendingTask: ChatPendingTask | null | undefined,
): ChatQueuedTask[] {
  return pendingTask?.queued_tasks ?? [];
}

export function canSteer(
  pendingTask: ChatPendingTask | null | undefined,
): boolean {
  return (
    pendingTask?.status !== undefined &&
    STEERABLE_HEAD_STATUSES.has(pendingTask.status)
  );
}

export function isOptimisticQueuedTask(
  task: Pick<ChatQueuedTask, "task_id">,
): boolean {
  return (
    task.task_id.startsWith("optimistic:") ||
    task.task_id.startsWith("optimistic-")
  );
}

/** True when at least two persisted queued tasks exist and can be reordered. */
export function canReorderQueuedTasks(
  tasks: readonly ChatQueuedTask[],
): boolean {
  let persisted = 0;
  for (const t of tasks) {
    if (!isOptimisticQueuedTask(t)) persisted += 1;
    if (persisted > 1) return true;
  }
  return false;
}

/**
 * Compute the new ordered `task_ids` array for moving `taskId` up or down by
 * one slot among persisted tasks. Returns `null` when out of bounds, the task
 * is optimistic, or its target neighbor is optimistic.
 */
export function reorderQueuedTaskIds(
  tasks: readonly ChatQueuedTask[],
  taskId: string,
  direction: "up" | "down",
): string[] | null {
  const index = tasks.findIndex((t) => t.task_id === taskId);
  if (index < 0) return null;
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= tasks.length) return null;
  const current = tasks[index];
  const neighbor = tasks[targetIndex];
  if (
    !current ||
    !neighbor ||
    isOptimisticQueuedTask(current) ||
    isOptimisticQueuedTask(neighbor)
  ) {
    return null;
  }
  const persisted = tasks.filter((t) => !isOptimisticQueuedTask(t));
  const pIndex = persisted.findIndex((t) => t.task_id === taskId);
  const pTarget = persisted.findIndex((t) => t.task_id === neighbor.task_id);
  if (pIndex < 0 || pTarget < 0) return null;
  const nextIds = persisted.map((t) => t.task_id);
  const tmp = nextIds[pIndex]!;
  nextIds[pIndex] = nextIds[pTarget]!;
  nextIds[pTarget] = tmp;
  return nextIds;
}

/** Immutably patch one queued task after an in-place server `PATCH` update. */
export function applyQueuedTaskUpdate(
  pendingTask: ChatPendingTask | undefined,
  updatedTask: ChatQueuedTask,
): ChatPendingTask {
  if (!pendingTask?.queued_tasks) return pendingTask ?? {};
  return {
    ...pendingTask,
    queued_tasks: pendingTask.queued_tasks.map((task) =>
      task.task_id === updatedTask.task_id
        ? {
            ...task,
            ...updatedTask,
            // Preserve locally cached quote preview if server echo omits it.
            quoted_message: updatedTask.quoted_message ?? task.quoted_message,
          }
        : task,
    ),
  };
}

/** Immutably replace `queued_tasks` with the server-returned reordered list,
 *  preserving any trailing optimistic items not yet acknowledged by the server. */
export function applyQueuedTasksReorder(
  pendingTask: ChatPendingTask | undefined,
  reordered: readonly ChatQueuedTask[],
): ChatPendingTask {
  if (!pendingTask) return { queued_tasks: [...reordered] };
  const serverIds = new Set(reordered.map((t) => t.task_id));
  const trailingOptimistic = (pendingTask.queued_tasks ?? []).filter(
    (t) => isOptimisticQueuedTask(t) && !serverIds.has(t.task_id),
  );
  return {
    ...pendingTask,
    queued_tasks: [...reordered, ...trailingOptimistic],
  };
}

export interface QueuedTasksCollapseSlice {
  visibleTasks: ChatQueuedTask[];
  hiddenCount: number;
  hasOverflow: boolean;
  isCollapsed: boolean;
}

/**
 * Compute visible vs hidden queued tasks when queue length exceeds
 * `INLINE_QUEUE_COLLAPSE_LIMIT` (3). Auto-expands if the currently edited task
 * sits inside the overflow tail so inline editing is never hidden.
 */
export function sliceVisibleQueuedTasks(
  tasks: readonly ChatQueuedTask[],
  expanded: boolean,
  activeEditingTaskId: string | null = null,
): QueuedTasksCollapseSlice {
  const hasOverflow = tasks.length > INLINE_QUEUE_COLLAPSE_LIMIT;
  const editingInOverflow = Boolean(
    activeEditingTaskId &&
      tasks
        .slice(INLINE_QUEUE_COLLAPSE_LIMIT)
        .some((task) => task.task_id === activeEditingTaskId),
  );
  const isCollapsed = hasOverflow && !expanded && !editingInOverflow;
  const visibleTasks = isCollapsed
    ? tasks.slice(0, INLINE_QUEUE_COLLAPSE_LIMIT)
    : [...tasks];
  return {
    visibleTasks,
    hiddenCount: tasks.length - visibleTasks.length,
    hasOverflow,
    isCollapsed,
  };
}

/** 编辑回填的草稿正文；空内容返回 null，由调用方用 `chat.queue.fallback`
 *  占位文案兜底（web `t($ => $.queue.fallback)`）。 */
export function queueEditDraftText(task: ChatQueuedTask): string | null {
  const trimmed = task.content?.trim();
  return trimmed ? trimmed : null;
}

/** Refresh canonical queue state even if a network failure made the result
 * ambiguous. The local cancellation (including draft restoration) is only
 * committed by the fulfilled action; rejection never evicts a pending row. */
export async function reconcileQueueCancellation(
  applyConfirmedAction: () => Promise<void>,
  refreshPending: () => void,
): Promise<void> {
  try {
    await applyConfirmedAction();
  } finally {
    refreshPending();
  }
}
