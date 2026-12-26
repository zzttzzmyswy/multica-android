/**
 * Pure duck-typed error classifiers for Workspace Docs API failures.
 *
 * Mirrors `isDocNotFound`, `isDocRevisionConflict`, and `docContentTooLong`
 * from `packages/core/docs/queries.ts`, duck-typed on `{ status, body }` so
 * they work cleanly in the Node vitest lane without pulling in the RN transport.
 */

interface ApiErrorLike {
  status?: unknown;
  body?: unknown;
}

function asApiErrorLike(error: unknown): ApiErrorLike | null {
  if (typeof error !== "object" || error === null) return null;
  return error as ApiErrorLike;
}

export function isDocNotFound(error: unknown): boolean {
  return asApiErrorLike(error)?.status === 404;
}

/**
 * A save based on a stale `base_revision` that the server refused (409).
 * Matches `revision_conflict`, `doc_merge_conflict`, or a bare 409 carrying no
 * conflicting code.
 */
export function isDocRevisionConflict(error: unknown): boolean {
  const err = asApiErrorLike(error);
  if (err?.status !== 409) return false;
  const body =
    typeof err.body === "object" && err.body !== null
      ? (err.body as { code?: unknown })
      : undefined;
  return (
    body?.code === "revision_conflict" ||
    body?.code === "doc_merge_conflict"
  );
}

export function docContentTooLong(
  error: unknown,
): { max: number; actual?: number } | null {
  const err = asApiErrorLike(error);
  if (err?.status !== 413) return null;
  const body =
    typeof err.body === "object" && err.body !== null
      ? (err.body as {
          code?: unknown;
          max_chars?: unknown;
          actual_chars?: unknown;
        })
      : undefined;
  if (body?.code !== "field_too_long" || typeof body.max_chars !== "number") {
    return null;
  }
  return typeof body.actual_chars === "number"
    ? { max: body.max_chars, actual: body.actual_chars }
    : { max: body.max_chars };
}
