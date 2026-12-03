import { describe, expect, it } from "vitest";
import {
  buildAutopilotChanges,
  buildCreateAutopilotRequest,
  resolvedProjectId,
  serializedDescription,
  type AutopilotFormValues,
} from "./autopilot-form-values";

const BASE: AutopilotFormValues = {
  title: "  Daily digest  ",
  description: "  What should the agent do?  ",
  projectId: "proj-1",
  assigneeType: "agent",
  assigneeId: "agent-9",
  executionMode: "create_issue",
  subscriberUserIds: ["member-1", "member-2"],
};

describe("resolvedProjectId", () => {
  it("keeps the project id in create_issue mode", () => {
    expect(resolvedProjectId("create_issue", "proj-1")).toBe("proj-1");
    expect(resolvedProjectId("create_issue", null)).toBeNull();
  });

  it("drops the project id in run_only mode (web dialog parity)", () => {
    expect(resolvedProjectId("run_only", "proj-1")).toBeNull();
  });
});

describe("serializedDescription", () => {
  it("maps blank to undefined for create, null for edit", () => {
    expect(serializedDescription("create", "   ")).toBeUndefined();
    expect(serializedDescription("edit", "   ")).toBeNull();
    expect(serializedDescription("create", "  hi ")).toBe("hi");
    expect(serializedDescription("edit", "  hi ")).toBe("hi");
  });
});

describe("buildCreateAutopilotRequest", () => {
  it("carries title/description/mode and trims whitespace", () => {
    const req = buildCreateAutopilotRequest(BASE);
    expect(req.title).toBe("Daily digest");
    expect(req.description).toBe("What should the agent do?");
    expect(req.execution_mode).toBe("create_issue");
  });

  it("maps subscriber ids into member inputs", () => {
    const req = buildCreateAutopilotRequest(BASE);
    expect(req.subscribers).toEqual([
      { user_type: "member", user_id: "member-1" },
      { user_type: "member", user_id: "member-2" },
    ]);
  });

  it("keeps assignee_type for squad selections", () => {
    const req = buildCreateAutopilotRequest({
      ...BASE,
      assigneeType: "squad",
      assigneeId: "squad-3",
    });
    expect(req.assignee_type).toBe("squad");
    expect(req.assignee_id).toBe("squad-3");
  });

  it("passes project_id in create_issue mode", () => {
    const req = buildCreateAutopilotRequest(BASE);
    expect(req.project_id).toBe("proj-1");
  });

  it("nulls project_id in run_only mode", () => {
    const req = buildCreateAutopilotRequest({
      ...BASE,
      executionMode: "run_only",
    });
    expect(req.project_id).toBeNull();
  });

  it("omits empty description for create", () => {
    const req = buildCreateAutopilotRequest({ ...BASE, description: "   " });
    expect(req.description).toBeUndefined();
  });
});

/**
 * The partial-update contract (#11499 on web, not yet ported to mobile).
 *
 * `PATCH /api/autopilots/{id}` decides by *presence*: a field the body omits is
 * left alone (`server/internal/handler/autopilot.go` — `rawFields[...]` checks,
 * plus "omit to leave subscribers untouched" on the payload type). Mobile sent
 * every field every time, so saving an edit made on the phone reverted whatever
 * had changed on the web while the form was open.
 */
describe("buildAutopilotChanges", () => {
  it("sends only the title when only the title moved", () => {
    const changes = buildAutopilotChanges(BASE, { ...BASE, title: "New title" });
    expect(changes).toEqual({ title: "New title" });
  });

  it("sends nothing when nothing moved (after trimming)", () => {
    // `BASE.title` carries surrounding spaces; the comparison must be on the
    // trimmed value that would actually be written, or a no-op save would
    // still PATCH.
    expect(buildAutopilotChanges(BASE, { ...BASE })).toEqual({});
  });

  it("compares description in its serialized form, not raw text", () => {
    // Untouched whitespace-only description serializes to null in edit mode,
    // so a form that never touched it must not send `description`.
    const opened: AutopilotFormValues = { ...BASE, description: "   " };
    expect(buildAutopilotChanges(opened, { ...opened })).toEqual({});

    // ...but clearing a real description IS a change, and must send null.
    const changes = buildAutopilotChanges(BASE, { ...BASE, description: "  " });
    expect(changes).toEqual({ description: null });
  });

  it("keeps assignee_type paired with assignee_id on a type swap", () => {
    const changes = buildAutopilotChanges(BASE, {
      ...BASE,
      assigneeType: "squad",
      assigneeId: "squad-5",
    });
    expect(changes).toEqual({ assignee_type: "squad", assignee_id: "squad-5" });
  });

  it("re-sends assignee_type and id together when only the id moved", () => {
    // The server validates these as a pair and expects both on any change
    // (`autopilot.go` — "The client is expected to send both fields on any
    // change"). A squad swap that only changed the id would be rejected.
    const changes = buildAutopilotChanges(BASE, { ...BASE, assigneeId: "agent-2" });
    expect(changes).toEqual({ assignee_type: "agent", assignee_id: "agent-2" });
  });

  it("compares the effective project id, so a mode flip that nulls it counts", () => {
    const changes = buildAutopilotChanges(BASE, {
      ...BASE,
      executionMode: "run_only",
    });
    expect(changes).toEqual({ execution_mode: "run_only", project_id: null });
  });

  it("sends subscribers only when the member set actually changed", () => {
    const sameSet = buildAutopilotChanges(BASE, {
      ...BASE,
      subscriberUserIds: ["member-2", "member-1"],
    });
    // Order is not a change: the server stores a set, and a reordered list
    // would otherwise rewrite the column on every save.
    expect(sameSet.subscribers).toBeUndefined();

    const removed = buildAutopilotChanges(BASE, {
      ...BASE,
      subscriberUserIds: ["member-1"],
    });
    expect(removed.subscribers).toEqual([
      { user_type: "member", user_id: "member-1" },
    ]);
  });

  it("never includes the id — the caller owns it", () => {
    const changes = buildAutopilotChanges(BASE, { ...BASE, title: "T" });
    expect(changes).not.toHaveProperty("id");
  });
});
