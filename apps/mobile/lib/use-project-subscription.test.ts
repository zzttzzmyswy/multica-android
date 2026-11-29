/**
 * The menu-entry rule and the failure sentence (iteration 303), asserted where
 * they actually live.
 *
 * The flow hook has no renderer in this lane, so two properties are pinned by
 * source contract plus one pure decision:
 *
 *   - the entry is offered only for a KNOWN state (MYS-3151 rule 2), and the
 *     hook refuses to write from an unknown one;
 *   - a failure shows the SERVER's message as the body, with
 *     「更新订阅失败」 only as the title/fallback. Replacing the body with the
 *     fixed line — web's toast does exactly that, because a toast has one line
 *     — leaves the member unable to tell "this account cannot subscribe"
 *     (403) from "the network dropped" (status 0).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/data/api", () => ({ api: {} }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import {
  desiredProjectSubscription,
  UNKNOWN_PROJECT_SUBSCRIPTION,
} from "./project-subscription-known";

const MOBILE_ROOT = join(__dirname, "..");

function readCode(rel: string): string {
  return readFileSync(join(MOBILE_ROOT, rel), "utf8")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return (
        !trimmed.startsWith("//") &&
        !trimmed.startsWith("*") &&
        !trimmed.startsWith("/*")
      );
    })
    .join("\n");
}

const FLOW = "lib/use-project-subscription.ts";

describe("useProjectSubscriptionFlow — the write", () => {
  const code = readCode(FLOW);

  it("refuses to write from an unknown state", () => {
    // Reaching past the guard would send a state derived from a guess. The
    // menu never offers this, so a hit here means a caller bypassed it.
    expect(code).toMatch(/if \(!project \|\| !state\.known\) return;/);
  });

  it("serializes a second tap while the first write is in flight", () => {
    // React Query flushes `isPending` a microtask late, so two taps in the
    // same tick would otherwise stack two alerts.
    expect(code).toMatch(/if \(setSubscription\.isPending\) return;/);
  });

  it("derives the target state from the tri-state, never from a flip of the render", () => {
    expect(code).toContain("desiredProjectSubscription(state)");
    expect(code).not.toMatch(/subscribed:\s*!state/);
  });

  it("confirms only the subscribing direction", () => {
    // 「已订阅」 is news and explains what will now arrive. An unsubscribe is
    // self-evident (the entry flips back in the same frame) and web is silent
    // there too — an alert on both directions trains people to dismiss them.
    expect(code).toMatch(
      /onSuccess:[\s\S]{0,200}if \(res\.subscribed\)[\s\S]{0,120}subscriptionToastSubscribed/,
    );
  });
});

describe("useProjectSubscriptionFlow — the failure", () => {
  const code = readCode(FLOW);

  it("shows the server's own message as the alert body", () => {
    expect(code).toMatch(/err instanceof Error && err\.message\.trim\(\)/);
  });

  it("uses the fixed line only when the server said nothing", () => {
    // `Alert.alert(title)` with no body is the fallback, not
    // `Alert.alert(title, fixedLine)` — passing the title again as the body
    // would print 「更新订阅失败」 twice.
    expect(code).toMatch(
      /:\s*t\("project\.subscriptionToastFailed"\)/,
    );
  });

  it("titles the failure with the fixed line, not the server's words", () => {
    // The title has to be stable and short; the server's message can be a
    // full sentence written for an API caller.
    expect(code).toMatch(
      /Alert\.alert\(t\("project\.subscriptionToastFailed"\), detail\)/,
    );
  });
});

describe("the state the flow acts on", () => {
  it("cannot be invented for an unread subscription", () => {
    // End-to-end statement of the rule the two source guards above protect:
    // there is no target state for an unknown subscription, so no write.
    expect(() =>
      desiredProjectSubscription(UNKNOWN_PROJECT_SUBSCRIPTION),
    ).toThrow();
  });
});
