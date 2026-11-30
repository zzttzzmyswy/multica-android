import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// ApiClient pulls in native modules at module scope; the Node vitest lane stubs
// them so the import chain resolves.
process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));
vi.mock("expo-file-system/legacy", () => ({ createDownloadResumable: vi.fn() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

type ApiClient = typeof import("./api").api;
let api: ApiClient;

beforeAll(async () => {
  ({ api } = await import("./api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

/**
 * Iteration 305 — the 401 sign-out hook must only fire for requests that
 * actually carried a credential.
 *
 * Measured on device: opening a share link on a fresh install, the public
 * preview fetched correctly (200) and the page was then replaced by the sign-in
 * screen. The cause was `/api/auth/refresh` — which every cold start fires,
 * before any token exists — getting a 401 for "missing authorization" and
 * running the global sign-out + navigate. A request that sent no token cannot
 * have had a session expire; treating it as one logs the user out of a session
 * they never had.
 */
function mockResponse(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => body,
  } as unknown as Response;
}

describe("onUnauthorized only fires when a credential was sent", () => {
  it("does NOT sign out on a 401 for an anonymous request", async () => {
    const onUnauthorized = vi.fn();
    api.setToken(null);
    api.setOptions({ onUnauthorized });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(401, {
      error: "missing authorization",
    })));

    await expect(api.refreshSession()).rejects.toThrow(/missing authorization/);

    // The pre-fix behaviour: this fired, cleared the token and navigated to
    // /login, ejecting a visitor who was never signed in.
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("DOES sign out on a 401 for a request that carried a token", async () => {
    const onUnauthorized = vi.fn();
    api.setToken("expired-token");
    api.setOptions({ onUnauthorized });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(401, {
      error: "token expired",
    })));

    await expect(api.getMe()).rejects.toThrow(/token expired/);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("leaves the public share-link preview callable while signed out", async () => {
    const onUnauthorized = vi.fn();
    api.setToken(null);
    api.setOptions({ onUnauthorized });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(mockResponse(200, {
      workspace_name: "MYSWY",
      workspace_slug: "myswy",
      role: "member",
    })));

    const info = await api.getShareLinkInfo("abc");

    expect(info.workspace_slug).toBe("myswy");
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
