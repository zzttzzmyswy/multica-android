import { describe, expect, it } from "vitest";
import { resolveJoinNavigation } from "./share-link-join-nav";

/**
 * Where the join page goes after an attempt.
 *
 * Both rules exist to avoid stranding the user, so both are stated as the
 * failure they prevent rather than as an implementation detail.
 */
describe("resolveJoinNavigation", () => {
  it("enters the workspace the join response named", () => {
    expect(
      resolveJoinNavigation({
        outcome: { kind: "ok", workspaceSlug: "myswy" },
        previewSlug: "other",
      }),
    ).toEqual({ kind: "enter", slug: "myswy" });
  });

  it("falls back to the preview's slug when the response body was unreadable", () => {
    // A 200 whose body failed to parse: membership probably exists, but there
    // is no slug from the response. Stranding the user on the card would be
    // wrong when the preview already knows where they were going.
    expect(
      resolveJoinNavigation({
        outcome: { kind: "ok", workspaceSlug: "" },
        previewSlug: "myswy",
      }),
    ).toEqual({ kind: "enter", slug: "myswy" });
  });

  it("goes to the picker rather than building a dead route", () => {
    // No slug anywhere: `/${""}/inbox` is `//inbox`, which is not a route.
    expect(
      resolveJoinNavigation({
        outcome: { kind: "ok", workspaceSlug: "" },
        previewSlug: "",
      }),
    ).toEqual({ kind: "picker" });
  });

  it("treats 409 already-a-member as an entry, not an error", () => {
    // The double-tap case. Showing a failure here punishes a harmless retry;
    // web navigates straight in.
    expect(
      resolveJoinNavigation({
        outcome: { kind: "already_member" },
        previewSlug: "myswy",
      }),
    ).toEqual({ kind: "enter", slug: "myswy" });
  });

  it("still escapes to the picker when already-a-member has no slug", () => {
    expect(
      resolveJoinNavigation({
        outcome: { kind: "already_member" },
        previewSlug: "",
      }),
    ).toEqual({ kind: "picker" });
  });

  it("stays on the page for each capacity refusal", () => {
    // Each of these has its own sentence and its own affordance (retry vs.
    // "ask an admin"), so none of them is a navigation.
    for (const kind of ["member_limit", "seats_full", "seats_unavailable"] as const) {
      expect(
        resolveJoinNavigation({ outcome: { kind }, previewSlug: "myswy" }),
      ).toEqual({ kind: "stay", state: { kind } });
    }
  });

  it("stays on the page for a generic failure", () => {
    expect(
      resolveJoinNavigation({
        outcome: { kind: "failed", message: "boom" },
        previewSlug: "myswy",
      }),
    ).toEqual({ kind: "stay", state: { kind: "failed", message: "boom" } });
  });
});
