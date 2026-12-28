import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildIssueStatusCatalog, isParkedStatusCategory } from "./issue-status-catalog";
import {
  isStandbyPreviewNotSupportedError,
  planStandbyMoveToTodo,
  shouldShowStandbyBanner,
} from "./standby-banner";

describe("StandbyBanner domain logic & catalog.isParked", () => {
  it("exposes isParked(status) for built-in backlog and custom backlog-category statuses", () => {
    expect(isParkedStatusCategory("backlog")).toBe(true);
    expect(isParkedStatusCategory("todo")).toBe(false);
    expect(isParkedStatusCategory("in_progress")).toBe(false);

    const catalog = buildIssueStatusCatalog([
      {
        id: "st-1",
        workspace_id: "ws-1",
        key: "icebox",
        name: "Icebox",
        description: "",
        category: "backlog",
        color: "#71717a",
        position: 1,
        is_system: false,
        archived_at: null,
        created_at: "",
        updated_at: "",
      },
      {
        id: "st-2",
        workspace_id: "ws-1",
        key: "ready_queue",
        name: "Ready Queue",
        description: "",
        category: "todo",
        color: "#71717a",
        position: 2,
        is_system: false,
        archived_at: null,
        created_at: "",
        updated_at: "",
      },
    ]);

    expect(catalog.isParked("backlog")).toBe(true);
    expect(catalog.isParked("icebox")).toBe(true);
    expect(catalog.isParked("todo")).toBe(false);
    expect(catalog.isParked("ready_queue")).toBe(false);
  });

  it("shows StandbyBanner only for non-guest agent/squad issues in parked status with zero active tasks", () => {
    const isParked = (s: string) => s === "backlog" || s === "icebox";

    expect(
      shouldShowStandbyBanner(
        { assignee_type: "agent", assignee_id: "ag-1", status: "backlog" },
        isParked,
        0,
        false,
      ),
    ).toBe(true);
    expect(
      shouldShowStandbyBanner(
        { assignee_type: "squad", assignee_id: "sq-1", status: "icebox" },
        isParked,
        0,
        false,
      ),
    ).toBe(true);
    // Guest cannot trigger work.
    expect(
      shouldShowStandbyBanner(
        { assignee_type: "agent", assignee_id: "ag-1", status: "backlog" },
        isParked,
        0,
        true,
      ),
    ).toBe(false);
    // Human member or unassigned never shows standby banner.
    expect(
      shouldShowStandbyBanner(
        { assignee_type: "member", assignee_id: "m-1", status: "backlog" },
        isParked,
        0,
        false,
      ),
    ).toBe(false);
    expect(
      shouldShowStandbyBanner(
        { assignee_type: null, assignee_id: null, status: "backlog" },
        isParked,
        0,
        false,
      ),
    ).toBe(false);
    // Already active status or active task in flight hides the banner.
    expect(
      shouldShowStandbyBanner(
        { assignee_type: "agent", assignee_id: "ag-1", status: "todo" },
        isParked,
        0,
        false,
      ),
    ).toBe(false);
    expect(
      shouldShowStandbyBanner(
        { assignee_type: "agent", assignee_id: "ag-1", status: "backlog" },
        isParked,
        1,
        false,
      ),
    ).toBe(false);
  });

  it("plans workflow handoff confirmation vs direct move and detects 404 rolling-deploy fallback", () => {
    expect(
      planStandbyMoveToTodo({
        handoff: false,
        handler_type: null,
        handler_id: null,
        workflow_name: "Default",
      }),
    ).toEqual({ kind: "direct" });

    expect(
      planStandbyMoveToTodo({
        handoff: true,
        handler_type: "agent",
        handler_id: "ag-2",
        workflow_name: "Pipeline",
      }),
    ).toEqual({
      kind: "confirm-handoff",
      handlerType: "agent",
      handlerId: "ag-2",
      workflowName: "Pipeline",
    });

    expect(isStandbyPreviewNotSupportedError({ status: 404 })).toBe(true);
    expect(isStandbyPreviewNotSupportedError({ status: 500 })).toBe(false);
    expect(isStandbyPreviewNotSupportedError(new Error("network"))).toBe(false);
  });

  it("wires StandbyBanner into IssueHeaderCard and previews workflow handoff before moving", () => {
    const root = path.resolve(__dirname, "..");
    const header = readFileSync(
      path.join(root, "components/issue/issue-header-card.tsx"),
      "utf8",
    );
    expect(header).toContain("<StandbyBanner issue={issue} />");

    const banner = readFileSync(
      path.join(root, "components/issue/standby-banner.tsx"),
      "utf8",
    );
    expect(banner).toContain("api.previewWorkflowHandoff(");
    expect(banner).toContain("isStandbyPreviewNotSupportedError(");
  });
});
