import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";
import { STORAGE_CLEANUP_AGE_OPTIONS } from "@/lib/storage-usage";

export const storageUsageKeys = {
  all: (wsId: string | null) => ["workspace-storage-usage", wsId] as const,
};

export const storageUsageOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: storageUsageKeys.all(wsId),
    queryFn: ({ signal }) => api.getStorageUsage(wsId ?? "", { signal }),
    enabled: !!wsId,
    staleTime: 30 * 1000,
  });

export const storageCleanupKeys = {
  all: (wsId: string | null) => ["workspace-storage-cleanup", wsId] as const,
  preview: (wsId: string | null) =>
    [...storageCleanupKeys.all(wsId), "preview"] as const,
};

/**
 * Always refetched when the cleanup sheet opens: figures change as people
 * upload/delete, and each fetch pins a fresh server `previewId`.
 */
export const storageCleanupPreviewOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: storageCleanupKeys.preview(wsId),
    queryFn: () =>
      api.previewStorageCleanup(wsId ?? "", STORAGE_CLEANUP_AGE_OPTIONS),
    enabled: !!wsId,
    staleTime: 0,
    gcTime: 0,
  });
