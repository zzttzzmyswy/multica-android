import { describe, expect, it } from "vitest";
import {
  SHARE_LINK_DEFAULT_EXPIRY_HOURS,
  buildShareLinkJoinUrl,
  classifyShareLinkJoinError,
  describeShareLinkUses,
  isShareLinkExpired,
  shareLinkRoleOption,
} from "./share-links";

/**
 * Share links — the decisions behind both surfaces (members page's link view,
 * join landing page).
 *
 * Each block below exists because the naive version of the same code is wrong
 * in a way that only shows up on a real phone: a link that dies overnight, a
 * used-up link that reads as fresh, a double tap that reports an error.
 */
describe("buildShareLinkJoinUrl", () => {
  it("builds the same /join?code= URL web's copy button produces", () => {
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top", "abc123")).toBe(
      "https://mu.zztweb.top/join?code=abc123",
    );
  });

  it("strips trailing slashes so the path is not doubled", () => {
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top///", "abc")).toBe(
      "https://mu.zztweb.top/join?code=abc",
    );
  });

  it("percent-encodes a code that carries reserved characters", () => {
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top", "a/b&c=d")).toBe(
      "https://mu.zztweb.top/join?code=a%2Fb%26c%3Dd",
    );
  });

  it("returns empty when either half is missing", () => {
    // A half-built URL would reach the clipboard as
    // "undefined/join?code=undefined", which the recipient cannot use and
    // cannot diagnose.
    expect(buildShareLinkJoinUrl("", "abc")).toBe("");
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top", "")).toBe("");
    expect(buildShareLinkJoinUrl(null, "abc")).toBe("");
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top", null)).toBe("");
    expect(buildShareLinkJoinUrl("https://mu.zztweb.top", "   ")).toBe("");
  });
});

describe("describeShareLinkUses", () => {
  it("prints ∞ when the server sent no cap", () => {
    // The bug this guards: `link.max_uses ?? 0` renders "已用 3 / 0 次", which
    // reads as a link that is already used up — the opposite of "unlimited".
    expect(describeShareLinkUses({ use_count: 3, max_uses: null })).toEqual({
      used: 3,
      max: "∞",
    });
  });

  it("prints the real cap when there is one", () => {
    expect(describeShareLinkUses({ use_count: 0, max_uses: 10 })).toEqual({
      used: 0,
      max: 10,
    });
  });

  it("does not print a negative or fractional count", () => {
    expect(describeShareLinkUses({ use_count: -2, max_uses: 5 })).toEqual({
      used: 0,
      max: 5,
    });
    expect(describeShareLinkUses({ use_count: 2.7, max_uses: 5 })).toEqual({
      used: 2,
      max: 5,
    });
  });

  it("treats a non-finite cap as unlimited rather than zero", () => {
    expect(
      describeShareLinkUses({ use_count: 1, max_uses: Number.NaN }),
    ).toEqual({ used: 1, max: "∞" });
  });
});

describe("isShareLinkExpired", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  it("is false for a link that never expires", () => {
    expect(isShareLinkExpired({ expires_at: null }, now)).toBe(false);
  });

  it("is false before the deadline and true at/after it", () => {
    expect(
      isShareLinkExpired({ expires_at: "2026-11-30T12:00:01Z" }, now),
    ).toBe(false);
    expect(isShareLinkExpired({ expires_at: "2026-11-30T12:00:00Z" }, now)).toBe(
      true,
    );
    expect(isShareLinkExpired({ expires_at: "2026-11-01T00:00:00Z" }, now)).toBe(
      true,
    );
  });

  it("keeps an unparseable timestamp visible instead of guessing expired", () => {
    // Guessing "expired" hides a working link from the person who needs to
    // send it; guessing "live" only shows one the server will refuse, and the
    // server is the real gate.
    expect(isShareLinkExpired({ expires_at: "not a date" }, now)).toBe(false);
  });
});

describe("classifyShareLinkJoinError", () => {
  const apiError = (status: number, body?: unknown, message = "boom") =>
    Object.assign(new Error(message), { status, body });

  it("reads a coded member-limit refusal as recoverable, not as a dead link", () => {
    expect(
      classifyShareLinkJoinError(
        apiError(403, { code: "member_limit_reached", error: "limit" }),
      ),
    ).toEqual({ kind: "member_limit" });
  });

  it("keeps seat-full and seat-unavailable apart", () => {
    // "Ask an admin for a seat" and "try again in a moment" are different
    // instructions; collapsing them tells half the users to wait for
    // something waiting cannot fix.
    expect(
      classifyShareLinkJoinError(apiError(409, { code: "seat_capacity_full" })),
    ).toEqual({ kind: "seats_full" });
    expect(
      classifyShareLinkJoinError(
        apiError(503, { code: "seat_capacity_unavailable" }),
      ),
    ).toEqual({ kind: "seats_unavailable" });
  });

  it("treats 409 already-a-member as success-shaped, not a failure", () => {
    // The server sends this with no `code`, so status + sentence are the only
    // signals. Reporting it as an error punishes a double tap on a slow
    // network — web navigates straight into the workspace instead.
    expect(
      classifyShareLinkJoinError(
        apiError(409, undefined, "you are already a member of this workspace"),
      ),
    ).toEqual({ kind: "already_member" });
    expect(
      classifyShareLinkJoinError(
        apiError(400, { error: "you are already a member of this workspace" }),
      ),
    ).toEqual({ kind: "already_member" });
  });

  it("falls back to the server's own sentence for anything unrecognised", () => {
    expect(
      classifyShareLinkJoinError(
        apiError(500, { error: "failed to join workspace" }, "failed to join workspace"),
      ),
    ).toEqual({ kind: "failed", message: "failed to join workspace" });
  });

  it("survives a non-error rejection without throwing", () => {
    expect(classifyShareLinkJoinError(null)).toEqual({
      kind: "failed",
      message: "",
    });
    expect(classifyShareLinkJoinError("nope")).toEqual({
      kind: "failed",
      message: "",
    });
  });
});

describe("shareLinkRoleOption", () => {
  it("maps the three roles this app's picker knows", () => {
    expect(shareLinkRoleOption("owner")).toBe("owner");
    expect(shareLinkRoleOption("admin")).toBe("admin");
    expect(shareLinkRoleOption("member")).toBe("member");
    expect(shareLinkRoleOption("ADMIN")).toBe("admin");
  });

  it("returns null for a role this app has never heard of", () => {
    // Coercing `guest` to `member` would show a guest link as an ordinary
    // one. The caller prints the raw string instead.
    expect(shareLinkRoleOption("guest")).toBeNull();
    expect(shareLinkRoleOption("")).toBeNull();
    expect(shareLinkRoleOption(null)).toBeNull();
    expect(shareLinkRoleOption(undefined)).toBeNull();
  });
});

describe("defaults", () => {
  it("defaults to 168 HOURS (7 days), not 7 hours", () => {
    // The unit bug this constant exists to prevent: web's dialog says "7
    // days" and sends 168; sending 7 mints a link that dies overnight.
    expect(SHARE_LINK_DEFAULT_EXPIRY_HOURS).toBe(168);
  });
});
