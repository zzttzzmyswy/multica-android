/**
 * The server's refusal to put new work into an archived project (iteration 302).
 *
 * `POST /api/issues` against an archived project answers **409** with body code
 * `project_archived` (`server/internal/handler/project_archive.go:17-23`). It is
 * the only way a phone user finds out about the archive when they never saw the
 * badge — and it is actionable in one tap (restore), unlike a generic failure.
 *
 * Reporting it as "创建失败" is the defect this module exists to prevent: the
 * user retries, gets the same 409, and concludes the app is broken.
 *
 * Pure and duck-typed on the error body (`code`), for the same reason
 * `lib/write-failure.ts` is: every failure on mobile is thrown by
 * `apps/mobile/data/api.ts`'s own class, so an `instanceof` check against core's
 * `ApiError` would answer `undefined` for all of them.
 */

/** The body code the server uses for this refusal. Kept as a constant so a
 *  future rename is one edit, not a string hunt. */
export const PROJECT_ARCHIVED_CODE = "project_archived";

interface ErrorLikeBody {
  body?: unknown;
}

function codeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const body = (error as ErrorLikeBody).body;
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

/**
 * Whether this failure is the archived-project refusal.
 *
 * Matches on the CODE alone, not "409 with any body": a 409 carries several
 * distinct meanings on this server (optimistic-concurrency loss is the other big
 * one, see `isConflictError`), and offering "恢复项目" on a stale-write conflict
 * would send the user to the wrong remedy.
 */
export function isProjectArchivedError(error: unknown): boolean {
  return codeOf(error) === PROJECT_ARCHIVED_CODE;
}
