import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue, TimelineEntry, User, Workspace } from "@multica/core/types";
import {
  clearDiskCache,
  hostScopeKey,
  readIssueSnapshotSync,
  readSessionSnapshotSync,
  setDiskCacheAdapterForTests,
  writeIssueSnapshotNow,
  writeSessionSnapshot,
  type DiskCacheAdapter,
} from "./disk-cache";

vi.mock("expo-file-system", () => ({
  Directory: class {},
  File: class {},
  Paths: { cache: {} },
}));

function createMemoryAdapter(): {
  adapter: DiskCacheAdapter;
  files: Map<string, string>;
} {
  const files = new Map<string, string>();
  const adapter: DiskCacheAdapter = {
    readTextSync: (p) => files.get(p) ?? null,
    writeText: (p, content) => {
      files.set(p, content);
    },
    deleteFile: (p) => {
      files.delete(p);
    },
    clearAll: () => {
      files.clear();
    },
  };
  return { adapter, files };
}

const sampleUser = {
  id: "u-1",
  email: "dev@example.com",
  name: "Dev",
  avatar_url: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} as unknown as User;

const sampleWorkspace = {
  id: "ws-1",
  name: "Main",
  slug: "main",
  description: null,
  context: null,
  settings: {},
  issue_prefix: "MYS",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} as unknown as Workspace;

function makeIssue(id: string): Issue {
  return {
    id,
    workspace_id: "ws-1",
    identifier: `MYS-${id}`,
    number: 1,
    title: `Issue ${id}`,
    description: "desc",
    status: "todo",
    priority: "medium",
    assignee_type: null,
    assignee_id: null,
    creator_type: "member",
    creator_id: "u-1",
    parent_issue_id: null,
    project_id: null,
    position: 0,
    due_date: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  } as unknown as Issue;
}

describe("disk-cache", () => {
  let store: ReturnType<typeof createMemoryAdapter>;

  beforeEach(() => {
    store = createMemoryAdapter();
    setDiskCacheAdapterForTests(store.adapter);
  });

  it("round-trips session snapshot and isolates by apiBaseUrl", () => {
    const now = 1_700_000_000_000;
    writeSessionSnapshot(
      "https://mu.zztweb.top",
      { user: sampleUser, workspaces: [sampleWorkspace] },
      now,
    );
    const hit = readSessionSnapshotSync("https://mu.zztweb.top", now + 1000);
    expect(hit?.user.id).toBe("u-1");
    expect(hit?.workspaces).toHaveLength(1);

    // Different server must not see the first server's cache.
    expect(
      readSessionSnapshotSync("https://other.example.com", now + 1000),
    ).toBeNull();
    expect(hostScopeKey("https://mu.zztweb.top")).not.toBe(
      hostScopeKey("https://other.example.com"),
    );
  });

  it("merges workspaces update into existing session snapshot without losing user", () => {
    const now = 1_700_000_000_000;
    writeSessionSnapshot("https://mu.zztweb.top", { user: sampleUser }, now);
    writeSessionSnapshot(
      "https://mu.zztweb.top",
      { workspaces: [sampleWorkspace] },
      now + 50,
    );
    const hit = readSessionSnapshotSync("https://mu.zztweb.top", now + 100);
    expect(hit?.user.id).toBe("u-1");
    expect(hit?.workspaces?.[0]?.slug).toBe("main");
  });

  it("expires stale snapshots and ignores corrupt JSON", () => {
    const now = 1_700_000_000_000;
    writeSessionSnapshot("https://mu.zztweb.top", { user: sampleUser }, now);
    // 8 days later → expired
    expect(
      readSessionSnapshotSync(
        "https://mu.zztweb.top",
        now + 8 * 24 * 60 * 60 * 1000,
      ),
    ).toBeNull();

    // Corrupt JSON → null, no throw
    store.files.set(
      `${hostScopeKey("https://mu.zztweb.top")}/session.json`,
      "{bad json",
    );
    expect(readSessionSnapshotSync("https://mu.zztweb.top", now)).toBeNull();
  });

  it("persists issue snapshots and enforces bounded LRU eviction (max 20)", () => {
    const base = "https://mu.zztweb.top";
    const t0 = 1_700_000_000_000;
    const timeline: TimelineEntry[] = [
      {
        type: "comment",
        id: "c-1",
        actor_type: "member",
        actor_id: "u-1",
        created_at: "2026-01-01T00:00:00Z",
        content: "hello",
      },
    ];

    for (let i = 0; i < 24; i++) {
      writeIssueSnapshotNow(
        base,
        "ws-1",
        `iss-${i}`,
        { issue: makeIssue(`iss-${i}`), timeline, children: [] },
        t0 + i * 1000,
      );
    }

    // Oldest 4 should be evicted; newest 20 remain.
    expect(readIssueSnapshotSync(base, "ws-1", "iss-0", t0 + 30_000)).toBeNull();
    expect(readIssueSnapshotSync(base, "ws-1", "iss-3", t0 + 30_000)).toBeNull();
    const kept = readIssueSnapshotSync(base, "ws-1", "iss-23", t0 + 30_000);
    expect(kept?.issue.id).toBe("iss-23");
    expect(kept?.timeline).toHaveLength(1);
  });

  it("wipes everything on clearDiskCache()", () => {
    const base = "https://mu.zztweb.top";
    const now = 1_700_000_000_000;
    writeSessionSnapshot(base, { user: sampleUser }, now);
    writeIssueSnapshotNow(base, "ws-1", "iss-1", { issue: makeIssue("iss-1") }, now);
    clearDiskCache();
    expect(readSessionSnapshotSync(base, now)).toBeNull();
    expect(readIssueSnapshotSync(base, "ws-1", "iss-1", now)).toBeNull();
  });
});
