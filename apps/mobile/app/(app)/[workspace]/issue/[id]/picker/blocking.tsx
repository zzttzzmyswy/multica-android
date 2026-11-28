/**
 * "Add a dependent" picker route — choose an issue that must wait for THIS one
 * to end.
 *
 * Web parity: the Relations section's "+" → "add blocking"
 * (`views/issues/components/issue-blockers.tsx:IssueRelationTypeItems`).
 *
 * The write is the direction that is easy to get backwards:
 * `useUpdateIssueBlocking` PUTs to the DEPENDENT with `blocked_by: [thisId]`,
 * not to this issue. The server stores every edge on the issue that waits
 * (`server/internal/handler/issue_blocker.go`), so writing it here would create
 * the opposite relation.
 *
 * Exclusions match the prerequisite picker, for the same server reasons: no
 * self-edge, no duplicate edge, and no cycle between two issues.
 */
import { useMemo } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { Issue } from "@multica/core/types";
import { IssuePickerBody } from "@/components/issue/pickers/issue-picker-body";
import { issueDetailOptions } from "@/data/queries/issues";
import { useUpdateIssueBlocking } from "@/data/mutations/issues";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";

export default function IssueAddBlockingRoute() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const updateBlocking = useUpdateIssueBlocking(id);

  const { data: issue } = useQuery(issueDetailOptions(wsId, id));

  const excludeIds = useMemo(() => {
    const ids = new Set<string>([id]);
    for (const dependent of issue?.blocking ?? []) ids.add(dependent.id);
    for (const blocker of issue?.blocked_by ?? []) ids.add(blocker.id);
    return [...ids];
  }, [id, issue]);

  const onSelect = (selected: Issue) => {
    updateBlocking.mutate({ targetId: selected.id });
    router.back();
  };

  return (
    <IssuePickerBody
      title={t("relations.blockingPickerTitle")}
      description={t("relations.blockingPickerHint")}
      excludeIds={excludeIds}
      onSelect={onSelect}
    />
  );
}
