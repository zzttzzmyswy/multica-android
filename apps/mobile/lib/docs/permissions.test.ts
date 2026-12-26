import { describe, expect, it } from "vitest";
import { canDeleteDoc, canDeleteDocComment, canReclaimDoc } from "./permissions";

const agents = [{ id: "agent-owned", owner_id: "u-member" }];

describe("docs permissions", () => {
  it("denies guests for every doc action", () => {
    const item = {
      createdByType: "member" as const,
      createdById: "u-guest",
      visibility: "workspace" as const,
    };
    expect(canDeleteDoc(item, "u-guest", "guest", agents)).toBe(false);
    expect(canReclaimDoc(item, "u-guest", "guest", agents)).toBe(false);
  });

  it("allows only the owner to delete a private doc, even against admins", () => {
    const priv = {
      createdByType: "member" as const,
      createdById: "u-owner",
      visibility: "private" as const,
      ownerId: "u-owner",
    };
    expect(canDeleteDoc(priv, "u-owner", "member", agents)).toBe(true);
    expect(canDeleteDoc(priv, "u-admin", "admin", agents)).toBe(false);
    expect(canReclaimDoc(priv, "u-owner", "owner", agents)).toBe(false);
  });

  it("allows owners, admins, creator members, and creating agent owners on workspace docs", () => {
    const agentDoc = {
      createdByType: "agent" as const,
      createdById: "agent-owned",
      visibility: "workspace" as const,
    };
    expect(canDeleteDoc(agentDoc, "u-admin", "admin", agents)).toBe(true);
    expect(canDeleteDoc(agentDoc, "u-member", "member", agents)).toBe(true);
    expect(canDeleteDoc(agentDoc, "u-other", "member", agents)).toBe(false);
    expect(canReclaimDoc(agentDoc, "u-member", "member", agents)).toBe(true);
    expect(canReclaimDoc(agentDoc, "u-other", "member", agents)).toBe(false);
  });

  it("allows deleting only one's own member comment", () => {
    expect(
      canDeleteDocComment({ authorType: "member", authorId: "u-1" }, "u-1"),
    ).toBe(true);
    expect(
      canDeleteDocComment({ authorType: "member", authorId: "u-2" }, "u-1"),
    ).toBe(false);
    expect(
      canDeleteDocComment({ authorType: "agent", authorId: "u-1" }, "u-1"),
    ).toBe(false);
  });
});
