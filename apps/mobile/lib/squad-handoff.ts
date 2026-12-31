/**
 * Pure helpers for Squad handoff mode & server-rendered run briefs preview —
 * mirrors web `packages/views/squads/components/squad-handoff-sections.tsx`.
 */
import {
  SQUAD_HANDOFF_DAILY_LIMIT,
  SQUAD_HANDOFF_ROUND_LIMIT,
  type Squad,
  type SquadBrief,
  type SquadHandoffMode,
} from "@multica/core/types";

export function resolveSquadHandoffMode(
  squad: Pick<Squad, "handoff_mode"> | null | undefined,
): SquadHandoffMode {
  return squad?.handoff_mode === "direct" ? "direct" : "leader";
}

export interface SquadDirectGuardrail {
  key: string;
  params?: Record<string, string | number>;
}

/** The four fixed server guardrails displayed under Direct handoff mode. */
export function squadDirectGuardrails(): readonly SquadDirectGuardrail[] {
  return [
    {
      key: "squads.handoff.guardRounds",
      params: { limit: SQUAD_HANDOFF_ROUND_LIMIT },
    },
    {
      key: "squads.handoff.guardDaily",
      params: { limit: SQUAD_HANDOFF_DAILY_LIMIT },
    },
    { key: "squads.handoff.guardFailed" },
    { key: "squads.handoff.guardNoNext" },
  ];
}

/**
 * Picks which member's brief is shown first: keep the caller's choice if still
 * present, otherwise default to the first non-leader member (whose brief shows
 * direct-handoff instructions clearly), falling back to the first brief.
 */
export function selectSquadBrief(
  briefs: readonly SquadBrief[],
  selectedMemberId: string | null,
): SquadBrief | null {
  if (briefs.length === 0) return null;
  if (selectedMemberId) {
    const exact = briefs.find((b) => b.member_id === selectedMemberId);
    if (exact) return exact;
  }
  return briefs.find((b) => !b.is_leader) ?? briefs[0] ?? null;
}
