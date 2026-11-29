/**
 * Wiring contract for the project progress panel (iteration 304): query keys,
 * the cursor-paging rule, and the two schema decisions the panel's honesty
 * depends on.
 *
 * These are the seams that fail SILENTLY. A wrong cache key still fetches; it
 * just never invalidates, so the trend goes stale while the issue list it
 * summarises updates. A `.default(...)` on `progress` still parses; it just
 * erases the difference between "this server does not compute progress" and
 * "this project has no issues". Neither shows up in a type error.
 */
import { describe, expect, it, vi } from "vitest";

// The data layer must never load the native fetch chain in the Node lane.
vi.mock("@/data/api", () => ({
  api: {
    getProjectProgress: vi.fn(),
    listProjectActivity: vi.fn(),
  },
}));

import { api } from "@/data/api";
import {
  PROJECT_ACTIVITY_PAGE_SIZE,
  projectActivityOptions,
  projectDetailOptions,
  projectProgressOptions,
} from "@/data/queries/projects";
import {
  ProjectActivityPageSchema,
  ProjectSchema,
  ProjectProgressDetailSchema,
} from "@/data/schemas";

describe("project progress query keys", () => {
  it("hangs progress off the project detail prefix", () => {
    const key = projectProgressOptions("ws1", "p1").queryKey;
    const detailKey = projectDetailOptions("ws1", "p1").queryKey;
    // Prefix containment is the whole point: invalidating the detail — which
    // every issue mutation does — must also refresh the aggregates OF those
    // issues. A sibling key would look right and never invalidate.
    expect(key.slice(0, detailKey.length)).toEqual([...detailKey]);
    expect(key).toContain("progress");
  });

  it("keeps two projects' progress apart", () => {
    expect(projectProgressOptions("ws1", "p1").queryKey).not.toEqual(
      projectProgressOptions("ws1", "p2").queryKey,
    );
  });

  it("keeps two workspaces apart — switching must not reuse another's cache", () => {
    expect(projectProgressOptions("ws1", "p1").queryKey).not.toEqual(
      projectProgressOptions("ws2", "p1").queryKey,
    );
  });

  it("does not fire without a workspace or project id", () => {
    expect(projectProgressOptions(null, "p1").enabled).toBe(false);
    expect(projectProgressOptions("ws1", "").enabled).toBe(false);
    expect(projectProgressOptions("ws1", "p1").enabled).toBe(true);
  });

  it("calls the progress endpoint for the given project", async () => {
    const options = projectProgressOptions("ws1", "p1");
    await options.queryFn!({
      signal: new AbortController().signal,
    } as never);
    expect(api.getProjectProgress).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ signal: expect.anything() }),
    );
  });
});

describe("project activity paging", () => {
  it("starts with no cursor", () => {
    expect(projectActivityOptions("ws1", "p1").initialPageParam).toBeUndefined();
  });

  it("advances by echoing next_cursor, never by offset", () => {
    // The rule the issue calls out: an offset would skip or repeat rows as
    // soon as something lands at the head of the feed.
    const options = projectActivityOptions("ws1", "p1");
    const next = options.getNextPageParam!(
      { entries: [], next_cursor: "cursor-abc" },
      [],
      undefined,
      [],
    );
    expect(next).toBe("cursor-abc");
  });

  it("stops at the last page when next_cursor is null", () => {
    const options = projectActivityOptions("ws1", "p1");
    const next = options.getNextPageParam!(
      { entries: [], next_cursor: null },
      [],
      undefined,
      [],
    );
    // `undefined` is what TanStack reads as "no next page"; null would be
    // treated as a cursor and refetch the same page forever.
    expect(next).toBeUndefined();
  });

  it("passes the cursor through as `before`, plus the page size", async () => {
    const options = projectActivityOptions("ws1", "p1", 30);
    await options.queryFn!({
      pageParam: "cursor-abc",
      signal: new AbortController().signal,
    } as never);
    expect(api.listProjectActivity).toHaveBeenCalledWith(
      "p1",
      { before: "cursor-abc", limit: 30 },
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it("sends no `before` on the first page", async () => {
    const options = projectActivityOptions("ws1", "p1", 30);
    await options.queryFn!({
      pageParam: undefined,
      signal: new AbortController().signal,
    } as never);
    expect(api.listProjectActivity).toHaveBeenCalledWith(
      "p1",
      { before: undefined, limit: 30 },
      expect.anything(),
    );
  });

  it("defaults to the shared page size", () => {
    const options = projectActivityOptions("ws1", "p1");
    expect(options.queryKey).toContain(PROJECT_ACTIVITY_PAGE_SIZE);
  });

  it("keeps pages of different sizes apart", () => {
    // The size rides in the key, so a digest (5) and the full feed (30) do
    // not overwrite each other's pages.
    expect(projectActivityOptions("ws1", "p1", 5).queryKey).not.toEqual(
      projectActivityOptions("ws1", "p1", 30).queryKey,
    );
  });

  it("does not fire without a workspace or project id", () => {
    expect(projectActivityOptions(null, "p1").enabled).toBe(false);
    expect(projectActivityOptions("ws1", "").enabled).toBe(false);
  });
});

describe("ProjectSchema.progress presence", () => {
  const base = {
    id: "p1",
    workspace_id: "ws1",
    title: "A project",
    description: null,
    icon: null,
    status: "in_progress",
    priority: "medium",
    lead_type: null,
    lead_id: null,
    start_date: null,
    due_date: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    issue_count: 10,
    done_count: 4,
  };

  it("leaves `progress` UNDEFINED when the server does not send it", () => {
    // `.optional()`, not `.default(...)`: absent must stay distinguishable
    // from zero, because that is what routes the read to the
    // issue_count / done_count fallback instead of painting a 0% bar.
    const parsed = ProjectSchema.parse(base);
    expect(parsed.progress).toBeUndefined();
  });

  it("keeps a present all-zero progress as a real zero", () => {
    // The other half of the same distinction: a server that answers "no
    // issues" must not be second-guessed into a stale done_count.
    const parsed = ProjectSchema.parse({
      ...base,
      issue_count: 0,
      done_count: 0,
      progress: {
        unit: "issues",
        scope: 0,
        completed: 0,
        started: 0,
        unstarted: 0,
        cancelled: 0,
        percent: 0,
      },
    });
    expect(parsed.progress).toBeDefined();
    expect(parsed.progress!.scope).toBe(0);
  });

  it("does not fail the whole project parse on a malformed progress object", () => {
    // One bad aggregate must not cost the user the project title, the
    // description and the issue list.
    const parsed = ProjectSchema.parse({ ...base, progress: "nonsense" });
    expect(parsed.progress).toBeUndefined();
    expect(parsed.title).toBe("A project");
  });
});

describe("ProjectProgressDetailSchema", () => {
  it("treats a null forecast as an answer, not a missing field", () => {
    const parsed = ProjectProgressDetailSchema.parse({
      progress: {
        unit: "issues",
        scope: 10,
        completed: 4,
        started: 2,
        unstarted: 4,
        cancelled: 0,
        percent: 40,
      },
      forecast: null,
    });
    expect(parsed.forecast).toBeNull();
  });

  it("defaults the absent sub-lists instead of failing the panel", () => {
    const parsed = ProjectProgressDetailSchema.parse({
      progress: {
        unit: "issues",
        scope: 1,
        completed: 1,
        started: 0,
        unstarted: 0,
        cancelled: 0,
        percent: 100,
      },
    });
    expect(parsed.history).toEqual([]);
    expect(parsed.by_assignee).toEqual([]);
    expect(parsed.by_label).toEqual([]);
    expect(parsed.forecast).toBeNull();
  });

  it("keeps the unassigned and unlabelled buckets", () => {
    const parsed = ProjectProgressDetailSchema.parse({
      progress: {
        unit: "issues",
        scope: 35,
        completed: 30,
        started: 5,
        unstarted: 0,
        cancelled: 0,
        percent: 85,
      },
      by_assignee: [
        { assignee_type: null, assignee_id: null, scope: 35, completed: 30, started: 5 },
      ],
      by_label: [{ label_id: null, scope: 35, completed: 30, started: 5 }],
    });
    expect(parsed.by_assignee).toHaveLength(1);
    expect(parsed.by_assignee[0]!.assignee_type).toBeNull();
    expect(parsed.by_label).toHaveLength(1);
    expect(parsed.by_label[0]!.label_id).toBeNull();
  });
});

describe("ProjectActivityPageSchema", () => {
  it("accepts an action string it has never seen", () => {
    // The server adds action enums; an older client must render them, not
    // drop the row or throw (API Response Compatibility).
    const parsed = ProjectActivityPageSchema.parse({
      entries: [
        {
          id: "e1",
          issue_id: "i1",
          issue_identifier: "MYS-1",
          issue_title: "Something",
          issue_status: "todo",
          actor_type: "agent",
          actor_id: "a1",
          action: "some_future_action",
          details: { anything: 1 },
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
      next_cursor: null,
    });
    expect(parsed.entries[0]!.action).toBe("some_future_action");
  });

  it("keeps next_cursor null on the last page", () => {
    const parsed = ProjectActivityPageSchema.parse({ entries: [], next_cursor: null });
    expect(parsed.next_cursor).toBeNull();
  });

  it("survives an entry with missing optional-ish columns", () => {
    const parsed = ProjectActivityPageSchema.parse({
      entries: [{ id: "e1", issue_id: "i1", action: "created", created_at: "2026-01-01T00:00:00Z" }],
    });
    expect(parsed.entries[0]!.issue_identifier).toBe("");
    expect(parsed.entries[0]!.details).toEqual({});
  });
});
