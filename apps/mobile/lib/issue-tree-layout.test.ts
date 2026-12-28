// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { IssueTreeNode, IssueTreeResponse } from "@multica/core/types";
import { issueKeys } from "@/data/queries/issue-keys";
import { invalidateAffectedIssueTrees } from "@/data/realtime/issue-ws-updaters";
import { IssueTreeResponseSchema } from "@/data/schemas";
import {
  AUTO_COLLAPSE_THRESHOLD,
  buildIssueTreeModel,
  clampTreeZoom,
  computeDefaultCollapsedIds,
  computeFitZoom,
  DESKTOP_TREE_METRICS,
  flattenIssueTreeOutline,
  getTreeLayoutMetrics,
  layoutIssueTree,
  NARROW_TREE_METRICS,
  TABLET_TREE_METRICS,
} from "./issue-tree-layout";

const ROOT_DIR = resolve(__dirname, "..");

function makeNode(
  id: string,
  parentId: string | null,
  overrides: Partial<IssueTreeNode> = {},
): IssueTreeNode {
  return {
    id,
    workspace_id: "ws-1",
    number: 1,
    identifier: `MYS-${id}`,
    title: `Issue ${id}`,
    status: "in_progress",
    status_category: "in_progress",
    priority: "medium",
    parent_issue_id: parentId,
    project_id: null,
    assignee_type: null,
    assignee_id: null,
    stage: null,
    ...overrides,
  };
}

describe("IssueTreeResponseSchema", () => {
  it("accepts valid tree payloads and tolerates missing optional fields / null arrays", () => {
    const parsed = IssueTreeResponseSchema.parse({
      root_id: "root",
      current_id: "child-1",
      nodes: [
        {
          id: "root",
          identifier: "MYS-1",
          title: "Root",
          status: "in_progress",
          parent_issue_id: null,
        },
        {
          id: "child-1",
          identifier: "MYS-2",
          title: "Child",
          status: "done",
          status_category: "done",
          parent_issue_id: "root",
          assignee_type: "agent",
          assignee_id: "agent-1",
          stage: 2,
          depth: 1,
        },
      ],
      truncated: false,
      total_nodes: 2,
    });

    expect(parsed.root_id).toBe("root");
    expect(parsed.current_id).toBe("child-1");
    expect(parsed.nodes).toHaveLength(2);
    expect(parsed.nodes[0]?.priority).toBe("none");
    expect(parsed.nodes[1]?.stage).toBe(2);
    expect(parsed.truncated).toBe(false);
  });

  it("handles null nodes gracefully as empty array", () => {
    const parsed = IssueTreeResponseSchema.parse({
      root_id: "root",
      current_id: "root",
      nodes: null,
    });
    expect(parsed.nodes).toEqual([]);
    expect(parsed.truncated).toBe(false);
  });
});

describe("buildIssueTreeModel & computeDefaultCollapsedIds", () => {
  it("builds hierarchy, marks ancestor path to current node, and handles cycles safely", () => {
    const response: IssueTreeResponse = {
      root_id: "1",
      current_id: "3",
      nodes: [
        makeNode("1", null, { status: "in_progress", status_category: "in_progress" }),
        makeNode("2", "1", { status: "in_progress", status_category: "in_progress" }),
        makeNode("3", "2", { status: "todo", status_category: "todo" }),
        makeNode("4", "1", { status: "done", status_category: "done" }),
        makeNode("5", "4", { status: "cancelled", status_category: "cancelled" }),
      ],
      truncated: false,
    };

    const model = buildIssueTreeModel(response);
    expect(model).not.toBeNull();
    expect(model!.totalCount).toBe(5);
    expect(model!.root.onCurrentPath).toBe(true);
    expect(model!.root.descendantCount).toBe(4);

    const branchActive = model!.root.children[0]!;
    const branchDone = model!.root.children[1]!;
    expect(branchActive.onCurrentPath).toBe(true);
    expect(branchActive.children[0]?.isCurrent).toBe(true);
    expect(branchActive.children[0]?.onCurrentPath).toBe(true);

    expect(branchDone.onCurrentPath).toBe(false);
    expect(branchDone.allDescendantsTerminal).toBe(true);
    expect(branchDone.subtreeAllTerminal).toBe(true);
    // <= 40 nodes: nothing auto-collapsed
    expect(computeDefaultCollapsedIds(model!).size).toBe(0);

    // Cycle safety: self-parent & loop do not infinite-loop
    const cyclic = buildIssueTreeModel({
      root_id: "a",
      current_id: "b",
      nodes: [makeNode("a", "b"), makeNode("b", "a")],
      truncated: false,
    });
    expect(cyclic).not.toBeNull();
    expect(cyclic!.root.data.id).toBe("a");
  });

  it("auto-collapses off-path all-terminal branches when total nodes exceed 40, keeping current path expanded", () => {
    const nodes: IssueTreeNode[] = [
      makeNode("root", null, { status: "in_progress", status_category: "in_progress" }),
      makeNode("on-path-parent", "root", { status: "done", status_category: "done" }),
      makeNode("current", "on-path-parent", { status: "done", status_category: "done" }),
      makeNode("off-path-done", "root", { status: "done", status_category: "done" }),
      makeNode("off-path-active", "root", { status: "in_progress", status_category: "in_progress" }),
    ];
    for (let i = 0; i < AUTO_COLLAPSE_THRESHOLD; i += 1) {
      nodes.push(
        makeNode(`done-leaf-${i}`, "off-path-done", {
          status: "done",
          status_category: "done",
        }),
      );
    }
    nodes.push(
      makeNode("active-leaf", "off-path-active", {
        status: "todo",
        status_category: "todo",
      }),
    );

    const model = buildIssueTreeModel({
      root_id: "root",
      current_id: "current",
      nodes,
      truncated: false,
    })!;
    expect(model.totalCount).toBeGreaterThan(AUTO_COLLAPSE_THRESHOLD);

    const collapsed = computeDefaultCollapsedIds(model);
    expect(collapsed.has("off-path-done")).toBe(true);
    expect(collapsed.has("on-path-parent")).toBe(false);
    expect(collapsed.has("off-path-active")).toBe(false);
    expect(collapsed.has("root")).toBe(false);
  });
});

describe("layoutIssueTree, flattenIssueTreeOutline, and zoom helpers", () => {
  it("positions parent centered above children, hides descendants of collapsed nodes, and flattens outline in DFS order", () => {
    const model = buildIssueTreeModel({
      root_id: "r",
      current_id: "c2",
      nodes: [
        makeNode("r", null),
        makeNode("c1", "r"),
        makeNode("c2", "r"),
        makeNode("g1", "c1"),
      ],
      truncated: false,
    })!;

    const expanded = layoutIssueTree(model.root, new Set(), NARROW_TREE_METRICS);
    expect(expanded.visibleCount).toBe(4);
    expect(expanded.edges).toHaveLength(3);
    expect(expanded.currentNode?.model.data.id).toBe("c2");
    expect(expanded.maxDepth).toBe(2);

    const rootPos = expanded.nodes.find((n) => n.model.data.id === "r")!;
    const c1Pos = expanded.nodes.find((n) => n.model.data.id === "c1")!;
    const c2Pos = expanded.nodes.find((n) => n.model.data.id === "c2")!;
    expect(rootPos.x).toBe((c1Pos.x + c2Pos.x) / 2);

    const collapsed = layoutIssueTree(
      model.root,
      new Set(["c1"]),
      NARROW_TREE_METRICS,
    );
    expect(collapsed.visibleCount).toBe(3);
    expect(collapsed.nodes.some((n) => n.model.data.id === "g1")).toBe(false);

    const outlineFull = flattenIssueTreeOutline(model.root, new Set());
    expect(outlineFull.map((i) => `${i.model.data.id}:${i.depth}`)).toEqual([
      "r:0",
      "c1:1",
      "g1:2",
      "c2:1",
    ]);

    const outlineCollapsed = flattenIssueTreeOutline(
      model.root,
      new Set(["c1"]),
    );
    expect(
      outlineCollapsed.map((i) => `${i.model.data.id}:${i.collapsed}`),
    ).toEqual(["r:false", "c1:true", "c2:false"]);
  });

  it("picks responsive layout metrics and clamps zoom/fit accurately", () => {
    expect(getTreeLayoutMetrics(1200, 800)).toEqual(DESKTOP_TREE_METRICS);
    expect(getTreeLayoutMetrics(800, 800)).toEqual(TABLET_TREE_METRICS);
    expect(getTreeLayoutMetrics(390, 844)).toEqual(NARROW_TREE_METRICS);
    expect(getTreeLayoutMetrics(1200, 500).padTop).toBe(24);

    expect(clampTreeZoom(0.05)).toBe(0.25);
    expect(clampTreeZoom(3.0)).toBe(1.5);
    expect(clampTreeZoom(0.834)).toBe(0.83);

    expect(computeFitZoom(400, 600, 1000, 500)).toBe(0.38);
    expect(computeFitZoom(0, 600, 1000, 500)).toBe(1);
  });
});

describe("invalidateAffectedIssueTrees", () => {
  it("invalidates only cached tree queries matching an affected id by query key or cached node list", () => {
    const qc = new QueryClient();
    const wsId = "ws-1";
    const keyA = issueKeys.tree(wsId, "issue-a");
    const keyB = issueKeys.tree(wsId, "issue-b");
    const keyC = issueKeys.tree(wsId, "issue-c");

    qc.setQueryData<IssueTreeResponse>(keyA, {
      root_id: "issue-a",
      current_id: "issue-a",
      nodes: [makeNode("issue-a", null), makeNode("child-x", "issue-a")],
      truncated: false,
    });
    qc.setQueryData<IssueTreeResponse>(keyB, {
      root_id: "issue-b",
      current_id: "issue-b",
      nodes: [makeNode("issue-b", null)],
      truncated: false,
    });
    qc.setQueryData<IssueTreeResponse>(keyC, {
      root_id: "issue-c",
      current_id: "issue-c",
      nodes: [makeNode("issue-c", null)],
      truncated: false,
    });

    const spy = vi.spyOn(qc, "invalidateQueries");
    invalidateAffectedIssueTrees(qc, wsId, ["child-x", "issue-c", null]);

    const invalidatedKeys = spy.mock.calls.map(
      (call) => call[0]?.queryKey,
    );
    expect(invalidatedKeys).toContainEqual(keyA);
    expect(invalidatedKeys).toContainEqual(keyC);
    expect(invalidatedKeys).not.toContainEqual(keyB);
  });
});

describe("IssueTreeModal performance & entry-point wiring", () => {
  it("short-circuits when closed, lazy-loads only when visible, and wires both sub-issues and parent-section triggers", () => {
    const modalSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/issue-tree-modal.tsx"),
      "utf8",
    );
    expect(modalSrc).toContain("if (!props.visible) return null;");
    expect(modalSrc).toContain("issueTreeOptions(wsId, issueId)");
    expect(modalSrc).toContain("enabled: visible && Boolean(wsId && issueId)");
    expect(modalSrc).toContain("GestureDetector");
    expect(modalSrc).toContain("FlashList");

    const childrenSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/issue-children-section.tsx"),
      "utf8",
    );
    expect(childrenSrc).toContain("onOpenTree");

    const parentSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/issue-parent-section.tsx"),
      "utf8",
    );
    expect(parentSrc).toContain("onOpenTree");

    const screenSrc = readFileSync(
      resolve(ROOT_DIR, "app/(app)/[workspace]/issue/[id].tsx"),
      "utf8",
    );
    expect(screenSrc).toContain("IssueTreeModal");
  });
});
