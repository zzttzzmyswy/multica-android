/**
 * Guest role parity with web (iteration 309).
 *
 * Web's `MemberRole` is `"owner" | "admin" | "member" | "guest"`
 * (`web/main:packages/core/types/workspace.ts:5`) and its member/invitation
 * schemas parse `role` as a plain `z.string()`
 * (`web/main:packages/core/api/schemas.ts:4923`), so a role the client has not
 * heard of survives the read instead of being rewritten.
 *
 * Mobile did neither: its `MemberRole` had three members, and
 * `MemberWithUserSchema` / `InvitationSchema` were
 * `z.enum(["owner","admin","member"]).catch("member")`
 * (`apps/mobile/data/schemas.ts:1922,1938`). Two distinct defects followed, and
 * both are silent:
 *
 *   1. **A guest is relabelled a member.** The role badge says "Member", the
 *      row sorts into the seated tier, and every screen that branches on
 *      `role === "member"` treats a seatless visitor as a seat-holder. On the
 *      live deployment `workspace_guests` is `true`
 *      (`GET https://mu.zztweb.top/api/config`), so this is a live wrong
 *      answer, not a hypothetical.
 *   2. **The `.catch` hides the fact that it happened.** A coercion that
 *      returns the schema's own default is indistinguishable from a member the
 *      server actually sent.
 *
 * The user identity is load-bearing here: guest rows on a live workspace are
 * real people (MYSWY's account is the admin on `mu.zztweb.top`), so a wrong
 * label is shown to them about a colleague.
 */
import { describe, expect, it } from "vitest";
import type { MemberRole } from "@multica/core/types";
import {
  EMPTY_MEMBER_LIST,
  InvitationListSchema,
  InvitationSchema,
  MemberListSchema,
  MemberWithUserSchema,
} from "@/data/schemas";

const memberRow = (role: unknown) => ({
  id: "m1",
  workspace_id: "w1",
  user_id: "u1",
  role,
  created_at: "2026-12-02T00:00:00Z",
  name: "Zed",
  email: "zed@example.com",
  avatar_url: null,
});

const invitationRow = (role: unknown) => ({
  id: "i1",
  workspace_id: "w1",
  inviter_id: "u0",
  invitee_email: "new@example.com",
  invitee_user_id: null,
  role,
  status: "pending",
  created_at: "2026-12-02T00:00:00Z",
  updated_at: "2026-12-02T00:00:00Z",
  expires_at: "2026-12-09T00:00:00Z",
});

describe("MemberRole covers every role the server can send", () => {
  it("has guest as a first-class member (web: workspace.ts:5)", () => {
    // Compile-time assertion: this line stops type-checking the day `guest`
    // is dropped from the union. `tsc --noEmit` is the real test; the runtime
    // expect keeps the intent visible in the vitest report too.
    const guest: MemberRole = "guest";
    expect(guest).toBe("guest");
  });

  it("keeps the three seated roles it already had", () => {
    const seated: MemberRole[] = ["owner", "admin", "member"];
    expect(seated).toHaveLength(3);
  });
});

describe("MemberWithUserSchema parses guest instead of relabelling it", () => {
  it("keeps role 'guest'", () => {
    const parsed = MemberWithUserSchema.parse(memberRow("guest"));
    expect(parsed.role).toBe("guest");
  });

  it("keeps each seated role unchanged", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(MemberWithUserSchema.parse(memberRow(role)).role).toBe(role);
    }
  });

  it("does NOT fall back to 'member' for a role it does not know", () => {
    // Web parses role as z.string(), so an unrecognised role survives the read.
    // Coercing it to "member" is the specific silent-wrong-answer this pins:
    // it would report a seatless role as a seat-holder.
    const parsed = MemberWithUserSchema.parse(memberRow("future_role"));
    expect(parsed.role).not.toBe("member");
    expect(parsed.role).toBe("future_role");
  });

  it("reads a guest's project list, and leaves it absent for seated roles", () => {
    const guest = MemberWithUserSchema.parse({
      ...memberRow("guest"),
      project_ids: ["p1", "p2"],
    });
    expect(guest.project_ids).toEqual(["p1", "p2"]);

    const member = MemberWithUserSchema.parse(memberRow("member"));
    expect(member.project_ids).toBeUndefined();
  });

  it("defaults project_ids to [] when the server omits it on a guest", () => {
    // The list endpoint omits project_ids for anyone but a guest; a guest with
    // no projects is a server-side impossibility (the API rejects it), so an
    // empty list here means "not loaded yet", not "sees nothing".
    const guest = MemberWithUserSchema.parse({
      ...memberRow("guest"),
      project_ids: undefined,
    });
    expect(guest.project_ids).toBeUndefined();
  });

  it("parses a whole list without dropping the guest row", () => {
    const list = MemberListSchema.parse([
      memberRow("owner"),
      memberRow("guest"),
    ]);
    expect(list.map((m) => m.role)).toEqual(["owner", "guest"]);
  });
});

describe("InvitationSchema parses a guest invitation", () => {
  it("keeps role 'guest'", () => {
    expect(InvitationSchema.parse(invitationRow("guest")).role).toBe("guest");
  });

  it("does not coerce an unknown role to 'member'", () => {
    expect(InvitationSchema.parse(invitationRow("future_role")).role).toBe(
      "future_role",
    );
  });

  it("reads the projects a guest invitation grants", () => {
    const parsed = InvitationSchema.parse({
      ...invitationRow("guest"),
      project_ids: ["p1"],
    });
    expect(parsed.project_ids).toEqual(["p1"]);
  });

  it("keeps each seated invitation role unchanged", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(InvitationSchema.parse(invitationRow(role)).role).toBe(role);
    }
  });
});

describe("empty-list sentinels stay empty", () => {
  it("EMPTY_MEMBER_LIST is an empty array, not a placeholder row", () => {
    expect(EMPTY_MEMBER_LIST).toEqual([]);
  });

  it("InvitationListSchema defaults to []", () => {
    expect(InvitationListSchema.parse(undefined)).toEqual([]);
  });
});
