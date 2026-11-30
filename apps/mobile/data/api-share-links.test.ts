import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// ApiClient pulls in native modules at module scope; the Node vitest lane
// stubs them so the import chain resolves (same chain as
// api-workspace-wakeups.test.ts). `api` is imported dynamically because static
// ESM imports hoist above these mocks.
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

const fetchSpy = () =>
  vi.spyOn(
    api as unknown as {
      fetch: (path: string, init?: unknown) => Promise<unknown>;
    },
    "fetch",
  );

beforeAll(async () => {
  ({ api } = await import("./api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
});

/**
 * Iteration 305 — the five share-link endpoints.
 *
 * These pin what actually leaves the phone, because the failures that matter
 * here are wire-shaped, not rendering-shaped:
 *
 *   - `expires_in` is HOURS. Sending days mints a link that dies overnight and
 *     nothing on screen says so.
 *   - the public preview must be callable with no token — that is the whole
 *     reason it exists.
 *   - `join` carries the code in the BODY (there is no workspace to scope the
 *     path to yet).
 *
 * Response bodies are copied from the live deployment's handler shapes
 * (`server/internal/handler/share_link.go`, v0.13.0-myswy.1) rather than
 * invented ones.
 */

/** A row shaped like `ShareLinkResponse` on the live server. */
function liveShareLink(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "6a3f1b8e-0000-4000-8000-000000000001",
    workspace_id: "11111111-1111-4111-8111-111111111111",
    code: "9f2c4d6e8a0b1c2d3e4f5a6b",
    created_by: "22222222-2222-4222-8222-222222222222",
    role: "member",
    expires_at: "2026-12-07T12:00:00Z",
    max_uses: null,
    use_count: 3,
    is_active: true,
    created_at: "2026-11-30T12:00:00Z",
    creator_name: "MYSWY",
    ...over,
  };
}

describe("listShareLinks", () => {
  it("GETs the workspace-scoped admin route and parses the rows", async () => {
    const spy = fetchSpy().mockResolvedValue([liveShareLink()]);

    const rows = await api.listShareLinks("ws-1");

    expect(spy.mock.calls[0][0]).toBe("/api/workspaces/ws-1/share-links");
    expect(rows).toHaveLength(1);
    expect(rows[0].code).toBe("9f2c4d6e8a0b1c2d3e4f5a6b");
    // `max_uses: null` is "unlimited" and must survive parsing as null, not 0.
    expect(rows[0].max_uses).toBeNull();
  });

  it("degrades to an empty list on an unreadable body instead of throwing", async () => {
    fetchSpy().mockResolvedValue({ nope: true });

    await expect(api.listShareLinks("ws-1")).resolves.toEqual([]);
  });

  it("keeps an unknown role as the raw string", async () => {
    // The server stores whatever the row holds; `guest` already exists behind
    // a flag. Narrowing here would relabel a guest link as a member one.
    fetchSpy().mockResolvedValue([liveShareLink({ role: "guest" })]);

    const rows = await api.listShareLinks("ws-1");

    expect(rows[0].role).toBe("guest");
  });
});

describe("createShareLink", () => {
  it("POSTs to the workspace route and forwards expires_in verbatim (hours)", async () => {
    const spy = fetchSpy().mockResolvedValue(liveShareLink());

    await api.createShareLink("ws-1", { role: "admin", expires_in: 168 });

    const [path, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/workspaces/ws-1/share-links");
    expect(init.method).toBe("POST");
    // 168 HOURS (7 days), which is what web sends. Sending 7 here would mint a
    // link that expires the same evening, with nothing on screen saying so.
    expect(JSON.parse(String(init.body))).toEqual({
      role: "admin",
      expires_in: 168,
    });
  });

  it("omits expires_in entirely for a never-expiring link", async () => {
    const spy = fetchSpy().mockResolvedValue(liveShareLink());

    await api.createShareLink("ws-1", { role: "member" });

    const init = spy.mock.calls[0][1] as RequestInit;
    // An explicit `undefined` would serialize away too, but the key must not
    // be present at all: the server reads absence as "no expiry" and would
    // reject 0.
    expect(JSON.parse(String(init.body))).toEqual({ role: "member" });
  });

  it("surfaces the server's refusal instead of a fallback row", async () => {
    // Write path goes raw on purpose: a 400 ("expires_in must be between 1 and
    // N hours") has to reach the dialog, not become an empty object that looks
    // like a created link.
    fetchSpy().mockRejectedValue(
      Object.assign(new Error("expires_in must be between 1 and 2562047 hours"), {
        status: 400,
      }),
    );

    await expect(
      api.createShareLink("ws-1", { expires_in: 0 }),
    ).rejects.toThrow(/expires_in must be between/);
  });
});

describe("revokeShareLink", () => {
  it("DELETEs the link and accepts the 204 (undefined) body", async () => {
    const spy = fetchSpy().mockResolvedValue(undefined);

    await expect(api.revokeShareLink("ws-1", "link-9")).resolves.toBeUndefined();

    const [path, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/workspaces/ws-1/share-links/link-9");
    expect(init.method).toBe("DELETE");
  });
});

describe("getShareLinkInfo", () => {
  it("calls the PUBLIC route with no workspace context", async () => {
    const spy = fetchSpy().mockResolvedValue({
      workspace_name: "MYSWY",
      workspace_slug: "myswy",
      creator_name: "MYSWY",
      role: "member",
    });

    const info = await api.getShareLinkInfo("9f2c4d6e");

    // Path-shaped, not body- or header-scoped: a visitor with no membership
    // has no workspace to name. This endpoint is mounted outside the
    // authenticated group precisely so it works before login.
    expect(spy.mock.calls[0][0]).toBe("/api/share-links/9f2c4d6e");
    expect(info.workspace_slug).toBe("myswy");
  });

  it("percent-encodes the code so a slash cannot rewrite the path", async () => {
    const spy = fetchSpy().mockResolvedValue({ workspace_slug: "x" });

    await api.getShareLinkInfo("a/b");

    expect(spy.mock.calls[0][0]).toBe("/api/share-links/a%2Fb");
  });

  it("leaves workspace_name empty when the body is unreadable", async () => {
    // The landing page branches on `workspace_name === ""` to show "we could
    // not load this invite". A plausible-looking default here would invite the
    // user into a workspace with no name.
    fetchSpy().mockResolvedValue(null);

    const info = await api.getShareLinkInfo("abc");

    expect(info.workspace_name).toBe("");
    expect(info.workspace_slug).toBe("");
  });
});

describe("joinByShareLink", () => {
  it("POSTs the code in the BODY to the user-scoped route", async () => {
    const spy = fetchSpy().mockResolvedValue({
      member: {
        id: "m-1",
        workspace_id: "ws-1",
        user_id: "u-1",
        role: "member",
        created_at: "2026-11-30T12:00:00Z",
        name: "MYSWY",
        email: "a@b.c",
        avatar_url: null,
      },
      workspace_id: "ws-1",
      workspace_slug: "myswy",
    });

    const result = await api.joinByShareLink("9f2c4d6e");

    const [path, init] = spy.mock.calls[0] as [string, RequestInit];
    // No workspace segment exists in this path on purpose: the caller is not a
    // member yet, so there is nothing to scope it to.
    expect(path).toBe("/api/share-links/join");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ code: "9f2c4d6e" });
    expect(result.workspace_slug).toBe("myswy");
  });

  it("reports an unreadable success body as an empty slug, not a guess", async () => {
    fetchSpy().mockResolvedValue({});

    const result = await api.joinByShareLink("abc");

    // `workspace_slug === ""` is the signal the landing page uses to refuse
    // navigation — `//inbox` is a dead route.
    expect(result.workspace_slug).toBe("");
    expect(result.member.id).toBe("");
  });

  it("lets a 409 already-a-member refusal reach the caller", async () => {
    // Deliberately NOT swallowed: the landing page decides that this means
    // success (navigate into the workspace), and it can only decide that if it
    // sees the failure.
    fetchSpy().mockRejectedValue(
      Object.assign(new Error("you are already a member of this workspace"), {
        status: 409,
      }),
    );

    await expect(api.joinByShareLink("abc")).rejects.toThrow(/already a member/);
  });
});

describe("share-link schemas: drift tolerance", () => {
  it("defaults a row missing the optional numeric fields", async () => {
    // An older backend without `max_uses` in the response must not blank the
    // whole list — the row still renders, showing "unlimited".
    fetchSpy().mockResolvedValue([
      { id: "l-1", code: "c", role: "member", created_at: "2026-11-30T00:00:00Z" },
    ]);

    const rows = await api.listShareLinks("ws-1");

    expect(rows).toHaveLength(1);
    expect(rows[0].max_uses).toBeNull();
    expect(rows[0].use_count).toBe(0);
    expect(rows[0].expires_at).toBeNull();
  });
});
