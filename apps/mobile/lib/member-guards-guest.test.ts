/**
 * The guest role in the member-management guards (iteration 309).
 *
 * Three decisions come from web's `MemberRow`/`MembersTab`
 * (`web/main:packages/views/settings/components/members-tab.tsx`) and each one
 * is a place a phone user can get stuck or mis-billed if it is wrong:
 *
 *   1. **Who may be offered `guest`** — only when the deployment offers guests
 *      (`workspace_guests`, live: true), or the row already is one, so an
 *      existing guest can still be moved off the role.
 *   2. **A guest cannot become an owner in one step** — promotion takes the
 *      seat the guest gave up, and web refuses the combination outright.
 *   3. **What a role change costs** — promoting a guest takes a seat, demoting
 *      a member frees one. Silent on the server, invisible on a phone, and
 *      billing-relevant.
 */
import { describe, expect, it } from "vitest";
import {
  canManageRole,
  memberManageGuards,
  roleChangeOptions,
  roleNeedsProjects,
  seatChangeHint,
} from "@/lib/member-guards";

describe("roleChangeOptions offers guest only when it can be used", () => {
  it("hides guest when the deployment does not offer guests", () => {
    expect(roleChangeOptions({ canManageOwners: true })).toEqual([
      "owner",
      "admin",
      "member",
    ]);
  });

  it("offers guest when the deployment does", () => {
    expect(
      roleChangeOptions({ canManageOwners: true, guestsEnabled: true }),
    ).toEqual(["owner", "admin", "member", "guest"]);
  });

  it("keeps guest visible for an existing guest even when guests are off", () => {
    // Otherwise an admin could never move an existing guest back to member —
    // the role it currently holds would be the one option missing from the
    // list (web: `role !== "guest" || guestsEnabled || isGuest`).
    const options = roleChangeOptions({
      canManageOwners: true,
      guestsEnabled: false,
      targetIsGuest: true,
    });
    expect(options).toContain("guest");
  });

  it("never offers owner to a guest target, even for an owner actor", () => {
    // Promotion takes a seat; web makes the caller go through `member`.
    const options = roleChangeOptions({
      canManageOwners: true,
      guestsEnabled: true,
      targetIsGuest: true,
    });
    expect(options).not.toContain("owner");
    expect(options).toEqual(["admin", "member", "guest"]);
  });

  it("still hides owner from a non-owner actor on a non-guest target", () => {
    expect(
      roleChangeOptions({ canManageOwners: false, guestsEnabled: true }),
    ).toEqual(["admin", "member", "guest"]);
  });
});

describe("seatChangeHint states what the change costs", () => {
  it("says a guest promoted to member takes a seat", () => {
    expect(seatChangeHint({ from: "guest", to: "member" })).toBe("takes-seat");
  });

  it("says a guest promoted to admin takes a seat", () => {
    expect(seatChangeHint({ from: "guest", to: "admin" })).toBe("takes-seat");
  });

  it("says a member demoted to guest frees a seat", () => {
    expect(seatChangeHint({ from: "member", to: "guest" })).toBe("frees-seat");
  });

  it("says an admin demoted to guest frees a seat", () => {
    expect(seatChangeHint({ from: "admin", to: "guest" })).toBe("frees-seat");
  });

  it("is silent between two seated roles", () => {
    expect(seatChangeHint({ from: "member", to: "admin" })).toBeNull();
    expect(seatChangeHint({ from: "admin", to: "member" })).toBeNull();
  });

  it("is silent between two guest-ish states", () => {
    expect(seatChangeHint({ from: "guest", to: "guest" })).toBeNull();
  });
});

describe("roleNeedsProjects gates the write the server would reject", () => {
  it("requires projects for guest", () => {
    // server/internal/handler/guest.go parseGuestProjectIDs:
    // "a guest needs at least one project" (400).
    expect(roleNeedsProjects("guest")).toBe(true);
  });

  it("does not require projects for the seated roles", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(roleNeedsProjects(role)).toBe(false);
    }
  });
});

describe("a guest is not a manager", () => {
  it("cannot manage members", () => {
    expect(canManageRole("guest")).toBe(false);
  });

  it("is not manageable by itself as a manager either", () => {
    // Same call the properties/squads gates make: a guest falls through to
    // non-privileged, which is what the server's owner/admin gate decides.
    const guards = memberManageGuards({
      currentRole: "guest",
      currentUserId: "u-guest",
      target: { user_id: "u-other", role: "member" },
    });
    expect(guards.canEditRole).toBe(false);
    expect(guards.canRemove).toBe(false);
  });

  it("can still be managed BY an admin", () => {
    const guards = memberManageGuards({
      currentRole: "admin",
      currentUserId: "u-admin",
      target: { user_id: "u-guest", role: "guest" },
    });
    expect(guards.canEditRole).toBe(true);
    expect(guards.canRemove).toBe(true);
  });
});
