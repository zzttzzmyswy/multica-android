/**
 * `X-Client-Capabilities: workspace-guests-v1` on the member and invitation
 * reads (iteration 309).
 *
 * The server hides guest rows from clients that do not advertise this token:
 *
 * ```go
 * // web/main:server/internal/handler/workspace.go:733
 * func clientRendersGuestRole(r *http.Request) bool {
 *     return requestHasClientCapability(r, protocol.AppCapabilityWorkspaceGuestsV1)
 * }
 * ```
 *
 * The gate exists because a client released before guests has a role table with
 * no `guest` entry and crashes on one; web therefore sends the token from
 * `packages/core/api/client.ts:923`. Mobile never sent it, so on the live
 * deployment (`workspace_guests: true`) every guest was **absent from the
 * members list** — the person simply did not appear on the phone, which is a
 * worse failure than the relabelling pinned in `guest-role.test.ts`: you cannot
 * see, let alone manage, someone the list never returned.
 *
 * Asserts the header that actually goes on the wire (spying on `api.fetch`),
 * not the presence of a string in the source. Same native-module stubs as the
 * neighbouring `data/api-*.test.ts` files — the Node vitest lane has no RN.
 */
process.env.EXPO_PUBLIC_API_URL = "https://api.test";

import { describe, expect, it, vi } from "vitest";
import { WORKSPACE_GUESTS_CAPABILITY } from "@/lib/guest-capability";

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: {
    document: { uri: "file:///doc" },
    cache: { uri: "file:///cache" },
  },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

const WORKSPACE_ID = "11111111-1111-1111-1111-111111111111";

type FetchCall = [path: string, init?: RequestInit];

let api: typeof import("@/data/api").api;

/** Spy on the private `fetch` every public method funnels through. */
function fetchSpy() {
  return vi.spyOn(
    api as unknown as {
      fetch: (path: string, init?: RequestInit) => Promise<unknown>;
    },
    "fetch",
  );
}

function lastCall(spy: ReturnType<typeof fetchSpy>): FetchCall {
  const calls = spy.mock.calls as unknown as FetchCall[];
  return calls[calls.length - 1];
}

describe("the capability token matches the server's literal", () => {
  it("is the exact string protocol.AppCapabilityWorkspaceGuestsV1 carries", () => {
    // server/pkg/protocol/messages.go:126 — the server compares strings, so a
    // typo here silently reverts to hiding guests.
    expect(WORKSPACE_GUESTS_CAPABILITY).toBe("workspace-guests-v1");
  });

  it("is a different token from the chat draft-restore one", () => {
    // Capabilities are comma-joined and the server checks for a token's
    // presence; reusing one token for two features would claim support for a
    // shape this client may not draw.
    expect(WORKSPACE_GUESTS_CAPABILITY).not.toBe("chat-draft-restore-v1");
  });
});

describe("member reads advertise that this client renders guest rows", () => {
  it("listMembers sends workspace-guests-v1", async () => {
    const spy = fetchSpy().mockResolvedValue([]);
    await api.listMembers(WORKSPACE_ID);
    const [path, init] = lastCall(spy);
    expect(path).toContain("/members");
    const caps = (init?.headers as Record<string, string>)[
      "X-Client-Capabilities"
    ];
    expect(caps?.split(",").map((t) => t.trim())).toContain(
      WORKSPACE_GUESTS_CAPABILITY,
    );
  });

  it("listWorkspaceInvitations sends workspace-guests-v1", async () => {
    const spy = fetchSpy().mockResolvedValue([]);
    await api.listWorkspaceInvitations(WORKSPACE_ID);
    const [path, init] = lastCall(spy);
    expect(path).toContain("/invitations");
    const caps = (init?.headers as Record<string, string>)[
      "X-Client-Capabilities"
    ];
    expect(caps?.split(",").map((t) => t.trim())).toContain(
      WORKSPACE_GUESTS_CAPABILITY,
    );
  });

  it("keeps the read a plain GET with no body", async () => {
    // The token must not turn a read into a write; `fetch` defaults the method,
    // so an accidental `method` here would be a real difference on the wire.
    const spy = fetchSpy().mockResolvedValue([]);
    await api.listMembers(WORKSPACE_ID);
    const [, init] = lastCall(spy);
    expect(init?.method).toBeUndefined();
    expect(init?.body).toBeUndefined();
  });
});

describe("a guest row survives the read intact", () => {
  it("listMembers returns role 'guest' and its projects", async () => {
    fetchSpy().mockResolvedValue([
      {
        id: "m1",
        workspace_id: WORKSPACE_ID,
        user_id: "u1",
        role: "guest",
        created_at: "2026-12-02T00:00:00Z",
        name: "Zed",
        email: "zed@example.com",
        avatar_url: null,
        project_ids: ["p1"],
      },
    ]);
    const rows = await api.listMembers(WORKSPACE_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe("guest");
    expect(rows[0].project_ids).toEqual(["p1"]);
  });

  it("listWorkspaceInvitations returns role 'guest'", async () => {
    fetchSpy().mockResolvedValue([
      {
        id: "i1",
        workspace_id: WORKSPACE_ID,
        inviter_id: "u0",
        invitee_email: "new@example.com",
        role: "guest",
        status: "pending",
        project_ids: ["p1"],
      },
    ]);
    const rows = await api.listWorkspaceInvitations(WORKSPACE_ID);
    expect(rows[0].role).toBe("guest");
    expect(rows[0].project_ids).toEqual(["p1"]);
  });
});

describe("other reads are not affected", () => {
  it("leaves an unrelated endpoint without the guest token", async () => {
    // Scoped on purpose: the token says "this client can render a guest role",
    // and only member/invitation lists gate on it. Sending it everywhere would
    // advertise a claim on endpoints that never asked.
    const spy = fetchSpy().mockResolvedValue({ entries: [] });
    await api.getAssigneeFrequency().catch(() => undefined);
    const [, init] = lastCall(spy);
    const caps = (init?.headers as Record<string, string> | undefined)?.[
      "X-Client-Capabilities"
    ];
    expect(caps ?? "").not.toContain(WORKSPACE_GUESTS_CAPABILITY);
  });
});

// `api` is imported once for the whole file: the module builds a singleton at
// import time, and re-importing per test would re-run its side effects.
const mod = await import("@/data/api");
api = mod.api;
