/**
 * Whether the signed-in member's project subscription is KNOWN (iteration 303).
 *
 * ## Why "unknown" needs its own state
 *
 * The obvious shape for this feature is a boolean: `isSubscribed`. Reading
 * `data?.subscribed ?? false` gives one, in a single line, and it is wrong.
 *
 * Three states reach the screen and only two of them are answers:
 *
 *   1. the read succeeded and says subscribed;
 *   2. the read succeeded and says not subscribed;
 *   3. the read never answered — still loading, failed, or returned a body the
 *      schema could not read.
 *
 * Collapsing (3) into (2) renders 「订阅全部任务」 at someone who may already be
 * subscribed. Tapping it sends a `PUT` for a state they are already in, and even
 * though the server treats that as a no-op, the user has just been told
 * "已订阅" for a change they did not make — the app has confirmed an action it
 * could not have known it was performing.
 *
 * Collapsing (3) into (1) is worse in the other direction: it offers
 * 「取消订阅项目」, and a tap would DELETE a subscription that may not exist
 * while the confirmation claims one was removed.
 *
 * So the state is a tri-state and the menu entry is rendered only for (1) and
 * (2). This mirrors the issue-level control's rule — `subscription-control.tsx`
 * renders nothing until `subscribersQuery.isSuccess` (MUL-5714) — extended by
 * one case: an issue's subscriber LIST degrades to `[]` and is still a usable
 * answer, while this endpoint's single boolean cannot distinguish "no" from
 * "unread", so a parse fallback must also count as unknown.
 *
 * Pure module, no React and no RN imports: `data/queries/projects.ts` pulls the
 * API chain (which loads native modules), so the decision is kept where the
 * Node vitest lane can exercise it directly.
 */

/**
 * `known: false` carries no answer at all — not "false".
 *
 * Modelled as a discriminated-ish pair rather than `subscribed?: boolean` so a
 * caller cannot reach the value without first acknowledging it may be absent.
 */
export type ProjectSubscriptionState =
  | { known: true; subscribed: boolean }
  | { known: false };

export const UNKNOWN_PROJECT_SUBSCRIPTION: ProjectSubscriptionState = {
  known: false,
};

/**
 * Fold a query result into the tri-state.
 *
 * Deliberately takes the three status flags rather than the raw
 * `UseQueryResult`: that object is huge, its identity changes on every render,
 * and a test would have to fabricate most of it. Everything here is a plain
 * primitive so the rule is readable at the call site and cheap to cover.
 *
 * The ordering matters. `hasData` is checked only AFTER `isSuccess`, because
 * TanStack keeps the previous `data` while a refetch is in flight and after it
 * fails. Trusting `data` alone would resurrect a stale "subscribed" through a
 * failure — the exact lie this module exists to prevent.
 */
export function projectSubscriptionState(input: {
  isSuccess: boolean;
  isError: boolean;
  data: { subscribed: boolean } | undefined;
  /** True when the query was enabled but has not answered yet. */
  isPending: boolean;
}): ProjectSubscriptionState {
  if (!input.isSuccess || input.isError || input.isPending) {
    return UNKNOWN_PROJECT_SUBSCRIPTION;
  }
  if (!input.data) return UNKNOWN_PROJECT_SUBSCRIPTION;
  return { known: true, subscribed: input.data.subscribed };
}

/**
 * The i18n key for the menu entry, or `null` when the entry must not render.
 *
 * Returning `null` rather than a disabled label is the point: a greyed-out
 * 「订阅全部任务」 still asserts what the state is, and it also invites
 * "why can't I tap this?" — whereas an absent entry matches web, where the item
 * simply is not in the menu until the subscription read answers.
 */
export function projectSubscriptionActionKey(
  state: ProjectSubscriptionState,
): "project.subscribeAction" | "project.unsubscribeAction" | null {
  if (!state.known) return null;
  return state.subscribed
    ? "project.unsubscribeAction"
    : "project.subscribeAction";
}

/**
 * The state a write should ASK FOR — the negation of the known value.
 *
 * Throws on unknown instead of guessing. A caller reaching this without a
 * known state has a bug: it offered an action it had no basis for, and the
 * guess would be a 50% chance of writing the state the user already had while
 * reporting the other one. Failing loudly here is preferable to a silent
 * no-op the user reads as success.
 */
export function desiredProjectSubscription(
  state: ProjectSubscriptionState,
): boolean {
  if (!state.known) {
    throw new Error(
      "desiredProjectSubscription called without a known subscription state",
    );
  }
  return !state.subscribed;
}
