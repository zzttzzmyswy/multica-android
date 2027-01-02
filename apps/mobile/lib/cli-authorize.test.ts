import { describe, expect, it } from "vitest";
import { ApiError } from "@/data/api-error";
import { safeNextPath } from "./auth-next-path";
import {
  buildCliAuthorizeNextPath,
  formatCliCodeExpiryMinutes,
  formatCliCountdown,
  isCliLoginLinkUsedError,
  isValidCliCodeChallenge,
} from "./cli-authorize";

const VALID_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

describe("isValidCliCodeChallenge", () => {
  it("accepts a 43-char unpadded base64url PKCE S256 digest", () => {
    expect(isValidCliCodeChallenge(VALID_CHALLENGE)).toBe(true);
    expect(isValidCliCodeChallenge(`  ${VALID_CHALLENGE}  `)).toBe(true);
  });

  it("rejects empty, wrong length, padding, or non-base64url characters", () => {
    expect(isValidCliCodeChallenge("")).toBe(false);
    expect(isValidCliCodeChallenge(VALID_CHALLENGE.slice(0, 42))).toBe(false);
    expect(isValidCliCodeChallenge(`${VALID_CHALLENGE}a`)).toBe(false);
    expect(isValidCliCodeChallenge(`${VALID_CHALLENGE.slice(0, 42)}=`)).toBe(
      false,
    );
    expect(isValidCliCodeChallenge(`${VALID_CHALLENGE.slice(0, 42)}+`)).toBe(
      false,
    );
    expect(isValidCliCodeChallenge(`${VALID_CHALLENGE.slice(0, 42)}/`)).toBe(
      false,
    );
  });
});

describe("buildCliAuthorizeNextPath & safeNextPath compatibility", () => {
  it("preserves code_challenge and passes safeNextPath", () => {
    const nextPath = buildCliAuthorizeNextPath(VALID_CHALLENGE);
    expect(nextPath).toBe(`/cli/authorize?code_challenge=${VALID_CHALLENGE}`);
    expect(safeNextPath(nextPath)).toBe(nextPath);
  });

  it("returns bare /cli/authorize when challenge is empty", () => {
    const nextPath = buildCliAuthorizeNextPath("   ");
    expect(nextPath).toBe("/cli/authorize");
    expect(safeNextPath(nextPath)).toBe("/cli/authorize");
  });
});

describe("isCliLoginLinkUsedError", () => {
  it("detects 410 Gone ApiError and status-bearing errors", () => {
    expect(isCliLoginLinkUsedError(new ApiError("Link used", 410))).toBe(true);
    expect(isCliLoginLinkUsedError({ status: 410 })).toBe(true);
    expect(isCliLoginLinkUsedError(new ApiError("Bad request", 400))).toBe(
      false,
    );
    expect(isCliLoginLinkUsedError(new Error("Network error"))).toBe(false);
    expect(isCliLoginLinkUsedError(null)).toBe(false);
  });
});

describe("formatCliCodeExpiryMinutes & formatCliCountdown", () => {
  it("rounds expiry minutes and clamps minimum to 1 minute", () => {
    expect(formatCliCodeExpiryMinutes(300)).toBe(5);
    expect(formatCliCodeExpiryMinutes(90)).toBe(2);
    expect(formatCliCodeExpiryMinutes(20)).toBe(1);
    expect(formatCliCodeExpiryMinutes(0)).toBe(1);
    expect(formatCliCodeExpiryMinutes(-10)).toBe(1);
  });

  it("formats countdown as m:ss and clamps at 0:00", () => {
    expect(formatCliCountdown(300)).toBe("5:00");
    expect(formatCliCountdown(65)).toBe("1:05");
    expect(formatCliCountdown(9)).toBe("0:09");
    expect(formatCliCountdown(0)).toBe("0:00");
    expect(formatCliCountdown(-5)).toBe("0:00");
  });
});
