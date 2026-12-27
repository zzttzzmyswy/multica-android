/**
 * Multica 1.0 Inbox section placement, partition, Working & Waiting builders,
 * and single-FlashList row projection.
 *
 * Strictly aligned with web `packages/views/inbox/components/v1-inbox-sections.ts`
 * so an issue lands in the exact same section (`needs_me`, `updates`,
 * `working`, `waiting`) on both clients and is never duplicated across sections.
 */
import {
  inboxRowTime,
  inboxSnoozeReturnedAt,
  isInboxItemSnoozed,
} from "@multica/core/inbox/snooze";
import { MULTICA_V1_FLAG } from "@multica/core/feature-flags/keys";
import type {
  InboxItem,
  InboxItemType,
  IssueStatus,
  IssueWaitingSummaryRow,
  Workspace,
} from "@multica/core/types";
import type { IssueActivityState } from "@multica/core/issues/surface/issue-activity";

export type V1InboxWorkingStatus = "running" | "queued";
export type V1InboxWorkingScope = "mine" | "workspace";

const NO_ISSUE_IDS: ReadonlySet<string> = new Set();

/**
 * Whether Multica 1.0 Inbox (Needs me / Updates / Working / Waiting) is active
 * for this workspace and viewer. Guests and older workspaces without
 * `feature_flags["multica_v1"] === true` stay on the legacy 3-tab inbox.
 */
export function isV1InboxEnabled(
  workspace: Pick<Workspace, "feature_flags"> | null | undefined,
  isGuest: boolean,
): boolean {
  return !isGuest && workspace?.feature_flags?.[MULTICA_V1_FLAG] === true;
}

/**
 * Five-level mutually exclusive ownership order:
 * 1. `needs_me` — requires the viewer's action; stays until settled.
 * 2. `updates` — holds an unread finished result (`new_comment`, non-handoff,
 *    non-request_waiting); never hidden behind working/waiting.
 * 3. `working` — an agent is running or queued on it.
 * 4. `waiting` — an agent stopped until a wakeup fires (shown on Waiting tab).
 * 5. `updates` — all other news, read or unread.
 */
export type V1InboxSection = "needs_me" | "updates" | "working" | "waiting";

type V1InboxAsk = "request" | "follow_up";

export interface PendingAppRequestRef {
  id: string;
  issue_id: string | null;
  status: string;
  can_decide?: boolean;
}

export interface OpenInboxRowSection {
  key: string;
  section: V1InboxSection;
}

export interface V1InboxPlacement {
  activeIssueIds: ReadonlySet<string>;
  waitingIssueIds: ReadonlySet<string>;
  needsMeIssueIds: ReadonlySet<string>;
  asks: ReadonlyMap<string, V1InboxAsk>;
  /** Issues kept out of Working and Waiting: `needsMeIssueIds` + unread results. */
  heldIssueIds: ReadonlySet<string>;
  liveIssueIds: ReadonlySet<string>;
  openRow?: OpenInboxRowSection | null;
}

export interface V1InboxPartition {
  needsMe: InboxItem[];
  updates: InboxItem[];
  working: InboxItem[];
}

export type V1InboxWaitingEntry = IssueWaitingSummaryRow & {
  item: InboxItem | null;
};

export type V1InboxWorkingEntry =
  | {
      kind: "inbox";
      key: string;
      issueId: string;
      item: InboxItem;
      agentId?: string | null;
      issueTitle?: string;
      issueIdentifier?: string;
      issueStatus?: IssueStatus | null;
      status?: V1InboxWorkingStatus;
      taskCreatedAt?: string;
    }
  | {
      kind: "issue";
      key: string;
      issueId: string;
      agentId: string | null;
      issueTitle?: string;
      issueIdentifier?: string;
      issueStatus?: IssueStatus | null;
      status: V1InboxWorkingStatus;
      createdAt: string;
      scope?: V1InboxWorkingScope;
    };

/**
 * Exhaustive classification of every `InboxItemType` into `ask` (Needs me)
 * vs `news` (Updates), matching web `V1_INBOX_ITEM_KIND`.
 */
const V1_INBOX_ITEM_KIND: Record<InboxItemType, "ask" | "news"> = {
  // An agent stopped until the viewer answers.
  agent_question: "ask",
  app_action_requested: "ask",
  app_action_reminder: "ask",
  app_connect_requested: "ask",
  // Someone called the viewer by name.
  mentioned: "ask",
  doc_mentioned: "ask",
  // It stays broken until someone steps in.
  task_failed: "ask",
  quick_create_failed: "ask",
  quick_create_unconfirmed: "ask",
  autopilot_paused: "ask",
  autopilot_quota_exceeded: "ask",
  app_tool_calls_quota_exceeded: "ask",
  // The issue is the viewer's own, and it is their turn.
  question_follow_up: "ask",
  issue_assigned: "ask",
  children_done: "ask",
  blockers_done: "ask",
  issue_snoozed: "ask",
  review_requested: "ask",
  agent_blocked: "ask",

  new_comment: "news",
  doc_comment: "news",
  issue_subscribed: "news",
  issue_created: "news",
  unassigned: "news",
  assignee_changed: "news",
  status_changed: "news",
  priority_changed: "news",
  start_date_changed: "news",
  due_date_changed: "news",
  reaction_added: "news",
  task_completed: "news",
  agent_completed: "news",
  quick_create_done: "news",
  project_owner_joined: "news",
  app_action_result: "news",
};

const V1_APP_ACTION_INBOX_TYPES: ReadonlySet<InboxItemType> = new Set([
  "app_action_requested",
  "app_action_reminder",
  "app_connect_requested",
]);

type ClassifiedItem = Pick<
  InboxItem,
  "type" | "severity" | "details" | "created_at" | "snoozed_until"
>;

/**
 * Whether the viewer must act on this notification.
 * Live squad handoffs are progress (never Needs me); an expired snooze that
 * returned to the inbox rises straight to Needs me.
 */
export function isV1NeedsMeInboxItem(
  item: ClassifiedItem,
  now = Date.now(),
): boolean {
  if (item.details?.squad_handoff === "true") return false;
  if (inboxSnoozeReturnedAt(item, now) !== null) return true;
  const kind: "ask" | "news" | undefined = V1_INBOX_ITEM_KIND[item.type];
  return kind ? kind === "ask" : item.severity === "action_required";
}

/**
 * Whether this is a finished answer (person's comment or agent report).
 * Excludes live squad handoffs and intermediate reports where the request is
 * still waiting (`request_waiting === "true"`).
 */
export function isV1ResultInboxItem(
  item: Pick<InboxItem, "type" | "details">,
): boolean {
  return (
    item.type === "new_comment" &&
    item.details?.squad_handoff !== "true" &&
    item.details?.request_waiting !== "true"
  );
}

export interface V1InboxPlacementInput {
  /** Un-deduplicated notifications so an older pending ask is still seen. */
  items: readonly InboxItem[];
  activityByIssueId: ReadonlyMap<string, IssueActivityState>;
  waitingIssueIds?: ReadonlySet<string>;
  pendingAppRequests?: readonly PendingAppRequestRef[];
  openRow?: OpenInboxRowSection | null;
  now?: number;
}

function parseTimestampMs(raw: string): number {
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Whether the viewer already asked an agent to continue working on the issue
 * after this notification arrived, settling an older follow-up ask.
 */
function askedAgain(
  item: Pick<
    InboxItem,
    "recipient_id" | "created_at" | "snoozed_until" | "settled_at" | "result_at"
  >,
  activity: IssueActivityState | undefined,
  now: number,
): boolean {
  const resultAt = parseTimestampMs(item.result_at ?? "");
  const since = Math.max(inboxRowTime(item, now), resultAt);
  if (item.settled_at && parseTimestampMs(item.settled_at) >= since) return true;
  if (resultAt > 0 || !activity) return false;
  return [...activity.runningTasks, ...activity.queuedTasks].some(
    ({ attribution, created_at }) => {
      if (
        !attribution?.originator ||
        attribution.originator.id !== item.recipient_id
      ) {
        return false;
      }
      const startedByViewer =
        attribution.source === "direct_human" && !attribution.retry_of_task_id;
      const askedAt = startedByViewer ? created_at : attribution.requested_at;
      return !!askedAt && parseTimestampMs(askedAt) > since;
    },
  );
}

/** Compute per-issue placement across Needs me / Updates / Working / Waiting. */
export function buildV1InboxPlacement({
  items,
  activityByIssueId,
  waitingIssueIds = NO_ISSUE_IDS,
  pendingAppRequests,
  openRow = null,
  now = Date.now(),
}: V1InboxPlacementInput): V1InboxPlacement {
  const liveIssueIds = new Set<string>();
  const needsMeIssueIds = new Set<string>();
  const resultIssueIds = new Set<string>();
  const asks = new Map<string, V1InboxAsk>();
  const openAppRequests = (pendingAppRequests ?? []).filter(
    (request) => request.status === "pending" && request.can_decide !== false,
  );
  const openAppRequestIds = new Set(openAppRequests.map((request) => request.id));

  for (const item of items) {
    if (!item.issue_id || item.archived || isInboxItemSnoozed(item, now)) {
      continue;
    }
    liveIssueIds.add(item.issue_id);
    const isAppRequest = V1_APP_ACTION_INBOX_TYPES.has(item.type);
    if (isAppRequest && pendingAppRequests) {
      if (openAppRequestIds.has(item.details?.request_id ?? "")) {
        asks.set(item.id, "request");
      }
      continue;
    }
    const isRequest = isAppRequest || item.type === "agent_question";
    if (!isRequest && askedAgain(item, activityByIssueId.get(item.issue_id), now)) {
      continue;
    }
    if (isV1NeedsMeInboxItem(item, now)) {
      needsMeIssueIds.add(item.issue_id);
      asks.set(item.id, isRequest ? "request" : "follow_up");
    } else if (isV1ResultInboxItem(item)) {
      const stillOpen =
        openRow?.section === "updates" && openRow.key === item.issue_id;
      if (item.read !== true || stillOpen) resultIssueIds.add(item.issue_id);
    }
  }

  for (const request of openAppRequests) {
    if (request.issue_id && liveIssueIds.has(request.issue_id)) {
      needsMeIssueIds.add(request.issue_id);
    }
  }

  return {
    activeIssueIds: new Set(activityByIssueId.keys()),
    waitingIssueIds,
    needsMeIssueIds,
    asks,
    heldIssueIds: new Set([...needsMeIssueIds, ...resultIssueIds]),
    liveIssueIds,
    openRow,
  };
}

/** The single section a row belongs to, following the 5-level priority order. */
export function placeV1InboxItem(
  item: ClassifiedItem & Pick<InboxItem, "issue_id">,
  placement: V1InboxPlacement,
  now = Date.now(),
): V1InboxSection {
  const issueId = item.issue_id;
  if (!issueId) return isV1NeedsMeInboxItem(item, now) ? "needs_me" : "updates";
  if (placement.needsMeIssueIds.has(issueId)) return "needs_me";
  if (!placement.heldIssueIds.has(issueId)) {
    if (placement.activeIssueIds.has(issueId)) return "working";
    if (placement.waitingIssueIds.has(issueId)) return "waiting";
  }
  if (!placement.liveIssueIds.has(issueId)) {
    if (placement.openRow?.key === issueId) return placement.openRow.section;
    return isV1NeedsMeInboxItem(item, now) ? "needs_me" : "updates";
  }
  return "updates";
}

/**
 * Pick the representative notification for an issue group (newest first):
 * unanswered request → newest other ask → newest overall.
 */
export function presentV1InboxItem(
  matches: readonly InboxItem[],
  { asks }: Pick<V1InboxPlacement, "asks">,
): InboxItem {
  return (
    matches.find((item) => asks.get(item.id) === "request") ??
    matches.find((item) => asks.has(item.id)) ??
    matches[0]!
  );
}

/** Split visible inbox rows into Needs me, Updates, and Working (omitting Waiting). */
export function partitionV1InboxItems(
  items: readonly InboxItem[],
  placement: V1InboxPlacement,
  now = Date.now(),
): V1InboxPartition {
  const split: Record<V1InboxSection, InboxItem[]> = {
    needs_me: [],
    updates: [],
    working: [],
    waiting: [],
  };
  for (const item of items) {
    split[placeV1InboxItem(item, placement, now)].push(item);
  }
  return {
    needsMe: split.needs_me,
    updates: split.updates,
    working: split.working,
  };
}

function primaryTaskOf(activity: IssueActivityState | undefined) {
  if (!activity) return undefined;
  return activity.runningTasks[0] ?? activity.queuedTasks[0];
}

function taskTimestampOf(activity: IssueActivityState | undefined): string {
  const task = primaryTaskOf(activity);
  if (!task) return "";
  return task.started_at ?? task.created_at ?? "";
}

function entrySortTime(entry: V1InboxWorkingEntry): number {
  const raw =
    entry.kind === "inbox"
      ? (entry.taskCreatedAt ?? entry.item.created_at)
      : entry.createdAt;
  return parseTimestampMs(raw);
}

function compareWorkingEntriesNewestFirst(
  a: V1InboxWorkingEntry,
  b: V1InboxWorkingEntry,
): number {
  const diff = entrySortTime(b) - entrySortTime(a);
  if (diff !== 0) return diff;
  return a.issueId.localeCompare(b.issueId);
}

/**
 * Build Working shelf entries: personal active issues (live inbox rows +
 * subscribed active issues) followed by workspace-wide active issues when
 * `scope === "workspace"`. Excludes snoozed issues and any issue already
 * shown in Needs me or Updates (`excludedIssueIds`).
 */
export function buildV1WorkingEntries(input: {
  workingInboxItems: readonly InboxItem[];
  activityByIssueId: ReadonlyMap<string, IssueActivityState>;
  subscribedIssueIds: ReadonlySet<string>;
  snoozedIssueIds: ReadonlySet<string>;
  excludedIssueIds?: ReadonlySet<string>;
  includeSubscribedActive: boolean;
  scope?: V1InboxWorkingScope;
}): V1InboxWorkingEntry[] {
  const {
    workingInboxItems,
    activityByIssueId,
    subscribedIssueIds,
    snoozedIssueIds,
    excludedIssueIds = NO_ISSUE_IDS,
    includeSubscribedActive,
    scope = "mine",
  } = input;

  const mineEntries: V1InboxWorkingEntry[] = [];
  const seenIssueIds = new Set<string>();

  for (const item of workingInboxItems) {
    if (!item.issue_id || seenIssueIds.has(item.issue_id)) continue;
    if (excludedIssueIds.has(item.issue_id)) continue;
    seenIssueIds.add(item.issue_id);
    const activity = activityByIssueId.get(item.issue_id);
    const primaryTask = primaryTaskOf(activity);
    mineEntries.push({
      kind: "inbox",
      key: item.issue_id,
      issueId: item.issue_id,
      item,
      agentId: primaryTask?.agent_id ?? null,
      issueTitle: item.issue_title ?? primaryTask?.issue_title ?? item.title,
      issueIdentifier:
        item.issue_identifier ??
        item.details?.issue_identifier ??
        primaryTask?.issue_identifier ??
        undefined,
      issueStatus: item.issue_status ?? null,
      status: activity ? (activity.isWorking ? "running" : "queued") : undefined,
      taskCreatedAt: taskTimestampOf(activity) || undefined,
    });
  }

  const workspaceExtraIssues: Array<
    Extract<V1InboxWorkingEntry, { kind: "issue" }>
  > = [];

  if (
    includeSubscribedActive &&
    (scope === "workspace" || subscribedIssueIds.size > 0)
  ) {
    for (const [issueId, activity] of activityByIssueId) {
      if (seenIssueIds.has(issueId)) continue;
      if (excludedIssueIds.has(issueId)) continue;
      if (snoozedIssueIds.has(issueId)) continue;
      const isSubscribed = subscribedIssueIds.has(issueId);
      if (!isSubscribed && scope !== "workspace") continue;
      seenIssueIds.add(issueId);
      const primaryTask = primaryTaskOf(activity);
      const entry: Extract<V1InboxWorkingEntry, { kind: "issue" }> = {
        kind: "issue",
        key: issueId,
        issueId,
        agentId: primaryTask?.agent_id ?? null,
        issueTitle: primaryTask?.issue_title,
        issueIdentifier: primaryTask?.issue_identifier,
        status: activity.isWorking ? "running" : "queued",
        createdAt: taskTimestampOf(activity),
        scope: isSubscribed ? "mine" : "workspace",
      };
      if (isSubscribed) {
        mineEntries.push(entry);
      } else {
        workspaceExtraIssues.push(entry);
      }
    }
  }

  mineEntries.sort(compareWorkingEntriesNewestFirst);
  workspaceExtraIssues.sort(compareWorkingEntriesNewestFirst);
  return [...mineEntries, ...workspaceExtraIssues];
}

/**
 * Build the Waiting tab list: only issues where the viewer has a live
 * notification or subscribes, excluding active (`working`), `heldIssueIds`
 * (Needs me / unread results), and snoozed issues. Sorted by earliest finite
 * fire/wait time first (or latest created_at when unbounded).
 */
export function buildV1WaitingEntries(input: {
  waitingByIssueId: ReadonlyMap<string, IssueWaitingSummaryRow>;
  inboxItems: readonly InboxItem[];
  placement: Pick<V1InboxPlacement, "activeIssueIds" | "heldIssueIds">;
  subscribedIssueIds: ReadonlySet<string>;
  snoozedIssueIds: ReadonlySet<string>;
}): V1InboxWaitingEntry[] {
  const {
    waitingByIssueId,
    inboxItems,
    placement,
    subscribedIssueIds,
    snoozedIssueIds,
  } = input;
  const itemByIssueId = new Map(
    inboxItems.map((item) => [item.issue_id, item]),
  );
  const entries: V1InboxWaitingEntry[] = [];
  for (const [issueId, wait] of waitingByIssueId) {
    if (
      placement.activeIssueIds.has(issueId) ||
      placement.heldIssueIds.has(issueId)
    ) {
      continue;
    }
    const item = itemByIssueId.get(issueId) ?? null;
    if (
      !item &&
      (snoozedIssueIds.has(issueId) || !subscribedIssueIds.has(issueId))
    ) {
      continue;
    }
    entries.push({ ...wait, item });
  }
  return entries.sort(
    (a, b) =>
      parseTimestampMs(b.created_at ?? "") -
        parseTimestampMs(a.created_at ?? "") ||
      a.issue_id.localeCompare(b.issue_id),
  );
}

/** Unread counts for Needs me (primary Inbox tab badge) and Updates. */
export function countV1InboxUnread(
  items: readonly InboxItem[],
  placement: V1InboxPlacement,
): { needsMe: number; updates: number } {
  const { needsMe, updates } = partitionV1InboxItems(
    items.filter((item) => item.read !== true),
    placement,
  );
  return { needsMe: needsMe.length, updates: updates.length };
}

/** Total Working shelf issue count matching `buildV1WorkingEntries`. */
export function countV1InboxWorking(input: {
  inboxItems: readonly InboxItem[];
  placement: V1InboxPlacement;
  subscribedIssueIds: ReadonlySet<string>;
  snoozedIssueIds: ReadonlySet<string>;
  scope?: V1InboxWorkingScope;
}): number {
  const {
    inboxItems,
    placement,
    subscribedIssueIds,
    snoozedIssueIds,
    scope = "mine",
  } = input;
  const working = new Set<string>();
  for (const item of inboxItems) {
    if (item.issue_id && placeV1InboxItem(item, placement) === "working") {
      working.add(item.issue_id);
    }
  }
  for (const issueId of placement.activeIssueIds) {
    if (placement.heldIssueIds.has(issueId) || snoozedIssueIds.has(issueId)) {
      continue;
    }
    if (scope === "workspace" || subscribedIssueIds.has(issueId)) {
      working.add(issueId);
    }
  }
  return working.size;
}

// --- Single-FlashList row projection for mobile Inbox ---

export type V1InboxListRow =
  | {
      kind: "section_header";
      key: string;
      section: "needs_me" | "updates" | "working";
      count: number;
      collapsed?: boolean;
      scope?: V1InboxWorkingScope;
    }
  | {
      kind: "needs_me_caught_up";
      key: string;
    }
  | {
      kind: "inbox_item";
      key: string;
      section: "needs_me" | "updates";
      item: InboxItem;
    }
  | {
      kind: "working_subgroup_header";
      key: string;
      count: number;
      collapsed: boolean;
    }
  | {
      kind: "working_entry";
      key: string;
      entry: V1InboxWorkingEntry;
      compact: boolean;
    };

/**
 * Flattens Needs me, Updates, and Working into a single virtualizable row
 * array for one `FlashList` (no nested scroll views).
 */
export function buildV1InboxListRows(input: {
  needsMeItems: readonly InboxItem[];
  updateItems: readonly InboxItem[];
  workingEntries: readonly V1InboxWorkingEntry[];
  workingCollapsed: boolean;
  workingOthersCollapsed: boolean;
  workingCompact: boolean;
  workingScope: V1InboxWorkingScope;
}): V1InboxListRow[] {
  const {
    needsMeItems,
    updateItems,
    workingEntries,
    workingCollapsed,
    workingOthersCollapsed,
    workingCompact,
    workingScope,
  } = input;

  const rows: V1InboxListRow[] = [];
  const hasAny =
    needsMeItems.length > 0 ||
    updateItems.length > 0 ||
    workingEntries.length > 0;
  if (!hasAny) return rows;

  // 1. Needs me (always top priority; caught-up card when empty but others exist)
  if (needsMeItems.length > 0) {
    rows.push({
      kind: "section_header",
      key: "header:needs_me",
      section: "needs_me",
      count: needsMeItems.length,
    });
    for (const item of needsMeItems) {
      rows.push({
        kind: "inbox_item",
        key: `needs_me:${item.id}`,
        section: "needs_me",
        item,
      });
    }
  } else {
    rows.push({
      kind: "needs_me_caught_up",
      key: "caught_up:needs_me",
    });
  }

  // 2. Updates
  if (updateItems.length > 0) {
    rows.push({
      kind: "section_header",
      key: "header:updates",
      section: "updates",
      count: updateItems.length,
    });
    for (const item of updateItems) {
      rows.push({
        kind: "inbox_item",
        key: `updates:${item.id}`,
        section: "updates",
        item,
      });
    }
  }

  // 3. Working (collapsible, optional compact & workspace scope)
  if (workingEntries.length > 0) {
    const mineEntries: V1InboxWorkingEntry[] = [];
    const workspaceEntries: V1InboxWorkingEntry[] = [];
    for (const entry of workingEntries) {
      if (entry.kind === "issue" && entry.scope === "workspace") {
        workspaceEntries.push(entry);
      } else {
        mineEntries.push(entry);
      }
    }

    rows.push({
      kind: "section_header",
      key: "header:working",
      section: "working",
      count: workingEntries.length,
      collapsed: workingCollapsed,
      scope: workingScope,
    });

    if (!workingCollapsed) {
      for (const entry of mineEntries) {
        rows.push({
          kind: "working_entry",
          key: `working:${entry.key}`,
          entry,
          compact: workingCompact,
        });
      }
      if (workspaceEntries.length > 0) {
        rows.push({
          kind: "working_subgroup_header",
          key: "header:working_others",
          count: workspaceEntries.length,
          collapsed: workingOthersCollapsed,
        });
        if (!workingOthersCollapsed) {
          for (const entry of workspaceEntries) {
            rows.push({
              kind: "working_entry",
              key: `working:${entry.key}`,
              entry,
              compact: workingCompact,
            });
          }
        }
      }
    }
  }

  return rows;
}
