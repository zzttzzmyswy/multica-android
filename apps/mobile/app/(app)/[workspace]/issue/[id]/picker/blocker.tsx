/**
 * "Add a prerequisite" picker route — choose an issue that must end before
 * THIS one can start.
 *
 * Web parity: the Relations section's "+" → "add blocker"
 * (`views/issues/components/issue-blockers.tsx:IssueRelationTypeItems`, which
 * opens the `issue-add-blocker` modal). The write goes through
 * `useUpdateIssueBlockers`, i.e. a PUT on THIS issue with
 * `blocked_by: [selected.id]`, because the server stores the edge on the issue
 * that waits (`server/internal/handler/issue_blocker.go`).
 *
 * Exclusions, all server rules rather than preferences:
 *
 *   - the issue itself — the server refuses a self-edge (`ErrIssueBlockerSelf`);
 *   - anything already listed as a blocker, visible or not: re-adding an
 *     existing edge is a no-op the reader would read as "nothing happened";
 *   - anything this issue already blocks. A cycle between two issues is what
 *     the `issue_blocker_` constraints exist to refuse.
 *
 * No suggestion groups: unlike "mark as duplicate", there is no second list
 * that makes a sensible default here — a prerequisite is whatever the reader
 * has in mind, so the picker is search-first, exactly like set-parent.
 */
import { useMemo } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { Issue } from "@multica/core/types";
import { IssuePickerBody } from "@/components/issue/pickers/issue-picker-body";
import { issueDetailOptions } from "@/data/queries/issues";
import { useUpdateIssueBlockers } from "@/data/mutations/issues";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";

export default function IssueAddBlockerRoute() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const updateBlockers = useUpdateIssueBlockers(id);

  // The detail read is already cached by the screen underneath, so this costs
  // no request. Both directions are excluded: an issue that already blocks
  // this one would make a cycle the other way round.
  const { data: issue } = useQuery(issueDetailOptions(wsId, id));

  const excludeIds = useMemo(() => {
    const ids = new Set<string>([id]);
    for (const blocker of issue?.blocked_by ?? []) ids.add(blocker.id);
    for (const dependent of issue?.blocking ?? []) ids.add(dependent.id);
    return [...ids];
  }, [id, issue]);

  // Reporting lives on the hook's write-failure title (MutationCache outlet);
  // a per-call `onError` would be a second alert for one failure, and the one
  // that never fires — this sheet pops on the next frame.
  const onSelect = (selected: Issue) => {
    updateBlockers.mutate({ targetId: selected.id });
    router.back();
  };

  return (
    <IssuePickerBody
      title={t("relations.blockerPickerTitle")}
      description={t("relations.blockerPickerHint")}
      excludeIds={excludeIds}
      onSelect={onSelect}
    />
  );
}
