/**
 * Manual agent form — create (more/agents/new/manual), duplicate (same route
 * with `?duplicate=<id>` — see `duplicateSource`) AND edit
 * (more/agents/[id]/edit) modes. Fields mirror web
 * `packages/views/agents/create/agent-configuration-panel.tsx`, organised in
 * the same four sections (Identity / Behavior / Execution / Access).
 *
 * Duplicate mode seeds the create draft from the source agent while the
 * runtime query is settling, mirroring web's `useDuplicateDraftSeed`
 * (manual-create-agent-page.tsx): the copy rides on the source runtime when it
 * is still usable, otherwise falls back to another one and clears the
 * model / thinking / speed (a banner explains the reset). Saving is disabled
 * until the seed lands so the blank form is never submitted. After seeding it
 * is the exact same screen as a fresh create, sharing the same submit path.
 *
 * Create submission uses core's `buildCreateAgentRequest` (draft.ts) → `POST
 * /api/agents`, then pushes the new agent's detail screen. Edit submission
 * uses `buildAgentChanges` (same draft module) → `PUT /api/agents/{id}`
 * carrying ONLY what this form moved, so a phone save cannot revert anything
 * edited elsewhere while the screen was open (iteration 311, MYS-3228)
 * (+ `setAgentSkills` when the skill set changed), then pops back to the
 * detail screen whose list cache the mutations invalidate. The duplicate-name
 * 409 is classified to the name field inline (web use-create-agent-submit);
 * everything else — 400 (description over 255 / runtime missing), network —
 * surfaces as a form-level alert.
 *
 * Edit-mode divergences from create (each documented at its site):
 *  - The seeded draft keeps the agent's own runtime even when it is offline
 *    (an edit must not force a rebind); the gate only requires a selection.
 *  - Access is OWNER-ONLY server-side (MUL-3963): a non-owner admin sees the
 *    radios disabled and the access fields are omitted from the PUT body.
 *  - No autoFocus on the name field (the user landed to make one small change,
 *    not to type).
 *  - The instructions field is two halves for a system agent (MYS-2162): a
 *    read-only "Maintained by Multica" card above, and the editable field
 *    relabelled 「工作区补充」 with the "your notes layer on top of what Multica
 *    maintains" intro. Web parity — same split, same wording
 *    (packages/views/agents/components/tabs/instructions-tab.tsx:29-107) — but
 *    stacked rather than on one flex row. Ordinary agents are unaffected.
 *
 * Deliberate mobile divergences from web (each documented at its site):
 *  - Model / thinking / speed load the runtime's live model catalog
 *    (iteration 121, MYS-1032): the model field opens a picker sheet over
 *    `runtimeModelsOptions` (POST /api/runtimes/:id/models + poll, mobile
 *    mirror of web model-dropdown.tsx), and the thinking / speed pickers list
 *    exactly what the selected model's catalog advertises
 *    (lib/runtime-models.ts). When the runtime is offline, the catalog fails,
 *    or a custom model is needed, the picker's creatable search row and the
 *    text-input fallback keep manual entry alive — the same wire fields as
 *    before, so behavior is never worse than the v1 typed-value form.
 *  - Avatar is emoji-only (same `emoji:` avatar_url format web persists; no
 *    image upload).
 *  - Feedback is a native Alert (no toast infra on mobile — same choice as
 *    more/autopilots/new.tsx).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, ActivityIndicator, Image, Pressable, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Agent } from "@multica/core/types";
import {
  AGENT_DESCRIPTION_MAX_LENGTH,
  EMPTY_AGENT_DRAFT,
  applyDraftModelChange,
  applyDraftRuntimeChange,
  buildAgentChanges,
  buildCreateAgentRequest,
  conversationStartersWithinLimits,
  seedDraftFromAgent,
  selectConversationStarters,
  type AgentDraft,
} from "@multica/core/agents";
import { runtimeDisplayLabel } from "@multica/core/runtimes";
import { useQuery } from "@tanstack/react-query";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { AutosizeTextArea } from "@/components/ui/autosize-textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { AgentEmojiPickerSheet } from "@/components/agent/agent-emoji-picker-sheet";
import { AgentSystemLayerCard } from "@/components/agent/agent-system-layer-card";
import { ConversationStartersEditor } from "@/components/agent/conversation-starters-editor";
import { RuntimePickerSheet } from "@/components/agent/runtime-picker-sheet";
import { ModelPickerSheet } from "@/components/agent/model-picker-sheet";
import { MultiSelectSheet } from "@/components/agent/multi-select-sheet";
import { agentCreateGate, classifyAgentCreateError, resolveDuplicateSeed, usableRuntimes } from "@/lib/agent-create";
import { runtimeAccessScope } from "@/lib/runtime-access";
import { catalogRead } from "@/lib/catalog-read";
import { agentEditGate } from "@/lib/agent-edit";
import {
  agentInstructionsCopy,
  hasSystemPromptLayer,
  systemPromptLayer,
} from "@/lib/agent-system-prompt";
import { fallbackConversationStarters } from "@/lib/conversation-starters-mobile";
import { agentSquadJoin } from "@/lib/agent-squad-join";
import { useAddSquadMember } from "@/data/mutations/squads";
import {
  canUseCatalogPicker,
  findModelEntry,
  modelOverrideOptions,
  shouldShowOverrides,
} from "@/lib/runtime-models";
import {
  formatAvatarEmoji,
  parseAvatarEmoji,
  resolveAgentAvatarUri,
} from "@/lib/agent-avatar";
import { getDisplayBaseUrl } from "@/data/server-config";
import { agentAvatarSuggestionOptions } from "@/data/queries/agents";
import {
  useCreateAgent,
  useSetAgentSkills,
  useUpdateAgent,
} from "@/data/mutations/agents";
import { memberListOptions } from "@/data/queries/members";
import { serverConfigOptions } from "@/data/queries/config";
import { runtimeListOptions, runtimeModelsOptions } from "@/data/queries/runtimes";
import { skillListOptions } from "@/data/queries/skills";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAuthStore } from "@/data/auth-store";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

type PermissionScope = AgentDraft["permissionScope"];

const PERMISSION_SCOPES: {
  value: PermissionScope;
  titleKey: string;
  descKey: string;
}[] = [
  { value: "private", titleKey: "agents.new.accessPrivate", descKey: "agents.new.accessPrivateDesc" },
  { value: "workspace", titleKey: "agents.new.accessWorkspace", descKey: "agents.new.accessWorkspaceDesc" },
  { value: "members", titleKey: "agents.new.accessMembers", descKey: "agents.new.accessMembersDesc" },
];

export function ManualAgentForm({
  agent,
  duplicateSource,
  squadId,
  onFocusStartersLayout,
}: {
  agent?: Agent | null;
  /** When set, the form starts in duplicate mode: the create draft is seeded
   *  from this source agent (`?duplicate=<id>` flow, web parity). Null means
   *  a blank create — a stale parameter that resolves to no agent silently
   *  falls back to that, matching web's `duplicateAgent`-null handling. */
  duplicateSource?: Agent | null;
  /** Squad context (`?squad=<id>`, web manual-create-agent-page parity): the
   *  header title switches to squad copy and a successful create joins the
   *  new agent to the squad (best-effort — a failed join never fails the
   *  create; lib/agent-squad-join.ts). */
  squadId?: string | null;
  /** The chat empty state's "customize starters" deep link (`?focus=...`).
   *  Reports the starters block's offset within the scroll content ONCE, so
   *  the host ScrollView can bring it into view. Web scrolls and flashes the
   *  block for the same reason: the edit form is long, and landing at the top
   *  of it means the reader has to hunt for the thing they asked to edit. */
  onFocusStartersLayout?: (offsetY: number) => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);

  // `agent` present → edit mode: seed the draft from the agent (once; the
  // edit page only renders the form with a loaded agent). Create mode starts
  // empty.
  const isEdit = agent != null;
  // The product half of a system agent's prompt (MYS-2162). Derived from the
  // agent, never from the draft: this text has no editing surface and must not
  // reach the payload builder. Read through the two helpers so "is there
  // a system half" and "what does it say" cannot disagree, and so the same
  // answer drives the detail screen.
  const hasSystemLayer = isEdit && hasSystemPromptLayer(agent);
  const systemLayer = hasSystemLayer ? systemPromptLayer(agent) : "";
  const instructionsCopy = agentInstructionsCopy(hasSystemLayer);
  // `duplicateSource` present → duplicate mode: this page seeded a create
  // draft from an existing agent. Edit takes precedence (the two props are
  // never both set by the routes).
  const isDuplicate = !isEdit && duplicateSource != null;
  const [draft, setDraft] = useState<AgentDraft>(() =>
    isEdit ? seedDraftFromAgent(agent) : EMPTY_AGENT_DRAFT,
  );
  // The edit baseline (iteration 311, MYS-3228): the draft AS SEEDED, which is
  // what `buildAgentChanges` diffs against so one save writes only what this
  // form moved. Taken from the same call that produced the initial draft — not
  // from the live `agent` prop — because a refetch mid-edit would otherwise
  // move the baseline and turn fields the reader never touched into writes.
  // Null outside edit mode: create has no baseline (there is nothing to
  // overwrite) and never reads this.
  const openedDraftRef = useRef<AgentDraft | null>(
    isEdit ? seedDraftFromAgent(agent) : null,
  );
  // Duplicate seeds asynchronously (it waits for the runtime query to
  // settle). Saving before that lands would persist the empty form the seed
  // is about to replace. Web parity: manual-create-agent-page.tsx keeps the
  // same `duplicateSeeded` gate.
  const [duplicateSeeded, setDuplicateSeeded] = useState(false);
  const [duplicateRuntimeReset, setDuplicateRuntimeReset] = useState(false);
  const duplicateSeededRef = useRef(false);
  const initialSkills = useMemo(
    () => new Set((agent?.skills ?? []).map((skill) => skill.id)),
    [agent],
  );
  // Access fields are owner-only writes (MUL-3963): a non-owner admin edit
  // keeps the agent's grants untouched and the radios disabled.
  const canEditAccess = !isEdit || agent.owner_id === currentUserId;
  const [showErrors, setShowErrors] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [runtimePickerOpen, setRuntimePickerOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [skillPickerOpen, setSkillPickerOpen] = useState(false);
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);

  // Server-suggested default avatar (iteration 333, web
  // `use-create-agent-form.ts` parity). Only active in fresh create mode; any
  // manual pick stops late suggestion responses from overwriting the user's
  // choice. Tapping "Shuffle" fetches a fresh recommendation.
  const avatarFormId = useId();
  const [avatarSuggestionNonce, setAvatarSuggestionNonce] = useState(0);
  const [suggestedAvatarUrl, setSuggestedAvatarUrl] = useState<string | null>(
    null,
  );
  const [manualAvatarChosen, setManualAvatarChosen] = useState(false);
  const shouldSuggestAvatar =
    !isEdit && !isDuplicate && !manualAvatarChosen && !draft.avatarUrl;
  const avatarSuggestionQuery = useQuery({
    ...agentAvatarSuggestionOptions(
      wsId,
      `${avatarFormId}:${avatarSuggestionNonce}`,
    ),
    enabled: !!wsId && shouldSuggestAvatar,
  });
  useEffect(() => {
    if (!shouldSuggestAvatar || !avatarSuggestionQuery.data) return;
    setSuggestedAvatarUrl(avatarSuggestionQuery.data);
  }, [shouldSuggestAvatar, avatarSuggestionQuery.data]);

  const { data: runtimes = [], isLoading: runtimesLoading, isPending: runtimesPending } = useQuery(
    runtimeListOptions(wsId),
  );
  const skillsRead = catalogRead(useQuery(skillListOptions(wsId)));
  const workspaceSkills = skillsRead.items;
  // The member picker's directory. Read through `catalogRead` so a failed read
  // is a state the sheet can render, not a silent "no members".
  const membersRead = catalogRead(useQuery(memberListOptions(wsId)));
  const members = membersRead.items;

  const usable = useMemo(
    () => usableRuntimes(runtimes, currentUserId),
    [runtimes, currentUserId],
  );
  // The picker consumes the FULL runtime list, not `usable` — web does the same
  // (`use-create-agent-form.ts` hands RuntimePicker `runtimes`, not its own
  // `usableRuntimes`): a runtime the viewer may not use, or one that is offline,
  // stays visible and renders locked with its reason. Hiding them is how a member
  // never learns the machine exists or who to ask. `usable` still decides the
  // default selection below, and nothing else.
  const selectedRuntime =
    runtimes.find((r) => r.id === draft.runtimeId) ?? null;

  // Live model catalog of the selected runtime (iteration 121, MYS-1032).
  // Only an online runtime is queried — web gates the same way
  // (model-dropdown.tsx passes runtimeOnline ? runtimeId : null).
  const runtimeOnline = selectedRuntime?.status === "online";
  const modelsQuery = useQuery({
    ...runtimeModelsOptions(selectedRuntime?.id ?? null),
    enabled: Boolean(selectedRuntime?.id) && runtimeOnline,
  });
  const catalogModels = useMemo(
    () => modelsQuery.data?.models ?? [],
    [modelsQuery.data?.models],
  );
  const catalogSupported = modelsQuery.data?.supported ?? true;
  // Capability options advertised by the exact selected model; the thinking /
  // speed pickers list exactly these (fail-closed — a model that does not
  // advertise the capability keeps its field a free-text input, same as web).
  const overrideOptions = useMemo(
    () =>
      modelOverrideOptions(
        catalogModels,
        draft.model,
        selectedRuntime?.provider ?? "",
      ),
    [catalogModels, draft.model, selectedRuntime?.provider],
  );
  const showOverrides = shouldShowOverrides(
    overrideOptions,
    draft.thinkingLevel,
    draft.serviceTier,
  );
  const modelPickerUsable = canUseCatalogPicker({
    runtimeOnline,
    runtimeId: selectedRuntime?.id ?? null,
    loading: modelsQuery.isPending,
    error: modelsQuery.isError,
  });
  // Sub-label under the model trigger: the catalog's label for the chosen id
  // when it differs from the raw id, so a picked model reads as "known to
  // this runtime".
  const catalogEntryLabel = useMemo(() => {
    const entry = findModelEntry(
      catalogModels,
      draft.model,
      selectedRuntime?.provider ?? "",
    );
    return entry?.label && entry.label !== entry.id ? entry.label : null;
  }, [catalogModels, draft.model, selectedRuntime?.provider]);

  // Duplicate seed: compute the create draft from the source agent, but only
  // once the runtime query has answered — seeding against a pending `[]`
  // would read the source runtime as unavailable and wrongly clear a
  // same-runtime copy's model / thinking / speed (web use-duplicate-draft-seed
  // gates on the query being decidable the same way). Runs exactly once per
  // source, mirroring web's ref-guarded effect.
  const runtimesSettled = !runtimesPending;
  useEffect(() => {
    if (!isDuplicate || !duplicateSource || duplicateSeededRef.current) return;
    const result = resolveDuplicateSeed({
      source: duplicateSource,
      runtimesSettled,
      runtimes,
      currentUserId,
      fallbackRuntimeId: usable[0]?.id ?? "",
      nameSuffix: t("agents.duplicate.copySuffix"),
    });
    if (!result) return;
    duplicateSeededRef.current = true;
    // Only the forced fallback gets the notice; a later manual runtime switch
    // is the user's own doing and needs no explanation.
    setDuplicateRuntimeReset(result.runtimeReset);
    setDraft(result.draft);
    setDuplicateSeeded(true);
  }, [isDuplicate, duplicateSource, runtimesSettled, runtimes, currentUserId, usable, t]);

  // Seeds the picker with the first usable runtime so the CREATE form is
  // submittable without a manual selection — mirrors use-create-agent-form.ts.
  // Edit drafts already carry their runtime binding, so this never fires
  // there, and a duplicate's runtime is decided by the seed above — pre-filling
  // before it lands would fight it for the slot.
  useEffect(() => {
    if (isDuplicate && !duplicateSeeded) return;
    if (draft.runtimeId || usable.length === 0) return;
    setDraft((current) => ({ ...current, runtimeId: usable[0].id }));
  }, [isDuplicate, duplicateSeeded, draft.runtimeId, usable]);

  const createAgent = useCreateAgent();
  const updateAgent = useUpdateAgent(agent?.id ?? "");
  const setSkills = useSetAgentSkills(agent?.id ?? "");
  const addSquadMember = useAddSquadMember(squadId ?? "");

  // Conversation starters (MUL-6629). The capability decides whether the
  // editor renders at all; the preview resolves through the same helper the
  // chat empty state uses, so an author previews exactly what ships.
  const { data: serverConfig } = useQuery(serverConfigOptions());
  const conversationStartersSupported =
    serverConfig?.agent_conversation_starters_supported === true;
  const startersPreview = useMemo(
    () =>
      selectConversationStarters(
        draft.conversationStarters,
        fallbackConversationStarters(t),
      ),
    [draft.conversationStarters, t],
  );
  const startersReady =
    !conversationStartersSupported ||
    conversationStartersWithinLimits(draft.conversationStarters);

  const gate = isEdit
    ? agentEditGate(draft)
    : agentCreateGate(draft, selectedRuntime, currentUserId);
  const isSubmitting = createAgent.isPending || updateAgent.isPending || setSkills.isPending;
  const canCreate =
    !isSubmitting &&
    (!isDuplicate || duplicateSeeded) &&
    !gate.nameMissing &&
    !gate.runtimeMissing &&
    !gate.accessInvalid &&
    !gate.descriptionOverLimit &&
    startersReady &&
    nameError == null;
  const skillsChanged =
    isEdit && (draft.skillIds.size !== initialSkills.size || ![...draft.skillIds].every((id) => initialSkills.has(id)));

  const set = <K extends keyof AgentDraft>(key: K, value: AgentDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const handleRuntimePick = (runtimeId: string) => {
    // Model / thinking / speed are scoped to the runtime they were chosen on
    // (mirror of web's applyDraftRuntimeChange); a switch clears them so the
    // new runtime resolves its own defaults.
    setDraft((current) => applyDraftRuntimeChange(current, runtimeId));
  };

  const handleModelChange = (model: string) => {
    const normalized = model.trim();
    setDraft((current) => applyDraftModelChange(current, normalized));
  };

  const effectiveMembers = useMemo(
    () => members.filter((m) => m.user_id !== currentUserId),
    [members, currentUserId],
  );

  const skillRows = useMemo(
    () =>
      workspaceSkills.map((s) => ({
        key: s.id,
        title: s.name,
        subtitle: s.description || undefined,
      })),
    [workspaceSkills],
  );
  const selectedSkills = workspaceSkills.filter((s) => draft.skillIds.has(s.id));
  const selectedMembers = effectiveMembers.filter((m) =>
    draft.memberIds.has(m.user_id),
  );

  const handleSubmit = useCallback(async () => {
    if (!canCreate) {
      setShowErrors(true);
      if (gate.accessInvalid) {
        Alert.alert(
          t("agents.new.failedTitle"),
          t("agents.new.accessMembersRequired"),
        );
      } else if (!startersReady) {
        // A half-filled row is the one gate the inline hint cannot carry on
        // its own: the offending field may be scrolled out of view, and the
        // old behaviour (silently dropping the row) is what this replaces.
        Alert.alert(t("agents.new.failedTitle"), t("agents.starters.incomplete"));
      }
      return;
    }
    setShowErrors(false);
    setNameError(null);
    setFormError(null);
    try {
      if (isEdit && agent) {
        // Only what THIS form moved (iteration 311, MYS-3228). The server reads
        // field presence, so a whole-draft PUT silently reverts anything edited
        // on the web or another device while this screen was open — web's
        // detail page PATCHes one surface at a time for exactly this reason.
        const changes = buildAgentChanges(openedDraftRef.current ?? draft, draft, {
          includeAccess: canEditAccess,
          // An older server drops the field; sending it there could only
          // clear a list this build never showed the author.
          includeConversationStarters: conversationStartersSupported,
        });
        // Nothing moved: skip the round-trip rather than bump `updated_at`,
        // invalidate the caches and wake the daemon for a no-op.
        if (Object.keys(changes).length > 0) {
          await updateAgent.mutateAsync(changes);
        }
        if (skillsChanged) {
          await setSkills.mutateAsync({ skill_ids: [...draft.skillIds] });
        }
        // Skills were saved through their own endpoint, so the baseline has to
        // move with them — otherwise a second save would repeat the write.
        openedDraftRef.current = {
          ...draft,
          skillIds: new Set(draft.skillIds),
        };
        router.back();
      } else {
        const effectiveDraft =
          !isDuplicate &&
          !draft.avatarUrl &&
          !manualAvatarChosen &&
          suggestedAvatarUrl
            ? { ...draft, avatarUrl: suggestedAvatarUrl }
            : draft;
        const created = await createAgent.mutateAsync(
          buildCreateAgentRequest({
            draft: effectiveDraft,
            runtimeId: draft.runtimeId,
            template: "mobile-manual",
            duplicateSource: duplicateSource ?? null,
          }),
        );
        // Squad context (?squad= — web manual-create-agent-page parity): the
        // created agent joins the squad. Best-effort — a failed join must not
        // fail the create (the agent exists); the user is told and can add it
        // manually from the squad page.
        if (squadId && created.id) {
          const join = agentSquadJoin(squadId, created.id, created.name || draft.name.trim());
          if (join.payload) {
            try {
              await addSquadMember.mutateAsync(join.payload);
            } catch (joinErr) {
              Alert.alert(
                t("agents.new.squadJoinFailedTitle"),
                t("agents.new.squadJoinFailedMessage", {
                  name: join.agentNameForError,
                  error: joinErr instanceof Error ? joinErr.message : t("common.unknownError"),
                }),
              );
            }
          }
        }
        if (squadId && wsSlug) {
          router.replace(`/${wsSlug}/more/squads/${squadId}`);
        } else if (wsSlug) {
          router.replace(`/${wsSlug}/more/agents/${created.id}`);
        } else {
          router.back();
        }
      }
    } catch (err) {
      const next = classifyAgentCreateError(
        err,
        isEdit ? t("agents.edit.failedMessage") : t("agents.new.failedMessage"),
        t("agents.new.nameConflict"),
      );
      setNameError(next.nameError);
      setFormError(next.formError);
    }
  }, [
    canCreate,
    gate.accessInvalid,
    isEdit,
    isDuplicate,
    agent,
    draft,
    duplicateSource,
    manualAvatarChosen,
    suggestedAvatarUrl,
    canEditAccess,
    skillsChanged,
    // `startersReady` gates the save and the alert below picks the starters
    // message when it is the reason we stopped.
    startersReady,
    conversationStartersSupported,
    wsSlug,
    squadId,
    createAgent,
    updateAgent,
    setSkills,
    addSquadMember,
    t,
  ]);

  const avatarEmoji = parseAvatarEmoji(draft.avatarUrl);
  const effectiveAvatarRaw =
    draft.avatarUrl ?? (!isEdit && !isDuplicate && !manualAvatarChosen ? suggestedAvatarUrl : null);
  const avatarImageUri = !avatarEmoji
    ? resolveAgentAvatarUri(effectiveAvatarRaw, getDisplayBaseUrl())
    : null;

  return (
    <View className="px-4 pt-4 pb-10 gap-6">
      {/* Duplicate banners (web parity: duplicate_env_notice / duplicate_
          runtime_reset_notice in manual-create-agent-page.tsx). */}
      {isDuplicate && duplicateSource ? (
        <View className="flex-row items-start gap-2 rounded-md bg-warning/15 px-3 py-2.5">
          <Ionicons name="copy-outline" size={15} color="#a16207" />
          <Text className="flex-1 text-caption text-warning">
            {t("agents.duplicate.envNotice")}
          </Text>
        </View>
      ) : null}
      {isDuplicate && duplicateRuntimeReset ? (
        <View className="flex-row items-start gap-2 rounded-md bg-warning/15 px-3 py-2.5">
          <Ionicons name="alert-circle-outline" size={15} color="#a16207" />
          <Text className="flex-1 text-caption text-warning">
            {t("agents.duplicate.runtimeResetNotice")}
          </Text>
        </View>
      ) : null}

      {/* ---- Identity ---- */}
      <SectionLabel
        icon="person-outline"
        title={t("agents.new.identity")}
        hint={t("agents.new.identityHint")}
      />

      {/* Avatar + name */}
      <View className="flex-row gap-4 items-center">
        <View className="items-center gap-1">
          <Pressable
            onPress={() => setEmojiPickerOpen(true)}
            accessibilityLabel={t("agents.new.avatarChange")}
            className="bg-secondary rounded-full items-center justify-center border border-border overflow-hidden"
            style={{ width: 56, height: 56 }}
          >
            {avatarEmoji ? (
              <Text style={{ fontSize: 28 }}>{avatarEmoji}</Text>
            ) : avatarImageUri ? (
              <Image
                source={{ uri: avatarImageUri }}
                style={{ width: 56, height: 56, borderRadius: 28 }}
              />
            ) : (
              <Ionicons name="hardware-chip-outline" size={24} color={theme.mutedForeground} />
            )}
          </Pressable>
          {!isEdit && !isDuplicate ? (
            <Pressable
              onPress={() => {
                setManualAvatarChosen(false);
                if (draft.avatarUrl) set("avatarUrl", null);
                setAvatarSuggestionNonce((n) => n + 1);
              }}
              disabled={isSubmitting || avatarSuggestionQuery.isFetching}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t("agents.new.avatarShuffle")}
              className="flex-row items-center gap-0.5 py-0.5 active:opacity-70"
            >
              {avatarSuggestionQuery.isFetching ? (
                <ActivityIndicator size={10} color={theme.mutedForeground} />
              ) : (
                <Ionicons
                  name="shuffle-outline"
                  size={12}
                  color={theme.mutedForeground}
                />
              )}
              <Text className="text-micro text-muted-foreground">
                {t("agents.new.avatarShuffle")}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <View className="flex-1 gap-1">
          <TextField
            value={draft.name}
            onChangeText={(text) => {
              setNameError(null);
              set("name", text);
            }}
            placeholder={t("agents.new.namePlaceholder")}
            invalid={(showErrors && gate.nameMissing) || !!nameError}
            editable={!isSubmitting}
            maxLength={120}
            autoFocus={!isEdit && !isDuplicate}
          />
          {nameError ? <FieldError text={nameError} /> : null}
          {showErrors && gate.nameMissing && !nameError ? (
            <FieldError text={t("agents.new.nameRequired")} />
          ) : null}
        </View>
      </View>
      <AgentEmojiPickerSheet
        visible={emojiPickerOpen}
        selected={avatarEmoji}
        onPick={(emoji) => {
          setManualAvatarChosen(true);
          set("avatarUrl", formatAvatarEmoji(emoji));
        }}
        onClose={() => setEmojiPickerOpen(false)}
      />

      {/* Description */}
      <View className="gap-1.5">
        <FieldLabel text={t("agents.new.descriptionLabel")} />
        <AutosizeTextArea
          value={draft.description}
          onChangeText={(text) => set("description", text)}
          placeholder={t("agents.new.descriptionPlaceholder")}
          editable={!isSubmitting}
          maxLength={AGENT_DESCRIPTION_MAX_LENGTH}
          className="border border-border rounded-md px-3 py-2 min-h-[72px]"
        />
        <View className="flex-row justify-end">
          <Text className="text-micro text-muted-foreground/70 tabular-nums">
            {[...draft.description].length}/{AGENT_DESCRIPTION_MAX_LENGTH}
          </Text>
        </View>
      </View>

      {/* ---- Behavior ---- */}
      <SectionLabel
        icon="git-branch-outline"
        title={t("agents.new.behavior")}
        hint={t("agents.new.behaviorHint")}
      />

      <View className="gap-1.5">
        {/* A system agent's prompt has two halves and this field owns only one
            of them (MYS-2162, lib/agent-system-prompt.ts). When the product
            half is present it is shown read-only above, and the label /
            placeholder / intro below switch to the workspace-notes wording —
            without that, 「指令」 reads as "the whole prompt" while the 3.5 KB
            the product maintains is invisible. Ordinary agents (and any agent
            on a backend that predates the field) take the `plain` branch and
            render exactly as before. Edit mode only: a duplicate is an
            ordinary agent — the create endpoint cannot mint a system one —
            so there is nothing read-only to show it. */}
        {hasSystemLayer ? (
          <AgentSystemLayerCard instructions={systemLayer} />
        ) : null}
        <FieldLabel text={t(instructionsCopy.labelKey)} />
        {instructionsCopy.introKey ? (
          <Text className="text-caption leading-relaxed text-muted-foreground">
            {t(instructionsCopy.introKey)}
          </Text>
        ) : null}
        <AutosizeTextArea
          value={draft.instructions}
          onChangeText={(text) => set("instructions", text)}
          placeholder={t(instructionsCopy.placeholderKey)}
          editable={!isSubmitting}
          className="border border-border rounded-md px-3 py-2 min-h-[120px] font-mono text-body leading-6"
        />
      </View>

      {/* Conversation starters (MUL-6629). Rendered only when the deployment
          persists them — on an older server a save here would be dropped, so
          the surface does not exist rather than existing and lying. */}
      {conversationStartersSupported ? (
        <View
          onLayout={(event) => {
            // Reported once per mount; the host decides whether a focus
            // request is pending. Layout-only (no visual change), and absent
            // when no callback is passed, so every other entry point into
            // this form renders the identical tree.
            onFocusStartersLayout?.(event.nativeEvent.layout.y);
          }}
        >
          <ConversationStartersEditor
            value={draft.conversationStarters}
            onChange={(next) => set("conversationStarters", next)}
            preview={startersPreview.starters}
            previewIsFallback={startersPreview.isFallback}
            disabled={isSubmitting}
          />
        </View>
      ) : null}

      <View className="gap-1.5">
        <FieldLabel text={t("agents.new.skillsLabel")} />
        <Pressable
          onPress={() => setSkillPickerOpen(true)}
          disabled={isSubmitting}
          accessibilityLabel={t("agents.new.skillsLabel")}
          className="flex-row items-center gap-2.5 rounded-md border border-border bg-secondary/50 px-3 py-2.5"
        >
          <Ionicons name="extension-puzzle-outline" size={16} color={theme.mutedForeground} />
          <Text
            className={cn(
              "flex-1 text-body",
              selectedSkills.length > 0 ? "text-foreground" : "text-muted-foreground",
            )}
            numberOfLines={1}
          >
            {selectedSkills.length > 0
              ? selectedSkills.map((s) => s.name).join(", ")
              : t("agents.new.skillsPlaceholder")}
          </Text>
          <Text className="text-caption text-muted-foreground tabular-nums">
            {selectedSkills.length > 0 ? `${selectedSkills.length}` : ""}
          </Text>
          <Ionicons name="chevron-down" size={16} color={theme.mutedForeground} />
        </Pressable>
        <MultiSelectSheet
          visible={skillPickerOpen}
          title={t("agents.new.skillsLabel")}
          rows={skillRows}
          state={skillsRead.state}
          onRetry={skillsRead.retry}
          selectedKeys={draft.skillIds}
          emptyText={t("agents.new.skillsEmpty")}
          onToggle={(id) => {
            const next = new Set(draft.skillIds);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            set("skillIds", next);
          }}
          onClose={() => setSkillPickerOpen(false)}
        />
      </View>

      {/* ---- Execution ---- */}
      <SectionLabel
        icon="flash-outline"
        title={t("agents.new.execution")}
        hint={t("agents.new.executionHint")}
      />

      <View className="gap-1.5">
        <FieldLabel text={t("agents.new.runtimeLabel")} required />
        <Pressable
          onPress={() => setRuntimePickerOpen(true)}
          disabled={isSubmitting}
          accessibilityLabel={t("agents.new.runtimeLabel")}
          className={cn(
            "flex-row items-center gap-2.5 rounded-md border px-3 py-2.5",
            showErrors && gate.runtimeMissing
              ? "border-destructive/60 bg-destructive/10"
              : "border-border bg-secondary/50",
          )}
        >
          {selectedRuntime ? (
            <>
              <Ionicons
                name={selectedRuntime.runtime_mode === "cloud" ? "cloud" : "hardware-chip"}
                size={16}
                color={theme.mutedForeground}
              />
              <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
                {runtimeDisplayLabel(selectedRuntime)}
              </Text>
              {selectedRuntime.visibility !== "public" ? (
                <Text className="text-micro text-info">
                  {t(
                    runtimeAccessScope(selectedRuntime) === "members"
                      ? "runtimes.access.label.members"
                      : "runtimes.visibility.private",
                  )}
                </Text>
              ) : null}
            </>
          ) : (
            <Text
              className={cn(
                "flex-1 text-body",
                showErrors && gate.runtimeMissing
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {runtimesLoading
                ? t("agents.new.runtimesLoading")
                : t("agents.new.runtimePlaceholder")}
            </Text>
          )}
          <Ionicons name="chevron-down" size={16} color={theme.mutedForeground} />
        </Pressable>
        {showErrors && gate.runtimeMissing ? (
          <FieldError text={t("agents.new.runtimeRequired")} />
        ) : null}
        <RuntimePickerSheet
          visible={runtimePickerOpen}
          runtimes={runtimes}
          loading={runtimesLoading}
          selectedId={draft.runtimeId}
          currentUserId={currentUserId}
          onPick={(runtime) => handleRuntimePick(runtime.id)}
          onClose={() => setRuntimePickerOpen(false)}
        />
      </View>

      {/* Model + per-model overrides (iteration 121, MYS-1032). Web
          enumerates the runtime's catalog (model-dropdown.tsx); mobile opens a
          picker sheet over the same catalog (runtimeModelsOptions + poll) with
          a creatable search row for custom models, and the thinking / speed
          pickers list exactly what the selected model advertises. An offline
          runtime or a failed discovery keeps manual entry: the trigger row
          falls back to a plain text field, so the wire fields and behavior are
          never worse than the v1 typed-value form. */}
      <View className="gap-1.5">
        <FieldLabel text={t("agents.new.modelLabel")} />
        {catalogSupported && modelPickerUsable ? (
          <>
            <Pressable
              onPress={() => setModelPickerOpen(true)}
              disabled={isSubmitting}
              accessibilityLabel={t("agents.new.modelLabel")}
              className="flex-row items-center gap-2.5 rounded-md border border-border bg-secondary/50 px-3 py-2.5"
            >
              <Ionicons name="cube-outline" size={16} color={theme.mutedForeground} />
              <View className="flex-1 min-w-0">
                <Text
                  className={cn(
                    "text-body",
                    draft.model.trim() ? "text-foreground" : "text-muted-foreground",
                  )}
                  numberOfLines={1}
                >
                  {draft.model.trim()
                    ? draft.model
                    : t("agents.new.modelPlaceholder")}
                </Text>
                {catalogEntryLabel ? (
                  <Text className="text-caption text-muted-foreground" numberOfLines={1}>
                    {catalogEntryLabel}
                  </Text>
                ) : null}
              </View>
              {modelsQuery.isFetching ? (
                <ActivityIndicator size="small" />
              ) : (
                <Ionicons name="chevron-down" size={16} color={theme.mutedForeground} />
              )}
            </Pressable>
            {modelsQuery.isError ? (
              <Text className="text-caption text-muted-foreground/70">
                {t("agents.modelPicker.discoveryFailed")}
              </Text>
            ) : (
              <Text className="text-caption text-muted-foreground/70">
                {t("agents.new.modelHint")}
              </Text>
            )}
          </>
        ) : (
          <>
            <TextField
              value={draft.model}
              onChangeText={handleModelChange}
              placeholder={t("agents.new.modelPlaceholder")}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isSubmitting}
            />
            <Text className="text-caption text-muted-foreground/70">
              {catalogSupported && !runtimeOnline
                ? t("agents.modelPicker.runtimeOfflineManual")
                : t("agents.new.modelHint")}
            </Text>
          </>
        )}
      </View>

      {showOverrides ? (
        <View className="gap-3">
          <View className="gap-1.5">
            <FieldLabel text={t("agents.new.thinkingLabel")} />
            {overrideOptions.thinkingLevels.length > 0 ? (
              <View className="flex-row flex-wrap gap-1.5">
                {overrideOptions.thinkingLevels.map((level) => {
                  const active = draft.thinkingLevel === level.value;
                  return (
                    <Pressable
                      key={level.value}
                      onPress={() =>
                        set("thinkingLevel", active ? "" : level.value)
                      }
                      disabled={isSubmitting}
                      accessibilityLabel={`${t("agents.new.thinkingLabel")}: ${level.label}`}
                      className={cn(
                        "rounded-full border px-3 py-1.5",
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border bg-secondary/50",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-caption",
                          active ? "text-foreground font-medium" : "text-muted-foreground",
                        )}
                      >
                        {level.label || level.value}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <TextField
                value={draft.thinkingLevel}
                onChangeText={(text) => set("thinkingLevel", text)}
                placeholder={t("agents.new.thinkingPlaceholder")}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSubmitting}
              />
            )}
          </View>
          <View className="gap-1.5">
            <FieldLabel text={t("agents.new.speedLabel")} />
            {overrideOptions.serviceTiers.length > 0 ? (
              <View className="flex-row flex-wrap gap-1.5">
                {overrideOptions.serviceTiers.map((tier) => {
                  const active = draft.serviceTier === tier.id;
                  return (
                    <Pressable
                      key={tier.id}
                      onPress={() => set("serviceTier", active ? "" : tier.id)}
                      disabled={isSubmitting}
                      accessibilityLabel={`${t("agents.new.speedLabel")}: ${tier.name}`}
                      className={cn(
                        "rounded-full border px-3 py-1.5",
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border bg-secondary/50",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-caption",
                          active ? "text-foreground font-medium" : "text-muted-foreground",
                        )}
                      >
                        {tier.name || tier.id}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <TextField
                value={draft.serviceTier}
                onChangeText={(text) => set("serviceTier", text)}
                placeholder={t("agents.new.speedPlaceholder")}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSubmitting}
              />
            )}
          </View>
        </View>
      ) : null}

      <ModelPickerSheet
        visible={modelPickerOpen}
        models={catalogModels}
        loading={modelsQuery.isPending}
        failed={modelsQuery.isError}
        value={draft.model}
        onPick={handleModelChange}
        onClear={() => handleModelChange("")}
        onClose={() => setModelPickerOpen(false)}
      />

      {/* ---- Access ---- */}
      <SectionLabel
        icon="lock-closed-outline"
        title={t("agents.new.access")}
        hint={
          isEdit && !canEditAccess
            ? t("agents.edit.accessOwnerOnly")
            : t("agents.new.accessHint")
        }
      />

      <View className="gap-1">
        <RadioGroup
          value={draft.permissionScope}
          onValueChange={(v) => set("permissionScope", v as PermissionScope)}
          disabled={!canEditAccess || isSubmitting}
        >
          {PERMISSION_SCOPES.map((scope) => {
            const active = draft.permissionScope === scope.value;
            return (
              <Pressable
                key={scope.value}
                onPress={() => set("permissionScope", scope.value)}
                disabled={!canEditAccess || isSubmitting}
                className={cn(
                  "flex-row items-center gap-2.5 rounded-md px-2 py-2",
                  active && "bg-secondary",
                )}
              >
                <RadioGroupItem
                  value={scope.value}
                  aria-label={t(scope.titleKey)}
                  disabled={!canEditAccess || isSubmitting}
                />
                <View className="flex-1">
                  <Text className="text-body font-medium text-foreground">
                    {t(scope.titleKey)}
                  </Text>
                  <Text className="text-caption text-muted-foreground">
                    {t(scope.descKey)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </RadioGroup>
      </View>

      {draft.permissionScope === "members" ? (
        <View className="gap-1.5">
          <Pressable
            onPress={() => setMemberPickerOpen(true)}
            disabled={!canEditAccess || isSubmitting}
            accessibilityLabel={t("agents.new.membersLabel")}
            className={cn(
              "flex-row items-center gap-2.5 rounded-md border px-3 py-2.5",
              showErrors && gate.accessInvalid
                ? "border-destructive/60 bg-destructive/10"
                : "border-border bg-secondary/50",
            )}
          >
            <Ionicons name="people-outline" size={16} color={theme.mutedForeground} />
            <Text
              className={cn(
                "flex-1 text-body",
                selectedMembers.length > 0 ? "text-foreground" : "text-muted-foreground",
              )}
              numberOfLines={1}
            >
              {selectedMembers.length > 0
                ? selectedMembers.map((m) => m.name).join(", ")
                : t("agents.new.membersPlaceholder")}
            </Text>
            <Text className="text-caption text-muted-foreground tabular-nums">
              {selectedMembers.length > 0 ? `${selectedMembers.length}` : ""}
            </Text>
            <Ionicons name="chevron-down" size={16} color={theme.mutedForeground} />
          </Pressable>
          {showErrors && gate.accessInvalid ? (
            <FieldError text={t("agents.new.accessMembersRequired")} />
          ) : null}
          <MultiSelectSheet
            visible={memberPickerOpen}
            title={t("agents.new.membersLabel")}
            rows={effectiveMembers.map((m) => ({
              key: m.user_id,
              title: m.name,
            }))}
            selectedKeys={draft.memberIds}
            state={membersRead.state}
            onRetry={membersRead.retry}
            emptyText={t("agents.new.membersEmpty")}
            leading={(row) => (
              <ActorAvatar type="member" id={row.key} size={32} />
            )}
            onToggle={(id) => {
              const next = new Set(draft.memberIds);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              set("memberIds", next);
            }}
            onClose={() => setMemberPickerOpen(false)}
          />
        </View>
      ) : null}

      {/* Submit */}
      {formError ? (
        <View className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5">
          <Text className="text-body text-destructive">{formError}</Text>
        </View>
      ) : null}

      <Button onPress={() => void handleSubmit()} disabled={isSubmitting}>
        <Text>
          {isSubmitting
            ? isEdit
              ? t("agents.edit.saving")
              : t("agents.new.creating")
            : isEdit
              ? t("agents.edit.save")
              : t("agents.new.create")}
        </Text>
      </Button>
    </View>
  );
}

function SectionLabel({
  icon,
  title,
  hint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  hint: string;
}) {
  const palette = useThemePalette();
  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-1.5">
        <Ionicons name={icon} size={15} color={palette.mutedForeground} />
        <Text className="text-body font-semibold text-foreground">{title}</Text>
      </View>
      <Text className="text-caption text-muted-foreground/80">{hint}</Text>
    </View>
  );
}

function FieldLabel({ text, required = false }: { text: string; required?: boolean }) {
  return (
    <View className="flex-row items-center gap-1">
      <Text className="text-caption font-medium text-muted-foreground uppercase tracking-wide">
        {text}
      </Text>
      {required ? <Text className="text-destructive">*</Text> : null}
    </View>
  );
}

function FieldError({ text }: { text: string }) {
  return <Text className="text-caption text-destructive">{text}</Text>;
}