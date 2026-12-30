/**
 * Pure presentation helpers for per-run context receipts (MUL-9013).
 *
 * Mirrors `packages/views/common/task-transcript/context-receipt.tsx` so
 * mobile and web compute identical tone, top-level filtering, byte summaries,
 * warning detection, and skill package path normalization.
 */
import type {
  ContextReceipt,
  ContextReceiptSource,
} from "@multica/core/types";

export type ContextReceiptLoadTone = "ok" | "warn" | "muted";

export function loadTone(load: string): ContextReceiptLoadTone {
  switch (load) {
    case "delivered":
    case "verified":
      return "ok";
    case "not_delivered":
      return "warn";
    default:
      return "muted";
  }
}

/** Top-level rows: sources that stand on their own, not sections of another. */
export function topLevelSources(receipt: ContextReceipt): ContextReceiptSource[] {
  return receipt.sources.filter((s) => !s.parent);
}

export interface ContextReceiptDeliveryBytes {
  direct: number;
  files: number;
  instructionFiles: number;
  skillPackages: number;
  otherFiles: number;
}

/** Delivery byte totals across top-level sources only (avoiding double-count). */
export function receiptDeliveryBytes(
  receipt: ContextReceipt,
): ContextReceiptDeliveryBytes {
  const totals: ContextReceiptDeliveryBytes = {
    direct: 0,
    files: 0,
    instructionFiles: 0,
    skillPackages: 0,
    otherFiles: 0,
  };
  for (const source of topLevelSources(receipt)) {
    if (source.delivery === "inline" || source.delivery === "prompt") {
      totals.direct += source.bytes;
    } else if (source.delivery === "file") {
      totals.files += source.bytes;
      switch (source.kind) {
        case "runtime_brief":
        case "existing_instructions":
        case "agent_instructions":
        case "project_description":
          totals.instructionFiles += source.bytes;
          break;
        case "skill":
          totals.skillPackages += source.bytes;
          break;
        default:
          totals.otherFiles += source.bytes;
      }
    }
  }
  return totals;
}

/** Only failed delivery needs attention. Missing load evidence is informational. */
export function receiptWarnings(receipt: ContextReceipt): ContextReceiptSource[] {
  return topLevelSources(receipt).filter((s) => loadTone(s.load) === "warn");
}

/**
 * Formats a source's delivery path:
 *   - Skill file paths preserve URI schemes (`scheme://...`) verbatim even if
 *     their suffix matches `SKILL.md`;
 *   - Filesystem skill paths ending in `SKILL.md` collapse to their enclosing
 *     directory (or `"."` for bare `"SKILL.md"`), matching web's `sourcePath`.
 */
export function formatReceiptSourcePath(
  source: ContextReceiptSource,
): string | undefined {
  if (source.kind === "skill" && source.delivery === "file" && source.path) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source.path)) return source.path;
    return source.path.replace(/(^|[/\\])SKILL\.md$/, "$1") || ".";
  }
  return source.path;
}
