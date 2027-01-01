import { describe, expect, it } from "vitest";
import type { Workspace } from "@multica/core/types";
import {
  applyAuthoritativeWorkspacePin,
  applyOptimisticWorkspacePin,
  isWorkspacePinned,
  partitionWorkspacesByPin,
  sortWorkspacesByPin,
} from "./workspace-pin-sort";

const makeWs = (id: string, pinned_at?: string | null): Workspace => ({
  id,
  name: id,
  slug: id,
  description: null,
  context: null,
  settings: {},
  repos: [],
  issue_prefix: "MYS",
  avatar_url: null,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-01T00:00:00Z",
  pinned_at,
});

describe("workspace-pin-sort", () => {
  it("places pinned workspaces first ordered by newest pinned_at and preserves unpinned order", () => {
    const input = [
      makeWs("u-first", null),
      makeWs("p-old", "2027-01-01T01:00:00Z"),
      makeWs("u-second", undefined),
      makeWs("p-new", "2027-01-01T05:00:00Z"),
      makeWs("p-tie-a", "2027-01-01T03:00:00Z"),
      makeWs("p-tie-b", "2027-01-01T03:00:00Z"),
    ];

    const sorted = sortWorkspacesByPin(input);
    expect(sorted.map((w) => w.id)).toEqual([
      "p-new",
      "p-tie-a",
      "p-tie-b",
      "p-old",
      "u-first",
      "u-second",
    ]);
    // Must not mutate original array
    expect(input.map((w) => w.id)).toEqual([
      "u-first",
      "p-old",
      "u-second",
      "p-new",
      "p-tie-a",
      "p-tie-b",
    ]);
  });

  it("partitions pinned and unpinned workspaces cleanly", () => {
    const { pinned, unpinned } = partitionWorkspacesByPin([
      makeWs("a", null),
      makeWs("b", "2027-01-01T02:00:00Z"),
      makeWs("c", ""),
    ]);
    expect(pinned.map((w) => w.id)).toEqual(["b"]);
    expect(unpinned.map((w) => w.id)).toEqual(["a", "c"]);
    expect(isWorkspacePinned(pinned[0])).toBe(true);
    expect(isWorkspacePinned(unpinned[1])).toBe(false);
  });

  it("applies optimistic pin/unpin and authoritative server pinned_at", () => {
    const base = [
      makeWs("a", "2027-01-01T01:00:00Z"),
      makeWs("b", null),
      makeWs("c", null),
    ];

    const optimistic = applyOptimisticWorkspacePin(
      base,
      "c",
      true,
      "2027-01-01T09:00:00Z",
    );
    expect(optimistic.map((w) => w.id)).toEqual(["c", "a", "b"]);
    expect(optimistic[0].pinned_at).toBe("2027-01-01T09:00:00Z");

    const authoritative = applyAuthoritativeWorkspacePin(
      optimistic,
      "c",
      "2027-01-01T09:00:01Z",
    );
    expect(authoritative[0].pinned_at).toBe("2027-01-01T09:00:01Z");

    const unpinned = applyOptimisticWorkspacePin(authoritative, "c", false);
    expect(unpinned.map((w) => w.id)).toEqual(["a", "c", "b"]);
    expect(unpinned.find((w) => w.id === "c")?.pinned_at).toBeNull();
  });
});
