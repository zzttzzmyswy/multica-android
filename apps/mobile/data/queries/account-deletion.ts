/**
 * Account-scoped self-service deletion preflight query (MUL-10578).
 *
 * Always read fresh (`staleTime: 0`, `gcTime: 0`) because the user confirms
 * the exact workspace list returned here.
 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";

export const accountDeletionKeys = {
  all: () => ["account-deletion"] as const,
  preflight: (userId: string) =>
    ["account-deletion", "preflight", userId] as const,
};

export function accountDeletionPreflightOptions(userId: string) {
  return queryOptions({
    queryKey: accountDeletionKeys.preflight(userId),
    queryFn: ({ signal }) => api.getAccountDeletionPreflight({ signal }),
    staleTime: 0,
    gcTime: 0,
  });
}
