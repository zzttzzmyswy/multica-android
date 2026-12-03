import { describe, expect, it } from "vitest";
import type { Agent, RuntimeDevice } from "../types";
import {
  applyDraftModelChange,
  applyDraftRuntimeChange,
  buildCreateAgentRequest,
  buildDuplicateDraft,
  buildAgentChanges,
  buildInvocationTargets,
  deriveDuplicateAccess,
  isDraftDescriptionWithinLimit,
  seedDraftFromAgent,
  type AgentDraft,
} from "./draft";

const draft = (): AgentDraft => ({
  name: "Old name",
  description: "Old description",
  instructions: "Old instructions",
  conversationStarters: [],
  avatarUrl: null,
  runtimeId: "runtime-1",
  model: "model-1",
  thinkingLevel: "",
  serviceTier: "",
  skillIds: new Set(["skill-1"]),
  permissionScope: "private",
  memberIds: new Set(),
  teamIds: new Set(),
});

const CODEX_RUNTIME: RuntimeDevice = {
  id: "runtime-1",
  workspace_id: "ws-1",
  name: "Codex laptop",
  provider: "codex",
  status: "online",
  owner_id: "user-1",
  visibility: "private",
} as RuntimeDevice;

const OTHER_RUNTIME: RuntimeDevice = {
  ...CODEX_RUNTIME,
  id: "runtime-2",
  name: "Spare laptop",
} as RuntimeDevice;

const sourceAgent = (overrides: Partial<Agent> = {}): Agent =>
  ({
    id: "agent-1",
    workspace_id: "ws-1",
    runtime_id: "runtime-1",
    name: "Fast Codex",
    description: "Ships quickly",
    instructions: "Be quick",
    avatar_url: null,
    runtime_mode: "managed",
    runtime_config: {},
    custom_args: ["--verbose"],
    visibility: "private",
    permission_mode: "private",
    invocation_targets: [],
    status: "idle",
    max_concurrent_tasks: 9,
    model: "gpt-5.6-sol",
    thinking_level: "high",
    service_tier: "priority",
    owner_id: "user-1",
    skills: [{ id: "skill-1", name: "Review", description: "" }],
    created_at: "2026-07-28T00:00:00Z",
    updated_at: "2026-07-28T00:00:00Z",
    archived_at: null,
    archived_by: null,
    ...overrides,
  }) as Agent;

describe("duplicate access", () => {
  it("preserves scoped member and team grants when duplicating an agent", () => {
    const access = deriveDuplicateAccess({
      permission_mode: "public_to",
      invocation_targets: [
        { target_type: "member", target_id: "member-1" },
        { target_type: "team", target_id: "team-1" },
      ],
    });
    const duplicateDraft = {
      ...draft(),
      ...access,
    };

    expect(access.permissionScope).toBe("members");
    expect(buildInvocationTargets(duplicateDraft)).toEqual([
      { target_type: "member", target_id: "member-1" },
      { target_type: "team", target_id: "team-1" },
    ]);
  });

  it("keeps workspace-wide duplicate access workspace-wide", () => {
    expect(
      deriveDuplicateAccess({
        permission_mode: "public_to",
        invocation_targets: [{ target_type: "workspace", target_id: null }],
      }).permissionScope,
    ).toBe("workspace");
  });
});

// MUL-5390: thinking_level / service_tier are runtime + model scoped. The create
// flow never exposed them, so a Fast Codex agent could only be configured after
// the fact and a Duplicate silently dropped the setting.
describe("agent draft execution overrides", () => {
  it("sends the selected thinking level and service tier", () => {
    const request = buildCreateAgentRequest({
      draft: {
        ...draft(),
        model: "gpt-5.6-sol",
        thinkingLevel: "high",
        serviceTier: "priority",
      },
      runtimeId: "runtime-1",
    });

    expect(request).toMatchObject({
      runtime_id: "runtime-1",
      model: "gpt-5.6-sol",
      thinking_level: "high",
      service_tier: "priority",
    });
  });

  it("omits empty overrides instead of sending an empty string", () => {
    const request = buildCreateAgentRequest({
      draft: { ...draft(), model: "" },
      runtimeId: "runtime-1",
    });

    expect(request.model).toBeUndefined();
    expect(request.thinking_level).toBeUndefined();
    expect(request.service_tier).toBeUndefined();
    expect("thinking_level" in request).toBe(true);
    expect(JSON.parse(JSON.stringify(request))).not.toHaveProperty(
      "thinking_level",
    );
  });

  it("carries the runtime-independent duplicate config", () => {
    const request = buildCreateAgentRequest({
      draft: { ...draft(), thinkingLevel: "high", serviceTier: "priority" },
      runtimeId: "runtime-1",
      duplicateSource: sourceAgent(),
    });

    expect(request.custom_args).toEqual(["--verbose"]);
    expect(request.max_concurrent_tasks).toBe(9);
    expect(request.thinking_level).toBe("high");
  });

  it.each([0, -1, 51])(
    "omits an invalid historical duplicate concurrency of %i",
    (maxConcurrentTasks) => {
      const request = buildCreateAgentRequest({
        draft: draft(),
        runtimeId: "runtime-1",
        duplicateSource: sourceAgent({
          max_concurrent_tasks: maxConcurrentTasks,
        }),
      });

      expect(request.max_concurrent_tasks).toBeUndefined();
      expect(request).not.toHaveProperty("max_concurrent_tasks");
    },
  );

  it("clears model, thinking level and service tier on a runtime change", () => {
    const current = {
      ...draft(),
      thinkingLevel: "high",
      serviceTier: "priority",
    };

    expect(applyDraftRuntimeChange(current, "runtime-2")).toMatchObject({
      runtimeId: "runtime-2",
      model: "",
      thinkingLevel: "",
      serviceTier: "",
    });
  });

  it("clears only the per-model overrides on a model change", () => {
    const current = {
      ...draft(),
      thinkingLevel: "high",
      serviceTier: "priority",
    };
    const next = applyDraftModelChange(current, "gpt-5.4-mini");

    expect(next).toMatchObject({
      runtimeId: "runtime-1",
      model: "gpt-5.4-mini",
      thinkingLevel: "",
      serviceTier: "",
    });
    // Re-selecting the same model must not wipe a choice the user just made.
    expect(applyDraftModelChange(current, "model-1")).toBe(current);
  });

  it("copies the execution config when the duplicate stays on its runtime", () => {
    const duplicate = buildDuplicateDraft(sourceAgent(), {
      runtimes: [CODEX_RUNTIME],
      currentUserId: "user-1",
      fallbackRuntimeId: "runtime-1",
      nameSuffix: " copy",
    });

    expect(duplicate).toMatchObject({
      name: "Fast Codex copy",
      runtimeId: "runtime-1",
      model: "gpt-5.6-sol",
      thinkingLevel: "high",
      serviceTier: "priority",
    });
    expect([...duplicate.skillIds]).toEqual(["skill-1"]);
  });

  it("drops the execution config when the duplicate falls back to another runtime", () => {
    // Source runtime is gone from the list (deleted, or private to someone
    // else), so the draft lands on the fallback. Keeping the source model here
    // is what persisted a cross-provider model before MUL-5390.
    const duplicate = buildDuplicateDraft(sourceAgent(), {
      runtimes: [OTHER_RUNTIME],
      currentUserId: "user-1",
      fallbackRuntimeId: "runtime-2",
      nameSuffix: " copy",
    });

    expect(duplicate).toMatchObject({
      runtimeId: "runtime-2",
      model: "",
      thinkingLevel: "",
      serviceTier: "",
    });
  });

  it("drops the execution config when the source runtime is private to someone else", () => {
    const duplicate = buildDuplicateDraft(sourceAgent(), {
      runtimes: [
        { ...CODEX_RUNTIME, owner_id: "user-2" } as RuntimeDevice,
        { ...OTHER_RUNTIME, owner_id: "user-1" } as RuntimeDevice,
      ],
      currentUserId: "user-1",
      fallbackRuntimeId: "runtime-2",
      nameSuffix: " copy",
    });

    expect(duplicate).toMatchObject({
      runtimeId: "runtime-2",
      model: "",
      thinkingLevel: "",
      serviceTier: "",
    });
  });

  it("enforces the 255-rune description limit the create API applies", () => {
    expect(isDraftDescriptionWithinLimit("a".repeat(255))).toBe(true);
    expect(isDraftDescriptionWithinLimit("a".repeat(256))).toBe(false);
    // Runes, not UTF-16 units: 255 CJK characters are exactly at the limit.
    expect(isDraftDescriptionWithinLimit("汉".repeat(255))).toBe(true);
    expect(isDraftDescriptionWithinLimit("汉".repeat(256))).toBe(false);
  });
});

describe("seedDraftFromAgent", () => {
  it("round-trips an agent's fields plus its derived grants", () => {
    const seeded = seedDraftFromAgent(
      sourceAgent({
        permission_mode: "public_to",
        invocation_targets: [{ target_type: "member", target_id: "member-1" }],
      }),
    );

    expect(seeded).toMatchObject({
      name: "Fast Codex",
      description: "Ships quickly",
      instructions: "Be quick",
      runtimeId: "runtime-1",
      model: "gpt-5.6-sol",
      thinkingLevel: "high",
      serviceTier: "priority",
      permissionScope: "members",
    });
    expect([...seeded.memberIds]).toEqual(["member-1"]);
    expect([...seeded.skillIds]).toEqual(["skill-1"]);
  });

  it("keeps the agent's own runtime even when it is offline — an edit must not force a rebind", () => {
    const seeded = seedDraftFromAgent(
      sourceAgent({ runtime_id: "runtime-2" }),
    );
    expect(seeded.runtimeId).toBe("runtime-2");
  });
});

// Conversation starters (MUL-6629). Create and update take OPPOSITE rules for
// an empty list, and that asymmetry is the whole point: create omits the field
// (an untouched field means "none configured"), while update must send the
// empty array, since on UPDATE an omitted field preserves the saved value and
// the author would otherwise be unable to delete their last row.
describe("agent conversation starters on the wire", () => {
  const starters = [
    { label: "Review a PR", prompt: "Review the open pull request." },
  ];

  it("copies starters into a duplicate and the create request", () => {
    const duplicate = buildDuplicateDraft(
      sourceAgent({ conversation_starters: starters }),
      {
        runtimes: [CODEX_RUNTIME],
        currentUserId: "user-1",
        fallbackRuntimeId: "runtime-2",
        nameSuffix: " (Copy)",
      },
    );

    expect(duplicate.conversationStarters).toEqual(starters);
    expect(
      buildCreateAgentRequest({ draft: duplicate, runtimeId: "runtime-1" })
        .conversation_starters,
    ).toEqual(starters);
  });

  it("trims both halves before submission", () => {
    const request = buildCreateAgentRequest({
      draft: {
        ...draft(),
        conversationStarters: [
          { label: "  Plan a release  ", prompt: "  Plan the next release.  " },
        ],
      },
      runtimeId: "runtime-1",
    });

    expect(request.conversation_starters).toEqual([
      { label: "Plan a release", prompt: "Plan the next release." },
    ]);
  });

  it("omits the field on create when there are no starters", () => {
    const request = buildCreateAgentRequest({
      draft: draft(),
      runtimeId: "runtime-1",
    });

    expect(request).not.toHaveProperty("conversation_starters");
  });

  it("drops a half-filled row on create instead of sending a blank button", () => {
    const request = buildCreateAgentRequest({
      draft: {
        ...draft(),
        conversationStarters: [
          { label: "Complete", prompt: "This one is fine." },
          { label: "Half", prompt: "  " },
        ],
      },
      runtimeId: "runtime-1",
    });

    expect(request.conversation_starters).toEqual([
      { label: "Complete", prompt: "This one is fine." },
    ]);
  });

  it("drops a half-filled row on update until only the complete rows remain", () => {
    // The edit path normalizes through the same helper, so a row the author
    // left half-written is never written as a blank button. On UPDATE this can
    // legitimately EMPTY the list — see the "removing every row" case.
    const changes = buildAgentChanges(
      { ...draft(), conversationStarters: [] },
      {
        ...draft(),
        conversationStarters: [
          { label: "Complete", prompt: "This one is fine." },
          { label: "Half", prompt: "  " },
        ],
      },
    );

    expect(changes.conversation_starters).toEqual([
      { label: "Complete", prompt: "This one is fine." },
    ]);
  });

  it("normalizes the rows on update too", () => {
    const changes = buildAgentChanges(
      { ...draft(), conversationStarters: [] },
      {
        ...draft(),
        conversationStarters: [{ label: "  Trim me  ", prompt: "  And me.  " }],
      },
    );

    expect(changes.conversation_starters).toEqual([
      { label: "Trim me", prompt: "And me." },
    ]);
  });

  it("seeds the edit form from the agent WITHOUT filtering incomplete rows", () => {
    // The reader side filters; the editor must not, or opening the form would
    // silently delete a row the author was part-way through writing.
    const stored = [
      { label: "Complete", prompt: "Fine as stored." },
      { label: "In progress", prompt: "" },
    ];
    expect(
      seedDraftFromAgent(sourceAgent({ conversation_starters: stored }))
        .conversationStarters,
    ).toEqual(stored);
  });

  it("seeds an empty list for an agent the server has never carried the field on", () => {
    const seeded = seedDraftFromAgent(sourceAgent());
    expect(seeded.conversationStarters).toEqual([]);
  });
});

// Iteration 311 (MYS-3228): the edit form used to PUT every field it renders.
// The server's `UpdateAgent` reads field PRESENCE (`rawFields[...]`, agent.go
// :2069-2500), so an omitted field is left alone — which means a whole-object
// PUT is not "a save", it is an overwrite of everything that changed elsewhere
// while the form was open. Web never had this shape: its detail page PATCHes
// one surface at a time (`agent-overview-pane.tsx:424,441,478,485`,
// `agent-access-settings.tsx:45`, `agent-concurrency-field.tsx`). This suite
// pins the mobile mirror.
//
// Every case below states the SAME contract from a different field's angle:
// only what this form moved reaches the wire.
describe("buildAgentChanges — one save carries only what this form edited", () => {
  const opened = (): AgentDraft => ({
    ...draft(),
    avatarUrl: "🚀",
  });

  it("sends nothing when nothing moved", () => {
    expect(buildAgentChanges(opened(), opened())).toEqual({});
  });

  it("carries only the renamed field — not instructions, not access, not overrides", () => {
    const changes = buildAgentChanges(opened(), {
      ...opened(),
      name: "  New name  ",
    });

    expect(changes).toEqual({ name: "New name" });
  });

  it("carries a cleared description as an empty string, not as an omission", () => {
    // The author deleting the text IS an edit. Omitting the field would leave
    // the old description in place forever.
    const changes = buildAgentChanges(opened(), { ...opened(), description: "  " });

    expect(changes).toEqual({ description: "" });
  });

  it("compares after trimming, so a whitespace-only change is not a save", () => {
    expect(
      buildAgentChanges(opened(), { ...opened(), name: "  Old name  " }),
    ).toEqual({});
  });

  it("leaves access out when the form could not edit it, even if the draft drifted", () => {
    // A non-owner admin's radios are disabled and their drafts still hold the
    // agent's grants; a drifted scope must not become a 403-shaped write.
    const changes = buildAgentChanges(opened(), {
      ...opened(),
      name: "Renamed",
      permissionScope: "workspace",
    }, { includeAccess: false });

    expect(changes).toEqual({ name: "Renamed" });
  });

  it("writes access as a matched pair when the scope moved", () => {
    const changes = buildAgentChanges(
      { ...opened(), permissionScope: "private", memberIds: new Set() },
      {
        ...opened(),
        permissionScope: "members",
        memberIds: new Set(["member-1", "member-2"]),
      },
    );

    expect(changes.permission_mode).toBe("public_to");
    expect(changes.invocation_targets).toEqual([
      { target_type: "member", target_id: "member-1" },
      { target_type: "member", target_id: "member-2" },
    ]);
  });

  it("treats a grant-set change at the same scope as an access change", () => {
    const changes = buildAgentChanges(
      {
        ...opened(),
        permissionScope: "members",
        memberIds: new Set(["member-1"]),
      },
      {
        ...opened(),
        permissionScope: "members",
        memberIds: new Set(["member-1", "member-2"]),
      },
    );

    expect(changes.invocation_targets).toEqual([
      { target_type: "member", target_id: "member-1" },
      { target_type: "member", target_id: "member-2" },
    ]);
  });

  it("sends runtime + cleared overrides together when the runtime moved", () => {
    // Runtime scopes model/thinking/speed: moving it clears all three
    // (`applyDraftRuntimeChange`), and the clear must reach the server as ""
    // — an omitted override would preserve a value the new runtime cannot run.
    const changes = buildAgentChanges(
      {
        ...opened(),
        runtimeId: "runtime-1",
        model: "gpt-5.6-sol",
        thinkingLevel: "high",
        serviceTier: "priority",
      },
      {
        ...opened(),
        runtimeId: "runtime-2",
        model: "",
        thinkingLevel: "",
        serviceTier: "",
      },
    );

    expect(changes).toEqual({
      runtime_id: "runtime-2",
      model: "",
      thinking_level: "",
      service_tier: "",
    });
  });

  it("sends the override that moved and nothing else", () => {
    const changes = buildAgentChanges(
      { ...opened(), thinkingLevel: "low" },
      { ...opened(), thinkingLevel: "high" },
    );

    expect(changes).toEqual({ thinking_level: "high" });
  });

  it("carries avatar_url only when the author changed it", () => {
    expect(
      buildAgentChanges(opened(), { ...opened(), avatarUrl: "🛠" }),
    ).toEqual({ avatar_url: "🛠" });
    // Clearing the emoji is an edit too — the server takes "" as "no avatar".
    expect(buildAgentChanges(opened(), { ...opened(), avatarUrl: null })).toEqual(
      { avatar_url: "" },
    );
  });

  it("sends conversation_starters as a whole list, empty array included", () => {
    const withRows = {
      ...opened(),
      conversationStarters: [
        { label: "Review a PR", prompt: "Review the open pull request." },
      ],
    };
    expect(buildAgentChanges(opened(), withRows)).toEqual({
      conversation_starters: [
        { label: "Review a PR", prompt: "Review the open pull request." },
      ],
    });
    // Removing the last row must be expressible; omission cannot say it.
    expect(buildAgentChanges(withRows, { ...opened(), conversationStarters: [] }))
      .toEqual({ conversation_starters: [] });
  });

  it("never writes conversation_starters when the deployment cannot store them", () => {
    const changes = buildAgentChanges(
      opened(),
      {
        ...opened(),
        name: "Renamed",
        conversationStarters: [{ label: "a", prompt: "b" }],
      },
      { includeConversationStarters: false },
    );

    expect(changes).toEqual({ name: "Renamed" });
    expect(changes).not.toHaveProperty("conversation_starters");
  });
});
