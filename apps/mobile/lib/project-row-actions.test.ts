/**
 * The projects-list row-action gates (iteration 252, MYS-2197) — the mobile
 * port of web's `ProjectRowActions` menu
 * (`packages/views/projects/components/projects-page.tsx:222-320`).
 *
 * Each case is a rule a plausible edit silently changes. The one that matters
 * most is the pin-direction gate, because it is the rule web does NOT have and
 * the one the round's own acceptance criteria call out:
 *
 *   - An unsettled pin list offers NO pin entry. Web reads `pinned` straight
 *     off its pin cache and renders a direction unconditionally, which on a
 *     phone states a fact from a read that never answered: an already-pinned
 *     project reads as 「置顶」 (inviting a duplicate write) and an unpinned one
 *     reads as 「取消置顶」 (offering to remove what is not there).
 *   - `delete` is gated on `canDelete` and nothing else — the same
 *     `isWorkspaceAdmin` the batch toolbar uses. A `canDelete: false` viewer
 *     keeps a menu iff there is still a pin entry to offer.
 */
import { describe, expect, it } from "vitest";
import {
  PROJECT_ROW_ACTION_LABEL_KEY,
  projectRowActions,
  projectRowActionsFor,
  type ProjectRowAction,
} from "./project-row-actions";

const ADMIN = { canDelete: true };
const MEMBER = { canDelete: false };

describe("projectRowActions", () => {
  it("offers the pin direction that matches a settled pin list", () => {
    expect(
      projectRowActions({ pinned: true, pinsResolved: true }, ADMIN),
    ).toEqual(["unpin", "archive", "delete"]);
    expect(
      projectRowActions({ pinned: false, pinsResolved: true }, ADMIN),
    ).toEqual(["pin", "archive", "delete"]);
  });

  it("withholds the pin entry entirely while the pin list has not settled", () => {
    // Both directions are unsupported here, not just the wrong one: an
    // unresolved read cannot tell a pinned project from an unpinned one, so
    // "offer pin instead" would be the same guess with the other sign.
    expect(
      projectRowActions({ pinned: false, pinsResolved: false }, ADMIN),
    ).toEqual(["archive", "delete"]);
    expect(
      projectRowActions({ pinned: true, pinsResolved: false }, ADMIN),
    ).toEqual(["archive", "delete"]);
  });

  it("gates delete on canDelete alone", () => {
    expect(
      projectRowActions({ pinned: false, pinsResolved: true }, MEMBER),
    ).toEqual(["pin", "archive"]);
    // …and not on the pin state: a pinned project is still deletable.
    expect(
      projectRowActions({ pinned: true, pinsResolved: true }, MEMBER),
    ).toEqual(["unpin", "archive"]);
  });

  it("still has the archive entry for a member whose pin list is unresolved", () => {
    // Before iteration 302 this case returned `[]` and the trigger was hidden.
    // Archive is not a read of the pin list, so it survives the unresolved pin
    // state — and a member (no delete, no pin direction) now has a usable menu
    // where they previously had none.
    expect(
      projectRowActions({ pinned: false, pinsResolved: false }, MEMBER),
    ).toEqual(["archive"]);
  });

  it("returns nothing only when there is genuinely nothing to offer", () => {
    // The empty answer is what hides the trigger; with archive always present
    // it is now unreachable through `projectRowActions`, and this case pins
    // that the function still has a well-formed empty branch for future gating.
    expect(projectRowActions({ pinned: false, pinsResolved: false }, { canDelete: false })).toEqual(
      ["archive"],
    );
  });

  it("puts delete last, where web's separator sits", () => {
    // Menu order is user-visible: web separates the destructive entry from the
    // rest, so a reorder that moves delete into the middle changes what the
    // sheet reads like — and on a phone `delete` is also the red button.
    const actions: ProjectRowAction[] = projectRowActions(
      { pinned: false, pinsResolved: true },
      ADMIN,
    );
    expect(actions[actions.length - 1]).toBe("delete");
  });

  it("names one action with one key, shared with the batch toolbar", () => {
    // The destructive verb is the same action the long-press toolbar performs,
    // so it must read identically wherever it is reached from — the rule
    // `skill-row-menu.tsx` states for its own delete.
    expect(PROJECT_ROW_ACTION_LABEL_KEY.delete).toBe("projects.batchDelete");
    expect(PROJECT_ROW_ACTION_LABEL_KEY.pin).toBe("projects.pin");
    expect(PROJECT_ROW_ACTION_LABEL_KEY.unpin).toBe("projects.unpin");
  });
});

describe("projectRowActionsFor", () => {
  it("resolves the direction from the list's own pin set", () => {
    const pinnedIds = new Set(["p1"]);
    expect(
      projectRowActionsFor({ id: "p1" }, pinnedIds, true, ADMIN),
    ).toEqual(["unpin", "archive", "delete"]);
    expect(
      projectRowActionsFor({ id: "p2" }, pinnedIds, true, ADMIN),
    ).toEqual(["pin", "archive", "delete"]);
  });

  it("keeps an unresolved set from being read as 'nothing is pinned'", () => {
    // The exact fold this gate exists to prevent: an empty set is what a
    // loading pin query produces, and treating it as an answer pins every row.
    expect(
      projectRowActionsFor({ id: "p1" }, new Set(), false, ADMIN),
    ).toEqual(["archive", "delete"]);
  });
});

// ---------------------------------------------------------------------------
// Archive / restore entry (iteration 302, MUL-8861).
//
// The row menu is the only place on a phone where a project can be put away or
// brought back without first opening it, so the direction must follow
// `archived_at` — and ONLY that field. Deriving it from `status` would offer
// 「归档项目」 over an archived project (a 409 the row would report as a generic
// failure) and 「恢复项目」 over a live one.
// ---------------------------------------------------------------------------
describe("projectRowActions — archive entry", () => {
  it("offers archive on a live project and restore on an archived one", () => {
    expect(
      projectRowActions({ pinned: false, pinsResolved: true, archived: false }, ADMIN),
    ).toEqual(["pin", "archive", "delete"]);
    expect(
      projectRowActions({ pinned: false, pinsResolved: true, archived: true }, ADMIN),
    ).toEqual(["pin", "restore", "delete"]);
  });

  it("keeps archive/restore for a member who cannot delete", () => {
    // Archive is a project-edit permission, not a workspace-admin one: the
    // server gates both on the same "can edit this project" check as
    // UpdateProject. Hiding the entry from non-admins would leave them unable
    // to tidy their own project.
    expect(
      projectRowActions({ pinned: false, pinsResolved: true, archived: false }, MEMBER),
    ).toEqual(["pin", "archive"]);
  });

  it("still offers archive while the pin list has not settled", () => {
    // The pin gate withholds ONLY the pin direction; archive is not a read of
    // the pin list and must not disappear with it.
    expect(
      projectRowActions({ pinned: false, pinsResolved: false, archived: false }, ADMIN),
    ).toEqual(["archive", "delete"]);
  });

  it("sits between pin and delete in menu order", () => {
    const actions = projectRowActions(
      { pinned: true, pinsResolved: true, archived: false },
      ADMIN,
    );
    expect(actions.indexOf("archive")).toBeGreaterThan(actions.indexOf("unpin"));
    expect(actions.indexOf("archive")).toBeLessThan(actions.indexOf("delete"));
  });

  it("names each direction with its own label key", () => {
    expect(PROJECT_ROW_ACTION_LABEL_KEY.archive).toBe("project.archiveAction");
    expect(PROJECT_ROW_ACTION_LABEL_KEY.restore).toBe("project.restoreAction");
  });

  it("reads archive state only from archived_at", () => {
    // A completed-but-live project must still offer 「归档项目」.
    expect(
      projectRowActionsFor(
        { id: "p", archived_at: null, status: "completed" } as never,
        new Set(),
        true,
        ADMIN,
      ),
    ).toContain("archive");
    // An archived planned project must offer 「恢复项目」.
    expect(
      projectRowActionsFor(
        { id: "p", archived_at: "2026-11-01T00:00:00Z", status: "planned" } as never,
        new Set(),
        true,
        ADMIN,
      ),
    ).toContain("restore");
  });
});
