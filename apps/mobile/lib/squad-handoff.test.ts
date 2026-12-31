import { describe, expect, it } from "vitest";
import {
  SQUAD_HANDOFF_DAILY_LIMIT,
  SQUAD_HANDOFF_ROUND_LIMIT,
} from "@multica/core/types";
import {
  resolveSquadHandoffMode,
  selectSquadBrief,
  squadDirectGuardrails,
} from "./squad-handoff";
import { SquadBriefsResponseSchema, SquadSchema } from "@/data/schemas";

describe("squad-handoff helpers", () => {
  it("resolves leader by default and direct when set", () => {
    expect(resolveSquadHandoffMode(null)).toBe("leader");
    expect(resolveSquadHandoffMode({})).toBe("leader");
    expect(resolveSquadHandoffMode({ handoff_mode: "leader" })).toBe("leader");
    expect(resolveSquadHandoffMode({ handoff_mode: "direct" })).toBe("direct");
  });

  it("returns the four fixed guardrails with core limits", () => {
    const guards = squadDirectGuardrails();
    expect(guards).toHaveLength(4);
    expect(guards[0]!.params).toEqual({ limit: SQUAD_HANDOFF_ROUND_LIMIT });
    expect(guards[1]!.params).toEqual({ limit: SQUAD_HANDOFF_DAILY_LIMIT });
  });

  it("selects requested member, else first non-leader, else first brief", () => {
    const briefs = [
      { member_type: "agent" as const, member_id: "leader", is_leader: true, brief: "L" },
      { member_type: "agent" as const, member_id: "m1", is_leader: false, brief: "M1" },
      { member_type: "agent" as const, member_id: "m2", is_leader: false, brief: "M2" },
    ];
    expect(selectSquadBrief(briefs, null)?.member_id).toBe("m1");
    expect(selectSquadBrief(briefs, "m2")?.member_id).toBe("m2");
    expect(selectSquadBrief(briefs, "missing")?.member_id).toBe("m1");
    expect(selectSquadBrief([briefs[0]!], null)?.member_id).toBe("leader");
    expect(selectSquadBrief([], null)).toBeNull();
  });

  it("parses SquadSchema.handoff_mode and SquadBriefsResponseSchema leniently", () => {
    const squad = SquadSchema.parse({ id: "sq1", handoff_mode: "direct" });
    expect(squad.handoff_mode).toBe("direct");
    const squadUnknown = SquadSchema.parse({ id: "sq2", handoff_mode: "other" });
    expect(squadUnknown.handoff_mode).toBeUndefined();

    const briefs = SquadBriefsResponseSchema.parse({
      handoff_mode: "direct",
      briefs: [
        { member_type: "agent", member_id: "a1", is_leader: true, brief: "hello" },
      ],
    });
    expect(briefs.handoff_mode).toBe("direct");
    expect(briefs.briefs[0]!.brief).toBe("hello");
  });
});
