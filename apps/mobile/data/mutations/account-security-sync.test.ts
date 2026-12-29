import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type {
  AccountDeletionPreflight,
  TwoFactorStatus,
} from "@multica/core/types";
import { ApiError } from "../api-error";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));
vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("@/lib/native-notifications", () => ({
  clearNativeNotificationSession: vi.fn().mockResolvedValue(undefined),
}));

let accountDeletionKeys: typeof import("../queries/account-deletion").accountDeletionKeys;
let syncPreflightFromError: typeof import("./account-deletion").syncPreflightFromError;
let twoFactorKeys: typeof import("../queries/two-factor").twoFactorKeys;
let syncTwoFactorStatusFromError: typeof import("./two-factor").syncTwoFactorStatusFromError;
let syncSpentRecoveryCode: typeof import("./two-factor").syncSpentRecoveryCode;
let applyTwoFactorStatus: typeof import("./two-factor").applyTwoFactorStatus;

const solo = {
  id: "ws-1",
  name: "Solo",
  slug: "solo",
  role: "owner",
  member_count: 1,
};
const shared = {
  id: "ws-2",
  name: "Shared",
  slug: "shared",
  role: "owner",
  member_count: 3,
};

const basePreflight: AccountDeletionPreflight = {
  email: "a@example.com",
  can_delete: true,
  blockers: [],
  workspaces_to_delete: [],
  workspaces_to_leave: [shared],
};

const baseTwoFactorStatus: TwoFactorStatus = {
  available: true,
  enabled: true,
  enabled_at: "2026-06-01T00:00:00Z",
  recovery_codes_remaining: 8,
  totp_available: true,
  totp_enabled: true,
  totp_enabled_at: "2026-06-01T00:00:00Z",
  passkeys_available: true,
  passkeys: [],
};

const USER_A = "user-a";
const USER_B = "user-b";

beforeAll(async () => {
  ({ accountDeletionKeys } = await import("../queries/account-deletion"));
  ({ syncPreflightFromError } = await import("./account-deletion"));
  ({ twoFactorKeys } = await import("../queries/two-factor"));
  ({
    syncTwoFactorStatusFromError,
    syncSpentRecoveryCode,
    applyTwoFactorStatus,
  } = await import("./two-factor"));
});

describe("syncPreflightFromError (including cross-account pollution guard)", () => {
  let qc: QueryClient;

  beforeEach(() => {
    qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    qc.getQueryCache().build(qc, {
      queryKey: accountDeletionKeys.preflight(USER_A),
      gcTime: Infinity,
    });
    qc.setQueryData(accountDeletionKeys.preflight(USER_A), basePreflight);
  });

  afterEach(() => {
    qc.clear();
  });

  it("replaces cached preflight on 409 account_deletion_changed carrying new preflight", () => {
    const updated: AccountDeletionPreflight = {
      ...basePreflight,
      workspaces_to_delete: [solo],
    };
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("changed", 409, {
        code: "account_deletion_changed",
        preflight: updated,
      }),
      USER_A,
    );

    expect(qc.getQueryData(accountDeletionKeys.preflight(USER_A))).toEqual(
      updated,
    );
  });

  it("invalidates preflight when 409 account_deletion_changed omits preflight", () => {
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("changed", 409, { code: "account_deletion_changed" }),
      USER_A,
    );
    expect(
      qc.getQueryState(accountDeletionKeys.preflight(USER_A))?.isInvalidated,
    ).toBe(true);
  });

  it("merges blockers and forces can_delete=false on 409 account_deletion_blocked", () => {
    const blockers = [{ kind: "sole_owner", workspace: shared }];
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("blocked", 409, {
        code: "account_deletion_blocked",
        blockers,
      }),
      USER_A,
    );

    expect(qc.getQueryData(accountDeletionKeys.preflight(USER_A))).toEqual({
      ...basePreflight,
      blockers,
      can_delete: false,
    });
  });

  it("leaves preflight untouched on 400 invalid_code", () => {
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("invalid", 400, { code: "invalid_code" }),
      USER_A,
    );
    expect(qc.getQueryData(accountDeletionKeys.preflight(USER_A))).toEqual(
      basePreflight,
    );
    expect(
      qc.getQueryState(accountDeletionKeys.preflight(USER_A))?.isInvalidated,
    ).toBe(false);
  });

  it("writes nothing when the active user switched to another account mid-flight", () => {
    qc.getQueryCache().build(qc, {
      queryKey: accountDeletionKeys.preflight(USER_B),
      gcTime: Infinity,
    });
    const forB: AccountDeletionPreflight = {
      ...basePreflight,
      email: "b@example.com",
    };
    qc.setQueryData(accountDeletionKeys.preflight(USER_B), forB);

    const updatedA: AccountDeletionPreflight = {
      ...basePreflight,
      workspaces_to_delete: [solo],
    };

    // USER_B is now signed in while USER_A's request returns late.
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("changed", 409, {
        code: "account_deletion_changed",
        preflight: updatedA,
      }),
      USER_B,
    );

    expect(qc.getQueryData(accountDeletionKeys.preflight(USER_A))).toEqual(
      basePreflight,
    );
    expect(qc.getQueryData(accountDeletionKeys.preflight(USER_B))).toEqual(forB);
  });

  it("writes nothing when cache was cleared on logout before the response arrived", () => {
    qc.getQueryCache().clear();
    syncPreflightFromError(
      qc,
      USER_A,
      new ApiError("changed", 409, {
        code: "account_deletion_changed",
        preflight: { ...basePreflight, workspaces_to_delete: [solo] },
      }),
      USER_A,
    );
    expect(
      qc.getQueryState(accountDeletionKeys.preflight(USER_A)),
    ).toBeUndefined();
  });
});

describe("two-factor cache sync helpers", () => {
  let qc: QueryClient;

  beforeEach(() => {
    qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    qc.getQueryCache().build(qc, {
      queryKey: twoFactorKeys.status(USER_A),
      gcTime: Infinity,
    });
    qc.setQueryData(twoFactorKeys.status(USER_A), baseTwoFactorStatus);
  });

  afterEach(() => {
    qc.clear();
  });

  it("does not invalidate on proof failures, but invalidates on stale-status failures", () => {
    syncTwoFactorStatusFromError(
      qc,
      USER_A,
      new ApiError("bad code", 400, { code: "invalid_code" }),
      USER_A,
    );
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      false,
    );

    syncTwoFactorStatusFromError(
      qc,
      USER_A,
      new ApiError("already", 409, { code: "two_factor_already_enabled" }),
      USER_A,
    );
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      true,
    );
  });

  it("invalidates when a recovery code authorized setup and guards against account switch", () => {
    syncSpentRecoveryCode(qc, USER_A, { emailCode: "123456" }, USER_A);
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      false,
    );

    // Switched to USER_B -> must not touch USER_A
    syncSpentRecoveryCode(
      qc,
      USER_A,
      { method: "recovery_code", code: "AAAA-BBBB" },
      USER_B,
    );
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      false,
    );

    // Still USER_A -> invalidates recovery code count
    syncSpentRecoveryCode(
      qc,
      USER_A,
      { method: "recovery_code", code: "AAAA-BBBB" },
      USER_A,
    );
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      true,
    );
  });

  it("applyTwoFactorStatus writes new status or invalidates on null while honoring account guard", () => {
    const disabled: TwoFactorStatus = {
      ...baseTwoFactorStatus,
      enabled: false,
      totp_enabled: false,
    };
    applyTwoFactorStatus(qc, USER_A, disabled, USER_B);
    expect(qc.getQueryData(twoFactorKeys.status(USER_A))).toEqual(
      baseTwoFactorStatus,
    );

    applyTwoFactorStatus(qc, USER_A, disabled, USER_A);
    expect(qc.getQueryData(twoFactorKeys.status(USER_A))).toEqual(disabled);

    applyTwoFactorStatus(qc, USER_A, null, USER_A);
    expect(qc.getQueryState(twoFactorKeys.status(USER_A))?.isInvalidated).toBe(
      true,
    );
  });
});
