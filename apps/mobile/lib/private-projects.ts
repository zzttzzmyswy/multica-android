/**
 * Pure domain helpers for Owner private-project recovery (v0.17.4-myswy.2).
 */
import type {
  PrivateProjectOverview,
  PrivateProjectOverviewMember,
} from "@multica/core/types";

export const PRIVATE_PROJECT_SHOWN_MEMBERS = 8;

export function isPrivateProjectLead(
  project: Pick<PrivateProjectOverview, "lead_type" | "lead_id">,
  member: Pick<PrivateProjectOverviewMember, "user_id">,
): boolean {
  return project.lead_type === "member" && member.user_id === project.lead_id;
}

/**
 * Place the project's human lead first (they are who to ask before stepping
 * in), preserving the relative order of all remaining members.
 */
export function orderPrivateProjectMembers(
  project: Pick<PrivateProjectOverview, "lead_type" | "lead_id" | "members">,
): PrivateProjectOverviewMember[] {
  return project.members
    .map((member, index) => ({
      member,
      index,
      lead: isPrivateProjectLead(project, member),
    }))
    .sort((a, b) => {
      if (a.lead !== b.lead) return a.lead ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.member);
}

export interface PrivateProjectMemberLabels {
  noMembers: string;
  leadName: (name: string) => string;
  moreMembers: (count: number) => string;
}

export function formatPrivateProjectMembersSummary(
  project: Pick<PrivateProjectOverview, "lead_type" | "lead_id" | "members">,
  labels: PrivateProjectMemberLabels,
  maxShown: number = PRIVATE_PROJECT_SHOWN_MEMBERS,
): string {
  if (project.members.length === 0) return labels.noMembers;
  const ordered = orderPrivateProjectMembers(project);
  const shown = ordered
    .slice(0, maxShown)
    .map((member) =>
      isPrivateProjectLead(project, member)
        ? labels.leadName(member.name)
        : member.name,
    );
  const remaining = ordered.length - shown.length;
  if (remaining > 0) {
    shown.push(labels.moreMembers(remaining));
  }
  return shown.join(", ");
}

/**
 * Hide the section for non-owners and while initially loading or empty so
 * workspaces without private projects never flash a ghost card. Keep error
 * state visible for owners so they can retry a failed read.
 */
export function shouldShowPrivateProjectsSection(input: {
  isOwner: boolean;
  isError: boolean;
  projects?: readonly PrivateProjectOverview[];
}): boolean {
  if (!input.isOwner) return false;
  if (input.isError) return true;
  return Boolean(input.projects && input.projects.length > 0);
}
