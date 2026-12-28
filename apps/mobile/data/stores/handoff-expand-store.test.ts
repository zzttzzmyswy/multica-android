// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import { flattenCommentThread } from "@/lib/timeline-virtual-items";

const storeBacking = new Map<string, string>();
const getItemAsync = vi.fn(async (key: string) => storeBacking.get(key) ?? null);
const setItemAsync = vi.fn(async (key: string, value: string) => {
  storeBacking.set(key, value);
});

vi.mock("expo-secure-store", () => ({
  getItemAsync,
  setItemAsync,
}));

const ROOT_DIR = resolve(__dirname, "../..");

describe("useMobileHandoffExpandStore", () => {
  beforeEach(async () => {
    storeBacking.clear();
    getItemAsync.mockClear();
    setItemAsync.mockClear();
    const { useMobileHandoffExpandStore } = await import(
      "./handoff-expand-store"
    );
    useMobileHandoffExpandStore.setState({
      autoFoldAgentHandoffs: true,
      prefHydrated: false,
      expandedByIssue: {},
    });
  });

  it("defaults autoFoldAgentHandoffs to true, hydrates from SecureStore, and persists toggles", async () => {
    const { useMobileHandoffExpandStore } = await import(
      "./handoff-expand-store"
    );
    expect(useMobileHandoffExpandStore.getState().autoFoldAgentHandoffs).toBe(
      true,
    );

    storeBacking.set("auto-fold-agent-handoffs", "false");
    await useMobileHandoffExpandStore.getState().hydratePreference();
    expect(getItemAsync).toHaveBeenCalledWith("auto-fold-agent-handoffs");
    expect(useMobileHandoffExpandStore.getState().autoFoldAgentHandoffs).toBe(
      false,
    );

    useMobileHandoffExpandStore.getState().setAutoFoldAgentHandoffs(true);
    expect(useMobileHandoffExpandStore.getState().autoFoldAgentHandoffs).toBe(
      true,
    );
    await vi.waitFor(() => {
      expect(setItemAsync).toHaveBeenCalledWith(
        "auto-fold-agent-handoffs",
        "true",
      );
    });
  });

  it("isolates per-issue expanded handoff comment IDs cleanly across setExpanded, expandAll, and collapseAll", async () => {
    const { selectMobileExpandedHandoffs, useMobileHandoffExpandStore } =
      await import("./handoff-expand-store");

    useMobileHandoffExpandStore
      .getState()
      .setExpanded("issue-1", ["c1", "c2"], true);
    useMobileHandoffExpandStore.getState().expandAll("issue-2", ["c9"]);

    expect(
      Array.from(
        selectMobileExpandedHandoffs("issue-1")(
          useMobileHandoffExpandStore.getState(),
        ),
      ),
    ).toEqual(["c1", "c2"]);
    expect(
      Array.from(
        selectMobileExpandedHandoffs("issue-2")(
          useMobileHandoffExpandStore.getState(),
        ),
      ),
    ).toEqual(["c9"]);

    useMobileHandoffExpandStore.getState().setExpanded("issue-1", ["c1"], false);
    expect(
      Array.from(
        selectMobileExpandedHandoffs("issue-1")(
          useMobileHandoffExpandStore.getState(),
        ),
      ),
    ).toEqual(["c2"]);

    useMobileHandoffExpandStore.getState().collapseAll("issue-1");
    expect(
      selectMobileExpandedHandoffs("issue-1")(
        useMobileHandoffExpandStore.getState(),
      ).size,
    ).toBe(0);
    expect(
      Array.from(
        selectMobileExpandedHandoffs("issue-2")(
          useMobileHandoffExpandStore.getState(),
        ),
      ),
    ).toEqual(["c9"]);
  });
});

describe("flattenCommentThread handoff folding", () => {
  const root: TimelineEntry = {
    type: "comment",
    id: "root-1",
    actor_type: "member",
    actor_id: "member-1",
    content: "Please implement this",
    created_at: "2026-12-28T00:00:00Z",
  };
  const h1: TimelineEntry = {
    type: "comment",
    id: "h1",
    actor_type: "agent",
    actor_id: "agent-a",
    content: "Draft ready",
    handoff_foldable: true,
    created_at: "2026-12-28T00:01:00Z",
  };
  const h2: TimelineEntry = {
    type: "comment",
    id: "h2",
    actor_type: "agent",
    actor_id: "agent-b",
    content: "Please fix lint",
    handoff_foldable: true,
    created_at: "2026-12-28T00:02:00Z",
  };
  const tail: TimelineEntry = {
    type: "comment",
    id: "tail-1",
    actor_type: "agent",
    actor_id: "agent-a",
    content: "All green and ready for review",
    handoff_foldable: false,
    created_at: "2026-12-28T00:03:00Z",
  };

  it("emits comment-handoff-fold-bar when folded and comment-handoff-collapse-bar + replies when expanded", () => {
    const folded = flattenCommentThread(
      { entry: root, replies: [h1, h2, tail] },
      true,
      {
        expandedResolvedIds: undefined,
        foldedRootIds: undefined,
        handoff: {
          enabled: true,
          expandedIds: undefined,
        },
      },
    );

    expect(folded.map((item) => item.kind)).toEqual([
      "comment-part",
      "comment-handoff-fold-bar",
      "comment-part",
    ]);
    const foldBar = folded[1];
    expect(foldBar?.kind).toBe("comment-handoff-fold-bar");
    if (foldBar?.kind === "comment-handoff-fold-bar") {
      expect(foldBar.commentIds).toEqual(["h1", "h2"]);
      expect(foldBar.position).toBe("middle");
    }
    const tailPart = folded[2];
    if (tailPart?.kind === "comment-part") {
      expect(tailPart.entry.id).toBe("tail-1");
      expect(tailPart.position).toBe("bottom");
    }

    const expanded = flattenCommentThread(
      { entry: root, replies: [h1, h2, tail] },
      true,
      {
        expandedResolvedIds: undefined,
        foldedRootIds: undefined,
        handoff: {
          enabled: true,
          expandedIds: new Set(["h1", "h2"]),
        },
      },
    );

    expect(expanded.map((item) => item.kind)).toEqual([
      "comment-part",
      "comment-handoff-collapse-bar",
      "comment-part",
      "comment-part",
      "comment-part",
    ]);
    const lastPart = expanded[expanded.length - 1];
    if (lastPart?.kind === "comment-part") {
      expect(lastPart.entry.id).toBe("tail-1");
      expect(lastPart.position).toBe("bottom");
    }
  });

  it("keeps the final settled reply visible as the rounded bottom cell even when prior replies are folded", () => {
    const folded = flattenCommentThread(
      { entry: root, replies: [h1, h2] },
      true,
      {
        expandedResolvedIds: undefined,
        foldedRootIds: undefined,
        handoff: {
          enabled: true,
          expandedIds: undefined,
        },
      },
    );
    expect(folded.map((item) => item.kind)).toEqual([
      "comment-part",
      "comment-handoff-fold-bar",
      "comment-part",
    ]);
    const bar = folded[1];
    if (bar?.kind === "comment-handoff-fold-bar") {
      expect(bar.commentIds).toEqual(["h1"]);
      expect(bar.position).toBe("middle");
    }
    const last = folded[2];
    if (last?.kind === "comment-part") {
      expect(last.entry.id).toBe("h2");
      expect(last.position).toBe("bottom");
    }
  });
});

describe("Handoff auto-fold UI & settings wiring", () => {
  it("wires auto-expand on deep link & find, Activity header toggle, workspace hydration, and settings + notification toggles", () => {
    const timelineSrc = readFileSync(
      resolve(ROOT_DIR, "components/issue/timeline-list.tsx"),
      "utf8",
    );
    expect(timelineSrc).toContain("useMobileHandoffExpandStore");
    expect(timelineSrc).toContain("partitionTopLevelHandoffs");
    expect(timelineSrc).toContain("highlightCommentId");
    expect(timelineSrc).toContain("findTargetId");
    expect(timelineSrc).toContain("setHandoffsExpanded");

    const layoutSrc = readFileSync(
      resolve(ROOT_DIR, "app/(app)/[workspace]/_layout.tsx"),
      "utf8",
    );
    expect(layoutSrc).toContain("hydratePreference");

    const settingsSrc = readFileSync(
      resolve(ROOT_DIR, "app/(app)/[workspace]/more/settings.tsx"),
      "utf8",
    );
    expect(settingsSrc).toContain("autoFoldAgentHandoffs");
    expect(settingsSrc).toContain("setAutoFoldAgentHandoffs");

    const notifSrc = readFileSync(
      resolve(ROOT_DIR, "app/(app)/[workspace]/more/settings/notifications.tsx"),
      "utf8",
    );
    expect(notifSrc).toContain('"squad_handoffs"');
    expect(notifSrc).toContain("notif.groupSquadHandoffs");
  });
});
