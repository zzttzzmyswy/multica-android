/**
 * Pure transition helper for auto-marking an issue's unread inbox items read
 * while viewing the issue outside Inbox (`POST /api/inbox/issues/:id/read`).
 * Kept in a zero-RN module so the Node vitest lane tests it directly.
 */
export interface IssueInboxReadState {
  lastWrittenKey: string | null;
}

export function nextIssueInboxReadDecision(
  state: IssueInboxReadState,
  input: {
    enabled: boolean;
    wsId: string | null;
    issueId: string;
    active: boolean;
    generation: number;
  },
): { shouldMarkRead: boolean; nextState: IssueInboxReadState } {
  const { enabled, wsId, issueId, active, generation } = input;
  if (!enabled || !wsId || !issueId) {
    return { shouldMarkRead: false, nextState: { lastWrittenKey: null } };
  }
  if (!active) {
    return { shouldMarkRead: false, nextState: state };
  }
  const key = `${wsId}|${issueId}|${generation}`;
  if (state.lastWrittenKey === key) {
    return { shouldMarkRead: false, nextState: state };
  }
  return { shouldMarkRead: true, nextState: { lastWrittenKey: key } };
}
