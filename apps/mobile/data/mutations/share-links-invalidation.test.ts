// @vitest-environment node
/**
 * Mutation test 4 (iteration 305): a share-link write must INVALIDATE the list,
 * never patch it in place.
 *
 * The server deactivates the workspace's previous link inside the same
 * transaction that inserts the new one (`share_link.go`'s
 * `DeactivateWorkspaceShareLinks` plus the partial unique index on
 * `WHERE is_active`). So after a successful create, an optimistic append leaves
 * the cached array holding BOTH the old row — already dead on the server — and
 * the new one: two links that look equally usable when only one is.
 *
 * Driven through the pure key helper, following `project-access.test.ts`'s
 * pattern: the mobile vitest lane is Node-only (`vitest.config.ts`), so it has
 * no renderer to observe a hook through, and the choice of cache key is the
 * part a later edit can silently shrink.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/data/api", () => ({ api: {} }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import { shareLinkListOptions } from "@/data/queries/members";
import { shareLinkInvalidationKeys } from "./members";

const WS = "ws-1";

describe("shareLinkInvalidationKeys", () => {
  it("returns exactly the share-link list key for the workspace", () => {
    const keys = shareLinkInvalidationKeys(WS);

    expect(keys).toHaveLength(1);
    expect(keys[0]).toEqual(shareLinkListOptions(WS, true).queryKey);
    expect(JSON.stringify(keys[0])).toContain("share-links");
    expect(JSON.stringify(keys[0])).toContain(WS);
  });

  it("keys on the workspace, so a switch cannot cross-invalidate", () => {
    expect(shareLinkInvalidationKeys("ws-1")).not.toEqual(
      shareLinkInvalidationKeys("ws-2"),
    );
  });

  it("does not invalidate the member or invitation lists", () => {
    // Neither is affected by minting or revoking a link, and invalidating them
    // would refetch two lists the members page is already showing for no gain.
    const keys = shareLinkInvalidationKeys(WS);
    const flat = keys.map((k) => JSON.stringify(k)).join("|");
    expect(flat).not.toContain("members");
    expect(flat).not.toContain("invitations");
  });
});
