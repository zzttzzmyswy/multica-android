import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import {
  commentSupplementReceipts,
  deliveredSteersForTask,
  formatSteerAgentNames,
  hasCommentSupplementReceipts,
  isSupplementInFlight,
  isTerminalTaskStatus,
  resolveSupplementFailure,
} from "./run-steering";

describe("commentSupplementReceipts & hasCommentSupplementReceipts", () => {
  it("prefers modern supplements array when present", () => {
    const entry = {
      supplements: [
        { task_id: "t1", agent_id: "a1", status: "delivered" as const, delivered_at: "2027-01-01T00:00:00Z" },
        { task_id: "t2", agent_id: "a2", status: "pending" as const },
      ],
      supplement_task_id: "legacy",
      supplement_status: "failed" as const,
    };
    expect(hasCommentSupplementReceipts(entry)).toBe(true);
    expect(commentSupplementReceipts(entry)).toHaveLength(2);
    expect(commentSupplementReceipts(entry)[0]!.task_id).toBe("t1");
  });

  it("falls back to legacy single supplement_* fields", () => {
    const entry = {
      supplement_task_id: "t-legacy",
      supplement_status: "failed" as const,
      supplement_failure_reason: "timeout",
    };
    expect(hasCommentSupplementReceipts(entry)).toBe(true);
    expect(commentSupplementReceipts(entry)).toEqual([
      {
        task_id: "t-legacy",
        status: "failed",
        failure_reason: "timeout",
        delivered_at: undefined,
      },
    ]);
  });

  it("returns false and empty array for ordinary comments", () => {
    expect(hasCommentSupplementReceipts({})).toBe(false);
    expect(commentSupplementReceipts({})).toEqual([]);
  });
});

describe("deliveredSteersForTask", () => {
  it("collects only non-deleted delivered receipts matching taskId", () => {
    const timeline: TimelineEntry[] = [
      {
        type: "comment",
        id: "c1",
        actor_type: "member",
        actor_id: "u1",
        created_at: "2027-01-01T00:00:00Z",
        content: "please check edge case",
        supplements: [
          {
            task_id: "t1",
            agent_id: "a1",
            status: "delivered",
            delivered_at: "2027-01-01T00:01:00Z",
          },
        ],
      },
      {
        type: "comment",
        id: "c2",
        actor_type: "member",
        actor_id: "u1",
        created_at: "2027-01-01T00:02:00Z",
        content: "deleted",
        deleted_at: "2027-01-01T00:03:00Z",
        supplements: [
          {
            task_id: "t1",
            status: "delivered",
            delivered_at: "2027-01-01T00:02:30Z",
          },
        ],
      },
      {
        type: "comment",
        id: "c3",
        actor_type: "member",
        actor_id: "u1",
        created_at: "2027-01-01T00:04:00Z",
        content: "other task",
        supplements: [
          {
            task_id: "t2",
            status: "delivered",
            delivered_at: "2027-01-01T00:04:10Z",
          },
        ],
      },
    ];
    expect(deliveredSteersForTask(timeline, "t1")).toEqual([
      {
        id: "c1",
        actorType: "member",
        actorId: "u1",
        content: "please check edge case",
        deliveredAt: "2027-01-01T00:01:00Z",
      },
    ]);
  });
});

describe("resolveSupplementFailure & status helpers", () => {
  it("treats pending/delivering as in-flight and maps terminal runs to turn_ended without retry", () => {
    const pending = { task_id: "t1", status: "pending" as const };
    expect(isSupplementInFlight(pending)).toBe(true);
    expect(isTerminalTaskStatus("completed")).toBe(true);
    expect(isTerminalTaskStatus("running")).toBe(false);

    expect(resolveSupplementFailure(pending, true)).toEqual({
      reasonKey: "inlineRun.supplementFailureTurnEnded",
      canRetry: false,
    });
  });

  it("allows retry on live task for timeout / provider_rejected / turn_not_started / unknown", () => {
    expect(
      resolveSupplementFailure(
        { task_id: "t1", status: "failed", failure_reason: "timeout" },
        false,
      ),
    ).toEqual({
      reasonKey: "inlineRun.supplementFailureTimeout",
      canRetry: true,
    });
    expect(
      resolveSupplementFailure(
        { task_id: "t1", status: "failed", failure_reason: "provider_rejected" },
        false,
      ),
    ).toEqual({
      reasonKey: "inlineRun.supplementFailureProviderRejected",
      canRetry: true,
    });
    expect(
      resolveSupplementFailure(
        { task_id: "t1", status: "failed", failure_reason: "turn_not_started" },
        false,
      ),
    ).toEqual({
      reasonKey: "inlineRun.supplementFailureTurnNotStarted",
      canRetry: true,
    });
    expect(
      resolveSupplementFailure(
        { task_id: "t1", status: "failed", failure_reason: "other" },
        true,
      ),
    ).toEqual({
      reasonKey: "inlineRun.supplementFailureUnknown",
      canRetry: false,
    });
  });
});

describe("formatSteerAgentNames", () => {
  it("formats Chinese names with spaces around Latin tokens and English conjunctions", () => {
    expect(formatSteerAgentNames("zh-CN", ["Lambda", "Orion"])).toBe(
      "Lambda 和 Orion",
    );
    expect(formatSteerAgentNames("zh-CN", ["前端助手", "后端助手"])).toBe(
      "前端助手和后端助手",
    );
    expect(formatSteerAgentNames("en-US", ["Alpha", "Beta", "Gamma"])).toBe(
      "Alpha, Beta, and Gamma",
    );
  });
});
