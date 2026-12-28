/**
 * Standby banner rendered inside `IssueHeaderCard` when an agent or squad is
 * assigned while the issue sits in a parked status (`backlog` category) with
 * no active tasks.
 *
 * Before moving to `todo`, calls `api.previewWorkflowHandoff(issue.id, "todo",
 * issue.project_id ?? undefined)` so a project workflow that hands off on
 * `todo` asks for confirmation instead of silently reassigning the issue.
 * Older servers without the preview endpoint answer 404 and gracefully degrade
 * to moving straight to `todo`.
 */
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Issue } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { api } from "@/data/api";
import { issueActiveTasksOptions } from "@/data/queries/issues";
import { useUpdateIssue } from "@/data/mutations/issues";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useStatusLabel } from "@/lib/status-options";
import {
  isStandbyBannerCandidate,
  isStandbyPreviewNotSupportedError,
  planStandbyMoveToTodo,
} from "@/lib/standby-banner";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

export function StandbyBanner({ issue }: { issue: Issue }) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { role } = useCurrentMemberRole();
  const isGuest = role === "guest";
  const { isParked } = useIssueStatuses(wsId);
  const statusLabelOf = useStatusLabel(wsId);
  const { getName } = useActorLookup();
  const updateIssue = useUpdateIssue(issue.id);
  const [checkingHandoff, setCheckingHandoff] = useState(false);

  const candidate = isStandbyBannerCandidate(issue, isParked, isGuest);

  const { data: activeTasks = [] } = useQuery({
    ...issueActiveTasksOptions(wsId, issue.id),
    enabled: candidate && Boolean(wsId),
  });

  if (!candidate || activeTasks.length > 0) return null;

  const assigneeName = getName(issue.assignee_type, issue.assignee_id);
  const statusName = statusLabelOf(issue.status);
  const todoLabel = statusLabelOf("todo");

  const handleMoveToTodo = async () => {
    if (checkingHandoff || updateIssue.isPending) return;
    setCheckingHandoff(true);
    try {
      const preview = await api.previewWorkflowHandoff(
        issue.id,
        "todo",
        issue.project_id ?? undefined,
      );
      const plan = planStandbyMoveToTodo(preview);
      if (plan.kind === "confirm-handoff") {
        const handlerName =
          plan.handlerType && plan.handlerId
            ? getName(plan.handlerType, plan.handlerId)
            : plan.workflowName;
        Alert.alert(
          t("parked.handoffAlertTitle", { status: todoLabel }),
          t("parked.handoffAlertMessage", {
            name: handlerName,
            status: todoLabel,
          }),
          [
            { text: t("common.cancel"), style: "cancel" },
            {
              text: t("parked.handoffAlertConfirm"),
              onPress: () => updateIssue.mutate({ status: "todo" }),
            },
          ],
        );
        return;
      }
      updateIssue.mutate({ status: "todo" });
    } catch (err) {
      if (isStandbyPreviewNotSupportedError(err)) {
        updateIssue.mutate({ status: "todo" });
        return;
      }
      Alert.alert(
        t("common.changeFailed"),
        err instanceof Error && err.message
          ? err.message
          : t("common.unknownError"),
      );
    } finally {
      setCheckingHandoff(false);
    }
  };

  return (
    <View className="flex-row items-center justify-between gap-3 rounded-lg border border-border bg-secondary/60 px-3 py-2.5">
      <View className="flex-1 flex-row items-center gap-2 min-w-0">
        <Ionicons
          name="pause-circle-outline"
          size={16}
          color={palette.mutedForeground}
        />
        <Text className="flex-1 text-caption text-foreground">
          {t("parked.bannerAgent", { name: assigneeName, status: statusName })}
        </Text>
      </View>
      <Pressable
        disabled={checkingHandoff || updateIssue.isPending}
        onPress={() => void handleMoveToTodo()}
        accessibilityRole="button"
        accessibilityLabel={t("parked.bannerMoveAndStart")}
        accessibilityState={{
          disabled: checkingHandoff || updateIssue.isPending,
          busy: checkingHandoff || updateIssue.isPending,
        }}
        className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 active:opacity-80"
      >
        <Text className="text-caption font-medium text-primary-foreground">
          {t("parked.bannerMoveAndStart")}
        </Text>
      </Pressable>
    </View>
  );
}
