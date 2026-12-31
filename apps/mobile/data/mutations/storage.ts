import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { StorageCleanupResult } from "@multica/core/types";
import { api } from "@/data/api";
import {
  storageCleanupKeys,
  storageUsageKeys,
} from "@/data/queries/storage";
import {
  MAX_CLEANUP_REQUESTS,
  runStorageCleanupLoop,
} from "@/lib/storage-usage";

/**
 * Run batched attachment storage cleanup for a pinned `previewId` + age
 * threshold. Continues calling `POST /storage-cleanup` while `hasMore` is true
 * (bounded at `MAX_CLEANUP_REQUESTS = 200`), and always invalidates both
 * `storageUsageKeys` and `storageCleanupKeys` on settle (even on partial
 * failure, since earlier batches already committed).
 */
export function useRunStorageCleanup(wsId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (run: {
      previewId: string;
      olderThanDays: number;
    }): Promise<StorageCleanupResult> =>
      runStorageCleanupLoop(
        () => api.runStorageCleanup(wsId ?? "", run),
        MAX_CLEANUP_REQUESTS,
      ),
    onSettled: () => {
      if (!wsId) return;
      void queryClient.invalidateQueries({
        queryKey: storageUsageKeys.all(wsId),
      });
      void queryClient.invalidateQueries({
        queryKey: storageCleanupKeys.all(wsId),
      });
    },
  });
}
