/**
 * Clears the viewer's unread mark while an issue detail screen is visible in the
 * foreground: when the issue is opened, and when a run finishes while it stays
 * open.
 *
 * Mirrors `packages/views/issues/hooks/use-mark-issue-read-while-viewing.ts`:
 *   - Keeps a `manual` mark set while the issue is already open, so tapping
 *     "Mark as unread" does not immediately undo itself.
 *   - Never clears while the app is backgrounded or the screen is blurred.
 *   - Clears each `(outcome, created_at)` mark at most once per viewing so a
 *     failed write that rolls back never enters a retry loop.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import type { IssueUnread } from "@multica/core/types";
import { issueUnreadOptions } from "@/data/queries/issue-unread";
import { useMarkIssueRead } from "@/data/mutations/issue-unread";

export interface IssueReadViewingState {
  viewedIssueId: string | null;
  clearedMark: string | null;
}

export const INITIAL_ISSUE_READ_VIEWING_STATE: IssueReadViewingState = {
  viewedIssueId: null,
  clearedMark: null,
};

export interface IssueReadViewingInput {
  issueId: string;
  isSuccess: boolean;
  active: boolean;
  unread: IssueUnread | null;
}

/**
 * Pure transition step for auto-clearing an issue's unread mark while viewing.
 * Extracted for deterministic unit testing in the Node vitest lane.
 */
export function nextIssueReadAutoClear(
  state: IssueReadViewingState,
  input: IssueReadViewingInput,
): { shouldMarkRead: boolean; nextState: IssueReadViewingState } {
  const { issueId, isSuccess, active, unread } = input;
  if (!issueId || !isSuccess || !active) {
    return { shouldMarkRead: false, nextState: state };
  }
  const opening = state.viewedIssueId !== issueId;
  const clearedMark = opening ? null : state.clearedMark;
  if (!unread || (!opening && unread.outcome === "manual")) {
    return {
      shouldMarkRead: false,
      nextState: { viewedIssueId: issueId, clearedMark },
    };
  }
  const mark = `${unread.outcome}|${unread.created_at}`;
  if (clearedMark === mark) {
    return {
      shouldMarkRead: false,
      nextState: { viewedIssueId: issueId, clearedMark },
    };
  }
  return {
    shouldMarkRead: true,
    nextState: { viewedIssueId: issueId, clearedMark: mark },
  };
}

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

export function useMarkIssueReadWhileViewing(
  wsId: string | null,
  issueId: string,
) {
  const foreground = useAppForeground();
  const isFocused = useIsFocused();
  const select = useCallback(
    (items: IssueUnread[]) =>
      items.find((item) => item.issue_id === issueId) ?? null,
    [issueId],
  );
  const { data: unread = null, isSuccess } = useQuery({
    ...issueUnreadOptions(wsId),
    select,
    enabled: !!wsId && !!issueId,
  });
  const { mutate: markRead } = useMarkIssueRead(wsId);
  const stateRef = useRef<IssueReadViewingState>(
    INITIAL_ISSUE_READ_VIEWING_STATE,
  );

  useEffect(() => {
    const { shouldMarkRead, nextState } = nextIssueReadAutoClear(
      stateRef.current,
      {
        issueId,
        isSuccess,
        active: foreground && isFocused,
        unread,
      },
    );
    stateRef.current = nextState;
    if (shouldMarkRead) {
      markRead(issueId);
    }
  }, [issueId, isSuccess, foreground, isFocused, unread, markRead]);
}
