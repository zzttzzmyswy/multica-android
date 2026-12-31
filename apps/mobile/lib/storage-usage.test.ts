import { describe, expect, it, vi } from "vitest";
import {
  StorageCleanupPreviewSchema,
  StorageCleanupResultSchema,
  StorageUsageSchema,
} from "@/data/schemas";
import {
  MAX_CLEANUP_REQUESTS,
  STORAGE_LIMIT_REACHED_CODE,
  formatStorageBytes,
  formatStorageLimitErrorMessage,
  resolveStorageRow,
  runStorageCleanupLoop,
  storageLimitReachedFromError,
  storageUsageProgress,
} from "./storage-usage";

describe("Storage Zod schemas", () => {
  it("parses enforce/observe/off storage usage responses with safe fallbacks", () => {
    expect(
      StorageUsageSchema.parse({
        action: "enforce",
        used_bytes: 500_000_000,
        limit_bytes: 1_000_000_000,
        reached: false,
      }),
    ).toEqual({
      action: "enforce",
      usedBytes: 500_000_000,
      limitBytes: 1_000_000_000,
      reached: false,
    });

    expect(
      StorageUsageSchema.parse({
        action: "off",
        used_bytes: 123,
        limit_bytes: 456,
      }),
    ).toEqual({
      action: "off",
      usedBytes: null,
      limitBytes: null,
      reached: null,
    });

    expect(
      StorageUsageSchema.parse({
        action: "unknown_future_action",
        used_bytes: 100,
        limit_bytes: 200,
      }),
    ).toEqual({
      action: "off",
      usedBytes: null,
      limitBytes: null,
      reached: null,
    });
  });

  it("parses storage cleanup preview and result", () => {
    expect(
      StorageCleanupPreviewSchema.parse({
        preview_id: "prev-1",
        options: [
          {
            older_than_days: 90,
            attachment_count: 14,
            issue_count: 5,
            total_bytes: 42_000_000,
          },
        ],
      }),
    ).toEqual({
      previewId: "prev-1",
      options: [
        {
          olderThanDays: 90,
          attachmentCount: 14,
          issueCount: 5,
          totalBytes: 42_000_000,
        },
      ],
    });

    expect(
      StorageCleanupResultSchema.parse({
        deleted_count: 10,
        freed_bytes: 25_000_000,
        has_more: true,
        remaining_count: 4,
      }),
    ).toEqual({
      deletedCount: 10,
      freedBytes: 25_000_000,
      hasMore: true,
      remainingCount: 4,
    });
  });
});

describe("formatStorageBytes & storageUsageProgress", () => {
  it("formats decimal SI units and promotes 999.99 MB to 1 GB", () => {
    expect(formatStorageBytes(0, "en")).toBe("0 B");
    expect(formatStorageBytes(1_000_000_000, "en")).toBe("1 GB");
    expect(formatStorageBytes(23_400_000_000, "en")).toBe("23.4 GB");
    expect(formatStorageBytes(999_990_000, "en")).toBe("1 GB");
    expect(formatStorageBytes(-50, "en")).toBe("0 B");
  });

  it("clamps storageUsageProgress to [0, 100]", () => {
    expect(storageUsageProgress(250, 1000)).toBe(25);
    expect(storageUsageProgress(1500, 1000)).toBe(100);
    expect(storageUsageProgress(10, 0)).toBe(100);
  });
});

describe("resolveStorageRow", () => {
  it("returns null when off or no limit", () => {
    expect(
      resolveStorageRow(
        { action: "off", usedBytes: null, limitBytes: null, reached: null },
        false,
        null,
      ),
    ).toBeNull();
  });

  it("prefers entitlement limit over cached usage limit and recalculates reached", () => {
    expect(
      resolveStorageRow(
        {
          action: "enforce",
          usedBytes: 5_000_000_000,
          limitBytes: 5_000_000_000,
          reached: true,
        },
        false,
        { mode: "limited", limit: 20_000_000_000 },
      ),
    ).toEqual({
      kind: "metered",
      usedBytes: 5_000_000_000,
      limitBytes: 20_000_000_000,
      reached: false,
    });
  });

  it("returns unavailable when usage fetch failed but plan limit is known", () => {
    expect(
      resolveStorageRow(undefined, true, {
        mode: "limited",
        limit: 10_000_000_000,
      }),
    ).toEqual({
      kind: "unavailable",
      limitBytes: 10_000_000_000,
    });
  });
});

describe("storageLimitReachedFromError & formatStorageLimitErrorMessage", () => {
  it("parses structured 403 storage_limit_reached ApiError-shaped objects and ignores others", () => {
    const err = {
      status: 403,
      message: "Storage full",
      body: {
        code: STORAGE_LIMIT_REACHED_CODE,
        used_bytes: 1_000_000_000,
        limit_bytes: 1_000_000_000,
        requested_bytes: 5_000_000,
      },
    };
    expect(storageLimitReachedFromError(err)).toEqual({
      usedBytes: 1_000_000_000,
      limitBytes: 1_000_000_000,
      requestedBytes: 5_000_000,
    });
    expect(
      storageLimitReachedFromError({
        status: 403,
        body: { code: "other" },
      }),
    ).toBeNull();
    expect(storageLimitReachedFromError(new Error("boom"))).toBeNull();
  });

  it("formats localized error text with used/limit, limit-only, or generic fallback", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;

    const fullErr = {
      status: 403,
      body: {
        code: STORAGE_LIMIT_REACHED_CODE,
        used_bytes: 2_000_000_000,
        limit_bytes: 2_000_000_000,
      },
    };
    expect(formatStorageLimitErrorMessage(fullErr, t, "en")).toBe(
      'storage.limitReachedUsage:{"used":"2 GB","limit":"2 GB"}',
    );

    const limitOnly = {
      status: 403,
      body: {
        code: STORAGE_LIMIT_REACHED_CODE,
        limit_bytes: 5_000_000_000,
      },
    };
    expect(formatStorageLimitErrorMessage(limitOnly, t, "en")).toBe(
      'storage.limitReachedLimit:{"limit":"5 GB"}',
    );

    const bare = {
      status: 403,
      body: {
        code: STORAGE_LIMIT_REACHED_CODE,
      },
    };
    expect(formatStorageLimitErrorMessage(bare, t, "en")).toBe(
      "storage.limitReachedGeneric",
    );
  });
});

describe("runStorageCleanupLoop", () => {
  it("loops while hasMore is true and aggregates deletedCount + freedBytes", async () => {
    const runOnce = vi
      .fn()
      .mockResolvedValueOnce({
        deletedCount: 50,
        freedBytes: 10_000,
        hasMore: true,
        remainingCount: 25,
      })
      .mockResolvedValueOnce({
        deletedCount: 25,
        freedBytes: 5_000,
        hasMore: false,
        remainingCount: 0,
      });

    const total = await runStorageCleanupLoop(runOnce);
    expect(runOnce).toHaveBeenCalledTimes(2);
    expect(total).toEqual({
      deletedCount: 75,
      freedBytes: 15_000,
      hasMore: false,
      remainingCount: 0,
    });
  });

  it("stops on deletedCount === 0 and honors MAX_CLEANUP_REQUESTS bound", async () => {
    const stalled = vi.fn().mockResolvedValue({
      deletedCount: 0,
      freedBytes: 0,
      hasMore: true,
      remainingCount: 3,
    });
    const res1 = await runStorageCleanupLoop(stalled);
    expect(stalled).toHaveBeenCalledTimes(1);
    expect(res1.remainingCount).toBe(3);

    const endless = vi.fn().mockResolvedValue({
      deletedCount: 1,
      freedBytes: 100,
      hasMore: true,
      remainingCount: 999,
    });
    const res2 = await runStorageCleanupLoop(endless, 5);
    expect(endless).toHaveBeenCalledTimes(5);
    expect(res2.deletedCount).toBe(5);
    expect(MAX_CLEANUP_REQUESTS).toBe(200);
  });
});
