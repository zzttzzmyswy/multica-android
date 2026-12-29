/**
 * Long-press handler for a chat message bubble. Exposes `onLongPress`
 * (drives a native iOS ActionSheetIOS) and `isPressed` (drives the
 * caller's highlight ring while the sheet is on screen).
 *
 * iOS-native first per apps/mobile/CLAUDE.md §UI components → waterfall
 * step 1: `ActionSheetIOS.showActionSheetWithOptions`. Zero custom
 * layout, zero animation, zero overflow math, zero new deps.
 *
 * Item set (v1, conditional):
 *   Copy · Select Text · Cancel
 *
 * Mirrors `useCommentLongPress` in `components/issue/comment-context-
 * menu.tsx` — kept as a sibling rather than a shared primitive because
 * we have only 2 callers (chat + comments). Below the "3 callers + no
 * native alternative" threshold in apps/mobile/CLAUDE.md.
 */
import { useCallback, useState } from "react";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { ActionSheet } from "@/lib/action-sheet";
import type { ChatMessage } from "@multica/core/types";
import { useChatSelectStore } from "@/data/chat-select-store";
import { isQuotableChatMessage } from "@/lib/chat-quote";
import { useTranslation } from "@/lib/i18n/react";

export interface ChatMessageLongPressOptions {
  /** Quote this message in the composer. Absent when chat is read-only/disabled. */
  onQuote?: (message: ChatMessage) => void;
}

export function useChatMessageLongPress(
  message: ChatMessage,
  options?: ChatMessageLongPressOptions,
): { onLongPress: () => void; isPressed: boolean } {
  const [isPressed, setIsPressed] = useState(false);
  const { t } = useTranslation();
  const onQuote = options?.onQuote;

  const onLongPress = useCallback(() => {
    const hasContent = !!message.content;
    const canQuote = Boolean(onQuote && isQuotableChatMessage(message));
    if (!hasContent && !canQuote) return;

    Haptics.selectionAsync().catch(() => {});
    setIsPressed(true);

    type Action =
      | { kind: "quote" }
      | { kind: "copy" }
      | { kind: "select" }
      | { kind: "cancel" };

    const sheetOptions: string[] = [];
    const actions: Action[] = [];
    const push = (label: string, action: Action) => {
      sheetOptions.push(label);
      actions.push(action);
    };

    if (canQuote) {
      push(t("chat.quote.reply"), { kind: "quote" });
    }
    if (hasContent) {
      push(t("menu.copy"), { kind: "copy" });
      push(t("menu.selectText"), { kind: "select" });
    }
    push(t("menu.cancel"), { kind: "cancel" });

    const cancelButtonIndex = sheetOptions.length - 1;

    ActionSheet.showActionSheetWithOptions(
      { options: sheetOptions, cancelButtonIndex },
      (i) => {
        setIsPressed(false);
        const action = actions[i];
        if (!action || action.kind === "cancel") return;

        switch (action.kind) {
          case "quote":
            onQuote?.(message);
            return;
          case "copy":
            if (message.content) {
              Clipboard.setStringAsync(message.content);
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
            }
            return;
          case "select":
            useChatSelectStore.getState().setSelecting(message.id);
            return;
        }
      },
    );
  }, [message, onQuote, t]);

  return { onLongPress, isPressed };
}
