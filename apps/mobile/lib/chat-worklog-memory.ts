/**
 * Bounded per-session UI memory for Chat WorkLog fold states and steered
 * message indicators (aligned with web `packages/views/chat/components/chat-view-memory.ts`).
 *
 * Pure JS (no RN/DOM imports) so vitest exercises LRU eviction and toggle
 * retention in Node.
 */

interface SessionWorkLogMemory {
  expandedFolds: Map<string, boolean>;
}

const MAX_TRACKED_SESSIONS = 200;
const MAX_TRACKED_STEERS = 400;

const sessionMemory = new Map<string, SessionWorkLogMemory>();
const steeredMessageIds = new Set<string>();

function touchSession(sessionId: string): SessionWorkLogMemory {
  const existing = sessionMemory.get(sessionId);
  if (existing) {
    sessionMemory.delete(sessionId);
    sessionMemory.set(sessionId, existing);
    return existing;
  }
  const created: SessionWorkLogMemory = { expandedFolds: new Map() };
  sessionMemory.set(sessionId, created);
  if (sessionMemory.size > MAX_TRACKED_SESSIONS) {
    const oldest = sessionMemory.keys().next();
    if (!oldest.done) sessionMemory.delete(oldest.value);
  }
  return created;
}

export function getSavedWorkLogOpen(
  sessionId: string | null | undefined,
  foldKey: string,
): boolean | undefined {
  if (!sessionId) return undefined;
  return sessionMemory.get(sessionId)?.expandedFolds.get(foldKey);
}

export function saveWorkLogOpen(
  sessionId: string | null | undefined,
  foldKey: string,
  open: boolean,
): void {
  if (!sessionId) return;
  touchSession(sessionId).expandedFolds.set(foldKey, open);
}

export function resolveWorkLogInitialOpen(params: {
  sessionId?: string | null;
  foldKey: string;
  defaultExpanded?: boolean;
  isActivePhase: boolean;
  hasSteps: boolean;
}): boolean {
  const saved = getSavedWorkLogOpen(params.sessionId, params.foldKey);
  if (saved !== undefined) return saved;
  if (params.defaultExpanded) return true;
  return params.isActivePhase && params.hasSteps;
}

export function markSteeredMessageId(messageId: string): void {
  if (!messageId) return;
  steeredMessageIds.delete(messageId);
  steeredMessageIds.add(messageId);
  if (steeredMessageIds.size > MAX_TRACKED_STEERS) {
    const oldest = steeredMessageIds.values().next();
    if (!oldest.done) steeredMessageIds.delete(oldest.value);
  }
}

export function isSteeredMessageId(messageId: string | null | undefined): boolean {
  if (!messageId) return false;
  return steeredMessageIds.has(messageId);
}

export function unmarkSteeredMessageId(messageId: string): void {
  steeredMessageIds.delete(messageId);
}

export function resetChatWorkLogMemory(): void {
  sessionMemory.clear();
  steeredMessageIds.clear();
}
