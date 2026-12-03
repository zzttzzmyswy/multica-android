/**
 * Wiring ratchet for the agent EDIT form's partial write (iteration 311,
 * MYS-3228) — the last of the "one save overwrites what changed elsewhere"
 * family that iteration 310 fixed for workspace / profile / autopilot.
 *
 * `buildAgentChanges` (packages/core/agents/draft.ts) is proven by
 * `packages/core/agents/draft.test.ts`. None of that reaches a user unless the
 * edit form actually calls it AND takes a snapshot when it seeds — without the
 * snapshot there is nothing to diff against, and the form falls back to
 * "everything looks changed".
 *
 * Source-level, and each positive is paired with its negative: a file that
 * kept the old whole-draft PUT beside the new builder would still pass a
 * presence-only assertion. Comments are stripped so prose cannot satisfy it.
 * Same convention as `iter310-partial-write-wiring.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const FORM = "components/agent/manual-agent-form.tsx";

describe("agent edit form — partial PUT wiring", () => {
  const src = code(FORM);

  it("builds the edit body with buildAgentChanges", () => {
    expect(src).toContain("buildAgentChanges(");
  });

  it("no longer builds the edit body from the whole draft", () => {
    // The defect, verbatim: the edit branch assembling a whole-draft PUT. That
    // builder no longer exists (removed with this change, so there is no way
    // back to it by habit); the assertion stays as the ratchet against a new
    // one being written. Only the CREATE path may read a whole draft.
    const editBranch = src.slice(src.indexOf("if (isEdit && agent)"));
    const untilSkills = editBranch.slice(0, editBranch.indexOf("setSkills"));
    expect(untilSkills).not.toContain("buildUpdateAgentRequest(");
    expect(untilSkills).toContain("buildAgentChanges(");
  });

  it("snapshots the draft when it seeds, so there is a baseline to diff", () => {
    // Edit mode seeds exactly once (`useState(() => seedDraftFromAgent(agent))`).
    // The snapshot must come from the SAME seed, not from the live `agent`
    // prop: a refetch mid-edit would otherwise move the baseline and turn the
    // reader's own untouched fields into "changes".
    expect(src).toMatch(/seedDraftFromAgent\(agent\)/);
    // The ref is INITIALISED with the seed, not left null. A null baseline
    // degrades silently rather than loudly: `openedDraftRef.current ?? draft`
    // then diffs the draft against itself, every save produces `{}`, and the
    // no-op guard below turns every save into a silent "nothing happened".
    // Presence of `useRef` alone passes on that file, so the seed is asserted
    // inside the initialiser itself.
    expect(src).toMatch(/useRef<AgentDraft\b[^;]*?seedDraftFromAgent\(agent\)/);
  });

  it("skips the request entirely when nothing moved", () => {
    // An empty PUT would still bump `updated_at`, invalidate caches and wake
    // the daemon for a save that changed nothing. Web's autosave has the same
    // no-op guard (`useAutoSave` isEqual).
    expect(src).toContain("Object.keys(changes).length");
  });

  it("still sends skills through their own endpoint, never in the PUT body", () => {
    // Skills were already correct (`useSetAgentSkills` → PUT
    // /api/agents/{id}/skills). Folding them into this body would make one
    // save two writes of the same data, so `skillIds` must not reach the
    // payload builder — only the dedicated mutation may see it.
    expect(src).toContain("setSkills.mutateAsync(");
    const call = src.slice(src.indexOf("buildAgentChanges("));
    const callArgs = call.slice(0, call.indexOf("})"));
    expect(callArgs).not.toContain("skillIds");
  });
});
