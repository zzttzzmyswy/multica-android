import { isRuntimeUsableForUser } from "../runtimes/access";
import type {
  Agent,
  AgentConversationStarter,
  AgentInvocationTargetInput,
  AgentPermissionScope,
  CreateAgentRequest,
  RuntimeDevice,
  UpdateAgentRequest,
} from "../types";
import {
  AGENT_DESCRIPTION_MAX_LENGTH,
  AGENT_MAX_CONCURRENT_TASKS_MAX,
  AGENT_MAX_CONCURRENT_TASKS_MIN,
} from "./constants";
import { normalizeConversationStarters } from "./conversation-starters";

// Declared with the other agent wire types so `StoredAgentDraft` can name it
// without types/ having to import from agents/.
export type { AgentPermissionScope };

/**
 * The in-progress configuration of an agent being created. Shared by every
 * creation surface (manual, duplicate, AI builder) so the same field set is
 * validated, seeded and submitted the same way regardless of entry point.
 */
export interface AgentDraft {
  name: string;
  description: string;
  instructions: string;
  /** The suggestions a new chat with this agent offers (MUL-6629). Empty
   *  means the client renders its own localized fallbacks. */
  conversationStarters: AgentConversationStarter[];
  avatarUrl: string | null;
  runtimeId: string;
  model: string;
  /** Runtime-native reasoning/effort token, scoped to `model`. */
  thinkingLevel: string;
  /** Runtime-native execution tier (Codex Speed), scoped to `model`. */
  serviceTier: string;
  skillIds: Set<string>;
  permissionScope: AgentPermissionScope;
  memberIds: Set<string>;
  /** Team grants are not editable in this form yet, but duplicates must preserve them. */
  teamIds: Set<string>;
}

export const EMPTY_AGENT_DRAFT: AgentDraft = {
  name: "",
  description: "",
  instructions: "",
  conversationStarters: [],
  avatarUrl: null,
  runtimeId: "",
  model: "",
  thinkingLevel: "",
  serviceTier: "",
  skillIds: new Set(),
  permissionScope: "private",
  memberIds: new Set(),
  teamIds: new Set(),
};

/**
 * Draft fields whose only meaning comes from the currently selected
 * runtime + model pair. A runtime change invalidates all three; a model
 * change invalidates the two that hang off the exact model catalog. Keeping
 * them together is what stops an orphan `thinking_level` / `service_tier`
 * from being persisted for a model that never advertised it — the daemon
 * would silently fall back at execution time and the settings page would
 * disagree with what actually ran (MUL-5390).
 */
export function applyDraftRuntimeChange(
  draft: AgentDraft,
  runtimeId: string,
): AgentDraft {
  return {
    ...draft,
    runtimeId,
    model: "",
    thinkingLevel: "",
    serviceTier: "",
  };
}

/** Model change: drop the per-model capability overrides, keep the runtime. */
export function applyDraftModelChange(
  draft: AgentDraft,
  model: string,
): AgentDraft {
  if (model === draft.model) return draft;
  return { ...draft, model, thinkingLevel: "", serviceTier: "" };
}

/**
 * Mirrors the server's `utf8.RuneCountInString` check (agent.go:1013). The
 * textarea's `maxLength` covers typing and pasting, but a duplicated agent or
 * an AI-builder draft can seed a longer value programmatically — without this
 * the create button would submit into a guaranteed 400.
 */
export function isDraftDescriptionWithinLimit(description: string): boolean {
  return [...description].length <= AGENT_DESCRIPTION_MAX_LENGTH;
}

export function buildInvocationTargets(
  draft: AgentDraft,
): AgentInvocationTargetInput[] {
  if (draft.permissionScope === "private") return [];
  if (draft.permissionScope === "workspace") {
    return [{ target_type: "workspace" }];
  }
  return [
    ...[...draft.memberIds].map((targetId) => ({
      target_type: "member" as const,
      target_id: targetId,
    })),
    ...[...draft.teamIds].map((targetId) => ({
      target_type: "team" as const,
      target_id: targetId,
    })),
  ];
}

export function deriveDuplicateAccess(
  agent: Pick<Agent, "permission_mode" | "invocation_targets">,
): Pick<AgentDraft, "permissionScope" | "memberIds" | "teamIds"> {
  if (agent.permission_mode !== "public_to") {
    return {
      permissionScope: "private",
      memberIds: new Set(),
      teamIds: new Set(),
    };
  }

  const targets = agent.invocation_targets ?? [];
  if (targets.some((target) => target.target_type === "workspace")) {
    return {
      permissionScope: "workspace",
      memberIds: new Set(),
      teamIds: new Set(),
    };
  }

  const memberIds = targets
    .filter((target) => target.target_type === "member" && target.target_id)
    .map((target) => target.target_id as string);
  const teamIds = targets
    .filter((target) => target.target_type === "team" && target.target_id)
    .map((target) => target.target_id as string);
  if (memberIds.length === 0 && teamIds.length === 0) {
    return {
      permissionScope: "private",
      memberIds: new Set(),
      teamIds: new Set(),
    };
  }
  return {
    permissionScope: "members",
    memberIds: new Set(memberIds),
    teamIds: new Set(teamIds),
  };
}

/**
 * Seeds the create draft from the agent being duplicated.
 *
 * `model` / `thinkingLevel` / `serviceTier` only mean something on the runtime
 * they were chosen for, so they ride along only when the copy stays on that
 * exact runtime. When the source runtime is gone, private to somebody else or
 * offline, the draft falls back to another runtime and the three are cleared
 * for the user to pick again — the same rule `multica agent copy` already
 * enforces server-side (cmd_agent_copy.go). Before MUL-5390 the fallback kept
 * the source `model` and silently persisted a cross-provider value.
 */
export function buildDuplicateDraft(
  source: Agent,
  options: {
    runtimes: RuntimeDevice[];
    currentUserId: string | null;
    fallbackRuntimeId: string;
    nameSuffix: string;
  },
): AgentDraft {
  const keepsRuntime =
    !!source.runtime_id &&
    options.runtimes.some(
      (runtime) =>
        runtime.id === source.runtime_id &&
        isRuntimeUsableForUser(runtime, options.currentUserId),
    );
  return {
    ...EMPTY_AGENT_DRAFT,
    name: `${source.name}${options.nameSuffix}`,
    description: source.description ?? "",
    instructions: source.instructions ?? "",
    conversationStarters: (source.conversation_starters ?? []).map((item) => ({
      ...item,
    })),
    avatarUrl: source.avatar_url ?? null,
    runtimeId: keepsRuntime
      ? (source.runtime_id as string)
      : options.fallbackRuntimeId,
    model: keepsRuntime ? source.model ?? "" : "",
    thinkingLevel: keepsRuntime ? source.thinking_level ?? "" : "",
    serviceTier: keepsRuntime ? source.service_tier ?? "" : "",
    skillIds: new Set(source.skills.map((skill) => skill.id)),
    ...deriveDuplicateAccess(source),
  };
}

/**
 * Assembles the `POST /api/agents` body. Empty execution overrides are omitted
 * rather than sent as `""` so the runtime resolves its own default, and the
 * duplicate-only fields are the runtime-independent ones (`custom_args`,
 * concurrency) — mirroring `multica agent copy`.
 */
export function buildCreateAgentRequest(options: {
  draft: AgentDraft;
  runtimeId: string;
  /** Creation-source attribution for the `agent_created` analytics event. */
  template?: string;
  duplicateSource?: Agent | null;
}): CreateAgentRequest {
  const { draft, runtimeId, template, duplicateSource } = options;
  const starters = normalizeConversationStarters(draft.conversationStarters);
  const request: CreateAgentRequest = {
    name: draft.name.trim(),
    description: draft.description.trim(),
    instructions: draft.instructions.trim() || undefined,
    // Omitted when empty, exactly like the execution overrides below: the
    // server's own default for an unset field is "none configured", and
    // sending `[]` would claim the author had explicitly cleared a list they
    // never opened. Only ever the complete, trimmed, capped rows — the same
    // normalization the update path uses.
    ...(starters.length > 0 ? { conversation_starters: starters } : {}),
    avatar_url: draft.avatarUrl ?? undefined,
    runtime_id: runtimeId,
    model: draft.model.trim() || undefined,
    thinking_level: draft.thinkingLevel.trim() || undefined,
    service_tier: draft.serviceTier.trim() || undefined,
    permission_mode:
      draft.permissionScope === "private" ? "private" : "public_to",
    invocation_targets: buildInvocationTargets(draft),
    skill_ids: [...draft.skillIds],
    template,
  };
  if (duplicateSource) {
    if (duplicateSource.custom_args.length > 0) {
      request.custom_args = duplicateSource.custom_args;
    }
    const sourceConcurrency = duplicateSource.max_concurrent_tasks;
    if (
      Number.isInteger(sourceConcurrency) &&
      sourceConcurrency >= AGENT_MAX_CONCURRENT_TASKS_MIN &&
      sourceConcurrency <= AGENT_MAX_CONCURRENT_TASKS_MAX
    ) {
      request.max_concurrent_tasks = sourceConcurrency;
    }
  }
  return request;
}

/**
 * Seeds an edit draft from an existing agent. Mirror of
 * `buildDuplicateDraft` minus the create-only runtime fallback: an edit stays
 * on the agent's own runtime (which may legitimately be offline — the agent
 * keeps its binding), so `runtimeId` is copied verbatim even when the runtime
 * isn't currently usable. Access derives from `permission_mode` +
 * `invocation_targets` so the form re-renders the agent's real grants
 * (`deriveDuplicateAccess`), not the legacy `visibility` mapping.
 */
export function seedDraftFromAgent(agent: Agent): AgentDraft {
  return {
    ...EMPTY_AGENT_DRAFT,
    name: agent.name,
    description: agent.description ?? "",
    instructions: agent.instructions ?? "",
    // Read WITHOUT the complete-row filter the reader side applies: the edit
    // form must show an author the rows as stored, half-filled ones included,
    // so they can finish or remove them. Filtering here would silently delete
    // a row the moment the form opens.
    conversationStarters: (agent.conversation_starters ?? []).map((item) => ({
      ...item,
    })),
    avatarUrl: agent.avatar_url ?? null,
    runtimeId: agent.runtime_id ?? "",
    model: agent.model ?? "",
    thinkingLevel: agent.thinking_level ?? "",
    serviceTier: agent.service_tier ?? "",
    skillIds: new Set((agent.skills ?? []).map((skill) => skill.id)),
    ...deriveDuplicateAccess(agent),
  };
}

/**
 * The `PUT /api/agents/{id}` body for an EDIT form — only what this form moved.
 *
 * The whole-draft builder this replaces assembled every field from a draft,
 * which is correct for a surface that really is a full editor but wrong for the
 * edit screen: the server branches on field PRESENCE (`UpdateAgent`,
 * `server/internal/handler/agent.go:1557+`, `rawFields[...]`), so an omitted
 * field is left alone and a whole-draft PUT is an overwrite of
 * anything changed on the web or another device while the form was open. A
 * phone save that only renamed the agent could silently revert its
 * instructions, its runtime, its grants, everything. Web never had this shape:
 * its detail page PATCHes one surface at a time
 * (`agent-overview-pane.tsx:424,441,478,485`, `agent-access-settings.tsx:45`).
 *
 * `opened` is a snapshot of the draft taken when the form seeded. The
 * comparison is always between what would be WRITTEN and what was opened
 * (`name` trimmed, the effective access targets, the normalized starters), so
 * a whitespace-only difference the writer normalizes away produces nothing.
 *
 * Three rules differ from "diff the strings", and each has a case in
 * `draft.test.ts`:
 *
 *   - A CLEARED field still goes out. `""` is the documented clear signal for
 *     model / thinking_level / service_tier / avatar_url, and `[]` the only
 *     way to say "every starter row was removed". Omitting them would leave
 *     the old value in place forever.
 *   - `permission_mode` and `invocation_targets` travel together whenever the
 *     access surface moved at all — the server parses them as one input, and a
 *     lone half would be read as a different grant set than the form shows.
 *   - Skills are NOT here: they live behind their own endpoint
 *     (`PUT /api/agents/{id}/skills`, `useSetAgentSkills`), and putting them in
 *     this body would make one save two writes.
 */
export function buildAgentChanges(
  opened: AgentDraft,
  next: AgentDraft,
  options: { includeAccess?: boolean; includeConversationStarters?: boolean } = {},
): UpdateAgentRequest {
  const { includeAccess = true, includeConversationStarters = true } = options;
  const changes: UpdateAgentRequest = {};

  const name = next.name.trim();
  if (name !== opened.name.trim()) changes.name = name;

  const description = next.description.trim();
  if (description !== opened.description.trim()) changes.description = description;

  const instructions = next.instructions.trim();
  if (instructions !== opened.instructions.trim()) changes.instructions = instructions;

  const avatar = next.avatarUrl ?? "";
  if (avatar !== (opened.avatarUrl ?? "")) changes.avatar_url = avatar;

  if (includeConversationStarters) {
    const starters = normalizeConversationStarters(next.conversationStarters);
    if (
      JSON.stringify(starters) !==
      JSON.stringify(normalizeConversationStarters(opened.conversationStarters))
    ) {
      changes.conversation_starters = starters;
    }
  }

  if (includeAccess && accessSignature(opened) !== accessSignature(next)) {
    changes.permission_mode =
      next.permissionScope === "private" ? "private" : "public_to";
    changes.invocation_targets = buildInvocationTargets(next);
  }

  const runtimeId = next.runtimeId.trim();
  if (runtimeId !== opened.runtimeId.trim()) changes.runtime_id = runtimeId;

  const model = next.model.trim();
  if (model !== opened.model.trim()) changes.model = model;

  const thinkingLevel = next.thinkingLevel.trim();
  if (thinkingLevel !== opened.thinkingLevel.trim()) {
    changes.thinking_level = thinkingLevel;
  }

  const serviceTier = next.serviceTier.trim();
  if (serviceTier !== opened.serviceTier.trim()) changes.service_tier = serviceTier;

  return changes;
}

/**
 * A stable string for "what this draft grants". Scope first, then the target
 * list sorted, so two drafts that produce the same grants in a different
 * insertion order do not read as a change (Set iteration order follows
 * insertion, and a re-seeded form can rebuild the set in any order).
 */
function accessSignature(draft: AgentDraft): string {
  const mode = draft.permissionScope === "private" ? "private" : "public_to";
  const targets = buildInvocationTargets(draft)
    .map((target) => `${target.target_type}:${target.target_id ?? ""}`)
    .sort();
  return `${mode}|${targets.join(",")}`;
}
