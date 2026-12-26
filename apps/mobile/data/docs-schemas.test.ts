import { describe, expect, it } from "vitest";
import {
  DocCommentListSchema,
  DocSchema,
  DocSearchResponseSchema,
  DocTaskRunListSchema,
  DocTreeSchema,
  DocVersionListSchema,
} from "./docs-schemas";

const VALID_SUMMARY = {
  id: "doc-1",
  workspace_id: "ws-1",
  folder_id: "folder-1",
  title: "2026-12-08 工作日报",
  position: 1,
  revision: 3,
  version_count: 2,
  visibility: "workspace",
  owner_id: null,
  created_by_type: "agent",
  created_by_id: "agent-1",
  updated_by_type: "member",
  updated_by_id: "user-1",
  created_at: "2026-12-08T10:00:00Z",
  updated_at: "2026-12-08T12:00:00Z",
};

const VALID_FOLDER = {
  id: "folder-1",
  workspace_id: "ws-1",
  parent_id: null,
  title: "日报",
  position: null,
  visibility: "workspace",
  owner_id: null,
  created_by_type: "member",
  created_by_id: "user-1",
  created_at: "2026-12-08T09:00:00Z",
  updated_at: "2026-12-08T09:00:00Z",
};

describe("DocSchema strict safety contract", () => {
  it("maps valid snake_case payload into camelCase Doc", () => {
    const parsed = DocSchema.parse({
      ...VALID_SUMMARY,
      content: "# Hello\n\nBody",
    });
    expect(parsed).toMatchObject({
      id: "doc-1",
      workspaceId: "ws-1",
      folderId: "folder-1",
      title: "2026-12-08 工作日报",
      revision: 3,
      versionCount: 2,
      visibility: "workspace",
      content: "# Hello\n\nBody",
    });
  });

  it("refuses missing content instead of defaulting to empty string", () => {
    expect(DocSchema.safeParse(VALID_SUMMARY).success).toBe(false);
  });

  it("refuses missing or non-positive revision instead of fabricating a default", () => {
    const { revision: _omitted, ...withoutRevision } = VALID_SUMMARY;
    expect(
      DocSchema.safeParse({ ...withoutRevision, content: "ok" }).success,
    ).toBe(false);
    expect(
      DocSchema.safeParse({ ...VALID_SUMMARY, revision: 0, content: "ok" })
        .success,
    ).toBe(false);
  });

  it("falls back safely on unknown actor and visibility enum values", () => {
    const parsed = DocSchema.parse({
      ...VALID_SUMMARY,
      visibility: "future_scope",
      created_by_type: "bot",
      content: "safe",
    });
    expect(parsed.visibility).toBe("workspace");
    expect(parsed.createdByType).toBe("member");
  });
});

describe("resilient list parsing (one corrupt row never wipes the list)", () => {
  it("drops a corrupted folder or doc inside DocTreeSchema", () => {
    const parsed = DocTreeSchema.parse({
      folders: [VALID_FOLDER, { id: "", title: "broken" }, null],
      docs: [VALID_SUMMARY, { id: "bad-doc", revision: -1 }],
    });
    expect(parsed.folders).toHaveLength(1);
    expect(parsed.folders[0]?.id).toBe("folder-1");
    expect(parsed.docs).toHaveLength(1);
    expect(parsed.docs[0]?.id).toBe("doc-1");
  });

  it("drops a corrupted search hit inside DocSearchResponseSchema", () => {
    const parsed = DocSearchResponseSchema.parse({
      docs: [
        {
          ...VALID_SUMMARY,
          match_source: "content",
          matched_snippet: "...match...",
        },
        { id: "broken" },
      ],
    });
    expect(parsed.docs).toHaveLength(1);
    expect(parsed.docs[0]?.matchSource).toBe("content");
    expect(parsed.docs[0]?.matchedSnippet).toBe("...match...");
  });

  it("drops a corrupted comment inside DocCommentListSchema", () => {
    const parsed = DocCommentListSchema.parse({
      comments: [
        {
          id: "c-1",
          doc_id: "doc-1",
          parent_id: null,
          author_type: "member",
          author_id: "u-1",
          content: "Looks good",
          anchor_quote: "quoted text",
          created_at: "2026-12-08T10:00:00Z",
          updated_at: "2026-12-08T10:00:00Z",
        },
        { id: "" },
      ],
    });
    expect(parsed.comments).toHaveLength(1);
    expect(parsed.comments[0]?.anchorQuote).toBe("quoted text");
  });

  it("drops a corrupted task run inside DocTaskRunListSchema", () => {
    const parsed = DocTaskRunListSchema.parse({
      tasks: [
        {
          id: "run-1",
          agent_id: "agent-1",
          doc_thread_id: "c-1",
          status: "running",
          can_cancel: true,
        },
        { bad: true },
      ],
    });
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.tasks[0]?.canCancel).toBe(true);
  });

  it("drops a corrupted version inside DocVersionListSchema", () => {
    const parsed = DocVersionListSchema.parse({
      versions: [
        {
          doc_id: "doc-1",
          number: 2,
          title: "v2",
          author_type: "agent",
          author_id: "agent-1",
          message: "restore",
          action: "restore",
          action_ref: 1,
          contributors: [{ type: "agent", id: "agent-1" }],
          created_at: "2026-12-08T10:00:00Z",
          updated_at: "2026-12-08T10:00:00Z",
        },
        { doc_id: "doc-1", number: 0 },
      ],
    });
    expect(parsed.versions).toHaveLength(1);
    expect(parsed.versions[0]?.action).toBe("restore");
    expect(parsed.versions[0]?.actionRef).toBe(1);
  });
});
