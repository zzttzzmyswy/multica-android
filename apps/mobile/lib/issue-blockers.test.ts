import { describe, expect, it } from "vitest";
import { blockerFooterKind } from "./issue-blockers";

describe("blockerFooterKind", () => {
  const agent = { assignee_type: "agent" as const, assignee_id: "a1" };

  it("parks work in backlog, whatever the assignee", () => {
    // The only status key the server's queue admission treats as parked.
    expect(blockerFooterKind({ status: "backlog", ...agent }, { runtime_id: "r" })).toBe("backlog");
    expect(blockerFooterKind({ status: "backlog", assignee_type: null, assignee_id: null }, null)).toBe(
      "backlog",
    );
  });

  it("says nobody is woken when there is no assignee", () => {
    expect(blockerFooterKind({ status: "todo", assignee_type: null, assignee_id: null }, null)).toBe(
      "unassigned",
    );
    // A type without an id is also "nobody" — an id is what the write needs.
    expect(blockerFooterKind({ status: "todo", assignee_type: "agent", assignee_id: null }, null)).toBe(
      "unassigned",
    );
  });

  it("notifies a member rather than starting a run", () => {
    expect(
      blockerFooterKind({ status: "todo", assignee_type: "member", assignee_id: "m1" }, undefined),
    ).toBe("notify");
  });

  it("withholds the sentence while the agent directory has not answered", () => {
    // `undefined` is "no answer", `null` is "answered, and the agent is gone".
    expect(blockerFooterKind({ status: "todo", ...agent }, undefined)).toBeNull();
  });

  it("says an agent will not start when it is gone, has no runtime, or is archived", () => {
    expect(blockerFooterKind({ status: "todo", ...agent }, null)).toBe("unavailable");
    expect(blockerFooterKind({ status: "todo", ...agent }, { runtime_id: null })).toBe("unavailable");
    expect(
      blockerFooterKind({ status: "todo", ...agent }, { runtime_id: "r", archived_at: "2026-01-01" }),
    ).toBe("unavailable");
  });

  it("says the agent starts automatically when it can run", () => {
    expect(blockerFooterKind({ status: "todo", ...agent }, { runtime_id: "r", archived_at: null })).toBe(
      "autoStart",
    );
  });

  it("resolves a squad through its leader, so the same rules apply", () => {
    const squad = { status: "todo" as const, assignee_type: "squad" as const, assignee_id: "s1" };
    // The caller resolves `squad.leader_id` into the runner before asking.
    expect(blockerFooterKind(squad, { runtime_id: "r" })).toBe("autoStart");
    expect(blockerFooterKind(squad, null)).toBe("unavailable");
  });
});
