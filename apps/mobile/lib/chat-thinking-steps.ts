/**
 * Pure thinking-stream / WorkLog derivation for mobile Chat (aligned with
 * web `packages/views/chat/lib/thinking-steps.ts`, `chat-stage.ts`,
 * `build-steps.ts`, and `trace-event-presenter.ts` — MUL-11779 / 6e3241a5c4).
 *
 * Zero React Native imports so vitest exercises every branch in Node.
 */
import type { AgentAvailability } from "@multica/core/agents";
import type { TaskMessagePayload } from "@multica/core/types";
import { redactSecrets, type TimelineItem } from "@multica/core/task-transcript";

/* -------------------------------------------------------------------------- */
/* Stage & Tool Classification (mirrors packages/views/chat/components/chat-stage.ts) */
/* -------------------------------------------------------------------------- */

export type ChatStageKey =
  | "offline"
  | "reconnecting"
  | "retrying"
  | "queued"
  | "waiting_local_directory"
  | "starting_up"
  | "thinking"
  | "typing";

export type ChatToolKey =
  | "running_command"
  | "reading_files"
  | "searching_code"
  | "making_edits"
  | "searching_web"
  | "fallback";

export interface StageDecision {
  stageKey: ChatStageKey;
  toolKey?: ChatToolKey;
  static?: boolean;
  needsWaitReason?: boolean;
}

/**
 * Unified regex-based tool classification covering Claude, Codex, Gemini/Agy,
 * and MCP tool naming conventions. Unknown tools fall back to "fallback".
 */
export function classifyToolKey(toolName: string | undefined): ChatToolKey {
  const name = (toolName ?? "").trim().toLowerCase();
  if (!name) return "fallback";
  if (/(?:^|[_.:/-])(web_?search|web_?fetch|search_?web|read_?url|fetch_?url|browse)/.test(name)) {
    return "searching_web";
  }
  if (/(?:^|[_.:/-])(bash|shell|exec|exec_?command|run_?command|terminal|cmd|command_status)/.test(name)) {
    return "running_command";
  }
  if (/(?:^|[_.:/-])(write|edit|multi_?edit|patch|apply_?patch|replace|create_?file|delete_?file)/.test(name)) {
    return "making_edits";
  }
  if (/(?:^|[_.:/-])(grep|search|find_?by_?name|ripgrep|rg|code_?search)/.test(name)) {
    return "searching_code";
  }
  if (/(?:^|[_.:/-])(read|view_?file|glob|list_?dir|ls|cat|inspect|outline)/.test(name)) {
    return "reading_files";
  }
  return "fallback";
}

export function effectiveTaskStatus(
  status: string | undefined,
  taskMessages: readonly Partial<TaskMessagePayload>[],
): string | undefined {
  if (status === "deferred") return status;
  return taskMessages.length > 0 ? "running" : status;
}

export function pickStageKeys(
  status: string | undefined,
  taskMessages: readonly Partial<TaskMessagePayload>[],
  availability: AgentAvailability | undefined,
): StageDecision {
  if (status === "deferred") return { stageKey: "retrying" };
  if (
    (status === "queued" || status === "dispatched") &&
    availability === "offline"
  ) {
    return { stageKey: "offline", static: true };
  }
  if (
    (status === "queued" || status === "dispatched") &&
    availability === "unstable"
  ) {
    return { stageKey: "reconnecting" };
  }
  if (status === "waiting_local_directory") {
    return {
      stageKey: "waiting_local_directory",
      static: true,
      needsWaitReason: true,
    };
  }
  if (status === "queued") return { stageKey: "queued" };
  if (status === "dispatched") return { stageKey: "starting_up" };

  let latest: Partial<TaskMessagePayload> | null = null;
  for (let i = taskMessages.length - 1; i >= 0; i--) {
    const m = taskMessages[i];
    if (m && m.type !== "error" && m.type !== "tool_result") {
      latest = m;
      break;
    }
  }

  if (!latest) return { stageKey: "thinking" };
  if (latest.type === "thinking") return { stageKey: "thinking" };
  if (latest.type === "text") return { stageKey: "typing" };
  if (latest.type === "tool_use") {
    const toolKey = classifyToolKey(latest.tool);
    return { stageKey: "thinking", toolKey };
  }
  return { stageKey: "thinking" };
}

/* -------------------------------------------------------------------------- */
/* Trace Step Pairing & Formatting                                            */
/* -------------------------------------------------------------------------- */

export interface TraceCallStep {
  kind: "call";
  seq: number;
  tool: string;
  call?: TimelineItem;
  result?: TimelineItem;
  startedAt?: string;
  endedAt?: string;
}

export interface TraceMessageStep {
  kind: "text" | "thinking" | "error";
  seq: number;
  item: TimelineItem;
  startedAt?: string;
}

export type TraceStep = TraceCallStep | TraceMessageStep;

export function buildSteps(items: readonly TimelineItem[]): TraceStep[] {
  const steps: TraceStep[] = [];
  const open = new Map<string, TraceCallStep[]>();

  for (const item of items) {
    const callId = item.call_id;
    const pairingKey = callId ? `id:${callId}` : `tool:${item.tool ?? ""}`;
    if (item.type === "tool_use") {
      const tool = item.tool ?? "";
      const step: TraceCallStep = {
        kind: "call",
        seq: item.seq,
        tool,
        call: item,
        startedAt: item.created_at,
      };
      steps.push(step);
      const queue = open.get(pairingKey);
      if (queue) queue.push(step);
      else open.set(pairingKey, [step]);
      continue;
    }
    if (item.type === "tool_result") {
      const tool = item.tool ?? "";
      const pending = open.get(pairingKey)?.shift();
      if (pending) {
        pending.result = item;
        pending.endedAt = item.created_at;
        continue;
      }
      steps.push({
        kind: "call",
        seq: item.seq,
        tool,
        result: item,
        startedAt: item.created_at,
        endedAt: item.created_at,
      });
      continue;
    }
    steps.push({
      kind: item.type,
      seq: item.seq,
      item,
      startedAt: item.created_at,
    });
  }

  return steps;
}

export function shortenTracePath(p: string): string {
  const parts = p.split("/");
  if (parts.length <= 3) return p;
  return ".../" + parts.slice(-2).join("/");
}

const SHELL_WRAPPER_PATTERN =
  /^(?:\/[\w./-]*\/)?(?:zsh|bash|sh|fish)\s+(?:-[a-z]+\s+)*(['"])([\s\S]+)\1$/;

export function stripShellWrapper(command: string): string {
  const match = SHELL_WRAPPER_PATTERN.exec(command.trim());
  return match?.[2] ?? command;
}

export function unwrapToolOutput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return raw;
  }
  try {
    const decoded: unknown = JSON.parse(trimmed);
    return typeof decoded === "string" ? decoded : raw;
  } catch {
    return raw;
  }
}

/* -------------------------------------------------------------------------- */
/* WorkLog Entries & Source Chips                                             */
/* -------------------------------------------------------------------------- */

export interface ThinkingSourceChip {
  key: string;
  kind: "web" | "file";
  label: string;
  /** Single-character domain badge for web sources (zero third-party icon requests). */
  badge?: string;
  /** Validated http(s) URL for web sources. */
  href?: string;
  /** Full path or clean URL. */
  tooltip?: string;
  /** Originating tool call seq for file chips. */
  callSeq?: number;
}

export type ThinkingStepEntry =
  | {
      kind: "search";
      key: string;
      seq: number;
      icon: "globe" | "files";
      label: string;
      activeLabel?: string;
      sources: ThinkingSourceChip[];
      moreSources: ThinkingSourceChip[];
      running: boolean;
      calls: TraceCallStep[];
      inspectable: boolean;
    }
  | {
      kind: "step";
      key: string;
      seq: number;
      label: string;
      commandParts?: {
        prefix: string;
        command: string;
        suffix: string;
      };
      running: boolean;
      call?: TraceCallStep;
      fullThinkingText?: string;
      inspectable: boolean;
    }
  | {
      kind: "narration";
      key: string;
      seq: number;
      content: string;
    }
  | {
      kind: "error";
      key: string;
      seq: number;
      content: string;
    };

export interface ThinkingStepLabels {
  morePaths?: (path: string, extraCount: number) => string;
  searchWeb: (query: string) => string;
  searchWebActive: (query: string) => string;
  searchWebFallback: string;
  readFiles: (count: number) => string;
  readFile: (target: string) => string;
  searchCode: (query: string) => string;
  runCommand: (command: string) => string;
  editTarget: (target: string) => string;
}

/** First N chips stay directly visible; the remainder fold behind "+N more". */
export const VISIBLE_SOURCE_CHIPS = 3;
/** Bounded live tail to avoid pushing the composer off-screen on long runs. */
export const LIVE_VISIBLE_TAIL_STEPS = 6;
const MAX_EXTRACTED_SOURCES = 24;
const THINKING_PREVIEW_MAX = 180;
const LABEL_CLIP_MAX = 120;

const SHELL_PREFIX_RE =
  /^(?:\/[\w./-]*\/)?(?:zsh|bash|sh|fish)\s+(?:-[a-z]+\s+)+([\s\S]+)$/;

function truncateWithEllipsis(value: string, maxLength: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, Math.max(0, maxLength - 1)).join("")}…`;
}

function clip(value: string, max: number): string {
  return truncateWithEllipsis(value, max + 1);
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstNonEmptyLine(value: string | undefined): string {
  if (!value) return "";
  for (const line of value.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return "";
}

function fileBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function unquotePosixShellArg(raw: string): string {
  const s = raw.trim();
  if (!s.startsWith("'") && !s.startsWith('"')) return s;
  let out = "";
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "'") {
      const end = s.indexOf("'", i + 1);
      if (end === -1) {
        out += s.slice(i + 1);
        break;
      }
      out += s.slice(i + 1, end);
      i = end + 1;
    } else if (ch === '"') {
      i += 1;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && i + 1 < s.length) {
          const next = s[i + 1]!;
          if (next === '"' || next === "\\" || next === "$" || next === "`") {
            out += next;
            i += 2;
            continue;
          }
        }
        out += s[i]!;
        i += 1;
      }
      if (i < s.length && s[i] === '"') i += 1;
    } else if (ch === "\\" && i + 1 < s.length) {
      out += s[i + 1]!;
      i += 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

export function summarizeShellCommand(rawCommand: string): string {
  const trimmed = rawCommand.trim();
  if (!trimmed) return "";
  let unwrapped = stripShellWrapper(trimmed);
  if (unwrapped === trimmed) {
    const match = SHELL_PREFIX_RE.exec(trimmed);
    if (match?.[1]) {
      unwrapped = unquotePosixShellArg(match[1]);
    }
  }
  const firstLine = firstNonEmptyLine(unwrapped) || unwrapped;
  return redactSecrets(firstLine.replace(/\s+/g, " ").trim());
}

export function splitCommandLabel(
  runCommandLabel: (command: string) => string,
  command: string,
): { prefix: string; command: string; suffix: string } {
  const SENTINEL = "\u0000";
  const templated = runCommandLabel(SENTINEL);
  const idx = templated.indexOf(SENTINEL);
  if (idx === -1) {
    return { prefix: "", command, suffix: "" };
  }
  return {
    prefix: templated.slice(0, idx).trimEnd(),
    command,
    suffix: templated.slice(idx + SENTINEL.length).trimStart(),
  };
}

const STRIP_SUBDOMAINS = new Set([
  "www",
  "docs",
  "m",
  "mobile",
  "api",
  "developer",
  "developers",
]);

function isSafeExternalHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function domainBadgeForHost(hostname: string): string {
  const parts = hostname.toLowerCase().split(".").filter(Boolean);
  if (parts.length === 0) return "";
  const primary =
    parts.length >= 2 && STRIP_SUBDOMAINS.has(parts[0]!) ? parts[1]! : parts[0]!;
  const ch = primary.replace(/[^a-z0-9]/gi, "").charAt(0);
  return ch ? ch.toUpperCase() : "";
}

function cleanDisplayHost(hostname: string): string {
  return hostname.replace(/^www\./i, "");
}

function normalizeUrlKey(url: URL): string {
  const p = url.pathname.replace(/\/+$/, "") || "/";
  return `${url.hostname.toLowerCase()}${p}${url.search}`;
}

function makeWebSourceChip(url: URL, title?: string): ThinkingSourceChip {
  const host = cleanDisplayHost(url.hostname);
  const cleanTitle = (title ?? "").replace(/\s+/g, " ").trim();
  const displayPath = `${host}${url.pathname === "/" ? "" : url.pathname}`;
  const titleAddsInfo =
    cleanTitle.length > 0 &&
    cleanTitle.toLowerCase() !== host.toLowerCase() &&
    !cleanTitle.startsWith("http://") &&
    !cleanTitle.startsWith("https://");
  const rawLabel = titleAddsInfo
    ? `${host} · ${clip(cleanTitle, 32)}`
    : clip(displayPath, 42);
  return {
    key: normalizeUrlKey(url),
    kind: "web",
    label: rawLabel,
    badge: domainBadgeForHost(url.hostname),
    href: url.href,
    tooltip: clip(`${host}${url.pathname === "/" ? "" : url.pathname}${url.search}`, 120),
  };
}

function collectJsonWebSources(
  node: unknown,
  add: (rawUrl: string, title?: string) => void,
  depth = 0,
): void {
  if (depth > 5 || node == null) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonWebSources(item, add, depth + 1);
    }
    return;
  }
  if (typeof node !== "object") return;
  const rec = node as Record<string, unknown>;
  const rawUrl =
    cleanString(rec.url) ||
    cleanString(rec.href) ||
    cleanString(rec.link) ||
    cleanString(rec.uri);
  if (rawUrl) {
    const title =
      cleanString(rec.title) ||
      cleanString(rec.name) ||
      cleanString(rec.site_name);
    add(rawUrl, title || undefined);
  }
  for (const key of [
    "results",
    "items",
    "sources",
    "citations",
    "pages",
    "data",
    "content",
  ]) {
    if (key in rec) {
      collectJsonWebSources(rec[key], add, depth + 1);
    }
  }
}

const MARKDOWN_LINK_RE = /\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)<>"]+)\)/g;
const BARE_URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/g;

function stripTrailingUrlPunctuation(raw: string): string {
  return raw.replace(/[.,;:!?'"`]+$/, "");
}

export function extractWebSources(
  input: Record<string, unknown> | undefined,
  rawOutput: string | undefined,
): ThinkingSourceChip[] {
  const byKey = new Map<string, ThinkingSourceChip>();
  const add = (rawUrl: string, title?: string) => {
    if (byKey.size >= MAX_EXTRACTED_SOURCES) return;
    const cleaned = stripTrailingUrlPunctuation(rawUrl.trim());
    const url = isSafeExternalHttpUrl(cleaned);
    if (!url) return;
    const key = normalizeUrlKey(url);
    const existing = byKey.get(key);
    if (existing && (!title || existing.label.includes(" · "))) return;
    byKey.set(key, makeWebSourceChip(url, title));
  };

  if (input) {
    const inputUrl = cleanString(input.url) || cleanString(input.href);
    if (inputUrl) add(inputUrl);
    if (Array.isArray(input.urls)) {
      for (const item of input.urls) {
        if (typeof item === "string") add(item);
      }
    }
  }

  if (rawOutput && rawOutput.trim().length > 0) {
    const decoded = redactSecrets(unwrapToolOutput(rawOutput));
    const trimmed = decoded.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        collectJsonWebSources(JSON.parse(trimmed), add);
      } catch {
        // Fall through to markdown / bare URL scanning.
      }
    }

    for (const match of decoded.matchAll(MARKDOWN_LINK_RE)) {
      add(match[2]!, match[1]);
    }
    for (const match of decoded.matchAll(BARE_URL_RE)) {
      add(match[0]!);
    }
  }

  return [...byKey.values()];
}

function extractWebQueryFromOutput(rawOutput: string | undefined): string {
  if (!rawOutput) return "";
  const decoded = unwrapToolOutput(rawOutput).trim();
  if (!decoded.startsWith("{")) return "";
  try {
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    return cleanString(parsed.query) || cleanString(parsed.url);
  } catch {
    return "";
  }
}

function formatWebQueryDisplay(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const url = isSafeExternalHttpUrl(trimmed);
  if (!url) return trimmed;
  const host = cleanDisplayHost(url.hostname);
  return url.pathname === "/" ? host : `${host}${url.pathname}`;
}

function readPatchSummary(
  input: Record<string, unknown> | undefined,
  morePaths?: (path: string, extraCount: number) => string,
): string {
  if (!input || !Array.isArray(input.changes)) return "";
  const paths: string[] = [];
  for (const entry of input.changes) {
    if (typeof entry === "object" && entry !== null) {
      const p = (entry as Record<string, unknown>).path;
      if (typeof p === "string" && p.length > 0) paths.push(p);
    }
  }
  if (paths.length === 0) return "";
  const head = shortenTracePath(paths[0]!);
  if (paths.length === 1) return head;
  const extra = paths.length - 1;
  return morePaths ? morePaths(head, extra) : `${head} +${extra} more`;
}

export function traceToolArgSummary(
  input: Record<string, unknown> | undefined,
  morePaths?: (path: string, extraCount: number) => string,
): string {
  if (!input) return "";
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  if (str(input.query)) return redactSecrets(str(input.query));
  const patch = readPatchSummary(input, morePaths);
  if (patch) return patch;
  if (str(input.file_path)) return shortenTracePath(str(input.file_path));
  if (str(input.path)) return shortenTracePath(str(input.path));
  if (str(input.pattern)) return str(input.pattern);
  if (str(input.description)) return str(input.description);
  const command = str(input.command) || str(input.cmd);
  if (command) return clip(summarizeShellCommand(command), 120);
  if (str(input.prompt)) return clip(redactSecrets(str(input.prompt)), 120);
  if (str(input.skill)) return str(input.skill);
  for (const v of Object.values(input)) {
    if (typeof v === "string" && v.length > 0 && v.length < 120) {
      return redactSecrets(v);
    }
  }
  return "";
}

function callHasInspectableDetail(step: TraceCallStep): boolean {
  if (step.call?.details_hidden || step.result?.details_hidden) return false;
  const hasInput = Boolean(step.call?.input && Object.keys(step.call.input).length > 0);
  const rawOutput = step.result?.output ?? "";
  return hasInput || rawOutput.trim().length > 0;
}

function isShellCommandStep(step: TraceCallStep): boolean {
  const input = step.call?.input;
  if (input && typeof input.path !== "string" && typeof input.file_path !== "string") {
    if (cleanString(input.command) || cleanString(input.cmd)) return true;
  }
  return classifyToolKey(step.tool) === "running_command";
}

function isFileReadStep(step: TraceCallStep): boolean {
  if (isShellCommandStep(step)) return false;
  return classifyToolKey(step.tool) === "reading_files";
}

function fileTargetFromCall(step: TraceCallStep): string {
  const input = step.call?.input;
  if (!input) return "";
  return (
    cleanString(input.file_path) ||
    cleanString(input.path) ||
    cleanString(input.directory) ||
    cleanString(input.pattern)
  );
}

function makeFileChip(rawPath: string, callSeq: number): ThinkingSourceChip {
  const base = fileBasename(rawPath) || rawPath;
  const shortPath = shortenTracePath(rawPath);
  return {
    key: `f:${callSeq}:${rawPath}`,
    kind: "file",
    label: clip(base, 34),
    tooltip: shortPath !== base ? shortPath : rawPath,
    callSeq,
  };
}

function splitChips(chips: ThinkingSourceChip[]): {
  sources: ThinkingSourceChip[];
  moreSources: ThinkingSourceChip[];
} {
  if (chips.length <= VISIBLE_SOURCE_CHIPS) {
    return { sources: chips, moreSources: [] };
  }
  return {
    sources: chips.slice(0, VISIBLE_SOURCE_CHIPS),
    moreSources: chips.slice(VISIBLE_SOURCE_CHIPS),
  };
}

export function buildThinkingEntries(
  items: readonly TimelineItem[],
  labels: ThinkingStepLabels,
): { entries: ThinkingStepEntry[]; stepCount: number } {
  const rawSteps = buildSteps(items);

  let stepCount = 0;
  for (const step of rawSteps) {
    if (step.kind === "call") {
      if (!step.call && !(step.result?.output ?? "").trim()) continue;
      stepCount += 1;
    } else if (step.kind === "thinking" || step.kind === "error") {
      stepCount += 1;
    }
  }
  stepCount = Math.max(stepCount, rawSteps.length > 0 ? 1 : 0);

  const entries: ThinkingStepEntry[] = [];
  let i = 0;

  while (i < rawSteps.length) {
    const step = rawSteps[i]!;

    if (step.kind === "thinking") {
      const full = redactSecrets((step.item.content ?? "").trim());
      if (full.length > 0) {
        const firstLine = firstNonEmptyLine(full);
        const preview = clip(firstLine, THINKING_PREVIEW_MAX);
        const hasMore = full.includes("\n") || full.length > preview.length;
        entries.push({
          kind: "step",
          key: `think:${step.seq}`,
          seq: step.seq,
          label: preview,
          running: false,
          fullThinkingText: hasMore ? full : undefined,
          inspectable: hasMore,
        });
      }
      i += 1;
      continue;
    }

    if (step.kind === "error") {
      const text = redactSecrets((step.item.content ?? "").trim());
      if (text.length > 0) {
        entries.push({
          kind: "error",
          key: `err:${step.seq}`,
          seq: step.seq,
          content: text,
        });
      }
      i += 1;
      continue;
    }

    if (step.kind === "text") {
      const content = (step.item.content ?? "").trim();
      if (content.length > 0) {
        entries.push({
          kind: "narration",
          key: `text:${step.seq}`,
          seq: step.seq,
          content: step.item.content ?? "",
        });
      }
      i += 1;
      continue;
    }

    if (step.kind !== "call") {
      i += 1;
      continue;
    }

    if (!step.call && !(step.result?.output ?? "").trim()) {
      i += 1;
      continue;
    }

    const toolKey = classifyToolKey(step.tool);

    if (toolKey === "searching_web") {
      const allSources = extractWebSources(step.call?.input, step.result?.output);
      const rawQuery =
        cleanString(step.call?.input?.query) ||
        cleanString(step.call?.input?.url) ||
        extractWebQueryFromOutput(step.result?.output) ||
        traceToolArgSummary(step.call?.input, labels.morePaths) ||
        (allSources[0]?.href ? allSources[0].href : "");
      const query = formatWebQueryDisplay(redactSecrets(rawQuery));
      const { sources, moreSources } = splitChips(allSources);
      entries.push({
        kind: "search",
        key: `web:${step.seq}`,
        seq: step.seq,
        icon: "globe",
        label: query ? labels.searchWeb(clip(query, 90)) : labels.searchWebFallback,
        activeLabel: query
          ? labels.searchWebActive(clip(query, 90))
          : labels.searchWebFallback,
        sources,
        moreSources,
        running: !step.result,
        calls: [step],
        inspectable: callHasInspectableDetail(step),
      });
      i += 1;
      continue;
    }

    if (isFileReadStep(step)) {
      const batch: TraceCallStep[] = [step];
      let j = i + 1;
      while (j < rawSteps.length) {
        const next = rawSteps[j]!;
        if (next.kind === "call" && isFileReadStep(next)) {
          batch.push(next);
          j += 1;
        } else {
          break;
        }
      }

      if (batch.length >= 2) {
        const chips: ThinkingSourceChip[] = [];
        const seen = new Set<string>();
        for (const callStep of batch) {
          const target = fileTargetFromCall(callStep);
          if (!target || seen.has(target)) continue;
          seen.add(target);
          chips.push(makeFileChip(target, callStep.seq));
        }
        const { sources, moreSources } = splitChips(chips);
        entries.push({
          kind: "search",
          key: `files:${step.seq}`,
          seq: step.seq,
          icon: "files",
          label: labels.readFiles(batch.length),
          sources,
          moreSources,
          running: batch.some((c) => !c.result),
          calls: batch,
          inspectable: batch.some(callHasInspectableDetail),
        });
        i = j;
        continue;
      }

      const target = fileTargetFromCall(step);
      const displayTarget = target ? shortenTracePath(target) : "";
      const label = displayTarget
        ? labels.readFile(clip(displayTarget, 90))
        : step.tool || labels.readFiles(1);
      entries.push({
        kind: "search",
        key: `file:${step.seq}`,
        seq: step.seq,
        icon: "files",
        label,
        sources: [],
        moreSources: [],
        running: !step.result,
        calls: [step],
        inspectable: callHasInspectableDetail(step),
      });
      i += 1;
      continue;
    }

    if (toolKey === "searching_code") {
      const query =
        cleanString(step.call?.input?.query) ||
        cleanString(step.call?.input?.pattern) ||
        traceToolArgSummary(step.call?.input, labels.morePaths);
      const isCustomMcp = step.tool.toLowerCase().startsWith("mcp__");
      const label = isCustomMcp
        ? query
          ? `${step.tool} · ${clip(redactSecrets(query), 90)}`
          : step.tool
        : query
          ? labels.searchCode(clip(redactSecrets(query), 90))
          : step.tool;
      entries.push({
        kind: "search",
        key: `code:${step.seq}`,
        seq: step.seq,
        icon: "files",
        label,
        sources: [],
        moreSources: [],
        running: !step.result,
        calls: [step],
        inspectable: callHasInspectableDetail(step),
      });
      i += 1;
      continue;
    }

    const argSummary = traceToolArgSummary(step.call?.input, labels.morePaths);
    let label: string;
    let commandParts: { prefix: string; command: string; suffix: string } | undefined;
    if (isShellCommandStep(step)) {
      const rawCmd =
        cleanString(step.call?.input?.command) || cleanString(step.call?.input?.cmd);
      const summarized = rawCmd ? summarizeShellCommand(rawCmd) : "";
      const cleanedCmd = summarized ? clip(summarized, LABEL_CLIP_MAX) : argSummary;
      if (cleanedCmd) {
        label = labels.runCommand(cleanedCmd);
        commandParts = splitCommandLabel(labels.runCommand, cleanedCmd);
      } else {
        label = step.tool;
      }
    } else if (toolKey === "making_edits") {
      label = argSummary ? labels.editTarget(clip(argSummary, LABEL_CLIP_MAX)) : step.tool;
    } else {
      label = argSummary
        ? `${step.tool} · ${clip(argSummary, LABEL_CLIP_MAX)}`
        : step.tool || "Tool";
    }

    entries.push({
      kind: "step",
      key: `call:${step.seq}`,
      seq: step.seq,
      label,
      ...(commandParts ? { commandParts } : {}),
      running: !step.result,
      call: step,
      inspectable: callHasInspectableDetail(step),
    });
    i += 1;
  }

  return { entries, stepCount };
}

/* -------------------------------------------------------------------------- */
/* Turn Splitting (preface prose vs WorkLog vs trailing streaming answer)     */
/* -------------------------------------------------------------------------- */

export interface SplitTurnWorkLogResult {
  /** Leading agent prose emitted before the first thinking/tool/error step. */
  prefaceProse: string;
  /** Process items to pass into `ChatThinkingStream` (excludes leading preface and trailing answer). */
  workLogItems: TimelineItem[];
  /** Trailing answer prose emitted after the final process step (streaming turns). */
  trailingAnswer: string;
  /** True while the turn has no trailing answer prose yet (WorkLog stays expanded). */
  isActivePhase: boolean;
}

/**
 * Splits a turn's prepared timeline items into:
 * 1. Preface prose (leading `text` items before the first process step) — stays
 *    outside the WorkLog accordion so opening remarks stay readable even on
 *    failed/interrupted runs (aligned with MUL-11779).
 * 2. WorkLog items — every thinking/tool/error step plus any narration text
 *    sandwiched between tool calls.
 * 3. Trailing answer prose (only when `extractTrailingAnswer` is true, i.e.
 *    live streaming turns) — once non-empty trailing text lands after the last
 *    process step, `isActivePhase` flips false so WorkLog auto-collapses.
 */
export function splitTurnWorkLog(
  items: readonly TimelineItem[],
  options: { extractTrailingAnswer?: boolean } = {},
): SplitTurnWorkLogResult {
  const firstProcessIdx = items.findIndex((item) => item.type !== "text");
  if (firstProcessIdx === -1) {
    const joinedText = items
      .map((item) => item.content ?? "")
      .filter((s) => s.trim().length > 0)
      .join("\n\n");
    if (options.extractTrailingAnswer) {
      return {
        prefaceProse: "",
        workLogItems: [],
        trailingAnswer: joinedText,
        isActivePhase: joinedText.trim().length === 0,
      };
    }
    return {
      prefaceProse: "",
      workLogItems: [],
      trailingAnswer: "",
      isActivePhase: false,
    };
  }

  const prefaceProse = items
    .slice(0, firstProcessIdx)
    .map((item) => item.content ?? "")
    .filter((s) => s.trim().length > 0)
    .join("\n\n");

  let lastProcessIdx = firstProcessIdx;
  for (let i = items.length - 1; i >= firstProcessIdx; i--) {
    if (items[i]!.type !== "text") {
      lastProcessIdx = i;
      break;
    }
  }

  const workLogItems = items.slice(firstProcessIdx, lastProcessIdx + 1);
  const trailingText = items
    .slice(lastProcessIdx + 1)
    .map((item) => item.content ?? "")
    .filter((s) => s.trim().length > 0)
    .join("\n\n");

  const trailingAnswer = options.extractTrailingAnswer ? trailingText : "";
  const isActivePhase = options.extractTrailingAnswer
    ? trailingAnswer.trim().length === 0
    : false;

  return {
    prefaceProse,
    workLogItems,
    trailingAnswer,
    isActivePhase,
  };
}

/* -------------------------------------------------------------------------- */
/* Inspectable Step Detail Formatting (for mobile bottom detail sheet)        */
/* -------------------------------------------------------------------------- */

export interface StepInspectionDetail {
  title: string;
  sections: Array<{
    label: "thinking" | "command" | "input" | "output";
    content: string;
    monospace: boolean;
  }>;
}

const MAX_INSPECT_OUTPUT_CHARS = 12_000;

export function formatInspectableStepDetail(
  entry: ThinkingStepEntry,
  selectedCallSeq?: number | null,
): StepInspectionDetail | null {
  if (entry.kind === "step" && entry.fullThinkingText) {
    return {
      title: entry.label,
      sections: [
        {
          label: "thinking",
          content: redactSecrets(entry.fullThinkingText),
          monospace: false,
        },
      ],
    };
  }

  const calls: TraceCallStep[] =
    entry.kind === "search"
      ? selectedCallSeq != null
        ? entry.calls.filter((c) => c.seq === selectedCallSeq)
        : entry.calls
      : entry.kind === "step" && entry.call
        ? [entry.call]
        : [];

  if (calls.length === 0) return null;

  const sections: StepInspectionDetail["sections"] = [];
  for (const call of calls) {
    const input = call.call?.input;
    if (input && Object.keys(input).length > 0) {
      const cmd =
        typeof input.path !== "string" && typeof input.file_path !== "string"
          ? cleanString(input.command) || cleanString(input.cmd)
          : "";
      if (cmd) {
        sections.push({
          label: "command",
          content: redactSecrets(cmd),
          monospace: true,
        });
      } else {
        sections.push({
          label: "input",
          content: redactSecrets(JSON.stringify(input, null, 2)),
          monospace: true,
        });
      }
    }
    const rawOut = call.result?.output ?? "";
    if (rawOut.trim().length > 0) {
      const unwrapped = redactSecrets(unwrapToolOutput(rawOut));
      const clipped =
        unwrapped.length > MAX_INSPECT_OUTPUT_CHARS
          ? `${unwrapped.slice(0, MAX_INSPECT_OUTPUT_CHARS)}\n…`
          : unwrapped;
      sections.push({
        label: "output",
        content: clipped,
        monospace: true,
      });
    }
  }

  if (sections.length === 0) return null;

  const targetCall = calls[0]!;
  const fallbackLabel =
    entry.kind === "search" || entry.kind === "step" ? entry.label : "";
  const title =
    calls.length === 1 && targetCall.tool
      ? `${targetCall.tool}${fileTargetFromCall(targetCall) ? ` · ${shortenTracePath(fileTargetFromCall(targetCall))}` : ""}`
      : fallbackLabel;

  return { title, sections };
}
