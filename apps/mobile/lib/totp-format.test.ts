import { describe, expect, it } from "vitest";
import {
  formatRecoveryCodesForCopy,
  formatTotpSecret,
  isSafeOtpAuthUrl,
  normalizeRecoveryCode,
  normalizeTotpCode,
  sanitizeOtpAuthUrl,
} from "./totp-format";

describe("formatTotpSecret", () => {
  it("strips spaces, uppercases, and groups Base32 secrets by 4 characters", () => {
    expect(formatTotpSecret("jbswy3dpehpk3pxp")).toBe("JBSW Y3DP EHPK 3PXP");
    expect(formatTotpSecret("  jbsw  y3dp\tehpk3pxp ")).toBe(
      "JBSW Y3DP EHPK 3PXP",
    );
    expect(formatTotpSecret("ABCD12")).toBe("ABCD 12");
    expect(formatTotpSecret("   ")).toBe("");
  });
});

describe("normalizeTotpCode", () => {
  it("strips spaces/hyphens/non-digits and caps at 6 digits", () => {
    expect(normalizeTotpCode(" 123 456 ")).toBe("123456");
    expect(normalizeTotpCode("123-456")).toBe("123456");
    expect(normalizeTotpCode("12a34b5678")).toBe("123456");
  });
});

describe("normalizeRecoveryCode & formatRecoveryCodesForCopy", () => {
  it("uppercases, converts spaces and unicode dashes to ASCII hyphens, and trims", () => {
    expect(normalizeRecoveryCode("  aaaa-bbbb-cccc-dddd  ")).toBe(
      "AAAA-BBBB-CCCC-DDDD",
    );
    expect(normalizeRecoveryCode("aaaa bbbb\tcccc—dddd")).toBe(
      "AAAA-BBBB-CCCC-DDDD",
    );
    expect(normalizeRecoveryCode("--ab12--cd34--")).toBe("AB12-CD34");
    expect(normalizeRecoveryCode("   ")).toBe("");
  });

  it("joins non-empty recovery codes with newlines for clipboard copy", () => {
    expect(
      formatRecoveryCodesForCopy([" AAAA-BBBB ", "", "  ", "CCCC-DDDD"]),
    ).toBe("AAAA-BBBB\nCCCC-DDDD");
  });
});

describe("sanitizeOtpAuthUrl — strict otpauth:// scheme whitelist", () => {
  it("accepts valid otpauth://totp and otpauth://hotp URIs", () => {
    const totp =
      "otpauth://totp/Multica:ada@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Multica";
    expect(sanitizeOtpAuthUrl(`  ${totp}  `)).toBe(totp);
    expect(isSafeOtpAuthUrl(totp)).toBe(true);

    const hotp = "otpauth://hotp/Multica:ada@example.com?secret=JBSWY3DPEHPK3PXP&counter=1";
    expect(sanitizeOtpAuthUrl(hotp)).toBe(hotp);
    expect(isSafeOtpAuthUrl(hotp)).toBe(true);
  });

  it.each([
    ["javascript scheme", "javascript:alert(1)"],
    ["https scheme", "https://evil.example/steal"],
    ["http scheme", "http://evil.example/steal"],
    ["android intent scheme", "intent://scan/#Intent;scheme=zxing;end"],
    ["file scheme", "file:///etc/passwd"],
    ["tel scheme", "tel:123456"],
    ["data scheme", "data:text/html,<script>alert(1)</script>"],
    ["unknown otpauth type", "otpauth://evil/Multica:ada?secret=ABC"],
    ["missing label path", "otpauth://totp/?secret=ABC"],
    ["embedded newline control char", "otpauth://totp/Multica:a\n?secret=ABC"],
    ["empty string", ""],
    ["null", null],
  ])("rejects %s", (_label, candidate) => {
    expect(sanitizeOtpAuthUrl(candidate)).toBeNull();
    expect(isSafeOtpAuthUrl(candidate)).toBe(false);
  });
});
