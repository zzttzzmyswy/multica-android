/**
 * Silently marks every unread inbox notification for an issue as read while the
 * issue detail screen is open in the foreground (`POST /api/inbox/issues/:id/read`).
 *
 * Mirrors web `packages/views/issues/hooks/use-mark-issue-inbox-read-while-viewing.ts`:
 *   - Disabled when opened from Inbox (`enabled = !fromInbox`), because Inbox
 *     manages the row it selected and respects explicit "Mark as unread".
 *   - Never fires while the app is backgrounded or the screen is blurred.
 *   - Re-triggers when a new unread `inbox:new` event for this issue arrives or
 *     after a WebSocket reconnect while viewing.
 *   - Writes at most once per `(wsId, issueId, generation)` key so a failed
 *     request never enters a retry loop.
 */
import { useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useMarkIssueInboxRead } from "@/data/mutations/inbox";
import { useWSSubscriptions } from "@/lib/use-ws-subscriptions";
import {
  nextIssueInboxReadDecision,
  type IssueInboxReadState,
} from "./issue-inbox-read-state";

export {
  nextIssueInboxReadDecision,
  type IssueInboxReadState,
};

function useAppForeground(): boolean {
  const [foreground, setForeground] = useState(
    () => AppState.currentState === "active",
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next: AppStateStatus) => {
      setForeground(next === "active");
    });
    return () => sub.remove();
  }, []);
  return foreground;
}

export function useMarkIssueInboxReadWhileViewing(
  wsId: string | null,
  issueId: string,
  enabled = true,
) {
  const foreground = useAppForeground();
  const isFocused = useIsFocused();
  const { mutate: markIssueInboxRead } = useMarkIssueInboxRead(wsId);
  const [generation, setGeneration] = useState(0);
  const stateRef = useRef<IssueInboxReadState>({ lastWrittenKey: null });

  useWSSubscriptions(
    (ws) => {
      if (!enabled || !issueId) return;
      return [
        ws.on("inbox:new", (payload) => {
          const item = (payload as { item?: { issue_id?: string | null; read?: boolean } } | null)?.item;
          if (item?.issue_id === issueId && !item.read) {
            setGeneration((n) => n + 1);
          }
        }),
        ws.onReconnect(() => {
          setGeneration((n) => n + 1);
        }),
      ];
    },
    [enabled, issueId],
  );

  useEffect(() => {
    const { shouldMarkRead, nextState } = nextIssueInboxReadDecision(
      stateRef.current,
      {
        enabled,
        wsId,
        issueId,
        active: foreground && isFocused,
        generation,
      },
    );
    stateRef.current = nextState;
    if (shouldMarkRead) {
      markIssueInboxRead(issueId);
    }
  }, [enabled, wsId, issueId, foreground, isFocused, generation, markIssueInboxRead]);
}
