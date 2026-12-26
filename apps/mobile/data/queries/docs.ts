/**
 * TanStack Query key factory and options for Workspace Docs.
 *
 * Mirrors `packages/core/docs/queries.ts` (3-segment workspace-scoped keys)
 * and forwards `{ signal }` on every read query per `apps/mobile/CLAUDE.md`.
 */
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";
import { docKeys } from "./doc-keys";

export { docKeys };

export function docTreeOptions(wsId: string | null) {
  return queryOptions({
    queryKey: docKeys.tree(wsId),
    queryFn: ({ signal }) => api.listDocTree({ signal }),
    enabled: !!wsId,
    staleTime: 30_000,
  });
}

export function docDetailOptions(wsId: string | null, id: string) {
  return queryOptions({
    queryKey: docKeys.detail(wsId, id),
    queryFn: ({ signal }) => api.getDoc(id, { signal }),
    enabled: !!wsId && !!id,
  });
}

export function docVersionsOptions(wsId: string | null, id: string) {
  return queryOptions({
    queryKey: docKeys.versions(wsId, id),
    queryFn: ({ signal }) => api.listDocVersions(id, { signal }),
    enabled: !!wsId && !!id,
  });
}

export function docVersionOptions(
  wsId: string | null,
  id: string,
  number: number,
) {
  return queryOptions({
    queryKey: docKeys.version(wsId, id, number),
    queryFn: ({ signal }) => api.getDocVersion(id, number, { signal }),
    enabled: !!wsId && !!id && number > 0,
    staleTime: Infinity,
  });
}

export function docCommentsOptions(wsId: string | null, docId: string) {
  return queryOptions({
    queryKey: docKeys.comments(wsId, docId),
    queryFn: ({ signal }) => api.listDocComments(docId, { signal }),
    enabled: !!wsId && !!docId,
  });
}

export function docTaskRunsOptions(wsId: string | null, docId: string) {
  return queryOptions({
    queryKey: docKeys.tasks(wsId, docId),
    queryFn: ({ signal }) => api.listDocTaskRuns(docId, { signal }),
    enabled: !!wsId && !!docId,
  });
}
