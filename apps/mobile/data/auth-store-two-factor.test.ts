import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTwoFactorChallengeStore } from "./stores/two-factor-challenge-store";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

const secureMocks = {
  setToken: vi.fn().mockResolvedValue(undefined),
  getToken: vi.fn().mockResolvedValue(null),
  clearToken: vi.fn().mockResolvedValue(undefined),
};

const diskMocks = {
  clearDiskCache: vi.fn(),
  readSessionSnapshotSync: vi.fn().mockReturnValue(null),
  writeSessionSnapshot: vi.fn(),
};

vi.mock("./secure-storage", () => secureMocks);
vi.mock("./disk-cache", () => diskMocks);
vi.mock("@/lib/native-notifications", () => ({
  clearNativeNotificationSession: vi.fn().mockResolvedValue(undefined),
}));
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

let api: typeof import("./api").api;
let useAuthStore: typeof import("./auth-store").useAuthStore;

beforeAll(async () => {
  ({ api } = await import("./api"));
  ({ useAuthStore } = await import("./auth-store"));
});

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: null, isLoading: false });
  useTwoFactorChallengeStore.getState().clear();
  api.setToken(null);
});

describe("auth-store.verifyTwoFactorLogin", () => {
  it("persists token, updates user & snapshot, and clears pending 2FA challenge on success", async () => {
    const user = {
      id: "user-1",
      name: "Ada",
      email: "ada@example.com",
      avatar_url: null,
      onboarded_at: null,
      onboarding_questionnaire: {},
      starter_content_state: null,
      language: null,
      profile_description: "",
      timezone: null,
      created_at: "",
      updated_at: "",
    };
    const apiSpy = vi
      .spyOn(api, "verifyTwoFactorLogin")
      .mockResolvedValue({ token: "jwt-2fa", user });

    useTwoFactorChallengeStore.getState().setPending({
      challenge: "ch-1",
      methods: ["totp", "recovery_code"],
      expiresIn: 600,
      email: "ada@example.com",
      next: null,
    });

    const returned = await useAuthStore.getState().verifyTwoFactorLogin({
      challenge: "ch-1",
      method: "totp",
      code: "123456",
    });

    expect(apiSpy).toHaveBeenCalledWith({
      challenge: "ch-1",
      method: "totp",
      code: "123456",
    });
    expect(returned).toEqual(user);
    expect(secureMocks.setToken).toHaveBeenCalledWith("jwt-2fa");
    expect(api.hasToken()).toBe(true);
    expect(useAuthStore.getState().user).toEqual(user);
    expect(diskMocks.writeSessionSnapshot).toHaveBeenCalledWith(
      "https://api.test",
      { user },
    );
    expect(useTwoFactorChallengeStore.getState().pending).toBeNull();
  });

  it("leaves session untouched when verifyTwoFactorLogin rejects", async () => {
    vi.spyOn(api, "verifyTwoFactorLogin").mockRejectedValue(
      new Error("invalid_code"),
    );

    await expect(
      useAuthStore.getState().verifyTwoFactorLogin({
        challenge: "ch-1",
        method: "totp",
        code: "000000",
      }),
    ).rejects.toThrow("invalid_code");

    expect(secureMocks.setToken).not.toHaveBeenCalled();
    expect(api.hasToken()).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("clears pending 2FA challenge on logout", async () => {
    useTwoFactorChallengeStore.getState().setPending({
      challenge: "ch-2",
      methods: ["totp"],
      expiresIn: 600,
      email: "ada@example.com",
      next: null,
    });

    await useAuthStore.getState().logout();
    expect(useTwoFactorChallengeStore.getState().pending).toBeNull();
  });
});
