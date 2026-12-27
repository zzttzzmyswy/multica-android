/**
 * Single-timer hook for Multica 1.0 Inbox Waiting issues
 * (`GET /api/issue-waiting-summaries`).
 *
 * Mirrors `packages/views/inbox/components/use-v1-waiting-issues.ts`:
 *   - Only queries when `enabled` (Multica 1.0 active, non-guest, screen focused);
 *   - Schedules ONE timer for the earliest finite wait boundary across all
 *     active rows (zero per-row timers), and re-checks on AppState resume;
 *   - Refetches when an overlapping wait's displayed rule passes while its
 *     aggregate `waiting_until` horizon remains live.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useQuery } from "@tanstack/react-query";
import type { IssueWaitingSummaryRow } from "@multica/core/types";
import { workspaceWaitingSummariesOptions } from "@/data/queries/issue-wakeups";
import {
  buildActiveWaitingMap,
  computeWaitingTimerState,
} from "@/lib/v1-waiting";

const MAX_TIMEOUT_MS = 2_147_483_647;
const EMPTY_WAITING_MAP: ReadonlyMap<string, IssueWaitingSummaryRow> =
  new Map();
const EMPTY_WAITING_IDS: ReadonlySet<string> = new Set();

export interface V1WaitingIssuesState {
  waitingByIssueId: ReadonlyMap<string, IssueWaitingSummaryRow>;
  waitingIssueIds: ReadonlySet<string>;
  isLoading: boolean;
  isRefetching: boolean;
  error: unknown;
  /** True when the waiting summary never loaded cleanly. */
  failed: boolean;
  retry: () => void;
}

export function useV1WaitingIssues(
  wsId: string | null | undefined,
  enabled: boolean,
): V1WaitingIssuesState {
  const canQuery = Boolean(enabled && wsId);
  const [now, setNow] = useState(() => Date.now());
  const refreshedExpiredKeyRef = useRef<string | null>(null);

  const query = useQuery({
    ...workspaceWaitingSummariesOptions(wsId ?? null),
    enabled: canQuery,
  });
  const { data, refetch } = query;
  const failed = canQuery && query.isError && data === undefined;

  const waitingByIssueId = useMemo(
    () => (canQuery ? buildActiveWaitingMap(data, now) : EMPTY_WAITING_MAP),
    [canQuery, data, now],
  );

  const waitingIssueIds = useMemo<ReadonlySet<string>>(
    () =>
      waitingByIssueId.size > 0
        ? new Set(waitingByIssueId.keys())
        : EMPTY_WAITING_IDS,
    [waitingByIssueId],
  );

  const { nextBoundaryMs, expiredDisplayKey } = useMemo(
    () => computeWaitingTimerState(waitingByIssueId, now),
    [waitingByIssueId, now],
  );

  useEffect(() => {
    if (!canQuery || !expiredDisplayKey) {
      refreshedExpiredKeyRef.current = null;
      return;
    }
    if (refreshedExpiredKeyRef.current === expiredDisplayKey) return;
    refreshedExpiredKeyRef.current = expiredDisplayKey;
    void refetch();
  }, [canQuery, expiredDisplayKey, refetch]);

  useEffect(() => {
    if (!canQuery || nextBoundaryMs === null) return;
    const remaining = nextBoundaryMs - Date.now();
    if (remaining <= 0) {
      setNow(Date.now());
      return;
    }
    const delay = Math.min(remaining + 50, MAX_TIMEOUT_MS);
    const id = setTimeout(() => setNow(Date.now()), delay);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() >= nextBoundaryMs) {
        setNow(Date.now());
      }
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [canQuery, nextBoundaryMs]);

  return {
    waitingByIssueId,
    waitingIssueIds,
    isLoading: canQuery && query.isLoading && !failed,
    isRefetching: query.isRefetching,
    error: query.error,
    failed,
    retry: () => void refetch(),
  };
}
