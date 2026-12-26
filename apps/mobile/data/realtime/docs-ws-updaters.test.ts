import { QueryClient } from "@tanstack/query-core";
import { describe, expect, it, vi } from "vitest";
import type { Doc, DocTree } from "@multica/core/types";
import { docKeys } from "@/data/queries/doc-keys";
import {
  applyDocCommentChanged,
  applyDocDeleted,
  applyDocFolderUpdated,
  applyDocUpdated,
} from "./docs-ws-updaters";

const WS_ID = "ws-1";

function rawSummary(overrides: Record<string, unknown> = {}) {
  return {
    id: "doc-1",
    workspace_id: WS_ID,
    folder_id: null,
    title: "Updated Title",
    position: null,
    revision: 2,
    version_count: 2,
    visibility: "workspace",
    owner_id: null,
    created_by_type: "member",
    created_by_id: "u-1",
    updated_by_type: "member",
    updated_by_id: "u-1",
    created_at: "2026-12-08T10:00:00Z",
    updated_at: "2026-12-08T11:00:00Z",
    ...overrides,
  };
}

function makeDoc(revision = 2): Doc {
  return {
    id: "doc-1",
    workspaceId: WS_ID,
    folderId: null,
    title: "Initial",
    position: null,
    revision,
    versionCount: revision,
    visibility: "workspace",
    ownerId: null,
    createdByType: "member",
    createdById: "u-1",
    updatedByType: "member",
    updatedById: "u-1",
    createdAt: "2026-12-08T10:00:00Z",
    updatedAt: "2026-12-08T10:00:00Z",
    content: "Body",
  };
}

describe("docs realtime cache updaters", () => {
  it("patches tree and same-revision detail in place without refetching detail", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const initial = makeDoc(2);
    qc.setQueryData<DocTree>(docKeys.tree(WS_ID), {
      folders: [],
      docs: [initial],
    });
    qc.setQueryData<Doc>(docKeys.detail(WS_ID, "doc-1"), initial);

    applyDocUpdated(qc, WS_ID, { doc: rawSummary({ revision: 2 }) });

    expect(qc.getQueryData<DocTree>(docKeys.tree(WS_ID))?.docs[0]?.title).toBe(
      "Updated Title",
    );
    expect(qc.getQueryData<Doc>(docKeys.detail(WS_ID, "doc-1"))?.title).toBe(
      "Updated Title",
    );
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("invalidates detail and versions when a newer revision arrives", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const initial = makeDoc(2);
    qc.setQueryData<DocTree>(docKeys.tree(WS_ID), {
      folders: [],
      docs: [initial],
    });
    qc.setQueryData<Doc>(docKeys.detail(WS_ID, "doc-1"), initial);

    applyDocUpdated(qc, WS_ID, {
      doc: rawSummary({ revision: 3, version_count: 3 }),
      version: 3,
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.detail(WS_ID, "doc-1"),
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.versions(WS_ID, "doc-1"),
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.version(WS_ID, "doc-1", 3),
    });
  });

  it("falls back to invalidating all doc queries on malformed doc:updated payload", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    applyDocUpdated(qc, WS_ID, { doc: { broken: true } });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: docKeys.all(WS_ID) });
  });

  it("cascades docKeys.all on folder visibility_changed and tree-only otherwise", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    applyDocFolderUpdated(qc, WS_ID, { visibility_changed: false });
    expect(invalidate).toHaveBeenLastCalledWith({
      queryKey: docKeys.tree(WS_ID),
    });

    applyDocFolderUpdated(qc, WS_ID, { visibility_changed: true });
    expect(invalidate).toHaveBeenLastCalledWith({
      queryKey: docKeys.all(WS_ID),
    });
  });

  it("invalidates tree + detail on doc:deleted and comments + tasks on doc_comment:changed", () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    applyDocDeleted(qc, WS_ID, { doc_id: "doc-1" });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: docKeys.tree(WS_ID) });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.detail(WS_ID, "doc-1"),
    });

    applyDocCommentChanged(qc, WS_ID, { doc_id: "doc-1" });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.comments(WS_ID, "doc-1"),
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: docKeys.tasks(WS_ID, "doc-1"),
    });
  });
});
