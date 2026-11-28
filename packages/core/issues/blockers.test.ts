import { describe, expect, it } from "vitest";
import type { Issue, IssueBlocker } from "../types";
import {
  addBlockerWrite,
  addBlockingWrite,
  canRemoveBlocker,
  isIssueWaiting,
  issueRelations,
  removeBlockerWrite,
  removeBlockingWrite,
} from "./blockers";

/** A blocker edge as the server sends it (`IssueBlockerResponse`). */
function blocker(over: Partial<IssueBlocker> & { id: string }): IssueBlocker {
  return {
    identifier: "MYS-1",
    title: "a prerequisite",
    status: "todo",
    via: "manual",
    closed: false,
    ...over,
  };
}

function issue(over: Partial<Issue> = {}): Pick<Issue, "blocked_by" | "blocking" | "blocked_count"> {
  return { blocked_by: [], blocking: [], blocked_count: 0, ...over };
}

describe("issueRelations", () => {
  it("splits open blockers from finished ones and keeps the finished count", () => {
    const relations = issueRelations(
      issue({
        blocked_by: [
          blocker({ id: "b1", closed: false }),
          blocker({ id: "b2", closed: true }),
          blocker({ id: "b3", closed: false }),
        ],
        blocked_count: 2,
      }),
    );
    expect(relations.blockedBy.map((b) => b.id)).toEqual(["b1", "b3"]);
    expect(relations.finished).toBe(1);
    expect(relations.total).toBe(3);
    expect(relations.empty).toBe(false);
  });

  it("keeps OPEN dependents only — a finished dependent holds nothing up", () => {
    const relations = issueRelations(
      issue({
        blocking: [blocker({ id: "d1" }), blocker({ id: "d2", closed: true })],
      }),
    );
    expect(relations.blocking.map((b) => b.id)).toEqual(["d1"]);
  });

  it("counts a blocker the reader cannot see as restricted, not as absent", () => {
    // blocked_count counts OPEN blockers server-side; only one is listable.
    const relations = issueRelations(
      issue({ blocked_by: [blocker({ id: "b1" })], blocked_count: 3 }),
    );
    expect(relations.blockedBy).toHaveLength(1);
    expect(relations.restricted).toBe(2);
    // total includes the hidden ones — that is the "1/3 ended" denominator.
    expect(relations.total).toBe(3);
    expect(relations.empty).toBe(false);
  });

  it("renders nothing when only restricted blockers exist", () => {
    // The count says the issue is stuck, but no row can be shown. The section
    // must still open (empty === false) so the restricted line can explain it.
    const relations = issueRelations(issue({ blocked_count: 2 }));
    expect(relations.blockedBy).toEqual([]);
    expect(relations.restricted).toBe(2);
    expect(relations.empty).toBe(false);
  });

  it("is empty when the payload has no relations at all", () => {
    expect(issueRelations(issue()).empty).toBe(true);
    // An older backend omitting the field reads as no relations, not as an error.
    expect(
      issueRelations({ blocked_by: undefined, blocking: undefined, blocked_count: undefined }).empty,
    ).toBe(true);
  });

  it("never reports a negative restricted count", () => {
    // A count smaller than the visible rows means the count is stale; underflow
    // would render "-1 restricted prerequisites".
    const relations = issueRelations(
      issue({ blocked_by: [blocker({ id: "b1" }), blocker({ id: "b2" })], blocked_count: 1 }),
    );
    expect(relations.restricted).toBe(0);
  });

  it("does not treat a finished-only relation as empty", () => {
    const relations = issueRelations(
      issue({ blocked_by: [blocker({ id: "b1", closed: true })], blocked_count: 0 }),
    );
    expect(relations.blockedBy).toEqual([]);
    expect(relations.finished).toBe(1);
    // Nothing open and nothing restricted: the section has no actionable rows.
    expect(relations.empty).toBe(true);
  });
});

describe("isIssueWaiting", () => {
  const openBlocker = [blocker({ id: "b1" })];

  it("is true while an unfinished blocker exists", () => {
    expect(
      isIssueWaiting({ status: "todo", status_category: "todo", blocked_count: 1 }),
    ).toBe(true);
  });

  it("is false when the count is zero, whatever the arrays say", () => {
    // Bound to a variable rather than inlined: `isIssueWaiting` reads ONLY the
    // count, so `blocked_by` is deliberately outside its parameter type. The
    // case being pinned is that a stale array cannot override a zero count.
    const stale: Pick<Issue, "status" | "status_category" | "blocked_count" | "blocked_by"> = {
      status: "todo",
      blocked_count: 0,
      blocked_by: openBlocker,
    };
    expect(isIssueWaiting(stale)).toBe(false);
    expect(isIssueWaiting({ status: "todo" })).toBe(false);
  });

  it("is false for a done or cancelled issue — it is not waiting for anything", () => {
    expect(isIssueWaiting({ status: "done", status_category: "done", blocked_count: 2 })).toBe(
      false,
    );
    expect(
      isIssueWaiting({ status: "cancelled", status_category: "cancelled", blocked_count: 2 }),
    ).toBe(false);
  });

  it("is false for a CUSTOM status in the done category", () => {
    // `status === "done"` alone would keep the marker on a shipped issue.
    expect(
      isIssueWaiting({ status: "qa_passed", status_category: "done", blocked_count: 1 }),
    ).toBe(false);
  });

  it("fails safe as waiting for a custom key with no resolved category", () => {
    // Hiding the marker on an unknown status could hide a genuinely stuck issue.
    expect(isIssueWaiting({ status: "mystery", blocked_count: 1 })).toBe(true);
  });

  it("resolves a built-in key when the server omits status_category", () => {
    expect(isIssueWaiting({ status: "done", blocked_count: 1 })).toBe(false);
    expect(isIssueWaiting({ status: "in_progress", blocked_count: 1 })).toBe(true);
  });
});

describe("canRemoveBlocker", () => {
  it("allows a manual edge and refuses a stage-derived one", () => {
    expect(canRemoveBlocker({ via: "manual" })).toBe(true);
    expect(canRemoveBlocker({ via: "stage" })).toBe(false);
    // An unknown future mechanism is also not removable: refusing to touch what
    // we do not understand is the safe direction.
    expect(canRemoveBlocker({ via: "something-new" })).toBe(false);
  });
});

describe("blocker writes", () => {
  // The server stores the edge on the WAITING issue. Every assertion below is
  // about WHICH issue the PUT goes to; getting it backwards either 400s as a
  // self-block or silently creates the opposite relation.
  it("adds a prerequisite by writing on the blocked issue", () => {
    expect(addBlockerWrite("me", "other")).toEqual({
      issueId: "me",
      blocked_by: ["other"],
    });
  });

  it("removes a prerequisite by writing on the blocked issue", () => {
    expect(removeBlockerWrite("me", "other")).toEqual({
      issueId: "me",
      remove_blocked_by: ["other"],
    });
  });

  it("adds a dependent by writing on the DEPENDENT, pointing back at me", () => {
    expect(addBlockingWrite("me", "dependent")).toEqual({
      issueId: "dependent",
      blocked_by: ["me"],
    });
  });

  it("removes a dependent by writing on the DEPENDENT", () => {
    expect(removeBlockingWrite("me", "dependent")).toEqual({
      issueId: "dependent",
      remove_blocked_by: ["me"],
    });
  });

  it("keeps the two directions distinct, which is the whole point", () => {
    // Same pair of issues, opposite writes. A helper that collapsed these two
    // would be indistinguishable from the bug this module exists to prevent.
    expect(addBlockerWrite("me", "other").issueId).not.toBe(
      addBlockingWrite("me", "other").issueId,
    );
  });
});
