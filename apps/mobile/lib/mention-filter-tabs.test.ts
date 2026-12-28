import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DocTree, Project } from "@multica/core/types";
import {
  filterMentionDocs,
  filterMentionProjects,
  MENTION_FILTER_TABS,
  mentionRowCategory,
  mentionTabIncludes,
  retainMentionFilterTab,
} from "./mention-filter-tabs";

describe("mention-filter-tabs", () => {
  it("categorizes actors vs objects across all 3 tabs", () => {
    expect(MENTION_FILTER_TABS).toEqual(["all", "actors", "objects"]);
    expect(mentionRowCategory("member")).toBe("actors");
    expect(mentionRowCategory("agent")).toBe("actors");
    expect(mentionRowCategory("squad")).toBe("actors");
    expect(mentionRowCategory("issue")).toBe("objects");
    expect(mentionRowCategory("project")).toBe("objects");
    expect(mentionRowCategory("doc")).toBe("objects");

    expect(mentionTabIncludes("all", "doc")).toBe(true);
    expect(mentionTabIncludes("actors", "agent")).toBe(true);
    expect(mentionTabIncludes("actors", "doc")).toBe(false);
    expect(mentionTabIncludes("objects", "project")).toBe(true);
    expect(mentionTabIncludes("objects", "member")).toBe(false);
  });

  it("preserves user-selected tab across query narrowing and async loading", () => {
    expect(retainMentionFilterTab("objects", "run", true)).toBe("objects");
    expect(retainMentionFilterTab("actors", "alice", false)).toBe("actors");
    expect(retainMentionFilterTab("all", "", false)).toBe("all");
  });

  it("filters Workspace Docs and Projects by title/pinyin", () => {
    const docTree = {
      folders: [],
      docs: [
        {
          id: "d1",
          folderId: null,
          title: "Release Runbook",
          position: 0,
          updatedAt: "2026-12-28T01:00:00Z",
        },
        {
          id: "d3",
          folderId: null,
          title: "安卓架构说明",
          position: 1,
          updatedAt: "2026-12-28T02:00:00Z",
        },
      ],
    } as unknown as DocTree;
    expect(filterMentionDocs(docTree, "runbook").map((d) => d.id)).toEqual([
      "d1",
    ]);
    expect(filterMentionDocs(docTree, "anzhuo").map((d) => d.id)).toEqual([
      "d3",
    ]);

    const projects: Project[] = [
      {
        id: "p1",
        workspace_id: "ws-1",
        title: "Multica Mobile",
        description: "Android client",
        icon: null,
        status: "in_progress",
        priority: "high",
        lead_type: null,
        lead_id: null,
        start_date: null,
        due_date: null,
        issue_count: 0,
        done_count: 0,
        resource_count: 0,
        archived_at: null,
        created_at: "2026-12-28T00:00:00Z",
        updated_at: "2026-12-28T00:00:00Z",
      },
      {
        id: "p2",
        workspace_id: "ws-1",
        title: "Backend Core",
        description: "Go server",
        icon: null,
        status: "in_progress",
        priority: "medium",
        lead_type: null,
        lead_id: null,
        start_date: null,
        due_date: null,
        issue_count: 0,
        done_count: 0,
        resource_count: 0,
        archived_at: null,
        created_at: "2026-12-28T00:00:00Z",
        updated_at: "2026-12-28T00:00:00Z",
      },
    ];
    expect(filterMentionProjects(projects, "mobile").map((p) => p.id)).toEqual([
      "p1",
    ]);
  });

  it("wires 3 category tabs and project/doc mention serialization", () => {
    const barSrc = readFileSync(
      path.resolve(__dirname, "../components/issue/mention-suggestion-bar.tsx"),
      "utf8",
    );
    const pickerSrc = readFileSync(
      path.resolve(
        __dirname,
        "../components/issue/pickers/mention-picker-body.tsx",
      ),
      "utf8",
    );
    const serializeSrc = readFileSync(
      path.resolve(__dirname, "./mention-serialize.ts"),
      "utf8",
    );
    const draftStoreSrc = readFileSync(
      path.resolve(__dirname, "../data/stores/mention-draft-store.ts"),
      "utf8",
    );
    expect(barSrc).toContain("MENTION_FILTER_TABS");
    expect(barSrc).toContain("filterMentionDocs");
    expect(barSrc).toContain("filterMentionProjects");
    expect(pickerSrc).toContain("MENTION_FILTER_TABS");
    expect(serializeSrc).toContain("mention://${");
    expect(draftStoreSrc).toContain('"project"');
    expect(draftStoreSrc).toContain('"doc"');
  });
});
