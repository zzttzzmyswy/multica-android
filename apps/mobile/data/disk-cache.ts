/**
 * Lightweight, host-scoped persistent SWR cache on disk (`Paths.cache`).
 *
 * Eliminates two cold-start bottlenecks on ultra-long issues (MYS-2293):
 *   1. Serial auth + workspace boot waterfall (`GET /api/me` → `GET /api/workspaces`):
 *      persisting the non-secret `{ user, workspaces }` session snapshot lets
 *      cold start hydrate `AuthStore`, `WorkspaceStore`, and `workspaceListOptions`
 *      immediately when a valid SecureStore token is present, while `getMe()` and
 *      `listWorkspaces()` revalidate in the background (any 401 still wipes
 *      token + cache and redirects to `/login`).
 *   2. Ultra-long issue cold open (`GET /api/issues/:id/timeline` with 1,597
 *      entries): persisting a bounded LRU of recently viewed issue snapshots
 *      (`detail`, `timeline`, `children`, `attachments`) lets `IssueDetail` paint
 *      the full issue immediately on cold launch while TanStack Query silently
 *      revalidates in the background (`updatedAt: 0` → automatic SWR refetch).
 *
 * Security & hygiene guarantees:
 *   - ZERO tokens or credentials ever touch this directory (tokens stay
 *     strictly in `expo-secure-store`).
 *   - Scoped by a deterministic hash of `apiBaseUrl` so switching self-hosted
 *     servers can never serve cross-host data.
 *   - Wiped completely on `logout()`, 401 `onUnauthorized`, and server URL
 *     changes (`setApiBaseUrl` / `resetApiBaseUrl`).
 *   - Bounded LRU (max 20 issues) to keep cache footprint small.
 *   - 100% best-effort: every filesystem call is guarded so an unavailable or
 *     corrupt cache degrades transparently to a normal network load.
 */
import { Directory, File, Paths } from "expo-file-system";
import type {
  Attachment,
  InboxItem,
  Issue,
  TimelineEntry,
  User,
  Workspace,
} from "@multica/core/types";

const CACHE_VERSION = 1;
const CACHE_ROOT_DIR = "multica-query-cache";
const MAX_CACHED_ISSUES = 20;
const MAX_SNAPSHOT_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
// Keep disk serialization well outside the initial open & first-scroll window
// so JSON.stringify on a large issue timeline never stalls user interaction.
const WRITE_DEBOUNCE_MS = 1_500;

export interface InboxDiskSnapshot {
  version: number;
  apiBaseUrl: string;
  wsId: string;
  items: InboxItem[];
  savedAt: number;
}

export interface SessionDiskSnapshot {
  version: number;
  apiBaseUrl: string;
  user: User;
  workspaces: Workspace[] | null;
  savedAt: number;
}

export interface IssueDiskSnapshot {
  version: number;
  apiBaseUrl: string;
  wsId: string;
  issueId: string;
  issue: Issue;
  timeline?: TimelineEntry[];
  children?: Issue[];
  attachments?: Attachment[];
  savedAt: number;
}

interface IssueIndexEntry {
  filename: string;
  updatedAt: number;
}

/** Injectable filesystem adapter so Node unit tests exercise all cache logic. */
export interface DiskCacheAdapter {
  readTextSync(relPath: string): string | null;
  writeText(relPath: string, content: string): void;
  deleteFile(relPath: string): void;
  clearAll(): void;
}

function createExpoDiskAdapter(): DiskCacheAdapter {
  function rootDir(): Directory {
    return new Directory(Paths.cache, CACHE_ROOT_DIR);
  }

  function resolveFile(relPath: string): File {
    const parts = relPath.split("/").filter(Boolean);
    const filename = parts.pop()!;
    let dir = rootDir();
    for (const seg of parts) {
      dir = new Directory(dir, seg);
    }
    return new File(dir, filename);
  }

  function ensureParentDir(relPath: string): void {
    const parts = relPath.split("/").filter(Boolean);
    parts.pop();
    let dir = rootDir();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const seg of parts) {
      dir = new Directory(dir, seg);
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    }
  }

  return {
    readTextSync(relPath: string): string | null {
      try {
        const file = resolveFile(relPath);
        if (!file.exists) return null;
        return file.textSync();
      } catch {
        return null;
      }
    },
    writeText(relPath: string, content: string): void {
      try {
        ensureParentDir(relPath);
        const file = resolveFile(relPath);
        file.write(content);
      } catch {
        // Best-effort cache write — never disrupt UI.
      }
    },
    deleteFile(relPath: string): void {
      try {
        const file = resolveFile(relPath);
        if (file.exists) file.delete();
      } catch {
        // Ignore missing/unremovable cache files.
      }
    },
    clearAll(): void {
      try {
        const dir = rootDir();
        if (dir.exists) dir.delete();
      } catch {
        // Ignore errors during cache clear.
      }
    },
  };
}

let adapter: DiskCacheAdapter = createExpoDiskAdapter();

/** Test hook to swap in an in-memory adapter in Node vitest. */
export function setDiskCacheAdapterForTests(next: DiskCacheAdapter): void {
  cancelPendingIssueWrites();
  adapter = next;
}

/** Deterministic FNV-1a 32-bit hash for host-scoped cache directories. */
export function hostScopeKey(apiBaseUrl: string): string {
  const normalized = apiBaseUrl.trim().replace(/\/+$/, "").toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `v${CACHE_VERSION}-${(h >>> 0).toString(36)}`;
}

function sanitizeKeySegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

function sessionPath(apiBaseUrl: string): string {
  return `${hostScopeKey(apiBaseUrl)}/session.json`;
}

function issueFilename(wsId: string, issueId: string): string {
  return `issue-${sanitizeKeySegment(wsId)}-${sanitizeKeySegment(issueId)}.json`;
}

function issuePath(apiBaseUrl: string, wsId: string, issueId: string): string {
  return `${hostScopeKey(apiBaseUrl)}/${issueFilename(wsId, issueId)}`;
}

function inboxPath(apiBaseUrl: string, wsId: string): string {
  return `${hostScopeKey(apiBaseUrl)}/inbox-${sanitizeKeySegment(wsId)}.json`;
}

function indexPath(apiBaseUrl: string): string {
  return `${hostScopeKey(apiBaseUrl)}/index.json`;
}

function isFresh(savedAt: unknown, now = Date.now()): boolean {
  return (
    typeof savedAt === "number" &&
    Number.isFinite(savedAt) &&
    now - savedAt >= -60_000 &&
    now - savedAt <= MAX_SNAPSHOT_AGE_MS
  );
}

// ── Session snapshot (user + workspaces) ────────────────────────────────

export function readSessionSnapshotSync(
  apiBaseUrl: string,
  now = Date.now(),
): SessionDiskSnapshot | null {
  if (!apiBaseUrl) return null;
  const text = adapter.readTextSync(sessionPath(apiBaseUrl));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Partial<SessionDiskSnapshot>;
    if (
      parsed.version !== CACHE_VERSION ||
      parsed.apiBaseUrl !== apiBaseUrl ||
      !parsed.user ||
      typeof parsed.user.id !== "string" ||
      !isFresh(parsed.savedAt, now)
    ) {
      return null;
    }
    const workspaces = Array.isArray(parsed.workspaces)
      ? (parsed.workspaces as Workspace[])
      : null;
    return {
      version: CACHE_VERSION,
      apiBaseUrl,
      user: parsed.user as User,
      workspaces,
      savedAt: parsed.savedAt as number,
    };
  } catch {
    return null;
  }
}

export function writeSessionSnapshot(
  apiBaseUrl: string,
  patch: { user?: User; workspaces?: Workspace[] },
  now = Date.now(),
): void {
  if (!apiBaseUrl) return;
  const prev = readSessionSnapshotSync(apiBaseUrl, now);
  const user = patch.user ?? prev?.user;
  if (!user) return;
  const workspaces = patch.workspaces ?? prev?.workspaces ?? null;
  const snapshot: SessionDiskSnapshot = {
    version: CACHE_VERSION,
    apiBaseUrl,
    user,
    workspaces,
    savedAt: now,
  };
  adapter.writeText(sessionPath(apiBaseUrl), JSON.stringify(snapshot));
}

// ── Issue snapshot (detail + timeline + children + attachments) ─────────

export function readIssueSnapshotSync(
  apiBaseUrl: string,
  wsId: string,
  issueId: string,
  now = Date.now(),
): IssueDiskSnapshot | null {
  if (!apiBaseUrl || !wsId || !issueId) return null;
  const text = adapter.readTextSync(issuePath(apiBaseUrl, wsId, issueId));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Partial<IssueDiskSnapshot>;
    if (
      parsed.version !== CACHE_VERSION ||
      parsed.apiBaseUrl !== apiBaseUrl ||
      parsed.wsId !== wsId ||
      parsed.issueId !== issueId ||
      !parsed.issue ||
      typeof parsed.issue.id !== "string" ||
      !isFresh(parsed.savedAt, now)
    ) {
      return null;
    }
    return {
      version: CACHE_VERSION,
      apiBaseUrl,
      wsId,
      issueId,
      issue: parsed.issue as Issue,
      timeline: Array.isArray(parsed.timeline)
        ? (parsed.timeline as TimelineEntry[])
        : undefined,
      children: Array.isArray(parsed.children)
        ? (parsed.children as Issue[])
        : undefined,
      attachments: Array.isArray(parsed.attachments)
        ? (parsed.attachments as Attachment[])
        : undefined,
      savedAt: parsed.savedAt as number,
    };
  } catch {
    return null;
  }
}

function updateIssueIndexAndPrune(
  apiBaseUrl: string,
  filename: string,
  now: number,
): void {
  const idxPath = indexPath(apiBaseUrl);
  let entries: IssueIndexEntry[] = [];
  const raw = adapter.readTextSync(idxPath);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { entries?: IssueIndexEntry[] };
      if (Array.isArray(parsed.entries)) {
        entries = parsed.entries.filter(
          (e) =>
            e &&
            typeof e.filename === "string" &&
            typeof e.updatedAt === "number",
        );
      }
    } catch {
      entries = [];
    }
  }
  entries = entries.filter((e) => e.filename !== filename);
  entries.push({ filename, updatedAt: now });
  entries.sort((a, b) => b.updatedAt - a.updatedAt);

  if (entries.length > MAX_CACHED_ISSUES) {
    const evicted = entries.slice(MAX_CACHED_ISSUES);
    entries = entries.slice(0, MAX_CACHED_ISSUES);
    const scope = hostScopeKey(apiBaseUrl);
    for (const old of evicted) {
      adapter.deleteFile(`${scope}/${old.filename}`);
    }
  }
  adapter.writeText(idxPath, JSON.stringify({ entries }));
}

export function writeIssueSnapshotNow(
  apiBaseUrl: string,
  wsId: string,
  issueId: string,
  payload: {
    issue: Issue;
    timeline?: TimelineEntry[];
    children?: Issue[];
    attachments?: Attachment[];
  },
  now = Date.now(),
): void {
  if (!apiBaseUrl || !wsId || !issueId) return;
  const snapshot: IssueDiskSnapshot = {
    version: CACHE_VERSION,
    apiBaseUrl,
    wsId,
    issueId,
    issue: payload.issue,
    timeline: payload.timeline,
    children: payload.children,
    attachments: payload.attachments,
    savedAt: now,
  };
  const filename = issueFilename(wsId, issueId);
  adapter.writeText(issuePath(apiBaseUrl, wsId, issueId), JSON.stringify(snapshot));
  updateIssueIndexAndPrune(apiBaseUrl, filename, now);
}

const pendingIssueWrites = new Map<string, ReturnType<typeof setTimeout>>();
const lastPersistedStamps = new Map<string, string>();

/**
 * Debounced background write so saving a large timeline (1,597 entries) never
 * blocks the active render or scroll frame. Skips serialization completely when
 * `stamp` matches the last persisted snapshot for the same `(host, ws, issue)`.
 */
export function scheduleWriteIssueSnapshot(
  apiBaseUrl: string,
  wsId: string,
  issueId: string,
  payload: {
    issue: Issue;
    timeline?: TimelineEntry[];
    children?: Issue[];
    attachments?: Attachment[];
  },
  stamp?: string,
): void {
  if (!apiBaseUrl || !wsId || !issueId) return;
  const key = `${apiBaseUrl}\0${wsId}\0${issueId}`;
  if (stamp && lastPersistedStamps.get(key) === stamp) return;
  const prev = pendingIssueWrites.get(key);
  if (prev) clearTimeout(prev);
  const timer = setTimeout(() => {
    pendingIssueWrites.delete(key);
    if (stamp) lastPersistedStamps.set(key, stamp);
    writeIssueSnapshotNow(apiBaseUrl, wsId, issueId, payload);
  }, WRITE_DEBOUNCE_MS);
  pendingIssueWrites.set(key, timer);
}

// ── Inbox snapshot (per-workspace main inbox list) ──────────────────────

export function readInboxSnapshotSync(
  apiBaseUrl: string,
  wsId: string,
  now = Date.now(),
): InboxDiskSnapshot | null {
  if (!apiBaseUrl || !wsId) return null;
  const text = adapter.readTextSync(inboxPath(apiBaseUrl, wsId));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Partial<InboxDiskSnapshot>;
    if (
      parsed.version !== CACHE_VERSION ||
      parsed.apiBaseUrl !== apiBaseUrl ||
      parsed.wsId !== wsId ||
      !Array.isArray(parsed.items) ||
      !isFresh(parsed.savedAt, now)
    ) {
      return null;
    }
    return {
      version: CACHE_VERSION,
      apiBaseUrl,
      wsId,
      items: parsed.items as InboxItem[],
      savedAt: parsed.savedAt as number,
    };
  } catch {
    return null;
  }
}

const pendingInboxWrites = new Map<string, ReturnType<typeof setTimeout>>();
const lastPersistedInboxStamps = new Map<string, string>();

export function scheduleWriteInboxSnapshot(
  apiBaseUrl: string,
  wsId: string,
  items: InboxItem[],
  stamp?: string,
): void {
  if (!apiBaseUrl || !wsId) return;
  const key = `${apiBaseUrl}\0${wsId}`;
  if (stamp && lastPersistedInboxStamps.get(key) === stamp) return;
  const prev = pendingInboxWrites.get(key);
  if (prev) clearTimeout(prev);
  const timer = setTimeout(() => {
    pendingInboxWrites.delete(key);
    if (stamp) lastPersistedInboxStamps.set(key, stamp);
    const snapshot: InboxDiskSnapshot = {
      version: CACHE_VERSION,
      apiBaseUrl,
      wsId,
      items,
      savedAt: Date.now(),
    };
    adapter.writeText(inboxPath(apiBaseUrl, wsId), JSON.stringify(snapshot));
  }, WRITE_DEBOUNCE_MS);
  pendingInboxWrites.set(key, timer);
}

export function cancelPendingIssueWrites(): void {
  for (const timer of pendingIssueWrites.values()) {
    clearTimeout(timer);
  }
  pendingIssueWrites.clear();
  lastPersistedStamps.clear();
  for (const timer of pendingInboxWrites.values()) {
    clearTimeout(timer);
  }
  pendingInboxWrites.clear();
  lastPersistedInboxStamps.clear();
}

export function clearDiskCache(): void {
  cancelPendingIssueWrites();
  adapter.clearAll();
}
