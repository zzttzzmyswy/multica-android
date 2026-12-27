import { readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "@multica/core/types";

vi.mock("@/data/api", () => ({ api: {} }));

import { projectKeys } from "@/data/queries/projects";
import {
  PERSONAL_FIELDS,
  patchProjectDetail,
  patchProjectsList,
  upsertIntoProjectsList,
} from "./project-ws-updaters";

function makeProject(over: Partial<Project> = {}): Project {
  return {
    id: "proj-1",
    workspace_id: "ws-1",
    title: "Original Title",
    description: "Original description",
    icon: null,
    status: "in_progress",
    priority: "medium",
    lead_type: null,
    lead_id: null,
    start_date: null,
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    issue_count: 5,
    done_count: 2,
    resource_count: 1,
    lead_agent_id: "my-lead-agent",
    chat_session_id: "my-session-id",
    chat_session_owner_id: "my-user-id",
    checkin_enabled: true,
    checkin_interval_seconds: 3600,
    checkin_daily_time: { time: "09:30", timezone: "Asia/Shanghai" },
    checkin_quiet_hours: {
      enabled: true,
      start: "22:00",
      end: "08:00",
      timezone: "Asia/Shanghai",
    },
    checkin_paused_reason: null,
    checkin_last_checked_at: "2026-12-27T01:00:00Z",
    checkin_last_outcome: "triggered",
    checkin_last_note: "Summary posted",
    checkin_next_at: "2026-12-27T02:00:00Z",
    ...over,
  };
}

describe("project-ws-updaters personal-field isolation", () => {
  it("protects all PERSONAL_FIELDS on patchProjectDetail when a shared broadcast arrives", () => {
    const qc = new QueryClient();
    const cached = makeProject();
    qc.setQueryData(projectKeys.detail("ws-1", "proj-1"), cached);

    const broadcastFromAnotherMember = makeProject({
      title: "Renamed by Teammate",
      status: "paused",
      lead_agent_id: "other-agent",
      chat_session_id: "other-session",
      chat_session_owner_id: "other-user",
      checkin_enabled: false,
      checkin_interval_seconds: 86400,
      checkin_daily_time: null,
      checkin_quiet_hours: null,
      checkin_paused_reason: "idle_paused",
      checkin_last_outcome: "skipped_offline",
      checkin_next_at: null,
    });

    patchProjectDetail(qc, "ws-1", broadcastFromAnotherMember);
    const updated = qc.getQueryData<Project>(
      projectKeys.detail("ws-1", "proj-1"),
    );

    expect(updated?.title).toBe("Renamed by Teammate");
    expect(updated?.status).toBe("paused");
    for (const key of PERSONAL_FIELDS) {
      expect(updated?.[key], `personal field ${key} was overwritten`).toEqual(
        cached[key],
      );
    }
    qc.clear();
  });

  it("does not seed an uncached detail entry from a shared broadcast", () => {
    const qc = new QueryClient();
    patchProjectDetail(qc, "ws-1", makeProject({ id: "proj-new" }));
    expect(
      qc.getQueryData(projectKeys.detail("ws-1", "proj-new")),
    ).toBeUndefined();
    qc.clear();
  });

  it("protects PERSONAL_FIELDS on patchProjectsList", () => {
    const qc = new QueryClient();
    const cached = makeProject();
    qc.setQueryData(projectKeys.list("ws-1"), [cached]);

    patchProjectsList(qc, "ws-1", {
      id: "proj-1",
      title: "Updated in List",
      lead_agent_id: "hijacked-agent",
      chat_session_id: "hijacked-session",
      checkin_enabled: false,
    });

    const list = qc.getQueryData<Project[]>(projectKeys.list("ws-1"));
    expect(list?.[0]?.title).toBe("Updated in List");
    expect(list?.[0]?.lead_agent_id).toBe("my-lead-agent");
    expect(list?.[0]?.chat_session_id).toBe("my-session-id");
    expect(list?.[0]?.checkin_enabled).toBe(true);
    qc.clear();
  });

  it("strips foreign PERSONAL_FIELDS when prepending a newly created project and keeps own fields on replace", () => {
    const qc = new QueryClient();
    const existing = makeProject({ id: "proj-1" });
    qc.setQueryData(projectKeys.list("ws-1"), [existing]);

    // Prepend new project -> foreign personal fields stripped
    upsertIntoProjectsList(
      qc,
      "ws-1",
      makeProject({
        id: "proj-2",
        title: "Brand New",
        lead_agent_id: "someone-elses-agent",
        chat_session_id: "someone-elses-session",
      }),
    );

    // Replace existing project -> own personal fields preserved
    upsertIntoProjectsList(
      qc,
      "ws-1",
      makeProject({
        id: "proj-1",
        title: "Upserted Title",
        lead_agent_id: "someone-elses-agent",
        checkin_enabled: false,
      }),
    );

    const list = qc.getQueryData<Project[]>(projectKeys.list("ws-1")) ?? [];
    const proj2 = list.find((p) => p.id === "proj-2");
    const proj1 = list.find((p) => p.id === "proj-1");

    expect(proj2?.title).toBe("Brand New");
    expect(proj2?.lead_agent_id).toBeUndefined();
    expect(proj2?.chat_session_id).toBeUndefined();

    expect(proj1?.title).toBe("Upserted Title");
    expect(proj1?.lead_agent_id).toBe("my-lead-agent");
    expect(proj1?.checkin_enabled).toBe(true);
    qc.clear();
  });
});

describe("project realtime hooks handle id-only project:updated, access_revoked, and chat:project_activity", () => {
  const dir = __dirname;

  it("use-project-realtime guards optional payload.project and handles project:access_revoked", () => {
    const src = readFileSync(
      path.join(dir, "use-project-realtime.ts"),
      "utf8",
    );
    expect(src).toContain("payload?.project");
    expect(src).toContain("payload?.project_id");
    expect(src).toContain('ws.on("project:access_revoked"');
    expect(src).toContain("projectKeys.detail(wsId, projectId)");
  });

  it("use-projects-realtime guards id-only project:updated and subscribes to chat:project_activity", () => {
    const src = readFileSync(
      path.join(dir, "use-projects-realtime.ts"),
      "utf8",
    );
    expect(src).toContain("if (payload?.project)");
    expect(src).toContain('ws.on("project:access_revoked"');
    expect(src).toContain('ws.on("chat:project_activity"');
    expect(src).toContain("projectKeys.replies(");
  });
});
