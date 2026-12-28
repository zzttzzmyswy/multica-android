/**
 * Built-in one-click issue actions attached by an agent run (MUL-11939).
 *
 * Aligns with v0.17.4-myswy.1 `packages/views/issues/components/comment-reply-actions.tsx`:
 *   - Supports all 5 built-in actions: `set_status`, `mark_duplicate`, `assign`
 *     (including unassign), `set_priority`, `resolve_thread`
 *   - Hidden for guests and deleted comments; returns `null` before mounting
 *     any query/mutation hooks when `reply_actions` is absent or empty (zero
 *     overhead on normal comments during FlashList scrolling)
 *   - Derives applied state live from the current issue & thread resolution so
 *     pills stay synchronized with reality without triggering extra agent runs
 *   - Routes `set_status` through `useHandoffGate` + `HandoffConfirmDialog` and
 *     agent/squad `assign` through `AssignConfirmDialog`
 */
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type {
  CommentReplyAction,
  IssueAssigneeType,
  TimelineEntry,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { PriorityIcon } from "@/components/ui/priority-icon";
import { HandoffConfirmDialog } from "@/components/issue/workflow-handoff-dialog";
import { AssignConfirmDialog } from "@/components/issue/assign-confirm-dialog";
import { issueDetailOptions } from "@/data/queries/issues";
import { agentListOptions } from "@/data/queries/agents";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { squadListOptions } from "@/data/queries/squads";
import {
  useResolveComment,
  useUpdateIssue,
} from "@/data/mutations/issues";
import { useHandoffGate, type HandoffControl } from "@/data/use-handoff-gate";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useIssueStatusOptions, useStatusLabel } from "@/lib/status-options";
import {
  assignConfirmPayload,
  handoffNoteDisabled,
  handoffVerdict,
  singleAssignNeedsRunConfirm,
  type AssignTarget,
} from "@/lib/run-confirm";
import {
  classifyMarkDuplicateError,
  deriveReplyActionState,
  priorityI18nKey,
  shouldShowReplyActions,
} from "@/lib/comment-reply-actions";
import { isDeletedComment } from "@/lib/comment-deletion";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

export interface CommentReplyActionsProps {
  issueId: string;
  entry: TimelineEntry;
  /** Whether the thread containing this comment is already resolved. */
  threadResolved?: boolean;
}

export function CommentReplyActions({
  issueId,
  entry,
  threadResolved = false,
}: CommentReplyActionsProps) {
  // Fast exit BEFORE mounting any hooks so 99% of comments pay zero cost.
  const actions = !isDeletedComment(entry) ? entry.reply_actions : null;
  if (!actions || actions.length === 0) return null;
  return (
    <CommentReplyActionsInner
      issueId={issueId}
      entry={entry}
      actions={actions}
      threadResolved={threadResolved}
    />
  );
}

function CommentReplyActionsInner({
  issueId,
  entry,
  actions,
  threadResolved,
}: {
  issueId: string;
  entry: TimelineEntry;
  actions: CommentReplyAction[];
  threadResolved: boolean;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { role } = useCurrentMemberRole();
  const isGuest = role === "guest";
  if (!wsId || !shouldShowReplyActions(entry, isGuest)) return null;
  return (
    <CommentReplyActionsBar
      wsId={wsId}
      issueId={issueId}
      entry={entry}
      actions={actions}
      threadResolved={threadResolved}
    />
  );
}

function CommentReplyActionsBar({
  wsId,
  issueId,
  entry,
  actions,
  threadResolved,
}: {
  wsId: string;
  issueId: string;
  entry: TimelineEntry;
  actions: CommentReplyAction[];
  threadResolved: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();

  const { data: issue } = useQuery({
    ...issueDetailOptions(wsId, issueId),
    enabled: Boolean(wsId && issueId),
  });

  const statusCatalog = useIssueStatuses(wsId);
  const statusLabelOf = useStatusLabel(wsId);
  const { options: statusOptions } = useIssueStatusOptions(
    wsId,
    issue ? issue.project_id : undefined,
    issue?.status ?? null,
  );
  const allowedStatusKeys = useMemo(
    () => new Set(statusOptions.map((o) => o.key)),
    [statusOptions],
  );

  const { getName } = useActorLookup();
  const updateIssue = useUpdateIssue(issueId);
  const resolveComment = useResolveComment(issueId);
  const handoff = useHandoffGate(issue);

  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [assignNote, setAssignNote] = useState("");
  const [assignIndex, setAssignIndex] = useState<number | null>(null);

  const needsAssignMeta = assignTarget !== null;
  const { data: agents = [] } = useQuery({
    ...agentListOptions(wsId),
    enabled: needsAssignMeta,
  });
  const { data: runtimes = [] } = useQuery({
    ...runtimeListOptions(wsId),
    enabled: needsAssignMeta,
  });
  const { data: squads = [] } = useQuery({
    ...squadListOptions(wsId),
    enabled: needsAssignMeta,
  });
  const noteDisabled = handoffNoteDisabled(
    handoffVerdict({
      assigneeType: assignTarget?.type,
      assigneeId: assignTarget?.id,
      agents,
      runtimes,
      squads,
    }),
  );

  if (!issue) return null;

  const hasNonResolveAction = actions.some((a) => a.type !== "resolve_thread");

  const runAction = async (index: number, fn: () => Promise<unknown>) => {
    if (busyIndex !== null) return;
    setBusyIndex(index);
    try {
      await fn();
    } catch (err) {
      Alert.alert(
        t("common.changeFailed"),
        err instanceof Error && err.message
          ? err.message
          : t("common.unknownError"),
      );
    } finally {
      setBusyIndex(null);
    }
  };

  const runMarkDuplicate = async (
    index: number,
    targetId: string,
    targetIdentifier: string,
  ) => {
    if (busyIndex !== null) return;
    setBusyIndex(index);
    try {
      await updateIssue.mutateAsync({
        status: "cancelled",
        duplicate_of_issue_id: targetId,
      });
    } catch (err) {
      const kind = classifyMarkDuplicateError(err);
      if (kind === "duplicate_target_is_duplicate") {
        Alert.alert(
          t("common.changeFailed"),
          t("comment.replyActions.errorTargetIsDuplicate", {
            identifier: targetIdentifier,
          }),
        );
      } else if (kind === "issue_has_duplicates") {
        Alert.alert(
          t("common.changeFailed"),
          t("comment.replyActions.errorHasDuplicates"),
        );
      } else {
        Alert.alert(
          t("common.changeFailed"),
          err instanceof Error && err.message
            ? err.message
            : t("common.unknownError"),
        );
      }
    } finally {
      setBusyIndex(null);
    }
  };

  const renderAppliedPill = (key: string, label: string) => (
    <View
      key={key}
      accessible
      accessibilityState={{ disabled: true }}
      className="min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border/60 bg-muted/50 px-2.5 py-1"
    >
      <Ionicons name="checkmark" size={14} color={palette.success} />
      <Text
        numberOfLines={1}
        className="text-caption text-muted-foreground"
      >
        {label}
      </Text>
    </View>
  );

  const renderUnavailablePill = (key: string, label: string, reason: string) => (
    <Pressable
      key={key}
      onPress={() => Alert.alert(label, reason)}
      accessibilityRole="button"
      accessibilityLabel={`${label} (${reason})`}
      accessibilityState={{ disabled: true }}
      className="min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border/60 bg-muted/35 px-2.5 py-1 opacity-70"
    >
      <Text
        numberOfLines={1}
        className="text-caption text-muted-foreground"
      >
        {label}
      </Text>
    </Pressable>
  );

  const renderAction = (action: CommentReplyAction, index: number) => {
    const busy = busyIndex === index;
    const anyBusy = busyIndex !== null;

    const derived = deriveReplyActionState(action, {
      issue,
      entry,
      threadResolved,
      allowedStatusKeys,
      canUpdateIssue: true,
      canResolveThread: true,
    });
    if (derived.kind === "hidden") return null;

    switch (action.type) {
      case "set_status": {
        const label = statusLabelOf(action.status);
        if (derived.kind === "applied") {
          return renderAppliedPill(
            derived.key,
            t("comment.replyActions.alreadyStatus", { status: label }),
          );
        }
        const actionLabel = t("comment.replyActions.setStatus", {
          status: label,
        });
        if (derived.kind === "unavailable") {
          return renderUnavailablePill(
            derived.key,
            actionLabel,
            t("comment.replyActions.statusUnavailable"),
          );
        }
        const statusEntry = statusCatalog.entryOf(action.status);
        return (
          <Pressable
            key={derived.key}
            disabled={anyBusy}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ disabled: anyBusy, busy }}
            onPress={() => {
              handoff.gate(
                { kind: "status", status: action.status },
                (control: HandoffControl) => {
                  void runAction(index, () =>
                    updateIssue.mutateAsync({
                      status: action.status,
                      ...control,
                    }),
                  );
                },
              );
            }}
            className={cn(
              "min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70",
              anyBusy && "opacity-60",
            )}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.mutedForeground} />
            ) : (
              <StatusIcon
                status={action.status}
                category={statusCatalog.categoryOf(action.status)}
                color={
                  statusEntry?.is_system
                    ? undefined
                    : (statusEntry?.color ?? undefined)
                }
                size={13}
              />
            )}
            <Text className="text-caption font-medium text-foreground">
              {actionLabel}
            </Text>
          </Pressable>
        );
      }

      case "mark_duplicate": {
        const identifier =
          action.duplicate_of_identifier ||
          action.duplicate_of_issue_id.slice(0, 8);
        if (derived.kind === "applied") {
          return renderAppliedPill(
            derived.key,
            t("comment.replyActions.alreadyDuplicate", { identifier }),
          );
        }
        const actionLabel = t("comment.replyActions.markDuplicate", {
          identifier,
        });
        return (
          <Pressable
            key={derived.key}
            disabled={anyBusy}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ disabled: anyBusy, busy }}
            onPress={() => {
              void runMarkDuplicate(
                index,
                action.duplicate_of_issue_id,
                identifier,
              );
            }}
            className={cn(
              "min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70",
              anyBusy && "opacity-60",
            )}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.mutedForeground} />
            ) : (
              <Ionicons
                name="copy-outline"
                size={13}
                color={palette.mutedForeground}
              />
            )}
            <Text className="text-caption font-medium text-foreground">
              {actionLabel}
            </Text>
          </Pressable>
        );
      }

      case "assign": {
        const isUnassign = !action.assignee_type || !action.assignee_id;
        if (isUnassign) {
          if (derived.kind === "applied") {
            return renderAppliedPill(
              derived.key,
              t("comment.replyActions.alreadyUnassigned"),
            );
          }
          const actionLabel = t("comment.replyActions.unassign");
          return (
            <Pressable
              key={derived.key}
              disabled={anyBusy}
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              accessibilityState={{ disabled: anyBusy, busy }}
              onPress={() => {
                void runAction(index, () =>
                  updateIssue.mutateAsync({
                    assignee_type: null,
                    assignee_id: null,
                  }),
                );
              }}
              className={cn(
                "min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70",
                anyBusy && "opacity-60",
              )}
            >
              {busy ? (
                <ActivityIndicator size="small" color={palette.mutedForeground} />
              ) : (
                <Ionicons
                  name="person-remove-outline"
                  size={13}
                  color={palette.mutedForeground}
                />
              )}
              <Text className="text-caption font-medium text-foreground">
                {actionLabel}
              </Text>
            </Pressable>
          );
        }

        const actorType = action.assignee_type as IssueAssigneeType;
        const actorId = action.assignee_id!;
        const actorName = getName(actorType, actorId);
        if (derived.kind === "applied") {
          return renderAppliedPill(
            derived.key,
            t("comment.replyActions.alreadyAssigned", { name: actorName }),
          );
        }
        const actionLabel = t("comment.replyActions.assignTo", {
          name: actorName,
        });
        return (
          <Pressable
            key={derived.key}
            disabled={anyBusy}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ disabled: anyBusy, busy }}
            onPress={() => {
              if (
                (actorType === "agent" || actorType === "squad") &&
                singleAssignNeedsRunConfirm(issue, actorType)
              ) {
                setAssignNote("");
                setAssignIndex(index);
                setAssignTarget({ type: actorType, id: actorId });
                return;
              }
              void runAction(index, () =>
                updateIssue.mutateAsync({
                  assignee_type: actorType,
                  assignee_id: actorId,
                }),
              );
            }}
            className={cn(
              "min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70",
              anyBusy && "opacity-60",
            )}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.mutedForeground} />
            ) : (
              <ActorAvatar
                type={actorType as "member" | "agent" | "squad"}
                id={actorId}
                size={15}
              />
            )}
            <Text className="text-caption font-medium text-foreground">
              {actionLabel}
            </Text>
          </Pressable>
        );
      }

      case "set_priority": {
        const label = t(priorityI18nKey(action.priority));
        if (derived.kind === "applied") {
          return renderAppliedPill(
            derived.key,
            t("comment.replyActions.alreadyPriority", { priority: label }),
          );
        }
        const actionLabel = t("comment.replyActions.setPriority", {
          priority: label,
        });
        return (
          <Pressable
            key={derived.key}
            disabled={anyBusy}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ disabled: anyBusy, busy }}
            onPress={() => {
              void runAction(index, () =>
                updateIssue.mutateAsync({ priority: action.priority }),
              );
            }}
            className={cn(
              "min-h-8 flex-row items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 active:opacity-70",
              anyBusy && "opacity-60",
            )}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.mutedForeground} />
            ) : (
              <PriorityIcon priority={action.priority} size={13} />
            )}
            <Text className="text-caption font-medium text-foreground">
              {actionLabel}
            </Text>
          </Pressable>
        );
      }

      case "resolve_thread": {
        if (derived.kind === "applied") {
          return renderAppliedPill(
            derived.key,
            t("comment.replyActions.alreadyResolved"),
          );
        }
        const actionLabel = t("comment.replyActions.resolveThread");
        return (
          <Pressable
            key={derived.key}
            disabled={anyBusy}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ disabled: anyBusy, busy }}
            onPress={() => {
              void runAction(index, () =>
                resolveComment.mutateAsync({
                  commentId: entry.id,
                  resolved: true,
                }),
              );
            }}
            className={cn(
              "min-h-8 flex-row items-center gap-1.5 rounded-lg px-2.5 py-1 active:opacity-70",
              hasNonResolveAction
                ? "bg-transparent"
                : "border border-border bg-background",
              anyBusy && "opacity-60",
            )}
          >
            {busy ? (
              <ActivityIndicator size="small" color={palette.mutedForeground} />
            ) : (
              <Ionicons
                name="checkmark-circle-outline"
                size={14}
                color={
                  hasNonResolveAction
                    ? palette.mutedForeground
                    : palette.foreground
                }
              />
            )}
            <Text
              className={cn(
                "text-caption",
                hasNonResolveAction
                  ? "text-muted-foreground"
                  : "font-medium text-foreground",
              )}
            >
              {actionLabel}
            </Text>
          </Pressable>
        );
      }
    }
  };

  const rendered = actions.map(renderAction).filter(Boolean);
  if (rendered.length === 0) return null;

  return (
    <>
      <View
        accessibilityLabel={t("comment.replyActions.groupLabel")}
        className="mt-1 flex-row flex-wrap items-center gap-1.5"
      >
        {rendered}
      </View>
      <HandoffConfirmDialog
        issue={
          handoff.pending
            ? { id: issue.id, identifier: issue.identifier }
            : null
        }
        target={handoff.pending ?? { kind: "status", status: "" }}
        preview={handoff.preview ?? null}
        readState={handoff.readState}
        onRetry={handoff.retry}
        onCancel={handoff.cancel}
        onConfirm={handoff.confirm}
      />
      <AssignConfirmDialog
        visible={assignTarget !== null}
        name={
          assignTarget
            ? getName(assignTarget.type, assignTarget.id)
            : ""
        }
        count={1}
        note={assignNote}
        onNoteChange={setAssignNote}
        busy={busyIndex !== null}
        noteDisabled={noteDisabled}
        onConfirm={() => {
          if (!assignTarget) return;
          const idx = assignIndex ?? 0;
          const payload = assignConfirmPayload(
            assignTarget,
            false,
            assignNote,
            noteDisabled,
          );
          setAssignTarget(null);
          setAssignIndex(null);
          void runAction(idx, () => updateIssue.mutateAsync(payload));
        }}
        onDontStart={() => {
          if (!assignTarget) return;
          const idx = assignIndex ?? 0;
          const payload = assignConfirmPayload(
            assignTarget,
            true,
            "",
            noteDisabled,
          );
          setAssignTarget(null);
          setAssignIndex(null);
          void runAction(idx, () => updateIssue.mutateAsync(payload));
        }}
        onClose={() => {
          setAssignTarget(null);
          setAssignIndex(null);
        }}
      />
    </>
  );
}
