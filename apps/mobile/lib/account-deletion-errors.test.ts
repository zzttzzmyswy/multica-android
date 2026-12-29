import { describe, expect, it } from "vitest";
import { ApiError } from "@/data/api-error";
import {
  accountDeletionEmailMatches,
  classifyAccountDeletionError,
  normalizeAccountDeletionEmail,
} from "./account-deletion-errors";

const workspace = {
  id: "ws-1",
  name: "Solo",
  slug: "solo",
  role: "owner",
  member_count: 1,
};

function apiErr(status: number, body: unknown, retryAfterMs?: number | null) {
  const message =
    body &&
    typeof body === "object" &&
    typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : "request failed";
  return new ApiError(message, status, body, retryAfterMs);
}

describe("classifyAccountDeletionError — all 6 classifications", () => {
  it("classifies 409 account_deletion_changed with or without preflight", () => {
    expect(
      classifyAccountDeletionError(
        apiErr(409, {
          code: "account_deletion_changed",
          preflight: {
            email: "a@example.com",
            can_delete: true,
            blockers: [],
            workspaces_to_delete: [workspace],
          },
        }),
      ),
    ).toEqual({
      kind: "changed",
      preflight: {
        email: "a@example.com",
        can_delete: true,
        blockers: [],
        workspaces_to_delete: [workspace],
        workspaces_to_leave: [],
      },
    });

    expect(
      classifyAccountDeletionError(
        apiErr(409, { code: "account_deletion_changed" }),
      ),
    ).toEqual({ kind: "changed", preflight: null });
  });

  it("classifies 409 account_deletion_blocked preserving unknown blocker kinds", () => {
    expect(
      classifyAccountDeletionError(
        apiErr(409, {
          code: "account_deletion_blocked",
          blockers: [
            { kind: "sole_owner", workspace },
            { kind: "future_kind", workspace: null },
          ],
        }),
      ),
    ).toEqual({
      kind: "blocked",
      blockers: [
        { kind: "sole_owner", workspace },
        { kind: "future_kind", workspace: null },
      ],
    });
  });

  it("classifies 400 email_mismatch and invalid_code", () => {
    expect(
      classifyAccountDeletionError(apiErr(400, { code: "email_mismatch" })),
    ).toEqual({ kind: "email_mismatch" });
    expect(
      classifyAccountDeletionError(apiErr(400, { code: "invalid_code" })),
    ).toEqual({ kind: "invalid_code" });
  });

  it("classifies 429 rate_limited with Retry-After ms or null", () => {
    expect(
      classifyAccountDeletionError(apiErr(429, { error: "slow down" }, 60_000)),
    ).toEqual({ kind: "rate_limited", retryAfterMs: 60_000 });
    expect(
      classifyAccountDeletionError(apiErr(429, { error: "slow down" })),
    ).toEqual({ kind: "rate_limited", retryAfterMs: null });
  });

  it("classifies other errors keeping 4xx text and hiding 5xx / transport errors", () => {
    expect(
      classifyAccountDeletionError(apiErr(400, { error: "code is required" })),
    ).toEqual({ kind: "other", message: "code is required" });
    expect(
      classifyAccountDeletionError(apiErr(500, { error: "pq: deadlock" })),
    ).toEqual({ kind: "other", message: null });
    expect(classifyAccountDeletionError(new Error("offline"))).toEqual({
      kind: "other",
      message: null,
    });
  });
});

describe("email normalization & comparison", () => {
  it("trims and lowercases both sides", () => {
    expect(normalizeAccountDeletionEmail("  Ada@Example.COM \n")).toBe(
      "ada@example.com",
    );
    expect(accountDeletionEmailMatches(" ADA@example.com ", "ada@example.com")).toBe(
      true,
    );
    expect(accountDeletionEmailMatches("other@example.com", "ada@example.com")).toBe(
      false,
    );
    expect(accountDeletionEmailMatches("ada@example.com", "")).toBe(false);
    expect(accountDeletionEmailMatches("ada@example.com", undefined)).toBe(false);
  });
});
