/**
 * The tri-state that keeps an unreadable subscription from being painted as
 * "not subscribed" (iteration 303).
 *
 * This is the file the feature's correctness rests on, so the cases below are
 * the ones that would ship a lie:
 *
 *   - a FAILED read must not reuse the previously cached `data` (TanStack keeps
 *     it, so a naive `data?.subscribed` resurrects a stale answer through an
 *     error);
 *   - a body the schema could not read arrives as the `{subscribed:false}`
 *     fallback, which is indistinguishable from a real "no" — so the caller
 *     must be able to tell those apart, and it can only do that by treating a
 *     parse fallback as unknown. That distinction is made at the query layer
 *     (`data/api.ts` returns the fallback) and is why the MENU renders from
 *     `known`, never from `subscribed`;
 *   - an unknown state must not yield an action label OR a target state.
 */
import { describe, expect, it } from "vitest";
import {
  desiredProjectSubscription,
  projectSubscriptionActionKey,
  projectSubscriptionState,
  UNKNOWN_PROJECT_SUBSCRIPTION,
} from "./project-subscription-known";

const answered = (subscribed: boolean) => ({
  isSuccess: true,
  isError: false,
  isPending: false,
  data: { subscribed },
});

describe("projectSubscriptionState", () => {
  it("reports a known subscribed state", () => {
    expect(projectSubscriptionState(answered(true))).toEqual({
      known: true,
      subscribed: true,
    });
  });

  it("reports a known unsubscribed state", () => {
    expect(projectSubscriptionState(answered(false))).toEqual({
      known: true,
      subscribed: false,
    });
  });

  it("is unknown while the read is in flight", () => {
    expect(
      projectSubscriptionState({
        isSuccess: false,
        isError: false,
        isPending: true,
        data: undefined,
      }),
    ).toEqual(UNKNOWN_PROJECT_SUBSCRIPTION);
  });

  it("is unknown when the read failed, even if stale data is still cached", () => {
    // THE case. TanStack keeps `data` from a previous successful fetch while
    // the query is in its error state; reading it would report a subscription
    // the server just refused to confirm. A mutation then flips it, and the
    // confirmation describes a write the user never needed.
    expect(
      projectSubscriptionState({
        isSuccess: false,
        isError: true,
        isPending: false,
        data: { subscribed: true },
      }),
    ).toEqual(UNKNOWN_PROJECT_SUBSCRIPTION);
  });

  it("is unknown when success is reported without a body", () => {
    expect(
      projectSubscriptionState({
        isSuccess: true,
        isError: false,
        isPending: false,
        data: undefined,
      }),
    ).toEqual(UNKNOWN_PROJECT_SUBSCRIPTION);
  });

  it("is unknown when nothing has happened yet", () => {
    expect(
      projectSubscriptionState({
        isSuccess: false,
        isError: false,
        isPending: false,
        data: undefined,
      }),
    ).toEqual(UNKNOWN_PROJECT_SUBSCRIPTION);
  });
});

describe("projectSubscriptionActionKey", () => {
  it("offers to subscribe when the member is not subscribed", () => {
    expect(
      projectSubscriptionActionKey({ known: true, subscribed: false }),
    ).toBe("project.subscribeAction");
  });

  it("offers to unsubscribe when the member is subscribed", () => {
    expect(
      projectSubscriptionActionKey({ known: true, subscribed: true }),
    ).toBe("project.unsubscribeAction");
  });

  it("offers NOTHING when the state is unknown", () => {
    // Not a disabled entry: a greyed-out 「订阅全部任务」 still asserts the
    // state, and web renders no item at all until its query answers.
    expect(projectSubscriptionActionKey(UNKNOWN_PROJECT_SUBSCRIPTION)).toBe(
      null,
    );
  });
});

describe("desiredProjectSubscription", () => {
  it("asks to subscribe when currently unsubscribed", () => {
    expect(desiredProjectSubscription({ known: true, subscribed: false })).toBe(
      true,
    );
  });

  it("asks to unsubscribe when currently subscribed", () => {
    expect(desiredProjectSubscription({ known: true, subscribed: true })).toBe(
      false,
    );
  });

  it("refuses to guess from an unknown state", () => {
    // A 50% chance of sending the state the user is already in while the
    // confirmation claims the opposite. Loud beats silently wrong.
    expect(() =>
      desiredProjectSubscription(UNKNOWN_PROJECT_SUBSCRIPTION),
    ).toThrow(/without a known subscription state/);
  });
});
