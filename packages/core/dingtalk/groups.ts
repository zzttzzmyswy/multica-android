/**
 * DingTalk observed-group rules — the pure half of the group inventory the
 * phone renders.
 *
 * ## Why this module exists instead of inline `.find` / `.sort` in the screen
 *
 * Upstream **retired mutable group routing** in MUL-6426: there is no
 * "reassign this group to another Agent" endpoint any more, and an inbound
 * group message always targets the installation's own `agent_id`. What is left
 * is a read-only inventory — "which groups has this bot been @mentioned in,
 * when was the last one, how many" — plus a *forget* action that removes the
 * observation without touching any message.
 *
 * Web renders that inventory in `dingtalk-bot-groups.tsx`. Its three decisions
 * (which groups belong to the installation, what to call one, and which bot
 * name to print) are parity numbers in the same sense as the project-progress
 * rules: two clients deriving them differently disagree about what the user is
 * looking at, and neither errors. They are pinned here so the phone and the
 * browser cannot drift.
 *
 * Pure, React-free, and side-effect-free so the Node vitest lane covers it.
 */
import type {
  DingTalkGroup,
  DingTalkGroupBot,
  ListDingTalkGroupsResponse,
} from "../types";

/** The one identity problem web distinguishes with its own copy. Any other
 *  non-empty `bot_identity_issue` is a plain "identity unavailable". */
export const DINGTALK_CHAT_MANAGE_ISSUE = "missing_qyapi_chat_manage";

/** A group paired with the one bot of `installationId` that observed it. */
export interface ObservedGroup {
  group: DingTalkGroup;
  bot: DingTalkGroupBot;
}

/**
 * The bot of `installationId` inside `group`, if that installation observed it.
 *
 * A group is shared state: several bots can be @mentioned in the same
 * conversation, and each gets its own row. Picking the FIRST match rather than
 * merging them is deliberate — each installation is a distinct robot with its
 * own name, its own last-active time and its own mention count, so merging
 * would print one bot's numbers under another bot's name.
 */
export function botForInstallation(
  group: DingTalkGroup,
  installationId: string,
): DingTalkGroupBot | null {
  return (
    (group.bots ?? []).find(
      (candidate) => candidate.installation_id === installationId,
    ) ?? null
  );
}

/**
 * The groups `installationId` has been observed in, sorted the way web sorts
 * them (`dingtalk-bot-groups.tsx collectObserved`):
 *
 *   1. A bot with a parseable `last_active_at` sorts before one without —
 *      "we have seen it work" is more useful than "we have a row".
 *   2. Among parseable ones, most recent first.
 *   3. Then by title, empty titles last.
 *   4. Then by conversation id, so the order is total and stable.
 *
 * The order is a *presentation* decision, but it is also the only thing
 * distinguishing "the newest group" from "a group" in a list the user scans,
 * so it is pinned rather than left to a bucket's insertion order.
 */
export function selectObservedGroups(
  groups: readonly DingTalkGroup[] | null | undefined,
  installationId: string,
): ObservedGroup[] {
  if (!installationId) return [];
  const observed: ObservedGroup[] = [];
  for (const group of groups ?? []) {
    const bot = botForInstallation(group, installationId);
    if (bot) observed.push({ group, bot });
  }
  return observed.sort(compareObserved);
}

function compareObserved(left: ObservedGroup, right: ObservedGroup): number {
  const leftAt = Date.parse(left.bot.last_active_at ?? "");
  const rightAt = Date.parse(right.bot.last_active_at ?? "");
  const leftActive = !Number.isNaN(leftAt);
  const rightActive = !Number.isNaN(rightAt);

  if (leftActive && rightActive && leftAt !== rightAt) return rightAt - leftAt;
  if (leftActive !== rightActive) return leftActive ? -1 : 1;

  const leftTitle = left.group.conversation_title ?? "";
  const rightTitle = right.group.conversation_title ?? "";
  if (leftTitle !== rightTitle) {
    if (!leftTitle) return 1;
    if (!rightTitle) return -1;
    return leftTitle < rightTitle ? -1 : 1;
  }
  if (left.group.conversation_id === right.group.conversation_id) return 0;
  return left.group.conversation_id < right.group.conversation_id ? -1 : 1;
}

/**
 * Whether a group's title is blank and the caller should print the localized
 * "untitled DingTalk group" placeholder instead.
 *
 * Whitespace-only counts as blank: DingTalk sends `""` for a group whose title
 * the app cannot read, but a title of spaces would otherwise render as an
 * invisible row with no affordance to identify it. Web tests `!title`, which
 * treats `" "` as present — this is deliberately stricter, and the difference
 * is one row of copy, not a number that could disagree across clients.
 */
export function isUntitledGroup(group: Pick<DingTalkGroup, "conversation_title">): boolean {
  return (group.conversation_title ?? "").trim().length === 0;
}

/**
 * The bot identity to print for `installationId`, preferring the app-wide map
 * (which survives even when every group is outside the active window) and
 * falling back to whatever an observed group's row carries.
 *
 * `bot_identities` is keyed by installation and is the server's own answer; the
 * per-group copy exists only because older servers omit the map entirely. The
 * issue code is OR-ed from BOTH sources on purpose: the map can say "identity
 * fine" while a specific group's row recorded a permission failure, and web
 * (`agent-channels-section.tsx:209-213`) surfaces that one.
 */
export function dingTalkBotIdentity(
  listing: Pick<ListDingTalkGroupsResponse, "groups" | "bot_identities"> | null | undefined,
  installationId: string,
): DingTalkGroupBot | null {
  if (!installationId) return null;

  const fromMap = listing?.bot_identities?.[installationId] ?? null;
  const fromGroups: DingTalkGroupBot[] = [];
  for (const group of listing?.groups ?? []) {
    const bot = botForInstallation(group, installationId);
    if (bot) fromGroups.push(bot);
  }

  // Web prefers the first row that actually carries a readable name, and only
  // then falls back to "the first row at all" — a bot whose name lookup failed
  // still has an installation id worth naming.
  const named = fromGroups.find((bot) => (bot.bot_name ?? "").trim().length > 0);
  const base = fromMap ?? named ?? fromGroups[0] ?? null;
  if (!base) return null;

  const issue =
    (fromMap?.bot_identity_issue ?? "").trim() ||
    fromGroups.map((bot) => (bot.bot_identity_issue ?? "").trim()).find(Boolean) ||
    "";

  return { ...base, bot_identity_issue: issue };
}

/** Whether this identity's failure is the specific "the app is missing
 *  `qyapi_chat_manage`" case, which gets its own actionable copy (grant the
 *  permission, then @ the bot again) instead of a generic "unavailable". */
export function needsChatManagePermission(
  identity: Pick<DingTalkGroupBot, "bot_identity_issue"> | null | undefined,
): boolean {
  return (identity?.bot_identity_issue ?? "").trim() === DINGTALK_CHAT_MANAGE_ISSUE;
}

/**
 * How many observations this installation has outside the 90-day active
 * window — the number the "long inactive (N)" toggle advertises.
 *
 * Absent/undefined reads as 0 rather than "unknown": the field is additive, so
 * an older server that omits it genuinely has no inactive bucket to page
 * through, and rendering a toggle that opens onto an endpoint error would be
 * worse than not showing the toggle.
 */
export function inactiveGroupCount(
  listing: Pick<ListDingTalkGroupsResponse, "inactive_group_counts"> | null | undefined,
  installationId: string,
): number {
  if (!installationId) return 0;
  const raw = listing?.inactive_group_counts?.[installationId];
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.trunc(raw);
}

/**
 * Whether the "recent groups" block should render at all for this installation.
 *
 * The gate is `group_discovery_supported === true` — an exact-true check, never
 * truthiness. A server that predates group discovery omits the field (and 404s
 * the endpoint), so treating "absent" as "supported" would have the phone poll
 * a route the backend does not have. The load/error states are included because
 * the block must still render its spinner or retry: a read that has not
 * answered is not evidence that the feature is missing.
 */
export function shouldShowGroupInventory(args: {
  /** True while the first read is in flight. */
  isPending: boolean;
  /** True when the last read failed. */
  isError: boolean;
  /** `group_discovery_supported` off the last successful read. */
  discoverySupported: boolean | undefined;
}): boolean {
  if (args.isPending || args.isError) return true;
  return args.discoverySupported === true;
}

/**
 * Which i18n message to use for a mention count.
 *
 * The mobile i18n layer has **no plural engine**: `translate()` is a flat
 * dictionary lookup plus `{{}}` substitution, so an i18next-style
 * `_one`/`_other` pair is never resolved by the runtime — it would render the
 * raw key id on screen. The component therefore has to pick the key itself, and
 * that choice lives here so it can be tested rather than buried in JSX.
 *
 * English is the only bundled locale that inflects ("1 mention" vs "2
 * mentions"); `zh` defines both suffixes with the same string because Chinese
 * has no plural form. Both locales must carry BOTH keys — a key a locale lacks
 * surfaces as a raw id, which is exactly the failure this prevents.
 */
export const MENTION_KEY_ONE = "agents.integrations.dingtalkGroupMentions_one";
export const MENTION_KEY_OTHER = "agents.integrations.dingtalkGroupMentions_other";

export function mentionCountKey(count: number | undefined | null): string {
  // A missing counter means the server did not record one. Web prints 0 there
  // (`bot.mention_count ?? 0`), and 0 is plural in English, so the "other"
  // message is right — but it must be an explicit 0 rather than `undefined`
  // reaching the interpolation and printing "undefined mentions".
  const n = typeof count === "number" && Number.isFinite(count) ? count : 0;
  return n === 1 ? MENTION_KEY_ONE : MENTION_KEY_OTHER;
}

/**
 * Classify a *forget* failure into the sentence the user needs.
 *
 * The three statuses mean different things and only one of them is "try
 * again": 403 is a permission problem the user cannot fix by retrying (the
 * router restricts forget to owner/admin), 404 means the observation is already
 * gone (the list they are looking at is stale — the right response is to
 * refresh, not to apologize), and everything else is a genuine failure worth a
 * retry. Collapsing them into one "failed" message would tell an admin to retry
 * a request that will never succeed.
 */
export type GroupForgetErrorKind = "forbidden" | "gone" | "failed";

export function classifyGroupForgetError(error: unknown): GroupForgetErrorKind {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status)
      : Number.NaN;
  if (status === 403) return "forbidden";
  if (status === 404) return "gone";
  return "failed";
}
