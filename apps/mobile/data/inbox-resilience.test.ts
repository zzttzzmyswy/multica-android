import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxItem } from "@multica/core/types";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  Directory: class {},
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: {
    document: { uri: "file:///doc" },
    cache: { uri: "file:///cache" },
  },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

let api: typeof import("./api").api;
let ApiError: typeof import("./api").ApiError;
let isTransientInboxError: typeof import("./queries/inbox").isTransientInboxError;
let shouldRetryInboxQuery: typeof import("./queries/inbox").shouldRetryInboxQuery;
let diskCache: typeof import("./disk-cache");

function createMemoryAdapter() {
  const files = new Map<string, string>();
  return {
    files,
    readTextSync: (p: string) => files.get(p) ?? null,
    writeText: (p: string, c: string) => {
      files.set(p, c);
    },
    deleteFile: (p: string) => {
      files.delete(p);
    },
    clearAll: () => {
      files.clear();
    },
  };
}

const SAMPLE_INBOX_ROW: InboxItem = {
  id: "inb-1",
  workspace_id: "ws-1",
  recipient_type: "member",
  recipient_id: "u-1",
  actor_type: "agent",
  actor_id: "a-1",
  type: "new_comment",
  severity: "info",
  issue_id: "iss-1",
  title: "Test notification",
  body: "Body",
  issue_status: "in_progress",
  issue_priority: "medium",
  read: false,
  archived: false,
  created_at: "2026-12-26T00:00:00Z",
  details: null,
};

beforeAll(async () => {
  ({ api, ApiError } = await import("./api"));
  ({ isTransientInboxError, shouldRetryInboxQuery } = await import(
    "./queries/inbox"
  ));
  diskCache = await import("./disk-cache");
});

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("inbox retry classification", () => {
  it("retries transient transport / gateway timeouts up to 3 times", () => {
    for (const status of [0, 408, 502, 503, 504]) {
      const err = new ApiError("transient", status);
      expect(isTransientInboxError(err)).toBe(true);
      expect(shouldRetryInboxQuery(0, err)).toBe(true);
      expect(shouldRetryInboxQuery(2, err)).toBe(true);
      expect(shouldRetryInboxQuery(3, err)).toBe(false);
    }
  });

  it("never retries 4xx client errors or non-ApiError schema drift", () => {
    for (const status of [400, 401, 403, 404, 422]) {
      const err = new ApiError("client error", status);
      expect(isTransientInboxError(err)).toBe(false);
      expect(shouldRetryInboxQuery(0, err)).toBe(false);
    }
    expect(shouldRetryInboxQuery(0, new Error("Invalid archived inbox page response"))).toBe(
      false,
    );
  });
});

describe("api.listInbox transport retry", () => {
  it("automatically recovers when the first attempt hits a dead-socket timeout", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(
        Object.assign(new Error("aborted"), { name: "AbortError" }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([SAMPLE_INBOX_ROW]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const items = await api.listInbox();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("inb-1");
  });

  it("does not retry HTTP 404 or 401 responses", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(api.listInbox()).rejects.toBeInstanceOf(ApiError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("inbox disk SWR snapshot", () => {
  it("persists and hydrates per-workspace inbox snapshots with host isolation and wipe on clear", () => {
    vi.useFakeTimers();
    try {
      const mem = createMemoryAdapter();
      diskCache.setDiskCacheAdapterForTests(mem);

      diskCache.scheduleWriteInboxSnapshot(
        "https://mu.zztweb.top",
        "ws-1",
        [SAMPLE_INBOX_ROW],
        "1:1",
      );
      vi.advanceTimersByTime(1_600);

      const hit = diskCache.readInboxSnapshotSync("https://mu.zztweb.top", "ws-1");
      expect(hit?.items).toHaveLength(1);
      expect(hit?.items[0]?.id).toBe("inb-1");

      // Isolated by host and workspace.
      expect(
        diskCache.readInboxSnapshotSync("https://other.example", "ws-1"),
      ).toBeNull();
      expect(
        diskCache.readInboxSnapshotSync("https://mu.zztweb.top", "ws-2"),
      ).toBeNull();

      diskCache.clearDiskCache();
      expect(
        diskCache.readInboxSnapshotSync("https://mu.zztweb.top", "ws-1"),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
