import { describe, expect, it } from "vitest";
import { safeNextPath } from "./auth-next-path";

/**
 * The `next` redirect guard.
 *
 * `next` arrives from a URL anything on the device can open, so the failing
 * case is an OPEN REDIRECT: a recipient signs in to Multica and is then handed
 * to somebody else's page with the session they just created. Every rejection
 * case below is that attack, not a style preference.
 */
describe("safeNextPath", () => {
  it("keeps the in-app path the share-link page sends", () => {
    expect(safeNextPath("/join?code=abc")).toBe("/join?code=abc");
    expect(safeNextPath("/join/abc")).toBe("/join/abc");
    expect(safeNextPath("/myswy/inbox")).toBe("/myswy/inbox");
  });

  it("refuses an absolute URL", () => {
    // The open-redirect case: outside the app entirely.
    expect(safeNextPath("https://evil.example/steal")).toBeNull();
    expect(safeNextPath("http://evil.example")).toBeNull();
    expect(safeNextPath("javascript:alert(1)")).toBeNull();
    expect(safeNextPath("multica://join/abc")).toBeNull();
  });

  it("refuses a protocol-relative URL", () => {
    // `//evil.example` has no scheme but still resolves off-host — the case a
    // naive "starts with /" check lets through.
    expect(safeNextPath("//evil.example/steal")).toBeNull();
  });

  it("re-roots the query-only form the join page itself sends", () => {
    // `router.push({ pathname: "/login", params: { next: "join?code=..." } })`
    // produces a value with no leading slash; it is a legitimate caller.
    expect(safeNextPath("join?code=abc")).toBe("/join?code=abc");
  });

  it("refuses to send the user back to the auth screens", () => {
    // A loop back to the screen they just finished.
    expect(safeNextPath("/login")).toBeNull();
    expect(safeNextPath("/login?next=/x")).toBeNull();
    expect(safeNextPath("/verify")).toBeNull();
    expect(safeNextPath("/verify/")).toBeNull();
    expect(safeNextPath("/demo")).toBeNull();
  });

  it("returns null for empty and missing values", () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath("")).toBeNull();
    expect(safeNextPath("   ")).toBeNull();
    expect(safeNextPath([])).toBeNull();
  });

  it("takes the first value when the param repeats", () => {
    expect(safeNextPath(["/join?code=a", "/join?code=b"])).toBe("/join?code=a");
    expect(safeNextPath(["https://evil.example", "/join"])).toBeNull();
  });
});
