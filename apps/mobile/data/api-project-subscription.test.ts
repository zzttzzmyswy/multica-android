/**
 * Project subscription API contract (iteration 303).
 *
 * Four things here are load-bearing and none of them is visible to a type
 * check:
 *
 *   1. the READ degrades to `{subscribed:false}` on a body it cannot parse —
 *      it must not throw, because the detail page renders regardless;
 *   2. the WRITES pick `PUT` for "subscribe" and `DELETE` for "unsubscribe",
 *      from the DESIRED state rather than from a flip;
 *   3. a write whose body cannot be parsed THROWS — reporting success would
 *      stop the member from watching for notifications that are not coming;
 *   4. a write whose echoed state disagrees with the verb THROWS for the same
 *      reason, and this is the case a happy-path test never reaches.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

type ApiClient = typeof import("./api").api;
let api: ApiClient;
let ApiErrorClass: typeof import("./api").ApiError;

const fetchSpy = () =>
  vi.spyOn(api as unknown as { fetch: () => Promise<unknown> }, "fetch");

beforeAll(async () => {
  ({ api, ApiError: ApiErrorClass } = await import("./api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("getProjectSubscription", () => {
  it("GETs /api/projects/:id/subscription and forwards the abort signal", async () => {
    const spy = fetchSpy().mockResolvedValue({ subscribed: true });
    const signal = new AbortController().signal;
    const res = await api.getProjectSubscription("p-1", { signal });
    expect(spy).toHaveBeenCalledWith("/api/projects/p-1/subscription", {
      signal,
    });
    expect(res.subscribed).toBe(true);
  });

  it("degrades to {subscribed:false} on a body it cannot parse", async () => {
    // A read that throws would take the whole detail page down over a menu
    // entry. The fallback is deliberate; the CALLER is responsible for
    // reading the fallback as "unknown" (lib/project-subscription-known.ts),
    // and this test pins only the non-throwing half.
    fetchSpy().mockResolvedValue({ subscribed: "yes" });
    const res = await api.getProjectSubscription("p-1");
    expect(res.subscribed).toBe(false);
  });

  it("degrades on a null body without throwing", async () => {
    fetchSpy().mockResolvedValue(null);
    await expect(api.getProjectSubscription("p-1")).resolves.toEqual({
      subscribed: false,
    });
  });
});

describe("setProjectSubscription", () => {
  it("PUTs when subscribing", async () => {
    const spy = fetchSpy().mockResolvedValue({ subscribed: true });
    const res = await api.setProjectSubscription("p-1", true);
    expect(spy).toHaveBeenCalledWith("/api/projects/p-1/subscription", {
      method: "PUT",
    });
    expect(res.subscribed).toBe(true);
  });

  it("DELETEs when unsubscribing", async () => {
    // A toggle implemented as "always POST" or "always PUT with a body flag"
    // would be a different endpoint contract entirely; the server exposes two
    // verbs (project_subscriber.go:57-90).
    const spy = fetchSpy().mockResolvedValue({ subscribed: false });
    const res = await api.setProjectSubscription("p-1", false);
    expect(spy).toHaveBeenCalledWith("/api/projects/p-1/subscription", {
      method: "DELETE",
    });
    expect(res.subscribed).toBe(false);
  });

  it("throws rather than reporting a subscription it could not read back", async () => {
    fetchSpy().mockResolvedValue({});
    await expect(api.setProjectSubscription("p-1", true)).rejects.toBeInstanceOf(
      ApiErrorClass,
    );
  });

  it("throws when the server echoes the opposite of the verb we sent", async () => {
    // The verb did not take (or the server is behind a proxy that dropped the
    // method). Claiming success would tell the member they will be notified
    // about a project they are not subscribed to.
    fetchSpy().mockResolvedValue({ subscribed: false });
    await expect(
      api.setProjectSubscription("p-1", true),
    ).rejects.toThrow(/not applied/i);
  });

  it("throws when an unsubscribe is echoed as still subscribed", async () => {
    fetchSpy().mockResolvedValue({ subscribed: true });
    await expect(
      api.setProjectSubscription("p-1", false),
    ).rejects.toThrow(/not applied/i);
  });

  it("does not swallow the server's refusal message", async () => {
    // The 403 an agent actor gets is the sentence the alert shows
    // ("agents cannot subscribe to projects"); replacing it with a generic
    // line would leave the member unable to tell permission from network.
    fetchSpy().mockRejectedValue(
      new ApiErrorClass("agents cannot subscribe to projects", 403),
    );
    await expect(
      api.setProjectSubscription("p-1", true),
    ).rejects.toThrow("agents cannot subscribe to projects");
  });
});
