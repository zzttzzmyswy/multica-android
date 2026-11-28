/**
 * Brings a snoozed issue back when its time comes (MUL-9333).
 *
 * Port of web's `packages/core/inbox/use-snooze-wake.ts`. Nothing on the
 * server announces this — there is no `inbox:unsnoozed` push for a snooze that
 * simply runs out — so the client refreshes the inbox lists and the unread
 * summary at the earliest snooze time.
 *
 * Two details carry the whole behaviour:
 *
 *  - `setTimeout` overflows past 2^31−1 ms (about 24.8 days) and fires
 *    IMMEDIATELY, so a snooze further out than that has to wait in chunks and
 *    re-arm rather than being handed one huge delay.
 *  - A phone that was asleep holds timers back, so a wake that should have
 *    happened an hour ago fires only once the app is resumed. Re-checking on
 *    focus is what makes a returning phone show the rows that came back while
 *    it was away, instead of waiting for the next scheduled timer.
 *
 * The mount point is the inbox screen; it is intentionally NOT tied to the
 * Snoozed tab being open — the main list has to lose and regain rows whether
 * or not the user ever looks at the tab.
 */
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { inboxKeys, snoozedInboxOptions } from "@/data/queries/inbox";
import { invalidateInboxSummary } from "@/data/realtime/inbox-ws-updaters";

// setTimeout overflows past 2^31 − 1 ms (~24.8 days); a longer wait re-arms.
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;
// The server compares against its own clock; give it a moment past the time.
const WAKE_SLACK_MS = 1500;

export function useInboxSnoozeWake(wsId: string | null | undefined) {
  const qc = useQueryClient();
  // `enabled` comes from the options; outside a workspace there is nothing to
  // wake for and the query must not run.
  const { data: snoozed } = useQuery({
    ...snoozedInboxOptions(wsId ?? null),
    enabled: !!wsId,
  });
  // Bumped to re-run the effect when a long wait has to be taken in chunks.
  const [tick, setTick] = useState(0);

  const nextWake =
    snoozed?.reduce<number | null>((min, entry) => {
      const at = new Date(entry.snoozed_until).getTime();
      if (Number.isNaN(at)) return min;
      return min === null || at < min ? at : min;
    }, null) ?? null;

  useEffect(() => {
    if (!wsId || nextWake === null) return;
    const wake = () => {
      void qc.invalidateQueries({ queryKey: inboxKeys.all(wsId) }).catch(() => undefined);
      void invalidateInboxSummary(qc);
    };
    const delay = nextWake - Date.now() + WAKE_SLACK_MS;
    if (delay <= 0) {
      wake();
      return;
    }
    const timer = setTimeout(
      delay > MAX_TIMER_MS ? () => setTick((n) => n + 1) : wake,
      Math.min(delay, MAX_TIMER_MS),
    );
    // A phone resumed after the time passed: refresh now rather than waiting
    // for a timer the OS may have dropped.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() >= nextWake) wake();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [qc, wsId, nextWake, tick]);
}
