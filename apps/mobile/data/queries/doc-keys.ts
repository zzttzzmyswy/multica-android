/**
 * Pure TanStack Query key factory for Workspace Docs.
 *
 * Split from `data/queries/docs.ts` (which imports `data/api.ts` / expo-file-system)
 * so realtime cache updaters and Node vitest suites can share the exact same
 * keys without pulling in React Native modules.
 */
export const docKeys = {
  all: (wsId: string | null) => ["docs", wsId] as const,
  tree: (wsId: string | null) => [...docKeys.all(wsId), "tree"] as const,
  detail: (wsId: string | null, id: string) =>
    [...docKeys.all(wsId), "detail", id] as const,
  versions: (wsId: string | null, id: string) =>
    [...docKeys.all(wsId), "versions", id] as const,
  version: (wsId: string | null, id: string, number: number) =>
    [...docKeys.all(wsId), "version", id, number] as const,
  comments: (wsId: string | null, id: string) =>
    [...docKeys.all(wsId), "comments", id] as const,
  tasks: (wsId: string | null, id: string) =>
    [...docKeys.all(wsId), "tasks", id] as const,
};
