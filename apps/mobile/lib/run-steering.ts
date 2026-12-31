/**
 * Pure steering receipt helpers — mirrors web
 * `packages/core/issues/run-steering.ts` & `steer-receipts.tsx`.
 * Kept React-Native-free so every branch is Node Vitest covered.
 */
import type {
  AgentTask,
  CommentSupplementReceipt,
  TimelineEntry,
} from "@multica/core/types";
import { isDeletedComment } from "@/lib/comment-deletion";

/** The run-scoped capability that lets a running turn take additional input. */
export const TASK_SUPPLEMENT_CAPABILITY = "task-supplement-v1";

export interface DeliveredSteer {
  id: string;
  actorType: string;
  actorId: string;
  content: string;
  deliveredAt: string;
}

const TERMINAL_TASK_STATUSES: ReadonlySet<AgentTask["status"]> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

export function isTerminalTaskStatus(
  status: AgentTask["status"] | string | undefined,
): boolean {
  if (!status) return false;
  return TERMINAL_TASK_STATUSES.has(status as AgentTask["status"]);
}

type ReceiptFields = Pick<
  TimelineEntry,
  | "supplements"
  | "supplement_task_id"
  | "supplement_status"
  | "supplement_failure_reason"
  | "supplement_delivered_at"
>;

/**
 * Every running turn a comment steered. Servers that predate multi-run
 * steering send only the single `supplement_*` fields without `agent_id`.
 */
export function commentSupplementReceipts(
  entry: ReceiptFields,
): CommentSupplementReceipt[] {
  if (entry.supplements && entry.supplements.length > 0) {
    return entry.supplements;
  }
  if (!entry.supplement_task_id || !entry.supplement_status) return [];
  return [
    {
      task_id: entry.supplement_task_id,
      status: entry.supplement_status,
      failure_reason: entry.supplement_failure_reason,
      delivered_at: entry.supplement_delivered_at,
    },
  ];
}

/** Fast O(1) check used by CommentCard so non-steered comments mount zero extra hooks. */
export function hasCommentSupplementReceipts(entry: ReceiptFields): boolean {
  return Boolean(
    (entry.supplements && entry.supplements.length > 0) ||
      (entry.supplement_task_id && entry.supplement_status),
  );
}

/** A receipt whose turn has not received it yet. */
export function isSupplementInFlight(
  receipt: CommentSupplementReceipt,
): boolean {
  return receipt.status === "pending" || receipt.status === "delivering";
}

export function deliveredSteersForTask(
  timeline: readonly TimelineEntry[],
  taskId: string,
): DeliveredSteer[] {
  const steers: DeliveredSteer[] = [];
  for (let i = 0; i < timeline.length; i++) {
    const entry = timeline[i]!;
    if (entry.type !== "comment" || isDeletedComment(entry)) continue;
    const receipt = commentSupplementReceipts(entry).find(
      (r) => r.task_id === taskId && r.status === "delivered" && r.delivered_at,
    );
    if (!receipt?.delivered_at) continue;
    steers.push({
      id: entry.id,
      actorType: entry.actor_type,
      actorId: entry.actor_id,
      content: entry.content ?? "",
      deliveredAt: receipt.delivered_at,
    });
  }
  return steers;
}

export interface SupplementFailureResolution {
  reasonKey: string;
  canRetry: boolean;
}

/**
 * Resolves the failure reason i18n key and whether in-place retry is still
 * possible. When a task has already terminated before delivery settles, the
 * receipt surfaces as `turn_ended` and cannot be retried on that run.
 */
export function resolveSupplementFailure(
  receipt: CommentSupplementReceipt,
  taskTerminal: boolean,
): SupplementFailureResolution {
  const inFlight = isSupplementInFlight(receipt);
  const reasonCode = inFlight ? "turn_ended" : receipt.failure_reason;
  let reasonKey: string;
  switch (reasonCode) {
    case "turn_ended":
      reasonKey = "inlineRun.supplementFailureTurnEnded";
      break;
    case "turn_not_started":
      reasonKey = "inlineRun.supplementFailureTurnNotStarted";
      break;
    case "provider_rejected":
      reasonKey = "inlineRun.supplementFailureProviderRejected";
      break;
    case "timeout":
      reasonKey = "inlineRun.supplementFailureTimeout";
      break;
    default:
      reasonKey = "inlineRun.supplementFailureUnknown";
      break;
  }
  return {
    reasonKey,
    canRetry: !taskTerminal && reasonCode !== "turn_ended",
  };
}

const HAN_CHAR = /[\u3400-\u9FFF\uF900-\uFAFF]/;

/**
 * Join agent names naturally for the steer badge ("Lambda 和 Orion" in zh,
 * "Lambda and Orion" in en) without assuming Hermes has `Intl.ListFormat`.
 */
export function formatSteerAgentNames(
  locale: string,
  names: readonly string[],
): string {
  const clean = names.filter(Boolean);
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0]!;
  if (locale.startsWith("zh")) {
    const head = clean.slice(0, -1).join("、");
    const last = clean[clean.length - 1]!;
    const before = head.slice(-1);
    const after = last.charAt(0);
    const joiner = `${before && !HAN_CHAR.test(before) ? " " : ""}和${after && !HAN_CHAR.test(after) ? " " : ""}`;
    return `${head}${joiner}${last}`;
  }
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")}, and ${clean[clean.length - 1]}`;
}
