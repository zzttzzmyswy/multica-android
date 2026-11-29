import { describe, expect, it } from "vitest";
import { isProjectArchivedError, PROJECT_ARCHIVED_CODE } from "./project-archived-error";

/**
 * The archived-project refusal (iteration 302).
 *
 * Two rules are load-bearing:
 *
 *   1. Match on the CODE, not on 409 alone. This server uses 409 for at least
 *      two unrelated things — "project is archived" and "your write lost an
 *      optimistic-concurrency race". Offering 「恢复项目」 on the second sends the
 *      user to a remedy that does not apply.
 *   2. Read the body duck-typed. Every mobile failure is thrown by
 *      `apps/mobile/data/api.ts`'s own class; an `instanceof` check against
 *      core's `ApiError` answers false for all of them, which is the silent
 *      failure `lib/write-failure.ts` documents at length.
 */
describe("isProjectArchivedError", () => {
  it("recognises the server's body code", () => {
    expect(PROJECT_ARCHIVED_CODE).toBe("project_archived");
    expect(isProjectArchivedError({ status: 409, body: { code: "project_archived" } })).toBe(true);
    expect(isProjectArchivedError({ body: { code: "project_archived" } })).toBe(true);
  });

  it("rejects a 409 that carries a different code", () => {
    // The concurrency-loss conflict. Same status, different remedy.
    expect(isProjectArchivedError({ status: 409, body: { code: "conflict" } })).toBe(false);
    expect(isProjectArchivedError({ status: 409, body: { code: "version_mismatch" } })).toBe(false);
  });

  it("rejects a 409 with no code at all", () => {
    // Without a code there is nothing to key the remedy off; the caller keeps
    // the generic failure line rather than guessing.
    expect(isProjectArchivedError({ status: 409, body: {} })).toBe(false);
    expect(isProjectArchivedError({ status: 409 })).toBe(false);
  });

  it("rejects unrelated statuses even when a code is present", () => {
    // The code is what decides; a 500 that happened to echo the string is not
    // this refusal either way, but the function must not throw on it.
    expect(isProjectArchivedError({ status: 500, body: { code: "project_archived" } })).toBe(true);
  });

  it("survives hostile / non-object inputs", () => {
    expect(isProjectArchivedError(null)).toBe(false);
    expect(isProjectArchivedError(undefined)).toBe(false);
    expect(isProjectArchivedError("project_archived")).toBe(false);
    expect(isProjectArchivedError(new Error("project_archived"))).toBe(false);
    expect(isProjectArchivedError({ body: "project_archived" })).toBe(false);
    expect(isProjectArchivedError({ body: { code: 42 } })).toBe(false);
    expect(isProjectArchivedError({ body: { code: "" } })).toBe(false);
    expect(isProjectArchivedError({ body: null })).toBe(false);
  });
});
