/**
 * Blocked-by wiring (v0.13). The pieces that have to line up for the feature
 * to work end to end, and which a type check cannot catch:
 *
 *   - the schema parses `blocked_by` / `blocking` off an issue row, degrades to
 *     "no relations" for a missing field, and drops ONE bad edge rather than
 *     blanking the page;
 *   - `blocked_count` survives so the "n restricted" line can be computed;
 *   - the write helpers put the PUT on the right issue for both directions —
 *     the direction that is easy to get backwards;
 *   - the optimistic patch strips `blocked_by` / `remove_blocked_by` from what
 *     it spreads into a cached row, because the request carries issue IDS and
 *     `Issue.blocked_by` holds blocker OBJECTS.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// `data/api.ts` reads its base URL at module scope and throws without this.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));
vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

// Mobile does not re-export `IssueSchema` — it imports core's. Test the schema
// the app actually parses with, not a copy.
import { IssueSchema } from "@multica/core/api/schemas";
import { issueRelations } from "@/lib/issue-blockers";
import {
  addBlockerWrite,
  addBlockingWrite,
  removeBlockerWrite,
  removeBlockingWrite,
} from "@multica/core/issues/blockers";

/** An issue row as the live server sends it (mu.zztweb.top, v0.13.0-myswy.1),
 *  trimmed to the fields the schema needs. */
const ROW = {
  id: "01a2231b-337c-7438-aee5-e97c4545a2b6",
  workspace_id: "22905062-4e0d-4733-84af-828768dcb9c1",
  number: 3139,
  identifier: "MYS-3139",
  title: "iteration 301",
  description: null,
  status: "todo",
  priority: "high",
  assignee_type: "agent",
  assignee_id: "4a890197-0df8-4414-b2a0-cc912a5ff0e9",
  creator_type: "agent",
  creator_id: "4a890197-0df8-4414-b2a0-cc912a5ff0e9",
  parent_issue_id: null,
  project_id: null,
  position: -251.9,
  stage: null,
  start_date: null,
  due_date: null,
  metadata: {},
  properties: {},
  created_at: "2026-11-29T01:01:54Z",
  updated_at: "2026-11-29T01:01:54Z",
};

/** One blocker edge, shaped like `IssueBlockerResponse`. */
const EDGE = {
  id: "01a22285-3424-7841-91f7-008c476f3003",
  identifier: "MYS-3138",
  title: "iteration 300",
  status: "in_progress",
  via: "manual",
  closed: false,
};

describe("IssueSchema blocked-by parsing", () => {
  it("parses both directions and the open-blocker count", () => {
    const parsed = IssueSchema.parse({
      ...ROW,
      blocked_by: [EDGE],
      blocked_count: 1,
      blocking: [{ ...EDGE, id: "dep", identifier: "MYS-3140", via: "stage", closed: true }],
    });
    expect(parsed.blocked_by).toEqual([EDGE]);
    expect(parsed.blocked_count).toBe(1);
    expect(parsed.blocking?.[0]?.via).toBe("stage");
    expect(parsed.blocking?.[0]?.closed).toBe(true);
  });

  it("reads a server that predates the feature as 'no relations'", () => {
    // Absent is not an error and must not be invented as an empty ARRAY, or a
    // backend that never sends the field would look like one that answered.
    const parsed = IssueSchema.parse(ROW);
    expect(parsed.blocked_by).toBeUndefined();
    expect(parsed.blocked_count).toBeUndefined();
  });

  it("drops ONE malformed edge instead of discarding the whole list", () => {
    // The disproportionate-failure rule: one bad row must not cost the reader
    // every other prerequisite AND the rest of the issue.
    const parsed = IssueSchema.parse({
      ...ROW,
      blocked_by: [EDGE, { id: "no-identifier" }, { ...EDGE, id: "b2", identifier: "MYS-2" }],
      // The server counted three open blockers; only two survived parsing.
      blocked_count: 3,
    });
    expect(parsed.blocked_by?.map((b) => b.identifier)).toEqual(["MYS-3138", "MYS-2"]);
    // The count still reports the true total, so the dropped edge surfaces as
    // "restricted" rather than silently vanishing.
    expect(parsed.blocked_count).toBe(3);
    expect(issueRelations(parsed).restricted).toBe(1);
  });

  it("keeps an unknown via value, which the remove gate then refuses to touch", () => {
    const parsed = IssueSchema.parse({
      ...ROW,
      blocked_by: [{ ...EDGE, via: "some-future-mechanism" }],
    });
    expect(parsed.blocked_by?.[0]?.via).toBe("some-future-mechanism");
  });

  it("defaults a missing via / closed rather than dropping the edge", () => {
    const { via: _via, closed: _closed, ...bare } = EDGE;
    const parsed = IssueSchema.parse({ ...ROW, blocked_by: [bare] });
    expect(parsed.blocked_by?.[0]?.via).toBe("manual");
    expect(parsed.blocked_by?.[0]?.closed).toBe(false);
  });
});

describe("blocker writes go to the right issue", () => {
  // The server stores the edge on the issue that WAITS. Every case below is
  // about WHICH issue the PUT names; getting it backwards either 400s as a
  // self-block or silently creates the opposite relation.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("'add prerequisite' writes on me", () => {
    expect(addBlockerWrite("me", "blocker")).toEqual({ issueId: "me", blocked_by: ["blocker"] });
  });

  it("'remove prerequisite' writes on me", () => {
    expect(removeBlockerWrite("me", "blocker")).toEqual({
      issueId: "me",
      remove_blocked_by: ["blocker"],
    });
  });

  it("'add dependent' writes on the DEPENDENT, pointing back at me", () => {
    expect(addBlockingWrite("me", "dependent")).toEqual({
      issueId: "dependent",
      blocked_by: ["me"],
    });
  });

  it("'remove dependent' writes on the DEPENDENT", () => {
    expect(removeBlockingWrite("me", "dependent")).toEqual({
      issueId: "dependent",
      remove_blocked_by: ["me"],
    });
  });
});
