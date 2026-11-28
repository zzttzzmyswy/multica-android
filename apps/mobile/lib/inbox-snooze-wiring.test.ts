import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("expo-localization", () => ({
  getLocales: vi.fn(),
}));

/**
 * Wiring guards for iteration 300 (MYS-3138) — inbox snooze.
 *
 * `packages/core/inbox/snooze.test.ts` covers the arithmetic and
 * `data/schemas-snooze.test.ts` the wire shape. Neither can see whether the
 * app actually USES them — the failure this iteration exists to prevent was
 * absence, not incorrectness. The properties below are the ones the issue
 * states by name, and each is the half of a decision that only source can
 * show:
 *
 *  1. the main list HIDES a still-snoozed row. Without this the row a user
 *     just snoozed stays on screen until the next refetch, because the
 *     optimistic write marks it and does not remove it;
 *  2. the wake timer is mounted from the inbox screen, so a snooze that runs
 *     out comes back without the user refreshing;
 *  3. the read state captured for an undo is the one from BEFORE the snooze;
 *  4. the wire field is `until` and the path is `/snooze` — the two spellings
 *     a request can get wrong and still look plausible;
 *  5. the snoozed list is its own view, reachable from the main one.
 */
const APP_ROOT = path.resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8");
}

const INBOX = "app/(app)/[workspace]/(tabs)/inbox.tsx";
const API = "data/api.ts";
const MUTATIONS = "data/mutations/inbox.ts";
const WAKE = "lib/use-inbox-snooze-wake.ts";

describe("inbox snooze wiring", () => {
  it("fixture sanity: every surface exists and is non-trivial", () => {
    expect(read(INBOX).length).toBeGreaterThan(20000);
    expect(read(WAKE).length).toBeGreaterThan(1500);
    expect(read(MUTATIONS)).toContain("useSnoozeInbox");
  });

  it("filters still-snoozed rows out of the main list", () => {
    // The list the main view draws must pass through `isInboxRowListed`.
    const src = read(INBOX);
    const visible = src.slice(src.indexOf("const visibleData = useMemo"));
    const block = visible.slice(0, visible.indexOf("]);") + 3);
    expect(block).toContain("isInboxRowListed");
    // And it must run BEFORE the filter store narrows, or a row this round
    // hides could decide the facet counts. Anchored on the CALL, not the bare
    // identifier: the identifier also appears in the explanatory comment
    // above, and matching that would have passed this assertion no matter
    // what the code did.
    expect(block.indexOf("data.filter((item) => isInboxRowListed(item))")).toBeLessThan(
      block.lastIndexOf("filterInboxItems"),
    );
  });

  it("runs the wake timer from the inbox screen", () => {
    expect(read(INBOX)).toContain("useInboxSnoozeWake(");
    const wake = read(WAKE);
    // A phone that was asleep holds timers back; resuming has to re-check.
    expect(wake).toContain("AppState");
    // setTimeout overflows past 2^31-1 ms and fires immediately.
    expect(wake).toContain("MAX_TIMER_MS");
  });

  it("resolves the issue from the Snoozed list, not only from the main cache", () => {
    // By the time an unsnooze runs, the server has stopped sending the row, so
    // the main list cache may not hold the item_id → issue_id pairing at all.
    const src = read(MUTATIONS);
    const unsnooze = src.slice(src.indexOf("export function useUnsnoozeInbox"));
    const block = unsnooze.slice(0, unsnooze.indexOf("/** The issue an unsnooze targets"));
    expect(block).toContain("resolveSnoozedIssue");
    // And the entry has to leave the Snoozed tab without waiting for a refetch.
    expect(block).toContain("patchSnoozedListRemove");
  });

  it("routes snooze and unsnooze through the two endpoints", () => {
    const api = read(API);
    expect(api).toContain("`/api/inbox/${id}/snooze`");
    expect(api).toContain("`/api/inbox/${id}/unsnooze`");
    expect(api).toContain("/api/inbox/snoozed");
    // The body key is `until`, not `snoozed_until`: the request is the one
    // place the two spellings can be swapped without a type error.
    expect(api).toMatch(/JSON\.stringify\(\{\s*until\s*\}\)/);
  });

  it("keeps the snoozed list as its own reachable view", () => {
    const src = read(INBOX);
    // Reachable from a TAB under the header, not a footer row under the last
    // notification: this deployment has ~2000 notifications, so a footer entry
    // is behind all of them. Web puts the three lists in its page header
    // (`inbox-tabs.tsx`).
    expect(src).toContain('tab("snoozed"');
    expect(src).toContain('view === "snoozed"');
    expect(src).toContain("<InboxSnoozedList");
  });

  it("invalidates the snoozed list after a write, not just the main list", () => {
    // Patching only the main list leaves the Snoozed tab showing an entry the
    // server no longer has (or missing one it does).
    const src = read(MUTATIONS);
    const snooze = src.slice(src.indexOf("export function useSnoozeInbox"));
    const block = snooze.slice(0, snooze.indexOf("export function useUnsnoozeInbox"));
    expect(block).toContain("inboxKeys.all(wsId)");
  });

  it("puts the entry into the Snoozed list optimistically, and rolls it back", () => {
    // Invalidating alone means the row vanishes from the main list and only
    // appears under "Snoozed" a round trip later.
    const src = read(MUTATIONS);
    const snooze = src.slice(src.indexOf("export function useSnoozeInbox"));
    const block = snooze.slice(0, snooze.indexOf("export function useUnsnoozeInbox"));
    expect(block).toContain("patchSnoozedListUpsert");
    // A failed write must not leave the entry behind.
    expect(block).toContain("rollbackSnoozedList");
    // And it must run in onMutate, not after the server answers.
    const mutate = block.slice(block.indexOf("onMutate"));
    expect(mutate.indexOf("patchSnoozedListUpsert")).toBeLessThan(
      mutate.indexOf("return { undo"),
    );
  });
});
