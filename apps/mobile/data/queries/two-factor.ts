/**
 * Account-scoped two-step verification status query (MUL-11964).
 *
 * Keyed by `userId` so an in-flight answer for one account can never bleed
 * into another account's settings after switching sessions.
 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";

export const twoFactorKeys = {
  all: () => ["two-factor"] as const,
  status: (userId: string) => ["two-factor", "status", userId] as const,
};

export function twoFactorStatusOptions(userId: string) {
  return queryOptions({
    queryKey: twoFactorKeys.status(userId),
    queryFn: ({ signal }) => api.getTwoFactorStatus({ signal }),
    staleTime: 0,
  });
}
