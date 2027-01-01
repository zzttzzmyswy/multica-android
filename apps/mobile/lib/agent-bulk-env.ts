/**
 * Pure logic for bulk agent environment-variable management (iteration 333,
 * MUL-7653 / GH #8765 parity).
 *
 * Ports web's `packages/views/agents/components/tabs/env-file.ts` parser +
 * `packages/views/agents/components/agent-bulk-env-dialog.tsx` validation,
 * dry-run payload builder, and result summary into a zero-RN module so the
 * Node vitest lane pins every edge case directly.
 */
import type {
  BatchAgentEnvResult,
  BatchUpdateAgentEnvRequest,
  BatchUpdateAgentEnvResponse,
} from "@multica/core/types";

export type BulkEnvMode = "set" | "unset";

export interface EnvAssignment {
  key: string;
  value: string;
}

export type EnvParseError =
  | { kind: "malformed"; line: number }
  | { kind: "duplicate"; line: number; key: string };

export type EnvParseResult =
  | { ok: true; assignments: EnvAssignment[] }
  | { ok: false; error: EnvParseError };

export const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const ASSIGNMENT_PATTERN =
  /^(?:export[\t ]+)?([A-Za-z_][A-Za-z0-9_]*)[\t ]*=(.*)$/;
const ASSIGNMENT_PREFIX_PATTERN =
  /^(?:export[\t ]+)?[A-Za-z_][A-Za-z0-9_]*[\t ]*=/;

function parseQuotedValue(rawValue: string): string | null {
  const quote = rawValue[0];
  if (quote !== '"' && quote !== "'") return null;

  for (let index = 1; index < rawValue.length; index += 1) {
    if (rawValue[index] === quote) {
      const remainder = rawValue.slice(index + 1);
      if (remainder.trim() === "" || /^[\t ]+#/.test(remainder)) {
        return rawValue.slice(1, index);
      }
    }
  }

  return null;
}

function parseUnquotedValue(
  rawValue: string,
  hadLeadingWhitespace: boolean,
): string {
  for (let index = 0; index < rawValue.length; index += 1) {
    const character = rawValue[index];

    if (
      character === "#" &&
      ((index === 0 && hadLeadingWhitespace) ||
        /\s/.test(rawValue[index - 1] ?? ""))
    ) {
      return rawValue.slice(0, index).trimEnd();
    }
  }

  return rawValue.trimEnd();
}

function parseValue(rawValue: string): string | null {
  const hadLeadingWhitespace = /^[\t ]/.test(rawValue);
  const value = rawValue.trimStart();
  if (value.startsWith('"') || value.startsWith("'")) {
    return parseQuotedValue(value);
  }
  return parseUnquotedValue(value, hadLeadingWhitespace);
}

/** True when pasted text looks like one or more dotenv `KEY=VALUE` lines. */
export function isEnvFilePaste(text: string): boolean {
  const trimmedText = text.trim();
  if (!trimmedText) return false;

  const meaningfulLines = trimmedText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));

  return meaningfulLines.some((line) => ASSIGNMENT_PREFIX_PATTERN.test(line));
}

/** Parse a dotenv-style block without evaluating or rewriting values. */
export function parseEnvFileResult(text: string): EnvParseResult {
  const assignments: EnvAssignment[] = [];
  const keys = new Set<string>();
  const lines = text.replace(/\r\n?/g, "\n").split("\n");

  for (let index = 0; index < lines.length; index += 1) {
    const trimmedLine = (lines[index] ?? "").trim();
    if (trimmedLine === "" || trimmedLine.startsWith("#")) continue;

    const lineNumber = index + 1;
    const match = ASSIGNMENT_PATTERN.exec(trimmedLine);
    if (!match) {
      return { ok: false, error: { kind: "malformed", line: lineNumber } };
    }

    const value = parseValue(match[2] ?? "");
    if (value === null) {
      return { ok: false, error: { kind: "malformed", line: lineNumber } };
    }

    const key = match[1] ?? "";
    if (keys.has(key)) {
      return { ok: false, error: { kind: "duplicate", line: lineNumber, key } };
    }

    keys.add(key);
    assignments.push({ key, value });
  }

  return { ok: true, assignments };
}

/** Returns parsed assignments when at least one valid assignment exists, else null. */
export function parseEnvFile(text: string): EnvAssignment[] | null {
  const result = parseEnvFileResult(text);
  if (!result.ok || result.assignments.length === 0) return null;
  return result.assignments;
}

export interface BulkEnvKeyValidation {
  keys: string[];
  invalidKey: string | null;
  duplicateKey: string | null;
  ready: boolean;
}

export function validateBulkEnvKeys(rawKeys: readonly string[]): BulkEnvKeyValidation {
  const keys = rawKeys.map((k) => k.trim()).filter((k) => k !== "");
  const invalidKey = keys.find((k) => !KEY_PATTERN.test(k)) ?? null;
  const duplicateKey =
    keys.find((k, index) => keys.indexOf(k) !== index) ?? null;
  return {
    keys,
    invalidKey,
    duplicateKey,
    ready: keys.length > 0 && invalidKey === null && duplicateKey === null,
  };
}

/**
 * Dry-run requests deliberately send key names with empty string values so
 * secrets never leave the device until the user confirms Apply.
 */
export function buildBulkEnvDryRunRequest(
  agentIds: readonly string[],
  mode: BulkEnvMode,
  keys: readonly string[],
): BatchUpdateAgentEnvRequest {
  return {
    agent_ids: [...agentIds],
    ...(mode === "set"
      ? { set: Object.fromEntries(keys.map((key) => [key, ""])) }
      : { unset: [...keys] }),
    dry_run: true,
  };
}

export function buildBulkEnvApplyRequest(
  agentIds: readonly string[],
  mode: BulkEnvMode,
  rows: readonly { key: string; value: string }[],
): BatchUpdateAgentEnvRequest {
  const nonEmpty = rows
    .map((r) => ({ key: r.key.trim(), value: r.value }))
    .filter((r) => r.key !== "");
  if (mode === "set") {
    return {
      agent_ids: [...agentIds],
      set: Object.fromEntries(nonEmpty.map((r) => [r.key, r.value])),
    };
  }
  return {
    agent_ids: [...agentIds],
    unset: nonEmpty.map((r) => r.key),
  };
}

export interface BulkEnvTotals {
  agents: number;
  added: number;
  overwritten: number;
  removed: number;
  skipped: number;
  unchanged: number;
  failed: number;
}

export function summarizeBulkEnvResults(
  results: readonly BatchAgentEnvResult[],
): BulkEnvTotals {
  const sum: BulkEnvTotals = {
    agents: 0,
    added: 0,
    overwritten: 0,
    removed: 0,
    skipped: 0,
    unchanged: 0,
    failed: 0,
  };
  for (const result of results) {
    if (result.status === "updated") {
      sum.agents += 1;
      sum.added += result.added.length;
      sum.overwritten += result.overwritten.length;
      sum.removed += result.removed.length;
    } else if (result.status === "unchanged") {
      sum.unchanged += 1;
    } else if (result.status === "failed") {
      sum.skipped += 1;
      sum.failed += 1;
    } else if (result.status === "skipped") {
      sum.skipped += 1;
    }
  }
  return sum;
}

export type BulkEnvApplyOutcome =
  | { kind: "unconfirmed" }
  | { kind: "partial"; updated: number; failed: number }
  | { kind: "applied"; updated: number };

export function classifyBulkEnvOutcome(
  response: BatchUpdateAgentEnvResponse,
): BulkEnvApplyOutcome {
  if (response.unconfirmed) return { kind: "unconfirmed" };
  const updated = response.results.filter((r) => r.status === "updated").length;
  const failed = response.results.filter((r) => r.status === "failed").length;
  if (failed > 0) return { kind: "partial", updated, failed };
  return { kind: "applied", updated };
}
