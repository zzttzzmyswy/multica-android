import { beforeEach, describe, expect, it } from "vitest";
import { useTwoFactorChallengeStore } from "./two-factor-challenge-store";

describe("useTwoFactorChallengeStore", () => {
  beforeEach(() => {
    useTwoFactorChallengeStore.getState().clear();
  });

  it("stores a challenge and consumes it exactly once", () => {
    const payload = {
      challenge: "sensitive-token-123",
      methods: ["totp", "recovery_code"],
      expiresIn: 600,
      email: "ada@example.com",
      next: "/join/abc",
    };

    useTwoFactorChallengeStore.getState().setPending(payload);
    expect(useTwoFactorChallengeStore.getState().pending).toEqual(payload);

    expect(useTwoFactorChallengeStore.getState().consume()).toEqual(payload);
    expect(useTwoFactorChallengeStore.getState().pending).toBeNull();
    expect(useTwoFactorChallengeStore.getState().consume()).toBeNull();
  });

  it("clears the challenge token immediately when clear() is called", () => {
    useTwoFactorChallengeStore.getState().setPending({
      challenge: "sensitive-token-456",
      methods: ["totp"],
      expiresIn: null,
      email: "ada@example.com",
      next: null,
    });

    useTwoFactorChallengeStore.getState().clear();
    expect(useTwoFactorChallengeStore.getState().pending).toBeNull();
    expect(useTwoFactorChallengeStore.getState().consume()).toBeNull();
  });
});
