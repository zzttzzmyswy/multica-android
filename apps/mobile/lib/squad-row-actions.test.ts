/**
 * The squads-list row actions (iteration 231, MYS-2102) — the mobile port of
 * web's `SquadRowActions`
 * (`packages/views/squads/components/squads-page.tsx:320-374`, gated at
 * `:1020-1022`).
 *
 * The rule worth pinning is the per-ROW gate. This deployment has one squad,
 * created by the workspace owner, so `isWorkspaceAdmin` and
 * `creator_id === currentUser.id` currently agree on every row — a
 * screen-level `isAdmin` check would pass on-device and be wrong the first time
 * a second member creates a squad (MUL-4223). Every branch below is therefore
 * driven by the creator half specifically.
 */
import { describe, expect, it } from "vitest";
import type { Squad } from "@multica/core/types";
import { squadRowActions } from "./squad-row-actions";

const ME = "u-me";
const SOMEONE_ELSE = "u-someone";

function squad(overrides: Partial<Squad> = {}): Squad {
  return {
    id: "s1",
    workspace_id: "w1",
    name: "专业开发团队",
    description: "",
    instructions: "",
    avatar_url: null,
    leader_id: "a1",
    creator_id: ME,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    archived_at: null,
    archived_by: null,
    ...overrides,
  } as Squad;
}

describe("squadRowActions", () => {
  it("offers export and archive to a workspace admin on any active squad", () => {
    for (const role of ["owner", "admin"] as const) {
      for (const creator_id of [ME, SOMEONE_ELSE]) {
        expect(
          squadRowActions(squad({ creator_id }), { currentRole: role, currentUserId: ME }),
        ).toEqual(["export", "archive"]);
      }
    }
  });

  it("offers export and archive to a plain member on a squad they created", () => {
    // MUL-4223's creator scope. Web renders `SquadRowActions` with both export
    // and archive for this case even though the header "+" stays admin-only.
    expect(
      squadRowActions(squad({ creator_id: ME }), {
        currentRole: "member",
        currentUserId: ME,
      }),
    ).toEqual(["export", "archive"]);
  });

  it("offers export only (not archive) to a plain member on someone else's squad", () => {
    // v0.17.4 SQUAD.md export is read-only and available on every active squad;
    // archive remains gated by MUL-4223 per-row management permissions.
    expect(
      squadRowActions(squad({ creator_id: SOMEONE_ELSE }), {
        currentRole: "member",
        currentUserId: ME,
      }),
    ).toEqual(["export"]);
  });

  it("offers export only when ownership cannot be established", () => {
    // A null current user can never match a creator, so archive is withheld
    // while read-only export stays available on active squads.
    expect(
      squadRowActions(squad(), { currentRole: "member", currentUserId: null }),
    ).toEqual(["export"]);
    expect(
      squadRowActions(squad({ creator_id: null as unknown as string }), {
        currentRole: "member",
        currentUserId: null,
      }),
    ).toEqual(["export"]);
  });

  it("still honours the creator half while the role is unresolved", () => {
    expect(
      squadRowActions(squad({ creator_id: ME }), {
        currentRole: null,
        currentUserId: ME,
      }),
    ).toEqual(["export", "archive"]);
    // With no role AND no ownership, archive stays closed (export only).
    expect(
      squadRowActions(squad({ creator_id: SOMEONE_ELSE }), {
        currentRole: null,
        currentUserId: ME,
      }),
    ).toEqual(["export"]);
  });

  it("offers nothing on an already-archived squad", () => {
    expect(
      squadRowActions(squad({ archived_at: "2026-02-01T00:00:00Z" }), {
        currentRole: "owner",
        currentUserId: ME,
      }),
    ).toEqual([]);
  });

  it("has no restore entry, because the server has no un-archive endpoint", () => {
    for (const archived_at of [null, "2026-02-01T00:00:00Z"]) {
      const actions = squadRowActions(squad({ archived_at }), {
        currentRole: "owner",
        currentUserId: ME,
      });
      expect(actions).not.toContain("restore");
    }
  });

  it("never offers `open_in_new_tab` — only export and archive", () => {
    expect(
      squadRowActions(squad(), { currentRole: "owner", currentUserId: ME }),
    ).toEqual(["export", "archive"]);
  });
});
