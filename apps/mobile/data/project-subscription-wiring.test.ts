// @vitest-environment node
/**
 * Subscribe / unsubscribe wiring (iteration 303).
 *
 * The hook has no renderer in this lane, so what is asserted here is the cache
 * CONTRACT — the part a later edit can silently shrink without any type error:
 *
 *   - which key the optimistic patch writes, and that a rollback restores the
 *     previous value instead of deleting a real answer;
 *   - that a rollback onto "never read" leaves the cache EMPTY rather than
 *     writing a `false` that the screen would then read as an answer;
 *   - that the issue subscriber caches are invalidated, because a project
 *     subscription changes every issue's effective subscriber list;
 *   - that the mutation reports its own failures (so the global alert channel
 *     stays quiet and the user is not told twice).
 *
 * The KEY SET is exported through the hook's `onSettled`, which cannot run
 * without a renderer — so the invalidation set is asserted by calling the same
 * `projectKeys.subscription` factory the hook binds, plus a source-level guard
 * that the hook actually reaches `issueKeys.subscribersAll`. That combination
 * is the same technique `project-workflow.test.ts` uses.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/data/api", () => ({
  api: {
    getProjectSubscription: vi.fn(),
    setProjectSubscription: vi.fn(),
  },
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import { projectKeys } from "@/data/queries/projects";
import { issueKeys } from "@/data/queries/issue-keys";

const MOBILE_ROOT = join(__dirname, "..");

function readCode(rel: string): string {
  return readFileSync(join(MOBILE_ROOT, rel), "utf8")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return (
        !trimmed.startsWith("//") &&
        !trimmed.startsWith("*") &&
        !trimmed.startsWith("/*")
      );
    })
    .join("\n");
}

const MUTATIONS = "data/mutations/projects.ts";

describe("subscription cache key", () => {
  const wsId = "ws-1";
  const projectId = "p-1";

  it("sits under the project's detail prefix", () => {
    // Under `detail` on purpose: leaving the project (or the detail entry being
    // removed) forgets the subscription with it, and a workspace switch cannot
    // leak one project's answer into another's key.
    const key = projectKeys.subscription(wsId, projectId);
    expect(key.slice(0, 4)).toEqual(projectKeys.detail(wsId, projectId));
  });

  it("is workspace-scoped", () => {
    expect(projectKeys.subscription(wsId, projectId)).toContain(wsId);
  });

  it("is distinct per project", () => {
    expect(projectKeys.subscription(wsId, "p-1")).not.toEqual(
      projectKeys.subscription(wsId, "p-2"),
    );
  });

  it("is distinct from the resources and members keys under the same detail", () => {
    // All three hang off `detail`; a shared suffix would make one write
    // invalidate the other's cache.
    expect(projectKeys.subscription(wsId, projectId)).not.toEqual(
      projectKeys.resources(wsId, projectId),
    );
    expect(projectKeys.subscription(wsId, projectId)).not.toEqual(
      projectKeys.members(wsId, projectId),
    );
  });
});

describe("useSetProjectSubscription source contract", () => {
  const code = readCode(MUTATIONS);

  it("writes the subscription cache optimistically", () => {
    expect(code).toMatch(/setQueryData<ProjectSubscription>\(\s*key/);
  });

  it("rolls back to the previous value on error", () => {
    expect(code).toMatch(/onError:[\s\S]{0,400}setQueryData\(ctx\.key, ctx\.prev\)/);
  });

  it("clears the entry instead of writing `false` when nothing was read before", () => {
    // Writing `{subscribed:false}` here would manufacture an answer: the screen
    // would then render 「订阅全部任务」 for a member whose real state the app
    // never learned.
    expect(code).toMatch(/removeQueries\(\{\s*queryKey: ctx\.key,\s*exact: true/);
  });

  it("invalidates EVERY issue's subscriber list, not just this project's", () => {
    // `ListProjectSubscribersForIssue` (subscriber.go:61) folds project
    // subscribers into each issue's list, so this write changes issue pages the
    // user already has open.
    expect(code).toMatch(/issueKeys\.subscribersAll\(wsId\)/);
  });

  it("claims its own failure reporting", () => {
    // Without the claim the caller's alert AND the global MutationCache alert
    // both fire, and the user sees the same failure twice.
    expect(code).toMatch(
      /\[WRITE_FAILURE_HANDLED_KEY\]:\s*true/,
    );
  });

  it("carries a title key as the fallback line", () => {
    expect(code).toMatch(
      /\[WRITE_FAILURE_TITLE_KEY\]:\s*"project\.subscriptionFailed"/,
    );
  });

  it("sends the DESIRED state rather than a flip", () => {
    // The mutation's variables are `{ projectId, subscribed }` — the target
    // state. A `subscribed: !prev` would make the request depend on what the
    // client believed a moment ago, which is the guess the tri-state module
    // exists to forbid.
    expect(code).toContain("projectId: string;\n      subscribed: boolean;");
    expect(code).toMatch(/api\.setProjectSubscription\(projectId, subscribed\)/);
    expect(code).not.toMatch(/subscribed:\s*!/);
  });
});

describe("issue subscriber key prefix", () => {
  it("covers the per-issue keys the invalidation is meant to reach", () => {
    // `subscribersAll(wsId)` must be a PREFIX of `subscribers(wsId, id)`, or the
    // invalidation silently refreshes nothing.
    const wsId = "ws-1";
    const all = issueKeys.subscribersAll(wsId);
    const one = issueKeys.subscribers(wsId, "issue-1");
    expect(one.slice(0, all.length)).toEqual([...all]);
  });
});
