import { describe, expect, it } from "vitest";
import {
  ChatMessageSchema,
  ChatPendingTaskSchema,
  CompactProjectChatResponseSchema,
  ProjectChatActivitySchema,
  ProjectCheckinStatusSchema,
  ProjectSchema,
  WorkspaceSchema,
} from "@/data/schemas";

const BASE_PROJECT = {
  id: "proj-1",
  workspace_id: "ws-1",
  title: "Project Workbench",
  description: null,
  icon: null,
  status: "in_progress",
  priority: "medium",
  lead_type: null,
  lead_id: null,
  start_date: null,
  due_date: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  issue_count: 3,
  done_count: 1,
  resource_count: 0,
};

describe("WorkspaceSchema feature_flags tolerance", () => {
  const baseWs = {
    id: "ws-1",
    name: "MYSWY",
    slug: "myswy",
  };

  it("parses valid feature_flags map", () => {
    const parsed = WorkspaceSchema.parse({
      ...baseWs,
      feature_flags: { multica_v1: true, workspace_guests: false },
    });
    expect(parsed.feature_flags).toEqual({
      multica_v1: true,
      workspace_guests: false,
    });
  });

  it("keeps feature_flags undefined when omitted by older servers", () => {
    const parsed = WorkspaceSchema.parse(baseWs);
    expect(parsed.feature_flags).toBeUndefined();
  });

  it("recovers gracefully when feature_flags is malformed", () => {
    const parsed = WorkspaceSchema.parse({
      ...baseWs,
      feature_flags: { multica_v1: "yes" },
    });
    expect(parsed.id).toBe("ws-1");
    expect(parsed.feature_flags).toBeUndefined();
  });
});

describe("ProjectSchema Project Workbench & Check-in fields", () => {
  it("parses all Project Chat and Check-in fields", () => {
    const parsed = ProjectSchema.parse({
      ...BASE_PROJECT,
      lead_agent_id: "agent-1",
      chat_session_id: "sess-1",
      chat_session_owner_id: "user-1",
      description_revision: 4,
      checkin_enabled: true,
      checkin_interval_seconds: 14400,
      checkin_daily_time: { time: "10:00", timezone: "Asia/Shanghai" },
      checkin_quiet_hours: {
        enabled: true,
        start: "22:00",
        end: "08:00",
        timezone: "Asia/Shanghai",
      },
      checkin_paused_reason: null,
      checkin_last_checked_at: "2026-12-27T01:00:00Z",
      checkin_last_outcome: "triggered",
      checkin_last_note: "All green",
      checkin_next_at: "2026-12-27T05:00:00Z",
    });

    expect(parsed.lead_agent_id).toBe("agent-1");
    expect(parsed.chat_session_id).toBe("sess-1");
    expect(parsed.chat_session_owner_id).toBe("user-1");
    expect(parsed.checkin_enabled).toBe(true);
    expect(parsed.checkin_interval_seconds).toBe(14400);
    expect(parsed.checkin_daily_time).toEqual({
      time: "10:00",
      timezone: "Asia/Shanghai",
    });
    expect(parsed.checkin_quiet_hours).toEqual({
      enabled: true,
      start: "22:00",
      end: "08:00",
      timezone: "Asia/Shanghai",
    });
  });

  it("remains tolerant when optional workbench/check-in fields are absent or malformed", () => {
    const parsed = ProjectSchema.parse({
      ...BASE_PROJECT,
      checkin_enabled: "invalid",
      checkin_interval_seconds: "not-a-number",
      checkin_quiet_hours: { bad: true },
      checkin_daily_time: 123,
    });
    expect(parsed.id).toBe("proj-1");
    expect(parsed.checkin_enabled).toBeUndefined();
    expect(parsed.checkin_interval_seconds).toBeUndefined();
    expect(parsed.checkin_quiet_hours).toBeUndefined();
    expect(parsed.checkin_daily_time).toBeUndefined();
  });
});

describe("ProjectCheckinStatusSchema", () => {
  it("parses all known statuses and optional fields", () => {
    const parsed = ProjectCheckinStatusSchema.parse({
      status: "reported",
      manual: true,
      at: "2026-12-27T02:00:00Z",
      message_id: "msg-1",
      brief: "## Summary\nAll good",
      next_at: "2026-12-27T06:00:00Z",
      overdue: false,
      instructions: "Focus on blockers",
      default_instructions: "Review open issues",
      quiet: false,
    });
    expect(parsed.status).toBe("reported");
    expect(parsed.manual).toBe(true);
    expect(parsed.brief).toContain("Summary");
  });

  it("downgrades unknown status enum to 'unknown' and defaults booleans safely", () => {
    const parsed = ProjectCheckinStatusSchema.parse({
      status: "future_status",
      manual: "nope",
      overdue: null,
      brief: 42,
    });
    expect(parsed.status).toBe("unknown");
    expect(parsed.manual).toBe(false);
    expect(parsed.overdue).toBe(false);
    expect(parsed.brief).toBeUndefined();
  });
});

describe("CompactProjectChatResponseSchema", () => {
  it("parses compacted response with project_notice message", () => {
    const parsed = CompactProjectChatResponseSchema.parse({
      compacted: true,
      already_compact: false,
      summary_updated: true,
      notice_message: {
        id: "msg-notice-1",
        chat_session_id: "sess-1",
        role: "assistant",
        content: "Context organized",
        task_id: null,
        message_kind: "project_notice",
        created_at: "2026-12-27T02:00:00Z",
      },
    });
    expect(parsed.compacted).toBe(true);
    expect(parsed.notice_message?.message_kind).toBe("project_notice");
  });

  it("tolerates malformed notice_message without discarding compaction flags", () => {
    const parsed = CompactProjectChatResponseSchema.parse({
      compacted: false,
      already_compact: true,
      summary_updated: false,
      notice_message: { broken: true },
    });
    expect(parsed.already_compact).toBe(true);
    expect(parsed.notice_message).toBeUndefined();
  });
});

describe("ProjectChatActivitySchema", () => {
  it("parses valid entries and drops individual malformed items", () => {
    const parsed = ProjectChatActivitySchema.parse([
      {
        project_id: "proj-1",
        title: "Alpha",
        session_id: "sess-1",
        message_id: "msg-1",
        failed: false,
        unread_failure: false,
        archived: false,
      },
      { project_id: "", session_id: "" }, // invalid -> dropped
      {
        project_id: "proj-2",
        title: "Beta",
        session_id: "sess-2",
        message_id: "msg-2",
        failed: true,
        unread_failure: true,
        archived: false,
      },
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.project_id).toBe("proj-1");
    expect(parsed[1]!.unread_failure).toBe(true);
  });
});

describe("ChatMessageSchema & ChatPendingTaskSchema project kinds", () => {
  it("preserves wakeup, project_notice, project_kickoff, and project_checkin kinds", () => {
    for (const kind of [
      "wakeup",
      "project_notice",
      "project_kickoff",
      "project_checkin",
    ] as const) {
      const msg = ChatMessageSchema.parse({
        id: `m-${kind}`,
        chat_session_id: "sess-1",
        role: "user",
        content: "hi",
        task_id: null,
        message_kind: kind,
        wakeup_id: kind === "wakeup" ? "wk-1" : null,
      });
      expect(msg.message_kind).toBe(kind);
    }

    const pending = ChatPendingTaskSchema.parse({
      task_id: "t-head",
      status: "running",
      supports_queue: true,
      queued_tasks: [
        {
          task_id: "t-q1",
          status: "queued",
          created_at: "2026-12-27T00:00:00Z",
          message_id: "m-q1",
          message_kind: "project_checkin",
          wakeup_id: "wk-9",
        },
      ],
    });
    expect(pending.queued_tasks?.[0]?.message_kind).toBe("project_checkin");
    expect(pending.queued_tasks?.[0]?.wakeup_id).toBe("wk-9");
  });
});
