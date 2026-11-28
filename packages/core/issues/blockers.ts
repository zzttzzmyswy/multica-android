import type { Issue, IssueBlocker } from "../types";

/**
 * Blocked-by relations, as rules rather than as UI.
 *
 * The server stores each edge on the issue that WAITS
 * (`server/internal/handler/issue_blocker.go`): "MYS-2 is blocked by MYS-1"
 * lives on MYS-2, in `blocked_by`. Three consequences shape everything below,
 * and they are server rules rather than presentation preferences:
 *
 *  - Both directions are already resolved into the issue payload. `blocked_by`
 *    is what this issue waits for; `blocking` is what waits for this issue
 *    (detail read only, per `IssueResponse`). Neither needs a request of its
 *    own, which is why the section paints on first frame.
 *  - `closed` is per edge, not per issue status. A blocker that ended stops
 *    holding anything up, so it drops out of the list while staying in the
 *    `finished` / `total` progress. `blocked_count` counts OPEN blockers only
 *    (`issue_blocker.go:newIssueBlockerFiller` increments it under
 *    `if !row.Closed`), so it must never be compared against the raw array
 *    length.
 *  - `blocked_count` can exceed what the reader can see: a blocker in a project
 *    the reader has no access to is counted but not listed. The difference is
 *    the "restricted" count, and rendering `blocked_by.length` as the total
 *    would under-report how stuck the issue really is.
 *
 * This is the single definition of those rules, ported from web's
 * `views/issues/utils/relations.ts` + `utils/waiting.ts`. `packages/views` is a
 * React component module the mobile app cannot import, so the mobile client
 * binds to this one instead of writing a second copy.
 */

/** The categories an issue can be in and still be "not waiting": a finished
 *  issue is not held up by an earlier stage that happens to be open. Named
 *  after THIS fork's `IssueStatusCategory` (packages/core/types/issue.ts:13),
 *  whose finished buckets are `done` and `cancelled` — the upstream file these
 *  rules were ported from says `done` / `closed`, which do not exist here and
 *  would make the check silently never fire. */
const FINISHED_CATEGORIES = ["done", "cancelled"] as const;

/**
 * The category an issue belongs to, from the server's `status_category` when
 * present, else from a built-in status KEY.
 *
 * Local rather than imported from `status-category.ts`: that module's
 * `issueStatusCategory` reaches into the status catalog, and this file has to
 * stay importable from a pure Node test lane. The resolution order and the
 * fail-safe direction are the same — an unresolvable custom key returns `null`,
 * which every caller below treats as "not finished", so an unknown status keeps
 * a row VISIBLE instead of hiding it.
 */
function categoryOf(issue: Pick<Issue, "status" | "status_category">): string | null {
  const fromServer = issue.status_category;
  if (fromServer && isCategory(fromServer)) return fromServer;
  if (isCategory(issue.status)) return issue.status;
  return null;
}

function isCategory(value: string): boolean {
  return (
    value === "backlog" ||
    value === "todo" ||
    value === "in_progress" ||
    value === "in_review" ||
    value === "done" ||
    value === "blocked" ||
    value === "cancelled"
  );
}

/**
 * Whether an issue is still waiting on unfinished tasks.
 *
 * Two halves, both load-bearing. A zero count means nothing is holding it up.
 * A done or cancelled issue is not waiting either, even when an earlier stage is
 * still open — the same rule the server's `blockedIssuePredicate` applies, so
 * the Blocked filter and the red marker cannot disagree with the list the
 * server returns.
 */
export function isIssueWaiting(
  issue: Pick<Issue, "status" | "status_category" | "blocked_count">,
): boolean {
  if ((issue.blocked_count ?? 0) <= 0) return false;
  const category = categoryOf(issue);
  // `null` (an unresolved custom key) fails safe as "not finished": keep the
  // marker rather than claim an unknown status has ended.
  return category === null || !(FINISHED_CATEGORIES as readonly string[]).includes(category);
}

/** What the Relations section lists, and the counts it needs to stay honest. */
export interface IssueRelations {
  /** Unfinished issues this one waits for, in server order. */
  blockedBy: IssueBlocker[];
  /** Unfinished issues waiting for this one, in server order. */
  blocking: IssueBlocker[];
  /** Unfinished blockers the reader may not see, counted but not listed. */
  restricted: number;
  /** Blockers that ended, for the "n/m ended" progress. */
  finished: number;
  /** All blockers, visible or not — the denominator of that progress. */
  total: number;
  /** Nothing to show: the section renders nothing at all. */
  empty: boolean;
}

/**
 * The Relations section's contents.
 *
 * `duplicates` is deliberately NOT an input. Web's section merges blockers and
 * duplicates into one panel (`issue-blockers.tsx:IssueRelationsSection`), but
 * mobile already ships a standalone duplicates section that fetches its own
 * relation, and folding it in here would mean two components rendering the same
 * rows. The relations module therefore covers only the two blocker directions;
 * the sidebar renders the duplicates section beside it.
 *
 * `blocked_by === undefined` means the backend never sent the field — an older
 * server, not "no blockers". It reads as empty here so the section hides, which
 * is the same thing a reader with no relations sees.
 */
export function issueRelations(
  issue: Pick<Issue, "blocked_by" | "blocking" | "blocked_count">,
): IssueRelations {
  const all = issue.blocked_by ?? [];
  const blockedBy = all.filter((b) => !b.closed);
  const blocking = (issue.blocking ?? []).filter((b) => !b.closed);
  // `blocked_count` counts OPEN blockers the server saw, including ones this
  // reader has no access to. Subtracting the ones we CAN see leaves the hidden
  // remainder — never negative, because a stale count must not underflow into
  // a negative row.
  const restricted = Math.max(0, (issue.blocked_count ?? 0) - blockedBy.length);
  return {
    blockedBy,
    blocking,
    restricted,
    finished: all.length - blockedBy.length,
    total: all.length + restricted,
    empty: !blockedBy.length && !restricted && !blocking.length,
  };
}

/**
 * Whether an edge can be removed by hand.
 *
 * A `via: "stage"` edge is derived from the parent issue's stage barrier
 * (`issue_blocker.go`): it exists because a sibling stage has not closed yet,
 * not because someone added it. Deleting it by hand would leave the workflow
 * claiming a barrier the graph no longer has, so those rows show the stage tag
 * and no remove button.
 */
export function canRemoveBlocker(blocker: Pick<IssueBlocker, "via">): boolean {
  return blocker.via === "manual";
}

/**
 * The two writes a blocker edit can make.
 *
 * Both directions send `blocked_by`, because the server stores the edge on the
 * waiting issue. "A is blocked by B" is therefore a write on A; "A blocks B" is
 * the SAME edge written on B (`blocked_by: [A]`). Sending the second one to A
 * would either 400 (self-block) or create the opposite relation.
 */
export interface BlockerWrite {
  /** The issue the PUT goes to — the one that waits. */
  issueId: string;
  /** `blocked_by` to add. */
  blocked_by?: string[];
  /** `blocked_by` entries to remove. */
  remove_blocked_by?: string[];
}

/** Add `blockerId` as a prerequisite of `issueId`: a write on `issueId`. */
export function addBlockerWrite(issueId: string, blockerId: string): BlockerWrite {
  return { issueId, blocked_by: [blockerId] };
}

/** Remove `blockerId` from `issueId`'s prerequisites: a write on `issueId`. */
export function removeBlockerWrite(issueId: string, blockerId: string): BlockerWrite {
  return { issueId, remove_blocked_by: [blockerId] };
}

/**
 * Make `dependentId` wait for `issueId`: a write on the DEPENDENT, not on
 * `issueId`. This is the direction that is easy to get backwards.
 */
export function addBlockingWrite(issueId: string, dependentId: string): BlockerWrite {
  return { issueId: dependentId, blocked_by: [issueId] };
}

/** Drop the edge that makes `dependentId` wait for `issueId`. */
export function removeBlockingWrite(issueId: string, dependentId: string): BlockerWrite {
  return { issueId: dependentId, remove_blocked_by: [issueId] };
}
