/**
 * Shared message composer used by both the issue-comment thread and the
 * chat tab. Two visual states:
 *
 *   collapsed → pill button (configurable label / icon). Minimal vertical
 *               footprint so the list above gets the full screen.
 *   expanded  → optional reply chip → chip row (@ + image + file) →
 *               plain TextInput → toolbar (`@ 📷 📎 ──── [➤ or Stop]`).
 *
 * Mentions / images / files all live in the chip row OUTSIDE the text
 * input. The input itself is a plain RN `<TextInput multiline>` — no
 * controlled selection, no inline overlays. On submit the composer
 * prepends mention markdown links to the typed text and attaches
 * `attachmentIds`. Server-side mention regex
 * (`server/internal/util/mention.go:16`) parses them as if they were
 * inline.
 *
 * Mention picker is a formSheet route, pushed via `mentionPickerPath`.
 * That route writes selections into `useMentionDraftStore`; this composer
 * reads from the same store.
 *
 * Why a shared component:
 *   - Comment and chat composers want byte-identical UI / interaction.
 *   - Chat-specific differences are slim: controlled draft text (parent
 *     owns the value for cross-session persistence), Stop button during
 *     agent execution. Both addressed via optional props.
 *
 * What this component does NOT own:
 *   - The submit action — `onSubmit` is the caller's escape hatch (it
 *     wires `useCreateComment` on the comment side, the chat send burst
 *     on the chat side).
 *   - Reply target lifecycle — comment passes in `replyTarget` +
 *     `onClearReplyTarget` from its store; chat doesn't.
 *   - Stop visual / animation — chat passes a `renderStop()` slot when
 *     `isSending` is true.
 *
 * Cleanup: mention draft store cleared on unmount so navigating away
 * from comment-A's draft doesn't leak `@张三` into comment-B's composer.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Alert, ActivityIndicator, Keyboard, Pressable, ScrollView, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { api, MAX_FILE_SIZE } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useMentionDraftStore } from "@/data/stores/mention-draft-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { memberListOptions } from "@/data/queries/members";
import { quickActionListOptions } from "@/data/queries/quick-actions";
import { skillListOptions } from "@/data/queries/skills";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { restoredAttachmentToComposerItem } from "@/lib/chat-draft-restore";
import type { Attachment } from "@multica/core/types";
import {
  buildBuiltinCommandItems,
  buildChatSkillItems,
  isQuickActionItem,
  matchSlashTrigger,
  quickActionIdFromItem,
  replaceSlashTrigger,
  type ChatSkillInput,
  type SlashCommandItem,
} from "@/lib/slash-command";
import {
  buildSkillPickerItems,
  matchSkillTrigger,
  replaceSkillTrigger,
  type SkillPickerItem,
  type SkillPickerMode,
  type SkillTriggerSourceItem,
} from "@/lib/skill-trigger";
import { composerActions, type RunningReplyMode } from "@/lib/composer-actions";
import { ActionSheet } from "@/lib/action-sheet";
import { stripMarkdown } from "@/lib/strip-markdown";
import { Text } from "@/components/ui/text";
import { useTranslation } from "@/lib/i18n/react";
import { formatStorageLimitErrorMessage } from "@/lib/storage-usage";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { IconButton } from "@/components/ui/icon-button";
import { SkillSuggestionBar } from "@/components/composer/skill-suggestion-bar";
import {
  ComposerAttachmentRow,
  type ComposerAttachmentItem,
  type MentionChip,
} from "@/components/issue/composer-attachment-row";

export interface MessageComposerReplyTarget {
  actorName: string;
  preview: string;
}

interface Props {
  /** Submit callback. Composer awaits this; on rejection it restores text,
   *  attachments, and mentions so the user can retry without losing
   *  context. Resolved promise → text + chips cleared, composer collapses
   *  back to pill. */
  onSubmit: (args: {
    content: string;
    attachmentIds: string[];
    mentions: MentionChip[];
    /** Agents the user skipped via the trigger preview. Populated by the
     *  comment composer (see `suppressAgentIds` prop); chat ignores it. */
    suppressAgentIds?: string[];
    /** Running turns that take this message instead of starting a follow-up
     *  run (see `steerTaskIds` prop); chat ignores it. */
    steerTaskIds?: string[];
    /** True when submitted as a queued follow-up for the next turn (chat Steer vs Queue). */
    queue?: boolean;
  }) => Promise<void>;

  /** Push target for the `@` button. The picker route reads /
   *  writes `useMentionDraftStore` directly. */
  mentionPickerPath: Href;

  /** Attachment upload context — forwarded to `api.uploadFile`. Comment
   *  passes `issueId`; chat passes `chatSessionId` when bound to a session
   *  (single-owner constraint: never pass both issueId and chatSessionId). */
  uploadContext?: { issueId?: string; commentId?: string; chatSessionId?: string };

  placeholder?: string;
  pillLabel?: string;
  pillIcon?: keyof typeof Ionicons.glyphMap;

  /** Optional controlled-text mode. When `value` + `onChangeText` are
   *  both provided, the parent owns the draft (chat: persists to its
   *  draft store across sessions). When omitted, composer manages its
   *  own internal text state (comment). */
  value?: string;
  onChangeText?: (next: string) => void;

  /** Optional reply chip (comment only). */
  replyTarget?: MessageComposerReplyTarget | null;
  onClearReplyTarget?: () => void;

  /** Composer enters "auto-expanded + focused" mode when this changes to
   *  a truthy stable key. Comment uses it to react to long-press → reply
   *  flow. Chat doesn't pass it. */
  expandTrigger?: string | null;

  /** When `isSending` is true AND `renderStop` is provided, the trailing
   *  send button is replaced by whatever `renderStop` returns. Chat uses
   *  this to show a Stop affordance while the agent is running. */
  isSending?: boolean;
  renderStop?: () => ReactNode;

  /** Mirror of web `chat-input.tsx`'s `allowSubmitWhileRunning`
   *  (`pendingTask.supports_queue === true`). When the in-flight run accepts
   *  follow-ups, the one trailing slot swaps Stop → "Queue message" as soon
   *  as the composer holds content, so a follow-up can be enqueued without
   *  cancelling the current turn. Empty composer / in-flight upload keep
   *  Stop, and so does any run that does not declare queue support. */
  allowSubmitWhileRunning?: boolean;

  /** Server-confirmed steering capability for the active turn (after active-skill gating). */
  canSteerWhileSending?: boolean;
  /** User preference for default send behavior while an agent is running. */
  defaultReplyMode?: RunningReplyMode;
  /** Long-pressing Send while running with content offers the alternate mode (Queue vs Steer). */
  queueAction?: {
    queueAccessibilityLabel: string;
    steerAccessibilityLabel: string;
    queueLabel: string;
    steerLabel: string;
    cancelLabel: string;
  };

  /** Enables independent `$skill` suggestion bar (MUL-11460) for ephemeral
   *  workspace skill mounting alongside bound agent skills. */
  skillPicker?: {
    mode?: SkillPickerMode;
    targetSkills?: readonly SkillTriggerSourceItem[];
  };

  /** Hard-disable. Used when chat has no usable agent. The pill shows
   *  `disabledReason` instead of `pillLabel`, and the pill is
   *  non-interactive (cannot expand). */
  disabled?: boolean;
  disabledReason?: string;

  /** Comment-mode trigger-preview slot: rendered BELOW the editor while
   *  expanded, receiving the live draft (mention chips + plain text) so the
   *  caller can rebuild the exact markdown the server will see and render
   *  "who will start" chips. Mounts only when expanded, so the preview
   *  fetch never runs for a collapsed pill. */
  triggerPreviewSlot?: (draft: {
    text: string;
    mentions: MentionChip[];
  }) => ReactNode;

  /** Agents the user skipped via the trigger preview. Forwarded to
   *  `onSubmit` so the server does not enqueue runs for these targets. */
  suppressAgentIds?: string[];

  /** Running turns the user chose to deliver this message into
   *  (`steer_task_ids`). Forwarded to `onSubmit` unchanged. */
  steerTaskIds?: string[];

  /** Reports whether the draft holds at least one attachment. The comment
   *  composer needs it because a running turn can only take TEXT: while a
   *  file is staged, "add to current run" has to disappear from the recipient
   *  menu and a notice has to explain why. Fires only on a real change, so a
   *  parent may store it directly without a render loop. */
  onAttachmentsChange?: (hasAttachments: boolean) => void;

  /** When true the composer renders flush at the bottom of its parent
   *  while a `KeyboardStickyView` lifts it above the IME and the
   *  safe-area bottom inset is added (default). Chat and the inline
   *  issue comment composer both use this. Pass false only when a parent
   *  already owns keyboard handling and bottom-inset compensation. */
  manageKeyboard?: boolean;

  /** Enables the `/` command menu (MYS-681). Issue comment mode passes
   *  the issueId: typing a trailing `/` arms the menu of active quick
   *  actions + `/note`; picking a quick action inserts the server-
   *  rendered body (editable before send), `/note` inserts the plain
   *  prefix. Chat omits it — its `/` menu is the agent-skill picker
   *  below (`slashSkills`).
   *
   *  Exactly one of `slashCommands` / `slashSkills` is set per composer
   *  instance; both arm on the same trailing `/token` trigger. */
  slashCommands?: { issueId: string };

  /** Enables the chat `/` skill picker (MYS-682): typing a trailing `/`
   *  opens the active agent's skills (name + description, prefix/
   *  substring filter, MAX 20), picking one inserts `/{name} ` with a
   *  trailing space so the token stops matching. Unlike the quick-action
   *  menu the insert is synchronous plain text. An agent with no skills
   *  arms nothing — web's "no skills configured" empty state is skipped
   *  on mobile so normal typing is never interrupted (see MYS-682). */
  slashSkills?: ChatSkillInput[];

  /** A prompt the composer should adopt (#5219) — a cancelled turn's dismissed
   *  input, restored either from the cancel response or from a durable server
   *  row. Applied ONLY when `restoreReady` is true: the owner decides when the
   *  hand-off may happen (empty draft, session on screen, surface visible), and
   *  a request it cannot apply yet is a WAIT, not a decision — the owner
   *  re-offers it, so nothing is lost by not acting. */
  restoreRequest?: RestoreRequest | null;
  /** True when the owner has cleared the request for hand-off. */
  restoreReady?: boolean;
  /** Fired after the text + chips are actually written, so the owner can record
   *  the hand-off as terminal (ledger entry, durable-row consume, dequeue). */
  onRestoreApplied?: () => void;
}

/** See `Props.restoreRequest`. Attachments arrive as completed server rows and
 *  are staged without re-uploading. */
export interface RestoreRequest {
  id: string;
  content: string;
  attachments?: Attachment[];
}

function makeLocalId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Serialises mention chips into the markdown link form the backend
 *  regex parser recognises. The string lands at the START of the
 *  outgoing content; mobile can't position mentions inline because the
 *  TextInput is plain. Acceptable semantic difference vs web/desktop's
 *  rich editor (web supports anywhere-in-text).
 *
 *  Exported so the comment-side trigger-preview slot rebuilds the EXACT
 *  content the composer will submit — one source of truth for both. */
export function serializeMentions(chips: MentionChip[]): string {
  return chips
    .map((m) => {
      const label =
        m.type === "issue" || m.type === "project" || m.type === "doc"
          ? m.name
          : m.type === "all"
            ? "@all"
            : `@${m.name}`;
      return `[${label}](mention://${m.type}/${m.id})`;
    })
    .join(" ");
}

export function MessageComposer({
  onSubmit,
  mentionPickerPath,
  uploadContext,
  placeholder = "Type a message…",
  pillLabel = "Type a message…",
  pillIcon = "chatbubble-ellipses-outline",
  value: controlledValue,
  onChangeText: controlledOnChange,
  replyTarget = null,
  onClearReplyTarget,
  expandTrigger,
  isSending = false,
  renderStop,
  allowSubmitWhileRunning = false,
  canSteerWhileSending,
  defaultReplyMode = "steer",
  queueAction,
  disabled = false,
  disabledReason,
  manageKeyboard = true,
  slashCommands,
  slashSkills,
  skillPicker,
  triggerPreviewSlot,
  suppressAgentIds,
  steerTaskIds,
  onAttachmentsChange,
  restoreRequest,
  restoreReady = false,
  onRestoreApplied,
}: Props) {
  const { t, locale } = useTranslation();
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);
  const [expanded, setExpanded] = useState(false);
  const [internalText, setInternalText] = useState("");
  const [attachments, setAttachments] = useState<ComposerAttachmentItem[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Hybrid controlled / uncontrolled pattern (React-canonical). Chat
  // passes `value`/`onChangeText` for cross-session draft persistence;
  // comment omits both and the composer manages local state.
  const isControlled =
    controlledValue !== undefined && controlledOnChange !== undefined;
  const text = isControlled ? controlledValue : internalText;
  const setText = useCallback(
    (next: string) => {
      if (isControlled) {
        controlledOnChange(next);
      } else {
        setInternalText(next);
      }
    },
    [isControlled, controlledOnChange],
  );

  const mentions = useMentionDraftStore((s) => s.mentions);
  const removeMention = useMentionDraftStore((s) => s.remove);
  const clearMentions = useMentionDraftStore((s) => s.clear);

  // --- `/` menu: quick-action commands (issue comments, MYS-681) or
  // agent-skill picker (chat, MYS-682) --------------------------------
  // Armed on a TRAILING whitespace-delimited `/token` (see matchSlashTrigger).
  // The menu catalog re-derives on every render from its source: the
  // workspace's active quick actions (data arriving after the menu opens
  // grows it in place) or the active agent's skills from the chat screen.
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const { data: members = [] } = useQuery({
    ...memberListOptions(wsId),
    enabled: !!wsId && !!skillPicker,
  });
  const isGuest =
    members.find((m) => m.user_id === currentUserId)?.role === "guest";
  const { data: workspaceSkills = [] } = useQuery({
    ...skillListOptions(wsId),
    enabled: !!wsId && !!skillPicker && !isGuest,
  });
  const { data: quickActions = [] } = useQuery({
    ...quickActionListOptions(wsId, false),
    enabled: !!wsId && !!slashCommands,
  });
  const activeQuickActions = quickActions.filter((a) => a.status === "active");
  const [slashTrigger, setSlashTrigger] = useState<{
    from: number;
    query: string;
  } | null>(null);
  const [skillTrigger, setSkillTrigger] = useState<{
    from: number;
    query: string;
  } | null>(null);
  const [slashPendingId, setSlashPendingId] = useState<string | null>(null);
  const textRef = useRef(text);
  textRef.current = text;

  const slashMode: "commands" | "skills" | null = slashCommands
    ? "commands"
    : slashSkills
      ? "skills"
      : null;
  const buildCatalog = useCallback(
    (query: string): SlashCommandItem[] =>
      slashMode === "commands"
        ? buildBuiltinCommandItems(query, activeQuickActions)
        : slashMode === "skills" && slashSkills
          ? buildChatSkillItems(query, slashSkills)
          : [],
    [slashMode, activeQuickActions, slashSkills],
  );

  const onTextChange = useCallback(
    (next: string) => {
      setText(next);
      if (skillPicker && !isGuest) {
        const sTrig = matchSkillTrigger(next, { isGuest });
        setSkillTrigger(sTrig);
        if (sTrig) {
          setSlashTrigger(null);
          return;
        }
      } else {
        setSkillTrigger(null);
      }
      if (!slashMode) {
        setSlashTrigger(null);
        return;
      }
      const trig = matchSlashTrigger(next);
      setSlashTrigger(trig && buildCatalog(trig.query).length > 0 ? trig : null);
    },
    [setText, slashMode, buildCatalog, skillPicker, isGuest],
  );

  const skillMenuItems =
    skillTrigger && skillPicker && !isGuest
      ? buildSkillPickerItems(
          skillPicker.targetSkills ?? [],
          workspaceSkills,
          skillTrigger.query,
        )
      : [];
  const skillMenuVisible =
    skillTrigger !== null &&
    Boolean(skillPicker) &&
    !isGuest &&
    (skillMenuItems.length > 0 ||
      (skillPicker?.targetSkills?.length ?? 0) > 0 ||
      workspaceSkills.length > 0);

  const pickSkillItem = useCallback(
    (item: SkillPickerItem) => {
      if (!skillTrigger) return;
      const next = replaceSkillTrigger(
        textRef.current,
        skillTrigger.from,
        skillTrigger.query,
        item,
      );
      setText(next);
      setSkillTrigger(null);
    },
    [skillTrigger, setText],
  );

  const slashMenuItems =
    !skillMenuVisible && slashTrigger && slashMode
      ? buildCatalog(slashTrigger.query)
      : [];
  const slashMenuVisible =
    !skillMenuVisible &&
    slashTrigger !== null &&
    slashMode !== null &&
    slashMenuItems.length > 0;

  const pickSlashItem = useCallback(
    (item: SlashCommandItem) => {
      if (!slashTrigger || !slashMode) return;
      const { from, query } = slashTrigger;

      if (slashMode === "skills") {
        // Chat skill picker — synchronous plain-text insert with a trailing
        // space so the token stops matching and the menu does not re-open.
        // Web inserts a slashCommand node rendered as `/[label]` (MYS-682);
        // mobile has no such node type, and the byte-identical `/{name} `
        // prefix is what the user sees either way.
        setText(
          replaceSlashTrigger(textRef.current, from, query, `/${item.label} `),
        );
        setSlashTrigger(null);
        return;
      }

      if (slashMode === "commands" && slashCommands && isQuickActionItem(item)) {
        const qaid = quickActionIdFromItem(item);
        setSlashPendingId(qaid);
        void (async () => {
          try {
            // The "/query" text is deliberately left in place while the
            // request is in flight — web deletes nothing until the render
            // resolves (slash-command-suggestion.tsx command handler).
            const content = await api.renderQuickAction(
              slashCommands.issueId,
              qaid,
            );
            // Empty body = "insert nothing"; the command text stays put so
            // the user can pick again or edit it by hand.
            if (!content) return;
            // Mid-flight edit guard: replaceSlashTrigger no-ops when the text
            // under `from` no longer equals `/${query}`, mirroring web's doc
            // snapshot check. Menu closes only on a real insert.
            const applied = replaceSlashTrigger(
              textRef.current,
              from,
              query,
              content,
            );
            if (applied === textRef.current) return;
            setText(applied);
            setSlashTrigger(null);
          } catch (err) {
            // The command text is still there, so the user can retry.
            Alert.alert(
              t("composer.slashCommandErrorTitle"),
              err instanceof Error ? err.message : "Unknown error",
            );
          } finally {
            setSlashPendingId(null);
          }
        })();
        return;
      }

      // Built-in `/note` — insert the plain-text prefix with a trailing space
      // so the token stops matching and the menu does not re-open. Hand-typed
      // and menu-picked `/note ` are byte-identical for the backend prefix
      // match (web BUILTIN_COMMANDS).
      setText(replaceSlashTrigger(textRef.current, from, query, "/note "));
      setSlashTrigger(null);
    },
    [slashTrigger, slashMode, slashCommands, setText, t],
  );

  // Drop mention draft on composer unmount so navigating away doesn't
  // leak chips into the next composer's session.
  useEffect(() => {
    return () => {
      clearMentions();
    };
  }, [clearMentions]);

  // Auto-expand + focus when an `expandTrigger` changes. Comment uses
  // this to react to the long-press → reply flow setting a reply target.
  const triggerSeen = useRef<string | null>(null);
  if (
    expandTrigger &&
    triggerSeen.current !== expandTrigger &&
    !disabled
  ) {
    triggerSeen.current = expandTrigger;
    setExpanded(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  const hasInFlightUpload = attachments.some((a) => a.status === "uploading");
  const hasContent = text.trim().length > 0 || mentions.length > 0;
  const {
    canSend,
    showStop,
    offersAlternate,
    primaryQueues,
    alternateQueues,
  } = composerActions({
    isSending,
    allowSubmitWhileSending: allowSubmitWhileRunning,
    canSteerWhileSending,
    defaultReplyMode,
    hasStop: !!renderStop,
    hasQueueAction: !!queueAction,
    hasContent,
    hasInFlightUpload,
    submitting,
    disabled,
  });

  const expand = useCallback(() => {
    if (disabled) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setExpanded(true);
    // Tapping the pill = "I want to write a new message". Drop any
    // lingering reply target so a stale chip from a prior long-press →
    // dismiss-without-send cycle doesn't bleed into the fresh draft.
    onClearReplyTarget?.();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [disabled, onClearReplyTarget]);

  // Adopt a restored prompt (#5219) once the owner says it's time. The owner
  // owns every guard (session match, empty draft, surface visible), because only
  // it knows which session's draft this composer is showing — a request it
  // cannot apply is a WAIT and gets re-offered, so doing nothing here is safe.
  //
  // The hand-off is reported back AFTER the write, never before: the owner's
  // terminal action for a durable restore is to record it in the persisted
  // ledger and consume the server row, and firing that on an offer the composer
  // then declined would delete the prompt's only remaining copy.
  const appliedRestoreIdRef = useRef<string | null>(null);
  const restoreId = restoreRequest?.id ?? null;
  // Work in progress is judged HERE, not by the owner. The owner cannot see
  // staged attachments or mention chips, and reporting them upward closes a
  // render loop (owner state → hook deps → verdict → prop → this effect → owner
  // state), which on device showed up as "Maximum update depth exceeded" in
  // ChatTab. Declining to apply is equivalent: the owner keeps the request in
  // its slot, and this effect re-runs on every draft change, so the restore
  // lands the moment the user sends or clears what they were typing.
  const busy = text.trim().length > 0 || attachments.length > 0 || mentions.length > 0;
  // Tell the owner whether a running turn could take this draft. Reported only
  // on a real change: the owner stores it in state, and an unconditional call
  // on every render would re-render it forever (false → false is still a new
  // effect run). `attachments.length > 0` counts an in-flight upload too — the
  // file WILL be part of the message, so the recipient menu must already be
  // telling the truth while it uploads.
  const hasAttachments = attachments.length > 0;
  const reportedAttachments = useRef<boolean | null>(null);
  useEffect(() => {
    if (!onAttachmentsChange) return;
    if (reportedAttachments.current === hasAttachments) return;
    reportedAttachments.current = hasAttachments;
    onAttachmentsChange(hasAttachments);
  }, [hasAttachments, onAttachmentsChange]);
  useEffect(() => {
    if (!restoreRequest || !restoreId) {
      // The slot emptied — a released request (surface hidden, wrong session)
      // will be re-offered by the owner, and this latch must not reject it.
      appliedRestoreIdRef.current = null;
      return;
    }
    if (!restoreReady) return;
    if (appliedRestoreIdRef.current === restoreId) return;
    // A WAIT, not a decision: no latch is taken, nothing is reported, and the
    // request stays pending for the next render.
    if (busy) return;
    appliedRestoreIdRef.current = restoreId;
    setText(restoreRequest.content);
    setAttachments(
      (restoreRequest.attachments ?? []).map((a) =>
        restoredAttachmentToComposerItem(a, resolveAttachmentUrl),
      ),
    );
    // A restore lands in a composer the user is looking at; open it so the
    // recovered text is visible rather than parked behind a collapsed pill.
    if (restoreRequest.content.trim() || (restoreRequest.attachments?.length ?? 0) > 0) {
      setExpanded(true);
    }
    onRestoreApplied?.();
  }, [
    restoreReady,
    restoreRequest,
    restoreId,
    busy,
    text,
    attachments,
    mentions,
    setText,
    onRestoreApplied,
  ]);

  const handleSubmit = useCallback(async (queue = false) => {
    if (!canSend) return;
    const textSnap = text;
    const mentionsSnap = mentions;
    const attachmentsSnap = attachments;

    const mentionMd = serializeMentions(mentionsSnap);
    const trimmed = textSnap.trim();
    const content = mentionMd
      ? trimmed
        ? `${mentionMd} ${trimmed}`
        : mentionMd
      : trimmed;

    const activeIds = attachmentsSnap
      .filter((a) => a.status === "completed")
      .map((a) => a.id)
      .filter((id): id is string => !!id);

    // Optimistic clear: text + chips empty out immediately so the next
    // typing tick doesn't double-include them. Restored on rejection.
    setSlashTrigger(null);
    setSkillTrigger(null);
    setText("");
    setAttachments([]);
    clearMentions();
    setSubmitting(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      await onSubmit({
        content,
        attachmentIds: activeIds,
        mentions: mentionsSnap,
        suppressAgentIds,
        steerTaskIds,
        queue,
      });
      inputRef.current?.blur();
      Keyboard.dismiss();
      setExpanded(false);
    } catch {
      setText(textSnap);
      setAttachments(attachmentsSnap);
      mentionsSnap.forEach((m) =>
        useMentionDraftStore.getState().toggle(m),
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    canSend,
    text,
    mentions,
    attachments,
    setText,
    clearMentions,
    onSubmit,
    suppressAgentIds,
    steerTaskIds,
  ]);

  // Cross-platform long-press alternate mode (Queue vs Steer for this one message).
  const showAlternate = useCallback(() => {
    if (!offersAlternate || !queueAction || !canSend) return;
    Haptics.selectionAsync().catch(() => {});
    ActionSheet.showActionSheetWithOptions(
      {
        options: [
          alternateQueues ? queueAction.queueLabel : queueAction.steerLabel,
          queueAction.cancelLabel,
        ],
        cancelButtonIndex: 1,
      },
      (index) => {
        if (index === 0) void handleSubmit(alternateQueues);
      },
    );
  }, [offersAlternate, queueAction, canSend, alternateQueues, handleSubmit]);

  /** Streams a picked asset to /api/upload-file, updating the matching
   *  thumbnail's status as it goes. Pulled out so retry can call it
   *  again without re-opening the picker. */
  const startUpload = useCallback(
    async (
      localId: string,
      asset: { uri: string; name: string; type: string; size?: number },
    ) => {
      try {
        const result = await api.uploadFile(asset, uploadContext);
        setAttachments((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? {
                  ...it,
                  status: "completed",
                  id: result.id,
                  url: result.url,
                  downloadUrl: result.download_url,
                }
              : it,
          ),
        );
      } catch (err) {
        const message =
          formatStorageLimitErrorMessage(err, t, locale) ??
          (err instanceof Error ? err.message : "Unknown error");
        setAttachments((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? { ...it, status: "failed", error: message }
              : it,
          ),
        );
      }
    },
    [uploadContext, t, locale],
  );

  const onImagePress = useCallback(async () => {
    const picker = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 1,
    });
    if (picker.canceled) return;
    const picked = picker.assets[0];
    if (!picked) return;
    if (picked.fileSize != null && picked.fileSize > MAX_FILE_SIZE) {
      Alert.alert(t("common.fileTooLarge"), t("common.fileTooLargeMessage"));
      return;
    }
    const filename = picked.fileName ?? `image-${Date.now()}.jpg`;
    const mimeType = picked.mimeType ?? "image/jpeg";
    const localId = makeLocalId();
    setAttachments((prev) => [
      ...prev,
      {
        localId,
        localUri: picked.uri,
        filename,
        mimeType,
        size: picked.fileSize,
        status: "uploading",
      },
    ]);
    requestAnimationFrame(() => inputRef.current?.focus());
    await startUpload(localId, {
      uri: picked.uri,
      name: filename,
      type: mimeType,
      size: picked.fileSize,
    });
  }, [startUpload, t]);

  const onFilePress = useCallback(async () => {
    const picker = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
    });
    if (picker.canceled) return;
    const picked = picker.assets[0];
    if (!picked) return;
    if (picked.size != null && picked.size > MAX_FILE_SIZE) {
      Alert.alert(t("common.fileTooLarge"), t("common.fileTooLargeMessage"));
      return;
    }
    const mimeType = picked.mimeType ?? "application/octet-stream";
    const localId = makeLocalId();
    setAttachments((prev) => [
      ...prev,
      {
        localId,
        localUri: picked.uri,
        filename: picked.name,
        mimeType,
        size: picked.size,
        status: "uploading",
      },
    ]);
    requestAnimationFrame(() => inputRef.current?.focus());
    await startUpload(localId, {
      uri: picked.uri,
      name: picked.name,
      type: mimeType,
      size: picked.size,
    });
  }, [startUpload, t]);

  const onRemoveAttachment = useCallback((localId: string) => {
    setAttachments((prev) => prev.filter((it) => it.localId !== localId));
  }, []);

  const onRetryAttachment = useCallback(
    (localId: string) => {
      const item = attachments.find((it) => it.localId === localId);
      if (!item) return;
      setAttachments((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? { ...it, status: "uploading", error: undefined }
            : it,
        ),
      );
      void startUpload(localId, {
        uri: item.localUri,
        name: item.filename,
        type: item.mimeType,
        size: item.size,
      });
    },
    [attachments, startUpload],
  );

  const onAtPress = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    // `/` and `@` pickers never co-exist: opening the mention sheet closes
    // any armed slash menu so it can't linger over the returned composer
    // (MYS-682 exclusivity).
    setSlashTrigger(null);
    setSkillTrigger(null);
    router.push(mentionPickerPath);
  }, [mentionPickerPath]);

  /** Auto-collapse to pill when input loses focus AND nothing's worth
   *  keeping the composer expanded for. Deferred one tick so a toolbar
   *  IconButton tap (which briefly resigns first responder) doesn't
   *  trigger a collapse before its onPress runs. */
  const onBlur = useCallback(() => {
    setTimeout(() => {
      const empty =
        text.trim().length === 0 &&
        attachments.length === 0 &&
        mentions.length === 0;
      if (empty && !inputRef.current?.isFocused()) {
        setExpanded(false);
        onClearReplyTarget?.();
        setSlashTrigger(null);
        setSkillTrigger(null);
      }
    }, 80);
  }, [text, attachments.length, mentions.length, onClearReplyTarget]);

  const pillContent = (
    <View
      className="bg-background px-3 pt-2"
      style={{ paddingBottom: (manageKeyboard ? insets.bottom : 0) + 8 }}
    >
      <Pressable
        onPress={expand}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={pillLabel}
        accessibilityState={{ disabled }}
        className="min-h-12 flex-row items-center gap-2.5 rounded-[22px] border border-border bg-surface-1 px-4 py-2.5 active:bg-secondary"
      >
        <Ionicons
          name={pillIcon}
          size={18}
          color={theme.mutedForeground}
        />
        <Text className="min-w-0 flex-1 text-title-sm text-muted-foreground">
          {disabled && disabledReason ? disabledReason : pillLabel}
        </Text>
      </Pressable>
    </View>
  );

  const expandedContent = (
    <View
      className="bg-background px-3 pt-2 gap-2"
      style={{ paddingBottom: (manageKeyboard ? insets.bottom : 0) + 4 }}
    >
      {replyTarget && (
        <View className="px-3 py-1.5 rounded-md bg-secondary/60 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Ionicons
              name="return-up-back"
              size={14}
              color={theme.mutedForeground}
            />
            <Text
              className="flex-1 text-caption font-medium text-muted-foreground"
              numberOfLines={1}
            >
              {t("chat.replyingTo", { name: replyTarget.actorName })}
            </Text>
            <Pressable
              onPress={onClearReplyTarget}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("a11y.cancelReply")}
            >
              <Ionicons
                name="close-circle"
                size={16}
                color={theme.mutedForeground}
              />
            </Pressable>
          </View>
          {replyTarget.preview ? (
            <Text
              className="text-caption text-muted-foreground pl-5"
              numberOfLines={2}
            >
              {stripMarkdown(replyTarget.preview)}
            </Text>
          ) : null}
        </View>
      )}

      <View
        className="rounded-[22px] border border-border bg-surface-1"
        style={{ borderCurve: "continuous" }}
      >
        {(mentions.length > 0 || attachments.length > 0) ? (
          <View className="px-2 pt-2 pb-1">
            <ComposerAttachmentRow
              mentions={mentions}
              attachments={attachments}
              onRemoveMention={removeMention}
              onRemoveAttachment={onRemoveAttachment}
              onRetryAttachment={onRetryAttachment}
            />
          </View>
        ) : null}

        <View className="relative">
          <SkillSuggestionBar
            visible={skillMenuVisible}
            items={skillMenuItems}
            query={skillTrigger?.query ?? ""}
            mode={skillPicker?.mode ?? "execute"}
            onSelect={pickSkillItem}
          />
          {slashMenuVisible ? (
            <View
              className="absolute left-2 right-2 bottom-full mb-1 z-50 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
              style={{ maxHeight: 240, elevation: 6 }}
            >
              <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
                {slashMenuItems.map((item) => {
                  const qa = isQuickActionItem(item);
                  const pending =
                    qa && slashPendingId === quickActionIdFromItem(item);
                  const description =
                    item.id === "note"
                      ? t("composer.slashNoteDescription")
                      : item.description;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => pickSlashItem(item)}
                      disabled={pending}
                      accessibilityRole="button"
                      accessibilityLabel={`/${item.label}`}
                      className="min-h-12 flex-row items-center gap-2 px-3 py-2 active:bg-secondary"
                    >
                      {pending ? (
                        <ActivityIndicator
                          size="small"
                          color={theme.primary}
                        />
                      ) : (
                        <Ionicons
                          name={
                            qa
                              ? "flash-outline"
                              : slashMode === "skills"
                                ? "sparkles-outline"
                                : "document-text-outline"
                          }
                          size={16}
                          color={theme.mutedForeground}
                        />
                      )}
                      <View className="flex-1">
                        <Text className="text-body font-medium text-foreground">
                          /{item.label}
                        </Text>
                        {description ? (
                          <Text
                            className="text-caption text-muted-foreground"
                            numberOfLines={1}
                          >
                            {description}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
          <TextInput
            ref={inputRef}
            value={text}
            onChangeText={onTextChange}
            onBlur={onBlur}
            placeholder={placeholder}
            placeholderTextColor={theme.mutedForeground}
            multiline
            editable={!disabled}
            className="px-4 pt-3 pb-1 text-title-sm text-foreground"
            style={{ minHeight: 28, maxHeight: 140, textAlignVertical: "top" }}
          />
        </View>

        <View className="flex-row items-center px-1.5 pb-1.5 pt-1">
          {/* @ leads the toolbar — highest-signal attachment (only one
           *  that drives notifications) and cross-resource (people +
           *  issues), pride-of-place left. */}
          <IconButton
            name="at"
            iconSize={20}
            color={mentions.length > 0 ? theme.primary : undefined}
            onPress={onAtPress}
            accessibilityLabel={t("a11y.mentionSomeone")}
            className="size-12 rounded-full"
          />
          <IconButton
            name="image-outline"
            iconSize={20}
            onPress={onImagePress}
            accessibilityLabel={t("a11y.uploadImage")}
            className="size-12 rounded-full"
          />
          <IconButton
            name="attach-outline"
            iconSize={20}
            onPress={onFilePress}
            accessibilityLabel={t("a11y.uploadFile")}
            className="size-12 rounded-full"
          />
          <View className="flex-1" />
          {showStop && renderStop ? (
            renderStop()
          ) : (
            <Pressable
              onPress={() => void handleSubmit(primaryQueues)}
              onLongPress={offersAlternate ? showAlternate : undefined}
              delayLongPress={320}
              disabled={!canSend}
              className="size-12 shrink-0 items-center justify-center rounded-full active:bg-secondary"
              accessibilityRole="button"
              accessibilityLabel={
                primaryQueues
                  ? (queueAction?.queueAccessibilityLabel ?? t("a11y.queueSend"))
                  : isSending && allowSubmitWhileRunning && canSteerWhileSending
                    ? (queueAction?.steerAccessibilityLabel ?? t("a11y.send"))
                    : t("a11y.send")
              }
              accessibilityState={{ disabled: !canSend }}
            >
              <View className={cn(
                "size-9 items-center justify-center rounded-full",
                canSend ? "bg-primary" : "bg-secondary",
              )}>
                <Ionicons
                  name={primaryQueues ? "arrow-up-circle-outline" : "arrow-up"}
                  size={19}
                  color={canSend ? theme.primaryForeground : theme.mutedForeground}
                />
              </View>
            </Pressable>
          )}
        </View>
      </View>

      {triggerPreviewSlot ? (
        <View className="rounded-lg bg-secondary/40 px-1.5 pb-0.5 pt-1">
          {triggerPreviewSlot({ text, mentions })}
        </View>
      ) : null}
    </View>
  );

  const body = expanded ? expandedContent : pillContent;

  // When a parent owns keyboard handling instead (rare; pass
  // manageKeyboard={false}), skip the KeyboardStickyView — double-stacking
  // causes the composer to jump twice on keyboard show.
  if (!manageKeyboard) return body;

  return (
    <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
      {body}
    </KeyboardStickyView>
  );
}
