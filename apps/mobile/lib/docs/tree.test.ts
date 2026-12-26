import { describe, expect, it } from "vitest";
import type { DocFolder, DocSummary, DocTree } from "@multica/core/types";
import {
  canMoveFolder,
  compareDocTitles,
  computeFolderStats,
  flattenDocTreeRows,
  flattenMoveDestinations,
  folderAncestry,
  sortDocNodes,
} from "./tree";

function folder(
  partial: Partial<DocFolder> & { id: string; title: string },
): DocFolder {
  return {
    workspaceId: "ws-1",
    parentId: null,
    position: null,
    visibility: "workspace",
    ownerId: null,
    createdByType: "member",
    createdById: "u-1",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

function doc(
  partial: Partial<DocSummary> & { id: string; title: string },
): DocSummary {
  return {
    workspaceId: "ws-1",
    folderId: null,
    position: null,
    revision: 1,
    versionCount: 1,
    visibility: "workspace",
    ownerId: null,
    createdByType: "member",
    createdById: "u-1",
    updatedByType: "member",
    updatedById: "u-1",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

describe("docs tree sorting and stats", () => {
  it("compares titles naturally with numeric awareness", () => {
    const names = ["14日-20日", "07日-13日", "21日-27日", "2日"];
    expect([...names].sort(compareDocTitles)).toEqual([
      "2日",
      "07日-13日",
      "14日-20日",
      "21日-27日",
    ]);
  });

  it("sorts positioned nodes before unpositioned nodes in manual mode", () => {
    const items = [
      doc({ id: "d1", title: "Alpha", position: null }),
      doc({ id: "d2", title: "Zeta", position: 1 }),
      doc({ id: "d3", title: "Beta", position: 0 }),
    ];
    expect(sortDocNodes(items, "manual").map((d) => d.id)).toEqual([
      "d3",
      "d2",
      "d1",
    ]);
  });

  it("computes recursive folder counts and latestUpdated safely even on cycles", () => {
    const folders = [
      folder({ id: "f1", title: "Root", updatedAt: "2026-12-01T00:00:00Z" }),
      folder({
        id: "f2",
        title: "Child",
        parentId: "f1",
        updatedAt: "2026-12-02T00:00:00Z",
      }),
      folder({ id: "c1", title: "Cycle A", parentId: "c2" }),
      folder({ id: "c2", title: "Cycle B", parentId: "c1" }),
    ];
    const docs = [
      doc({
        id: "d1",
        title: "Leaf",
        folderId: "f2",
        updatedAt: "2026-12-10T00:00:00Z",
      }),
      doc({
        id: "d2",
        title: "Direct",
        folderId: "f1",
        updatedAt: "2026-12-05T00:00:00Z",
      }),
    ];
    const stats = computeFolderStats(folders, docs);
    expect(stats.docCounts.get("f2")).toBe(1);
    expect(stats.docCounts.get("f1")).toBe(2);
    expect(stats.latestUpdated.get("f1")).toBe("2026-12-10T00:00:00Z");
    expect(stats.docCounts.get("c1")).toBe(0);
  });

  it("resolves ancestry and prevents moving a folder into itself or descendants", () => {
    const folders = [
      folder({ id: "f1", title: "Year" }),
      folder({ id: "f2", title: "Month", parentId: "f1" }),
      folder({ id: "f3", title: "Week", parentId: "f2" }),
      folder({ id: "f4", title: "Other" }),
    ];
    expect(folderAncestry(folders, "f3").map((f) => f.id)).toEqual([
      "f1",
      "f2",
      "f3",
    ]);
    expect(canMoveFolder(folders, "f1", "f1")).toBe(false);
    expect(canMoveFolder(folders, "f1", "f3")).toBe(false);
    expect(canMoveFolder(folders, "f1", "f4")).toBe(true);
    expect(canMoveFolder(folders, "f1", null)).toBe(true);
  });
});

describe("flattenDocTreeRows", () => {
  const tree: DocTree = {
    folders: [
      folder({ id: "f-ws", title: "Engineering" }),
      folder({ id: "f-sub", title: "Runbooks", parentId: "f-ws" }),
      folder({ id: "f-empty", title: "Empty" }),
      folder({ id: "f-priv", title: "Personal", visibility: "private" }),
    ],
    docs: [
      doc({ id: "d-root", title: "Overview" }),
      doc({ id: "d-sub", title: "Deploy", folderId: "f-sub" }),
      doc({
        id: "d-priv",
        title: "Scratchpad",
        folderId: "f-priv",
        visibility: "private",
      }),
    ],
  };

  it("separates workspace and private sections and respects expanded folder state", () => {
    const collapsed = flattenDocTreeRows({
      tree,
      expandedIds: new Set(),
    });
    expect(collapsed.map((r) => r.key)).toEqual([
      "section:workspace",
      "folder:f-empty",
      "folder:f-ws",
      "doc:d-root",
      "section:private",
      "folder:f-priv",
    ]);

    const expanded = flattenDocTreeRows({
      tree,
      expandedIds: new Set(["f-ws", "f-sub", "f-empty", "f-priv"]),
    });
    expect(expanded.map((r) => r.key)).toEqual([
      "section:workspace",
      "folder:f-empty",
      "empty-folder:f-empty",
      "folder:f-ws",
      "folder:f-sub",
      "doc:d-sub",
      "doc:d-root",
      "section:private",
      "folder:f-priv",
      "doc:d-priv",
    ]);
  });
});

describe("flattenMoveDestinations", () => {
  const folders = [
    folder({ id: "f1", title: "Parent" }),
    folder({ id: "f2", title: "Child", parentId: "f1" }),
    folder({ id: "f-priv", title: "My Notes", visibility: "private" }),
  ];

  it("disables self and descendants when moving a folder and gates private section on canReclaim", () => {
    const withoutReclaim = flattenMoveDestinations({
      folders,
      target: { kind: "folder", id: "f1", visibility: "workspace" },
      canReclaim: false,
    });
    expect(withoutReclaim.map((o) => [o.key, o.disabled])).toEqual([
      ["root:workspace", false],
      ["folder:f1", true],
      ["folder:f2", true],
    ]);

    const withReclaim = flattenMoveDestinations({
      folders,
      target: { kind: "folder", id: "f1", visibility: "workspace" },
      canReclaim: true,
    });
    expect(withReclaim.map((o) => o.key)).toEqual([
      "root:workspace",
      "folder:f1",
      "folder:f2",
      "root:private",
      "folder:f-priv",
    ]);
  });
});
