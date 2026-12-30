/**
 * Chat composer — thin wrapper around the shared `<MessageComposer>` with
 * chat-specific wiring:
 *
 *   - **Controlled text**: parent (chat.tsx) owns the draft via
 *     `useChatDraftsStore` so switching sessions rehydrates the right
 *     draft. Pass `value` + `onChangeText` through.
 *   - **Stop button**: while an agent task is running for the active
 *     session, `sending` flips true and we replace the Send button slot
 *     with a Stop affordance (filled foreground bg + stop glyph). Tap →
 *     `onStop()` cancels the in-flight task.
 *   - **Mention picker mode=chat**: chat is user ↔ single agent so
 *     @member / @agent / @squad / @all are noise + would notify the
 *     wrong people. Picker route honors `?mode=chat` and surfaces only
 *     Issues (useful for "reference this ticket for context").
 *   - **No reply target**: chat is a flat conversation; passes no
 *     reply chip.
 *   - **No upload context**: chat attachments are session-scoped; the
 *     server back-fills `chat_message_id` on each row when the message
 *     persists (server-side). `MessageComposer` calls `api.uploadFile`
 *     without `{ issueId, commentId }`.
 *   - **Parent owns keyboard**: chat.tsx wraps the composer in a
 *     `KeyboardStickyView` (react-native-keyboard-controller), so
 *     `manageKeyboard={false}` stops the composer from stacking its own
 *     keyboard handling on top. The Chat screen also sets
 *     `tabBarHideOnKeyboard` ((tabs)/_layout.tsx) so the full-keyboard-
 *     height lift lands flush against the IME — with the tab bar visible
 *     the composer would float above the keyboard by the bar's height.
 *
 * Previously a hand-written 400-LOC twin of inline-comment-composer.tsx;
 * now ~50 LOC plus the StopButton subcomponent.
 */
import { useCallback } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import type { ChatQuotedMessage } from "@multica/core/types";
import type { ChatSkillInput } from "@/lib/slash-command";
import {
  resolveCanSteerDraft,
  type RunningReplyMode,
} from "@/lib/composer-actions";
import { MessageComposer } from "@/components/composer/message-composer";
import type { RestoreRequest } from "@/components/composer/message-composer";
import { ChatProjectContextRow } from "@/components/chat/chat-project-context-row";
import { ChatQuoteBar } from "@/components/chat/chat-quote";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import { motionDuration, useAppearanceA11y } from "@/lib/appearance-a11y-runtime";

interface Props {
  /** Current draft text (controlled). Empty string = no draft. */
  value: string;
  /** Fired on every keystroke. The caller writes to the drafts store. */
  onChangeText: (next: string) => void;
  /** Send the serialised markdown content + the completed attachments'
   *  server ids. Caller resets the input by setting `value=""` after a
   *  successful send. */
  onSend: (
    content: string,
    attachmentIds: string[],
    options?: { queue?: boolean },
  ) => Promise<void> | void;
  /** Cancel the in-flight agent task. Only callable while `sending===true`. */
  onStop: () => void;
  /** True while an agent task is running for the active session. The
   *  composer swaps Send for Stop. */
  sending: boolean;
  /** Queued tasks remain busy, but do not expose Stop without draft restore. */
  allowStop?: boolean;
  /** `pendingTask.supports_queue === true` — the running turn accepts follow-ups. */
  queueSendEnabled?: boolean;
  /** Server-confirmed steering capability (`pendingTask.can_supplement`). */
  canSteerWhileSending?: boolean;
  /** User preference for default reply behavior while an agent is running. */
  defaultReplyMode?: RunningReplyMode;
  /** The active agent's embedded skills (`Agent.skills`). Drives the `$`
   *  independent skill picker alongside workspace skills for ephemeral mounting. */
  activeAgentSkills?: ChatSkillInput[];
  /** Hard-disable typing + send. Used when there's no usable agent in the
   *  workspace or the session is archived (legacy). */
  disabled?: boolean;
  /** When `disabled`, replaces the pill label with the reason. */
  disabledReason?: string;
  /** Active chat session id — the PATCH target for project-context edits.
   *  Undefined for a brand-new chat (no session yet), which hides the row. */
  sessionId?: string | null;
  /** `ChatSession.project_id`. When set, a clearable project-context row
   *  renders above the composer (web chat-input parity). */
  projectId?: string | null;
  /** `chatProjectContextUnsupported(runtime)` — renders the "runtime does not
   *  support project context" warning in the same row. */
  projectContextUnsupported?: boolean;
  /** True while a turn is in flight — locks the project chip (web
   *  `projectSelectionEnabled`). */
  projectContextDisabled?: boolean;
  /** A cancelled prompt the chat screen wants this composer to adopt (#5219).
   *  Forwarded verbatim; see `MessageComposer`'s doc for the hand-off rules. */
  restoreRequest?: RestoreRequest | null;
  /** The chat screen's verdict that the hand-off may happen now. */
  restoreReady?: boolean;
  /** Fired after the restored text + chips are actually written. */
  onRestoreApplied?: () => void;
  /** Earlier message the user is replying to (MUL-12061). */
  quotedMessage?: ChatQuotedMessage | null;
  /** Display name of the conversation's agent for the quote bar. */
  agentName?: string;
  /** Clears only the quoted target while preserving the draft body. */
  onClearQuotedMessage?: () => void;
  /** Optional tap handler on the quote preview bar to scroll to the original. */
  onPressQuotedPreview?: (messageId: string) => void;
  /** Auto-expand and focus the composer when a quote reply is picked. */
  expandTrigger?: string | null;
}

const IS_IOS = process.env.EXPO_OS === "ios";

export function ChatComposer({
  value,
  onChangeText,
  onSend,
  onStop,
  sending,
  allowStop = true,
  queueSendEnabled = false,
  canSteerWhileSending,
  defaultReplyMode = "steer",
  disabled = false,
  disabledReason,
  activeAgentSkills,
  sessionId,
  projectId,
  projectContextUnsupported = false,
  projectContextDisabled = false,
  restoreRequest,
  restoreReady = false,
  onRestoreApplied,
  quotedMessage = null,
  agentName,
  onClearQuotedMessage,
  onPressQuotedPreview,
  expandTrigger = null,
}: Props) {
  const { t } = useTranslation();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);

  const onSubmit = useCallback(
    async ({
      content,
      attachmentIds,
      queue,
    }: {
      content: string;
      attachmentIds: string[];
      queue?: boolean;
    }) => {
      await onSend(content, attachmentIds, queue ? { queue: true } : undefined);
    },
    [onSend],
  );

  const handleStop = useCallback(() => {
    if (IS_IOS) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    onStop();
  }, [onStop]);

  return (
    <>
      {/* Web renders the clearable project pill inside the composer surface;
          on mobile the collapsed/expanded composer owns that chrome, so the
          row sits just above it (parent wraps both in a KeyboardStickyView so
          they lift as one). No session id yet → a brand-new chat, no binding
          to show. */}
      {sessionId ? (
        <ChatProjectContextRow
          sessionId={sessionId}
          projectId={projectId}
          projectContextUnsupported={projectContextUnsupported}
          disabled={projectContextDisabled}
        />
      ) : null}
      {quotedMessage && onClearQuotedMessage ? (
        <ChatQuoteBar
          quoted={quotedMessage}
          agentName={agentName}
          onClear={onClearQuotedMessage}
          onPressPreview={onPressQuotedPreview}
        />
      ) : null}
      <MessageComposer
        value={value}
        onChangeText={onChangeText}
        onSubmit={onSubmit}
        uploadContext={sessionId ? { chatSessionId: sessionId } : undefined}
        expandTrigger={expandTrigger}
        mentionPickerPath={{
          pathname: "/[workspace]/mention-picker",
          params: { workspace: wsSlug ?? "", mode: "chat" },
        }}
        placeholder={sending ? t("chat.agentWorking") : t("chat.placeholder")}
        pillLabel={
          sending
            ? t("chat.agentWorking")
            : disabled
              ? (disabledReason ?? t("chat.unavailable"))
              : t("chat.placeholder")
        }
        pillIcon="chatbubble-ellipses-outline"
        disabled={disabled}
        disabledReason={disabledReason}
        isSending={sending}
        allowSubmitWhileRunning={queueSendEnabled}
        canSteerWhileSending={resolveCanSteerDraft(canSteerWhileSending, value)}
        defaultReplyMode={defaultReplyMode}
        queueAction={{
          queueAccessibilityLabel: t("a11y.queueSend"),
          steerAccessibilityLabel: t("chat.steer.actionLabel"),
          queueLabel: t("chat.steer.afterRun"),
          steerLabel: t("chat.steer.steerNow"),
          cancelLabel: t("common.cancel"),
        }}
        skillPicker={{
          mode: "execute",
          targetSkills: activeAgentSkills ?? [],
        }}
        renderStop={allowStop ? () => <StopButton onPress={handleStop} /> : undefined}
        manageKeyboard={false}
        restoreRequest={restoreRequest}
        restoreReady={restoreReady}
        onRestoreApplied={onRestoreApplied}
      />
    </>
  );
}

function StopButton({ onPress }: { onPress: () => void }) {
  const { theme, reduceMotion } = useAppearanceA11y();
  const { t } = useTranslation();
  return (
    <Animated.View
      key="stop"
      entering={FadeIn.duration(motionDuration(120, reduceMotion))}
      exiting={FadeOut.duration(motionDuration(120, reduceMotion))}
    >
      <Pressable
        onPress={onPress}
        className="size-12 items-center justify-center rounded-full active:bg-secondary"
        accessibilityRole="button"
        accessibilityLabel={t("chat.stopAgent")}
      >
        <View className="size-9 items-center justify-center rounded-full bg-primary">
          <View
            style={{
              width: 10,
              height: 10,
              backgroundColor: theme.primaryForeground,
              borderRadius: 1.5,
            }}
          />
        </View>
      </Pressable>
    </Animated.View>
  );
}
