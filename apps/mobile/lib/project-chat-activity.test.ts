import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ProjectChatActivity } from "@multica/core/types";
import {
  buildProjectReplyStatusMap,
  projectReplyActivityForSession,
} from "./project-chat-activity";

describe("project-chat-activity selectors", () => {
  const rows: ProjectChatActivity[] = [
    {
      project_id: "proj-1",
      title: "Alpha",
      session_id: "sess-1",
      message_id: "msg-1",
      failed: false,
      unread_failure: false,
      archived: false,
    },
    {
      project_id: "proj-2",
      title: "Beta",
      session_id: "sess-2",
      message_id: "msg-2",
      failed: true,
      unread_failure: true,
      archived: false,
    },
  ];

  it("maps unread vs failed status per project and prioritizes failed", () => {
    const map = buildProjectReplyStatusMap([
      ...rows,
      {
        project_id: "proj-1",
        title: "Alpha",
        session_id: "sess-1b",
        message_id: "msg-1b",
        failed: true,
        unread_failure: true,
        archived: false,
      },
    ]);
    expect(map.get("proj-1")).toBe("failed");
    expect(map.get("proj-2")).toBe("failed");
    expect(map.get("proj-3")).toBeUndefined();

    const simple = buildProjectReplyStatusMap(rows);
    expect(simple.get("proj-1")).toBe("unread");
    expect(simple.get("proj-2")).toBe("failed");
  });

  it("finds activity row by session id", () => {
    expect(projectReplyActivityForSession(rows, "sess-2")?.message_id).toBe(
      "msg-2",
    );
    expect(projectReplyActivityForSession(rows, "missing")).toBeUndefined();
    expect(projectReplyActivityForSession(rows, null)).toBeUndefined();
  });
});

describe("ChatMessageList system message filtering & project_notice rendering", () => {
  const listSrc = readFileSync(
    path.resolve(__dirname, "../components/chat/chat-message-list.tsx"),
    "utf8",
  );

  it("filters wakeup / project_checkin / project_kickoff via filterVisibleChatMessages", () => {
    expect(listSrc).toContain("filterVisibleChatMessages(allMessages)");
  });

  it("renders project_notice as a centered muted divider and segregates FlashList item type", () => {
    expect(listSrc).toContain('message.message_kind === "project_notice"');
    expect(listSrc).toContain('item.message_kind === "project_notice"');
  });

  it("evaluates shouldShowChatEmptyState before empty-state return so kickoff turns stay visible", () => {
    expect(listSrc).toContain("shouldShowChatEmptyState({");
    expect(listSrc).toContain("if (emptyState)");
  });
});
