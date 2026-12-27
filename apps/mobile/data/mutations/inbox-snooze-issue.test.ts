import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, type MutationOptions } from "@tanstack/react-query";
import type {
  InboxItem,
  InboxWorkspaceUnread,
  SnoozedInboxIssue,
} from "@multica/core/types";
import {
  useSnoozeInboxIssue,
  useUnsnoozeInbox,
  useUnsnoozeInboxIssue,
  type SnoozeInboxIssueInput,
  type UnsnoozeInboxInput,
  type UnsnoozeInboxIssueInput,
} from "./inbox";
import { inboxKeys } from "@/data/queries/inbox";

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  snoozeIssue: vi.fn(),
  unsnoozeIssue: vi.fn(),
  unsnoozeInbox: vi.fn(),
}));

vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => mocks.client,
  useMutation: (options: unknown) => options,
}));
vi.mock("@/data/api", () => ({
  api: {
    snoozeInboxIssue: mocks.snoozeIssue,
    unsnoozeInboxIssue: mocks.unsnoozeIssue,
    unsnoozeInbox: mocks.unsnoozeInbox,
  },
}));
vi.mock("@/data/workspace-store", () => ({
  useWorkspaceStore: (
    select: (state: { currentWorkspaceId: string }) => unknown,
  ) => select({ currentWorkspaceId: "w" }),
}));

const makeItem = (overrides: Partial<InboxItem> = {}): InboxItem => ({
  id: "n-1",
  issue_id: "iss-1",
  archived: false,
  read: false,
  workspace_id: "w",
  recipient_type: "member",
  recipient_id: "m",
  actor_type: "agent",
  actor_id: "a",
  type: "new_comment",
  severity: "info",
  title: "Issue 1",
  body: null,
  issue_status: "in_progress",
  created_at: "2026-12-27T00:00:00Z",
  details: null,
  ...overrides,
});

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

let qc: QueryClient;

function runMutation<TRes, TVars>(
  hook: () => unknown,
  vars: TVars,
): Promise<TRes> {
  return qc
    .getMutationCache()
    .build(qc, hook() as unknown as MutationOptions<TRes, Error, TVars, unknown>)
    .execute(vars);
}

beforeEach(() => {
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  mocks.client = qc;
  vi.clearAllMocks();
});

describe("useSnoozeInboxIssue & useUnsnoozeInboxIssue (MUL-11141)", () => {
  it("optimistically hides active inbox rows, decrements unread summary, and rolls back on failure", async () => {
    const req = deferred<{
      issue_id: string;
      item_id: string;
      snoozed_until: string;
      count: number;
      created: boolean;
    }>();
    mocks.snoozeIssue.mockReturnValue(req.promise);

    qc.setQueryData<InboxItem[]>(inboxKeys.list("w"), [makeItem()]);
    qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"), []);
    qc.setQueryData<InboxWorkspaceUnread[]>(inboxKeys.unreadSummary(), [
      { workspace_id: "w", count: 1 },
    ]);

    const future = new Date(Date.now() + 3_600_000);
    const pending = runMutation<unknown, SnoozeInboxIssueInput>(
      useSnoozeInboxIssue,
      { issueId: "iss-1", until: future },
    ).catch((err) => err);

    await vi.waitFor(() => expect(mocks.snoozeIssue).toHaveBeenCalledTimes(1));
    expect(qc.getQueryData<InboxItem[]>(inboxKeys.list("w"))?.[0]?.snoozed_until).toBe(
      future.toISOString(),
    );
    expect(
      qc.getQueryData<InboxWorkspaceUnread[]>(inboxKeys.unreadSummary()),
    ).toEqual([]);

    req.reject(new Error("network"));
    await pending;
    expect(
      qc.getQueryData<InboxItem[]>(inboxKeys.list("w"))?.[0]?.snoozed_until,
    ).toBeUndefined();
    expect(
      qc.getQueryData<InboxWorkspaceUnread[]>(inboxKeys.unreadSummary()),
    ).toEqual([{ workspace_id: "w", count: 1 }]);
  });

  it("adds confirmed standalone snooze to snoozed cache on success and discards cleanly", async () => {
    const future = new Date(Date.now() + 7_200_000);
    mocks.snoozeIssue.mockResolvedValue({
      issue_id: "iss-standalone",
      item_id: "rem-1",
      snoozed_until: future.toISOString(),
      count: 1,
      created: true,
    });
    mocks.unsnoozeIssue.mockResolvedValue({
      issue_id: "iss-standalone",
      count: 0,
      discarded: 1,
    });

    qc.setQueryData<InboxItem[]>(inboxKeys.list("w"), [
      makeItem({
        id: "rem-1",
        issue_id: "iss-standalone",
        type: "issue_snoozed",
        snoozed_until: future.toISOString(),
      }),
    ]);
    qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"), []);

    await runMutation<unknown, SnoozeInboxIssueInput>(useSnoozeInboxIssue, {
      issueId: "iss-standalone",
      until: future,
      issueIdentifier: "MYS-77",
      issueTitle: "Standalone issue",
    });

    const snoozed = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"));
    expect(snoozed).toHaveLength(1);
    expect(snoozed?.[0]).toMatchObject({
      issue_id: "iss-standalone",
      item_id: "rem-1",
      standalone: true,
    });

    await runMutation<unknown, UnsnoozeInboxIssueInput>(useUnsnoozeInboxIssue, {
      issueId: "iss-standalone",
      discard: true,
    });
    expect(mocks.unsnoozeIssue).toHaveBeenCalledWith("iss-standalone", {
      read: undefined,
      readItemId: undefined,
      discard: true,
    });
    expect(qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"))).toEqual(
      [],
    );
    // Synthetic issue_snoozed row removed cleanly rather than resurrected in inbox
    expect(qc.getQueryData<InboxItem[]>(inboxKeys.list("w"))).toEqual([]);
  });

  it("serializes cancel followed by snooze on the same issue so the newer snooze wins", async () => {
    const order: string[] = [];
    const cancelDeferred = deferred<{
      issue_id: string;
      count: number;
      discarded: number;
    }>();
    mocks.unsnoozeIssue.mockImplementation(() => {
      order.push("cancel:start");
      return cancelDeferred.promise;
    });
    const future = new Date(Date.now() + 7_200_000);
    mocks.snoozeIssue.mockImplementation(async () => {
      order.push("snooze:start");
      return {
        issue_id: "iss-race",
        item_id: "rem-2",
        snoozed_until: future.toISOString(),
        count: 1,
        created: true,
      };
    });

    qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"), [
      {
        issue_id: "iss-race",
        item_id: "rem-1",
        snoozed_until: new Date(Date.now() + 3_600_000).toISOString(),
        snoozed_at: new Date().toISOString(),
        updates: 0,
        standalone: true,
      },
    ]);

    const pCancel = runMutation<unknown, UnsnoozeInboxIssueInput>(
      useUnsnoozeInboxIssue,
      { issueId: "iss-race", discard: true },
    );
    await vi.waitFor(() => expect(order).toEqual(["cancel:start"]));

    const pSnooze = runMutation<unknown, SnoozeInboxIssueInput>(
      useSnoozeInboxIssue,
      { issueId: "iss-race", until: future },
    );
    // Snooze must wait for cancel to finish before hitting the wire
    await Promise.resolve();
    expect(order).toEqual(["cancel:start"]);

    cancelDeferred.resolve({ issue_id: "iss-race", count: 0, discarded: 1 });
    await Promise.all([pCancel, pSnooze]);
    expect(order).toEqual(["cancel:start", "snooze:start"]);
    const snoozed = qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"));
    expect(snoozed?.map((s) => s.item_id)).toEqual(["rem-2"]);
  });

  it("passes discard through useUnsnoozeInbox and waits for server confirmation", async () => {
    const req = deferred<{ issue_id: string; count: number; discarded: number }>();
    mocks.unsnoozeInbox.mockReturnValue(req.promise);
    qc.setQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"), [
      {
        issue_id: "iss-1",
        item_id: "rem-1",
        snoozed_until: new Date(Date.now() + 3_600_000).toISOString(),
        snoozed_at: new Date().toISOString(),
        updates: 0,
        standalone: true,
      },
    ]);

    const pending = runMutation<unknown, UnsnoozeInboxInput>(useUnsnoozeInbox, {
      id: "rem-1",
      discard: true,
    });
    await vi.waitFor(() => expect(mocks.unsnoozeInbox).toHaveBeenCalledTimes(1));
    // Still present until confirmed
    expect(
      qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w")),
    ).toHaveLength(1);

    req.resolve({ issue_id: "iss-1", count: 0, discarded: 1 });
    await pending;
    expect(qc.getQueryData<SnoozedInboxIssue[]>(inboxKeys.snoozed("w"))).toEqual(
      [],
    );
  });
});
