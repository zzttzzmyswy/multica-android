/**
 * The subscription menu entry, its copy, and the schema (iteration 303).
 *
 * Three surfaces that no behavioural test in this lane can reach, asserted at
 * the level they actually fail at:
 *
 *   - the SCREEN must gate the entry on `projectSubscriptionActionKey`, not on
 *     `data.subscribed` — a raw read reintroduces "paint unknown as no";
 *   - the COPY must match web's (`projects.json` `detail.*`) and keep the zh
 *     glossary (`issue` → 任务, `project` → 项目);
 *   - the SCHEMA must survive a body that omits the field, because the server
 *     is not the only thing that can produce one (a proxy, a version skew).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ProjectSubscriptionSchema } from "./schemas";

const MOBILE_ROOT = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(MOBILE_ROOT, rel), "utf8");
}

function readCode(rel: string): string {
  return read(rel)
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

const SCREEN = "app/(app)/[workspace]/project/[id].tsx";

describe("project detail menu wiring", () => {
  const code = readCode(SCREEN);

  it("gates the entry on the tri-state helper", () => {
    expect(code).toContain("projectSubscriptionActionKey(subscription.state)");
  });

  it("does NOT read `subscribed` directly when building the menu", () => {
    // `subscription.state.subscribed ? ... : ...` is the edit this guard
    // exists for: it is a one-line "simplification" that silently turns an
    // unreadable subscription into 「订阅全部任务」.
    expect(code).not.toMatch(/state\.subscribed/);
    expect(code).not.toMatch(/\.data\?\.subscribed/);
  });

  it("only adds the entry when a label exists", () => {
    // Spread-guarded, so an unknown state yields NO entry rather than a
    // disabled one.
    expect(code).toMatch(/\.\.\.\(subscriptionKey\s*\?/);
  });

  it("routes the tap through the flow hook", () => {
    expect(code).toMatch(/kind === "subscription"[\s\S]{0,80}subscription\.toggle\(\)/);
  });

  it("does not offer the entry before the detail itself loaded", () => {
    // `EMPTY_PROJECT` has an empty id; without this guard the subscription
    // read would fire at `/api/projects//subscription`.
    expect(code).toMatch(/project && project\.id \? project : null/);
  });
});

describe("subscription copy", () => {
  const zh = JSON.parse(read("lib/i18n/locales/zh.json")) as Record<
    string,
    string
  >;
  const en = JSON.parse(read("lib/i18n/locales/en.json")) as Record<
    string,
    string
  >;

  // Transcribed from the reference fork's
  // `packages/views/locales/{zh-Hans,en}/projects.json` at `detail.*`.
  it("matches web's zh wording", () => {
    expect(zh["project.subscribeAction"]).toBe("订阅全部任务");
    expect(zh["project.unsubscribeAction"]).toBe("取消订阅项目");
    expect(zh["project.subscriptionToastSubscribed"]).toBe(
      "已订阅。此项目中任务的变更都会通知你。",
    );
    expect(zh["project.subscriptionToastFailed"]).toBe("更新订阅失败");
  });

  it("matches web's en wording", () => {
    expect(en["project.subscribeAction"]).toBe("Subscribe to all issues");
    expect(en["project.unsubscribeAction"]).toBe(
      "Unsubscribe from project",
    );
    expect(en["project.subscriptionToastFailed"]).toBe(
      "Failed to update subscription",
    );
  });

  it("names the PROJECT, not a single issue", () => {
    // The whole point of the feature: this watches every issue in the
    // project, and the issue-level control already owns 「订阅」/「取消订阅」.
    // Copy that reads like the issue toggle would make the two
    // indistinguishable in the same app.
    for (const copy of [
      zh["project.subscribeAction"],
      zh["project.unsubscribeAction"],
      zh["project.subscriptionToastSubscribed"],
    ]) {
      expect(copy).toMatch(/项目|全部/);
    }
  });

  it("keeps the zh glossary (issue → 任务)", () => {
    expect(zh["project.subscriptionToastSubscribed"]).toContain("任务");
    expect(zh["project.subscriptionToastSubscribed"]).not.toContain("issue");
  });
});

describe("ProjectSubscriptionSchema", () => {
  it("parses both directions", () => {
    expect(ProjectSubscriptionSchema.parse({ subscribed: true })).toEqual({
      subscribed: true,
    });
    expect(ProjectSubscriptionSchema.parse({ subscribed: false })).toEqual({
      subscribed: false,
    });
  });

  it("defaults a MISSING field to false so a renamed payload still parses", () => {
    // Only a rescue for a body that parses but omits the key. The caller is
    // still responsible for treating an unreadable body as unknown.
    expect(ProjectSubscriptionSchema.parse({})).toEqual({ subscribed: false });
  });

  it("passes unknown fields through (loose)", () => {
    const parsed = ProjectSubscriptionSchema.parse({
      subscribed: true,
      project_id: "p-1",
    }) as Record<string, unknown>;
    expect(parsed.project_id).toBe("p-1");
  });

  it("rejects a non-boolean value rather than coercing it", () => {
    // `z.coerce.boolean()` would turn "no" into true. The API layer's read
    // fallback is the right place to absorb this, not the schema.
    expect(ProjectSubscriptionSchema.safeParse({ subscribed: "yes" }).success).toBe(
      false,
    );
  });
});
