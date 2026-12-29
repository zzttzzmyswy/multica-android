import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, parseRetryAfterMs } from "./api-error";
import { TWO_FACTOR_UNAVAILABLE } from "./schemas";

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

beforeAll(async () => {
  ({ api } = await import("./api"));
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  api.setToken(null);
});

function stubFetchJson(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  const headerMap = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    headers: {
      get: (name: string) => headerMap.get(name.toLowerCase()) ?? null,
    },
    json: async () => body,
  } as unknown as Response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sampleUser = {
  id: "user-1",
  name: "Ada",
  email: "ada@example.com",
};

const samplePasskey = {
  id: "passkey-1",
  name: "MacBook",
  created_at: "2026-06-01T10:00:00Z",
  last_used_at: null,
};

describe("parseRetryAfterMs & ApiError.retryAfterMs", () => {
  it("parses delta-seconds values including zero and surrounding whitespace", () => {
    expect(parseRetryAfterMs("120")).toBe(120_000);
    expect(parseRetryAfterMs("0")).toBe(0);
    expect(parseRetryAfterMs("  45  ")).toBe(45_000);
  });

  it("parses future HTTP-date values relative to now", () => {
    const now = Date.UTC(2026, 11, 30, 12, 0, 0);
    const future = new Date(now + 90_000).toUTCString();
    expect(parseRetryAfterMs(future, now)).toBe(90_000);
  });

  it("clamps expired HTTP-date values in the past to 0", () => {
    const now = Date.UTC(2026, 11, 30, 12, 0, 0);
    const past = new Date(now - 30_000).toUTCString();
    expect(parseRetryAfterMs(past, now)).toBe(0);
  });

  it("returns null for absent, blank, negative, fractional, or malformed headers", () => {
    expect(parseRetryAfterMs(null)).toBeNull();
    expect(parseRetryAfterMs(undefined)).toBeNull();
    expect(parseRetryAfterMs("")).toBeNull();
    expect(parseRetryAfterMs("   ")).toBeNull();
    expect(parseRetryAfterMs("-10")).toBeNull();
    expect(parseRetryAfterMs("12.5")).toBeNull();
    expect(parseRetryAfterMs("not-a-date")).toBeNull();
  });

  it("populates ApiError.retryAfterMs from HTTP Retry-After on 429 responses", async () => {
    stubFetchJson(
      { error: "too many attempts", code: "two_factor_locked" },
      429,
      { "Retry-After": "120" },
    );

    const err = await api
      .verifyTwoFactorLogin({
        challenge: "ch-1",
        method: "totp",
        code: "000000",
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).retryAfterMs).toBe(120_000);
  });
});

describe("ApiClient two-factor endpoints", () => {
  it("verifyTwoFactorLogin POSTs /auth/two-factor and returns validated session", async () => {
    const fetchMock = stubFetchJson({ token: "jwt-1", user: sampleUser });
    const session = await api.verifyTwoFactorLogin({
      challenge: "ch-1",
      method: "totp",
      code: "123456",
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.test/auth/two-factor");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      challenge: "ch-1",
      method: "totp",
      code: "123456",
    });
    expect(session.token).toBe("jwt-1");
    expect(session.user.id).toBe("user-1");
  });

  it.each([
    ["missing user", { token: "jwt-1" }],
    ["empty user id", { token: "jwt-1", user: { id: "", email: "a@b.com" } }],
    ["empty token", { token: "", user: sampleUser }],
    ["non-object", "ok"],
  ])("verifyTwoFactorLogin rejects malformed session (%s)", async (_label, body) => {
    stubFetchJson(body);
    await expect(
      api.verifyTwoFactorLogin({
        challenge: "ch-1",
        method: "totp",
        code: "123456",
      }),
    ).rejects.toThrow("Invalid sign-in response");
  });

  it("getTwoFactorStatus downgrades 404 to TWO_FACTOR_UNAVAILABLE and rethrows 500", async () => {
    stubFetchJson({ error: "not found" }, 404);
    expect(await api.getTwoFactorStatus()).toEqual(TWO_FACTOR_UNAVAILABLE);

    stubFetchJson({ error: "boom" }, 500);
    await expect(api.getTwoFactorStatus()).rejects.toBeInstanceOf(ApiError);
  });

  it("sendTwoFactorEmailCode POSTs /api/me/two-factor/email-code", async () => {
    const fetchMock = stubFetchJson({ ok: true });
    await api.sendTwoFactorEmailCode();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.test/api/me/two-factor/email-code");
    expect(init.method).toBe("POST");
  });

  it("setupTwoFactorTotp encodes email_code or second-factor proof and validates response", async () => {
    const fetchMock = stubFetchJson({
      secret: "JBSWY3DPEHPK3PXP",
      otpauth_url: "otpauth://totp/Multica:ada@example.com?secret=JBSWY3DPEHPK3PXP",
      expires_in: 900,
    });
    const res = await api.setupTwoFactorTotp({ emailCode: "123456" });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      email_code: "123456",
    });
    expect(res.secret).toBe("JBSWY3DPEHPK3PXP");

    await api.setupTwoFactorTotp({
      method: "recovery_code",
      code: "AAAA-BBBB-CCCC-DDDD",
    });
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      method: "recovery_code",
      code: "AAAA-BBBB-CCCC-DDDD",
    });

    stubFetchJson({ secret: "" });
    await expect(
      api.setupTwoFactorTotp({ emailCode: "123456" }),
    ).rejects.toThrow("Invalid two-step verification setup response");
  });

  it("confirmTwoFactorTotp handles first-time codes and empty list when already enabled", async () => {
    stubFetchJson({ recovery_codes: ["AAAA-BBBB", "CCCC-DDDD"] });
    expect(await api.confirmTwoFactorTotp("654321")).toEqual([
      "AAAA-BBBB",
      "CCCC-DDDD",
    ]);

    stubFetchJson({});
    expect(await api.confirmTwoFactorTotp("654321")).toEqual([]);

    stubFetchJson({ recovery_codes: [123] });
    await expect(api.confirmTwoFactorTotp("654321")).rejects.toThrow(
      "Invalid recovery codes response",
    );
  });

  it("renameTwoFactorPasskey URL-encodes id and validates response", async () => {
    const fetchMock = stubFetchJson({ ...samplePasskey, name: "Work" });
    const res = await api.renameTwoFactorPasskey("pk/1", "Work");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.test/api/me/two-factor/passkeys/pk%2F1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ name: "Work" });
    expect(res.name).toBe("Work");
  });

  it("removeTwoFactorTotp & removeTwoFactorPasskey return status or null on unreadable body", async () => {
    const after = {
      available: true,
      enabled: true,
      totp_enabled: false,
      passkeys: [samplePasskey],
    };
    stubFetchJson(after);
    expect(
      await api.removeTwoFactorTotp({ method: "totp", code: "123456" }),
    ).toMatchObject(after);

    stubFetchJson("ok");
    expect(
      await api.removeTwoFactorPasskey("pk-1", {
        method: "recovery_code",
        code: "AAAA-BBBB",
      }),
    ).toBeNull();
  });

  it("regenerateTwoFactorRecoveryCodes requires at least one string code", async () => {
    stubFetchJson({ recovery_codes: ["AAAA-BBBB"] });
    expect(
      await api.regenerateTwoFactorRecoveryCodes({
        method: "totp",
        code: "123456",
      }),
    ).toEqual(["AAAA-BBBB"]);

    stubFetchJson({ recovery_codes: [] });
    await expect(
      api.regenerateTwoFactorRecoveryCodes({ method: "totp", code: "123456" }),
    ).rejects.toThrow("Invalid recovery codes response");
  });

  it("disableTwoFactor falls back to TWO_FACTOR_TURNED_OFF when body is unreadable", async () => {
    stubFetchJson("ok");
    expect(
      await api.disableTwoFactor({ method: "totp", code: "123456" }),
    ).toMatchObject({
      available: true,
      enabled: false,
      totp_enabled: false,
      passkeys: [],
    });
  });
});

describe("ApiClient account deletion endpoints", () => {
  it("getAccountDeletionPreflight GETs /api/me/deletion/preflight and degrades safely on drift", async () => {
    const fetchMock = stubFetchJson({
      email: "ada@example.com",
      can_delete: true,
      blockers: [],
      workspaces_to_delete: [
        { id: "ws-1", name: "Solo", slug: "solo", role: "owner", member_count: 1 },
      ],
      workspaces_to_leave: [],
    });
    const res = await api.getAccountDeletionPreflight();
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.test/api/me/deletion/preflight",
    );
    expect(res.can_delete).toBe(true);
    expect(res.workspaces_to_delete).toHaveLength(1);

    stubFetchJson("malformed");
    const fallback = await api.getAccountDeletionPreflight();
    expect(fallback.can_delete).toBe(false);
  });

  it("sendAccountDeletionCode & deleteAccount POST exact payloads", async () => {
    const fetchMock = stubFetchJson({ ok: true });
    await api.sendAccountDeletionCode("ada@example.com");
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.test/api/me/deletion/code",
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      email: "ada@example.com",
    });

    await api.deleteAccount({
      email: "ada@example.com",
      code: "123456",
      workspace_ids_to_delete: ["ws-1"],
    });
    expect(fetchMock.mock.calls[1]![0]).toBe("https://api.test/api/me/deletion");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      email: "ada@example.com",
      code: "123456",
      workspace_ids_to_delete: ["ws-1"],
    });
  });
});
