import { describe, expect, it } from "vitest";
import type { PrivateProjectOverview } from "@multica/core/types";
import {
  formatPrivateProjectMembersSummary,
  orderPrivateProjectMembers,
  shouldShowPrivateProjectsSection,
} from "./private-projects";

const makeMember = (id: string, name: string) => ({
  user_id: id,
  name,
  email: `${id}@example.com`,
  avatar_url: null,
});

const makeProject = (
  overrides: Partial<PrivateProjectOverview> = {},
): PrivateProjectOverview => ({
  id: "p1",
  title: "Secret Project",
  icon: "🔒",
  lead_type: "member",
  lead_id: "u3",
  created_at: "2027-01-01T00:00:00Z",
  archived_at: null,
  is_member: false,
  members: [
    makeMember("u1", "Alice"),
    makeMember("u2", "Bob"),
    makeMember("u3", "Carol"),
  ],
  ...overrides,
});

describe("private-projects helpers", () => {
  it("orders the human lead first and preserves remaining order", () => {
    const ordered = orderPrivateProjectMembers(makeProject());
    expect(ordered.map((m) => m.name)).toEqual(["Carol", "Alice", "Bob"]);

    // Agent lead does not reorder human members
    const agentLead = orderPrivateProjectMembers(
      makeProject({ lead_type: "agent", lead_id: "u3" }),
    );
    expect(agentLead.map((m) => m.name)).toEqual(["Alice", "Bob", "Carol"]);
  });

  it("formats empty, lead-annotated, and overflow-truncated member summaries", () => {
    const labels = {
      noMembers: "No members",
      leadName: (name: string) => `${name} (lead)`,
      moreMembers: (count: number) => `+${count} more`,
    };

    expect(
      formatPrivateProjectMembersSummary(makeProject({ members: [] }), labels),
    ).toBe("No members");

    expect(formatPrivateProjectMembersSummary(makeProject(), labels)).toBe(
      "Carol (lead), Alice, Bob",
    );

    const manyMembers = Array.from({ length: 11 }, (_, idx) =>
      makeMember(`u${idx + 1}`, `M${idx + 1}`),
    );
    const truncated = formatPrivateProjectMembersSummary(
      makeProject({ lead_id: "u10", members: manyMembers }),
      labels,
    );
    expect(truncated).toBe(
      "M10 (lead), M1, M2, M3, M4, M5, M6, M7, +3 more",
    );
  });

  it("hides section for non-owners and empty/loading owners, but shows error for owners", () => {
    expect(
      shouldShowPrivateProjectsSection({
        isOwner: false,
        isError: true,
        projects: [makeProject()],
      }),
    ).toBe(false);
    expect(
      shouldShowPrivateProjectsSection({
        isOwner: true,
        isError: false,
        projects: undefined,
      }),
    ).toBe(false);
    expect(
      shouldShowPrivateProjectsSection({
        isOwner: true,
        isError: false,
        projects: [],
      }),
    ).toBe(false);
    expect(
      shouldShowPrivateProjectsSection({
        isOwner: true,
        isError: true,
        projects: [],
      }),
    ).toBe(true);
    expect(
      shouldShowPrivateProjectsSection({
        isOwner: true,
        isError: false,
        projects: [makeProject()],
      }),
    ).toBe(true);
  });
});
