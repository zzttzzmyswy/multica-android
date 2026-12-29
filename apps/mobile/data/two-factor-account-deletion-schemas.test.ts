import { describe, expect, it } from "vitest";
import {
  AccountDeletionPreflightSchema,
  EMPTY_ACCOUNT_DELETION_PREFLIGHT,
  parseAccountDeletionBlockers,
  parseAccountDeletionChanged,
  parseTwoFactorRequired,
  TwoFactorStatusSchema,
  TwoFactorTotpSetupSchema,
} from "./schemas";

describe("TwoFactorStatusSchema", () => {
  it("derives totp fields from available/enabled on older servers without passkey fields", () => {
    const parsed = TwoFactorStatusSchema.parse({
      available: true,
      enabled: true,
      enabled_at: "2026-05-01T10:00:00Z",
      recovery_codes_remaining: 8,
    });
    expect(parsed).toEqual({
      available: true,
      enabled: true,
      enabled_at: "2026-05-01T10:00:00Z",
      recovery_codes_remaining: 8,
      totp_available: true,
      totp_enabled: true,
      totp_enabled_at: "2026-05-01T10:00:00Z",
      passkeys_available: false,
      passkeys: [],
    });
  });

  it("parses full status including passkeys and preserves null totp_enabled_at", () => {
    const parsed = TwoFactorStatusSchema.parse({
      available: true,
      enabled: true,
      enabled_at: "2026-05-01T10:00:00Z",
      recovery_codes_remaining: 4,
      totp_available: true,
      totp_enabled: false,
      totp_enabled_at: null,
      passkeys_available: true,
      passkeys: [
        {
          id: "pk-1",
          name: "Pixel",
          created_at: "2026-06-01T00:00:00Z",
          last_used_at: "2026-06-02T00:00:00Z",
        },
      ],
    });
    expect(parsed.totp_enabled).toBe(false);
    expect(parsed.totp_enabled_at).toBeNull();
    expect(parsed.passkeys_available).toBe(true);
    expect(parsed.passkeys).toHaveLength(1);
  });

  it("catches malformed passkey lists to empty array rather than failing status", () => {
    const parsed = TwoFactorStatusSchema.parse({
      available: true,
      enabled: true,
      passkeys_available: "yes",
      passkeys: [{ id: "" }],
    });
    expect(parsed.passkeys_available).toBe(false);
    expect(parsed.passkeys).toEqual([]);
  });

  it("rejects status when required boolean available is missing or wrong type", () => {
    expect(TwoFactorStatusSchema.safeParse({ enabled: true }).success).toBe(false);
    expect(
      TwoFactorStatusSchema.safeParse({ available: "yes" }).success,
    ).toBe(false);
  });
});

describe("parseTwoFactorRequired", () => {
  it("parses valid 403 challenge payloads", () => {
    expect(
      parseTwoFactorRequired({
        code: "two_factor_required",
        challenge: "tok-123",
        methods: ["passkey", "totp", "recovery_code"],
        expires_in: 600,
      }),
    ).toEqual({
      challenge: "tok-123",
      methods: ["passkey", "totp", "recovery_code"],
      expiresIn: 600,
    });
  });

  it("defaults methods to totp + recovery_code when missing or invalid, but keeps explicit unknown lists", () => {
    expect(
      parseTwoFactorRequired({
        code: "two_factor_required",
        challenge: "tok-1",
      }),
    ).toEqual({
      challenge: "tok-1",
      methods: ["totp", "recovery_code"],
      expiresIn: null,
    });

    expect(
      parseTwoFactorRequired({
        code: "two_factor_required",
        challenge: "tok-2",
        methods: ["passkey"],
      }),
    ).toEqual({
      challenge: "tok-2",
      methods: ["passkey"],
      expiresIn: null,
    });
  });

  it("returns null for non-matching error codes or empty challenges", () => {
    expect(parseTwoFactorRequired({ code: "two_factor_required", challenge: "" })).toBeNull();
    expect(parseTwoFactorRequired({ code: "invalid_code", challenge: "x" })).toBeNull();
    expect(parseTwoFactorRequired(null)).toBeNull();
  });
});

describe("TwoFactorTotpSetupSchema", () => {
  it("validates secret & otpauth_url and defaults invalid expires_in to 900", () => {
    expect(
      TwoFactorTotpSetupSchema.parse({
        secret: "JBSWY3DPEHPK3PXP",
        otpauth_url: "otpauth://totp/Multica:a@b.com?secret=JBSWY3DPEHPK3PXP",
        expires_in: "bad",
      }),
    ).toMatchObject({
      secret: "JBSWY3DPEHPK3PXP",
      expires_in: 900,
    });

    expect(
      TwoFactorTotpSetupSchema.safeParse({ secret: "", otpauth_url: "otpauth://totp/x" })
        .success,
    ).toBe(false);
  });
});

describe("AccountDeletionPreflightSchema & error body parsers", () => {
  const ws = {
    id: "ws-1",
    name: "Team",
    slug: "team",
    role: "owner",
    member_count: 3,
  };

  it("forces can_delete to false whenever blockers is non-empty", () => {
    const parsed = AccountDeletionPreflightSchema.parse({
      email: "a@example.com",
      can_delete: true,
      blockers: [{ kind: "sole_owner", workspace: ws }],
      workspaces_to_delete: [],
      workspaces_to_leave: [ws],
    });
    expect(parsed.can_delete).toBe(false);
    expect(parsed.blockers).toHaveLength(1);
  });

  it("keeps can_delete true when blockers is empty and fails safe on EMPTY sentinel", () => {
    const parsed = AccountDeletionPreflightSchema.parse({
      email: "a@example.com",
      can_delete: true,
      blockers: [],
      workspaces_to_delete: [ws],
    });
    expect(parsed.can_delete).toBe(true);
    expect(parsed.workspaces_to_leave).toEqual([]);
    expect(EMPTY_ACCOUNT_DELETION_PREFLIGHT.can_delete).toBe(false);
  });

  it("parseAccountDeletionChanged extracts updated preflight and rejects other bodies", () => {
    const changed = parseAccountDeletionChanged({
      code: "account_deletion_changed",
      preflight: {
        email: "a@example.com",
        can_delete: true,
        blockers: [],
        workspaces_to_delete: [ws],
      },
    });
    expect(changed).toEqual({
      email: "a@example.com",
      can_delete: true,
      blockers: [],
      workspaces_to_delete: [ws],
      workspaces_to_leave: [],
    });

    expect(
      parseAccountDeletionChanged({ code: "account_deletion_changed" }),
    ).toBeNull();
    expect(
      parseAccountDeletionChanged({ code: "account_deletion_blocked", preflight: {} }),
    ).toBeNull();
  });

  it("parseAccountDeletionBlockers extracts known & future blocker kinds", () => {
    const blockers = parseAccountDeletionBlockers({
      code: "account_deletion_blocked",
      blockers: [
        { kind: "billing_payer", workspace: ws },
        { kind: "future_blocker_kind", workspace: null },
      ],
    });
    expect(blockers).toEqual([
      { kind: "billing_payer", workspace: ws },
      { kind: "future_blocker_kind", workspace: null },
    ]);

    expect(parseAccountDeletionBlockers({ code: "other" })).toBeNull();
  });
});
