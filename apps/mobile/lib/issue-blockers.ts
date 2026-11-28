/**
 * Mobile-side bindings for the blocked-by surface (v0.13).
 *
 * The RULES live in `@multica/core/issues/blockers.ts` and are re-exported here
 * rather than re-implemented: the section's grouping, the red marker's
 * visibility test and the four write helpers must all agree on what an edge is,
 * and a second copy is precisely how they would drift.
 *
 * Kept in `lib/` so the Node vitest lane covers it (vitest.config.ts includes
 * `lib/**` and `data/**` only), the same split `lib/issue-duplicates.ts` uses.
 */
export {
  addBlockerWrite,
  addBlockingWrite,
  canRemoveBlocker,
  isIssueWaiting,
  issueRelations,
  removeBlockerWrite,
  removeBlockingWrite,
  type BlockerWrite,
  type IssueRelations,
} from "@multica/core/issues/blockers";

import type { Issue } from "@multica/core/types";

/**
 * What the blocked marker says will happen once the blockers end.
 *
 * This sentence is the half of the marker card that answers "so what?" — a
 * bare count tells the reader the issue is stuck but not whether anyone will
 * pick it up. Web derives it in `IssueBlockedMarkerCard`
 * (`views/issues/components/issue-blockers.tsx`), with the same five branches
 * and the same priority order, and the server's queue-admission rules are what
 * make each branch true:
 *
 *  - `backlog` stays parked — the only status key that parks work;
 *  - no assignee means nobody is woken;
 *  - a MEMBER assignee gets an inbox notification, not a run;
 *  - an agent or squad starts only if that agent can actually run;
 *  - otherwise the assignee starts automatically.
 *
 * Returns a KEY rather than a sentence: the wording needs a translator, and
 * this module is the pure half the Node vitest lane covers.
 */
export type BlockerFooterKind =
  | "backlog"
  | "unassigned"
  | "notify"
  | "unavailable"
  | "autoStart";

/** The runner an agent-backed assignee would use. `undefined` means the agent
 *  directory has not answered yet — the caller must then withhold the sentence
 *  rather than guess, which is the same rule `lib/actor-name-state.ts` states
 *  for names. */
export type BlockerRunner =
  | undefined
  | null
  | { runtime_id?: string | null; archived_at?: string | null };

export function blockerFooterKind(
  issue: Pick<Issue, "status" | "assignee_type" | "assignee_id">,
  runner: BlockerRunner,
): BlockerFooterKind | null {
  if (issue.status === "backlog") return "backlog";
  if (!issue.assignee_type || !issue.assignee_id) return "unassigned";
  if (issue.assignee_type === "member") return "notify";
  // An agent or squad. A squad runs through its leader, so the caller resolves
  // the leader before asking; `undefined` is "not answered yet".
  if (runner === undefined) return null;
  const cannotRun = !runner || !runner.runtime_id || !!runner.archived_at;
  return cannotRun ? "unavailable" : "autoStart";
}

/** The i18n key each footer kind reads. Declared here rather than at the call
 *  site so a new kind cannot be added without a sentence. */
const FOOTER_KEY: Record<BlockerFooterKind, string> = {
  backlog: "waiting.hintBacklog",
  unassigned: "waiting.markerUnassigned",
  notify: "waiting.markerNotify",
  unavailable: "waiting.markerUnavailable",
  autoStart: "waiting.markerAutoStart",
};

/**
 * The footer sentence, or `null` when it cannot honestly be stated.
 *
 * Two withholding cases, both deliberate:
 *
 *  - `null` kind — the agent directory has not answered, so "starts
 *    automatically" vs "cannot run" is unknowable;
 *  - a kind that names the assignee while the name has not resolved — printing
 *    "Unknown Agent starts automatically" asserts two facts we do not have.
 *
 * `backlog` and `unassigned` name nobody, so they print regardless.
 */
export function footerCopy(
  kind: BlockerFooterKind | null,
  assigneeName: string | null,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string | null {
  if (kind === null) return null;
  if (kind === "backlog" || kind === "unassigned") return t(FOOTER_KEY[kind]);
  if (!assigneeName) return null;
  return t(FOOTER_KEY[kind], { name: assigneeName });
}

/**
 * The agent a squad-or-agent assignee would run as, for `blockerFooterKind`.
 *
 * `undefined` (not answered) is propagated rather than folded into `null`
 * (answered, and there is no such agent): the caller withholds its sentence on
 * the first and says "cannot run" on the second.
 */
export function resolveBlockerRunner(
  issue: Pick<Issue, "assignee_type" | "assignee_id">,
  agents: readonly { id: string; runtime_id?: string | null; archived_at?: string | null }[] | undefined,
  squads: readonly { id: string; leader_id: string }[] | undefined,
): BlockerRunner {
  const type = issue.assignee_type;
  if (type !== "agent" && type !== "squad") return null;
  if (!agents) return undefined;
  const agentId =
    type === "agent"
      ? issue.assignee_id
      : (() => {
          if (!squads) return undefined;
          return squads.find((s) => s.id === issue.assignee_id)?.leader_id ?? null;
        })();
  // A squad whose leader id is unresolved still belongs to the "not answered"
  // branch, not to "there is no agent".
  if (agentId === undefined) return undefined;
  if (agentId === null) return null;
  return agents.find((a) => a.id === agentId) ?? null;
}

