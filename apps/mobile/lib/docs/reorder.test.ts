import { describe, expect, it } from "vitest";
import type { DocFolder, DocSummary, DocTree } from "@multica/core/types";
import {
  computeReorderedIds,
  getReorderableSiblings,
  getSiblingMoveState,
} from "./reorder";

function makeFolder(
  id: string,
  title: string,
  overrides: Partial<DocFolder> = {},
): DocFolder {
  return {
    id,
    workspaceId: "w1",
    parentId: null,
    title,
    position: null,
    visibility: "workspace",
    ownerId: null,
    createdByType: "member",
    createdById: "u1",
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeDoc(
  id: string,
  title: string,
  overrides: Partial<DocSummary> = {},
): DocSummary {
  return {
    id,
    workspaceId: "w1",
    folderId: null,
    title,
    position: null,
    revision: 1,
    versionCount: 1,
    visibility: "workspace",
    ownerId: null,
    createdByType: "member",
    createdById: "u1",
    updatedByType: "member",
    updatedById: "u1",
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("docs/reorder", () => {
  const tree: DocTree = {
    folders: [
      makeFolder("f2", "Beta", { position: 1, visibility: "workspace" }),
      makeFolder("f1", "Alpha", { position: 0, visibility: "workspace" }),
      makeFolder("fp1", "Priv1", { position: 0, visibility: "private" }),
      makeFolder("fc1", "Child1", { parentId: "f1", position: 0 }),
      makeFolder("fc2", "Child2", { parentId: "f1", position: 1 }),
    ],
    docs: [
      makeDoc("d3", "Third", { position: 2 }),
      makeDoc("d1", "First", { position: 0 }),
      makeDoc("d2", "Second", { position: 1 }),
      makeDoc("dp1", "Private Doc", { position: 0, visibility: "private" }),
    ],
  };

  it("isolates root siblings by visibility and sorts by manual position", () => {
    expect(
      getReorderableSiblings({
        tree,
        kind: "folder",
        parentId: null,
        visibility: "workspace",
      }).map((s) => s.id),
    ).toEqual(["f1", "f2"]);

    expect(
      getReorderableSiblings({
        tree,
        kind: "folder",
        parentId: null,
        visibility: "private",
      }).map((s) => s.id),
    ).toEqual(["fp1"]);
  });

  it("computes canMoveUp / canMoveDown boundaries accurately", () => {
    const first = getSiblingMoveState({
      tree,
      kind: "doc",
      id: "d1",
      parentId: null,
      visibility: "workspace",
    });
    expect(first.index).toBe(0);
    expect(first.canMoveUp).toBe(false);
    expect(first.canMoveDown).toBe(true);

    const middle = getSiblingMoveState({
      tree,
      kind: "doc",
      id: "d2",
      parentId: null,
      visibility: "workspace",
    });
    expect(middle.index).toBe(1);
    expect(middle.canMoveUp).toBe(true);
    expect(middle.canMoveDown).toBe(true);

    const last = getSiblingMoveState({
      tree,
      kind: "doc",
      id: "d3",
      parentId: null,
      visibility: "workspace",
    });
    expect(last.index).toBe(2);
    expect(last.canMoveUp).toBe(true);
    expect(last.canMoveDown).toBe(false);
  });

  it("computes reordered ID arrays and returns null for no-op or out-of-range", () => {
    const siblings = getReorderableSiblings({
      tree,
      kind: "doc",
      parentId: null,
      visibility: "workspace",
    });
    expect(computeReorderedIds(siblings, 1, 0)).toEqual(["d2", "d1", "d3"]);
    expect(computeReorderedIds(siblings, 0, 2)).toEqual(["d2", "d3", "d1"]);
    expect(computeReorderedIds(siblings, 1, 1)).toBeNull();
    expect(computeReorderedIds(siblings, -1, 0)).toBeNull();
    expect(computeReorderedIds(siblings, 0, 5)).toBeNull();
  });
});
