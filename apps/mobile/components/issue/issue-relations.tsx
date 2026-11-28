/**
 * Blocked-by relations (v0.13): the sidebar's Relations section and the red
 * flag that marks a waiting issue on list rows, board cards and table rows.
 *
 * Mobile port of web's `packages/views/issues/components/issue-blockers.tsx`
 * (`IssueRelationsSection` + `IssueBlockedMarker`). The RULES are not re-derived
 * here — `issueRelations`, `isIssueWaiting` and `canRemoveBlocker` come from
 * `@multica/core/issues/blockers.ts` through `@/lib/issue-blockers`, so the
 * section, the marker and the writes cannot disagree about what an edge is.
 *
 * What differs from web, and why:
 *
 *  - Web's marker opens a `HoverCard` on hover. A phone has no hover, so the
 *    flag is a plain `Pressable` that opens a bottom sheet with the same
 *    content. The footer sentence (who starts when the blockers end) is kept,
 *    because it is the half of the card that answers "so what?".
 *  - Web merges blockers, dependents and duplicates into ONE section. Mobile
 *    already ships `IssueDuplicatesSection`, which fetches its own relation and
 *    renders nothing when empty — folding it in here would render the same rows
 *    twice. The Relations section therefore covers only the two blocker
 *    directions and the duplicates section is rendered beside it, in web's
 *    sidebar order (`timeline-list.tsx`).
 *  - A `via: "stage"` edge shows the stage tag and has no remove button: it
 *    belongs to the parent's stage barrier, and deleting it would leave the
 *    workflow claiming a barrier the graph no longer has.
 */
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { Issue, IssueBlocker } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { IconButton } from "@/components/ui/icon-button";
import { StatusIcon } from "@/components/ui/status-icon";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { issueDetailOptions } from "@/data/queries/issues";
import {
  useUpdateIssueBlockers,
  useUpdateIssueBlocking,
} from "@/data/mutations/issues";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { agentListAllOptions } from "@/data/queries/agents";
import { squadListOptions } from "@/data/queries/squads";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import {
  blockerFooterKind,
  canRemoveBlocker,
  footerCopy,
  isIssueWaiting,
  issueRelations,
  resolveBlockerRunner,
} from "@/lib/issue-blockers";

/** How many blockers the marker sheet lists before collapsing the rest into
 *  "n more". Web's `MARKER_MAX_ROWS`. */
const MARKER_MAX_ROWS = 8;

/**
 * One blocker row: status icon, identifier, title, and — for a manual edge the
 * reader may edit — a remove button.
 *
 * The WHOLE row navigates and the remove button is a nested `Pressable`, so
 * React Native gives the touch to the innermost responder: removing does not
 * also open the blocker. Web needs an explicit `stopPropagation` for this.
 */
function RelationRow({
  blocker,
  onRemove,
  removing,
}: {
  blocker: IssueBlocker;
  /** Absent for a stage-derived edge, which cannot be removed by hand. */
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { t } = useTranslation();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const statuses = useIssueStatuses();
  const entry = statuses.entryOf(blocker.status);
  return (
    <View className="flex-row items-center gap-1">
      <Pressable
        onPress={() => {
          if (wsSlug) router.push(`/${wsSlug}/issue/${blocker.id}`);
        }}
        accessibilityRole="link"
        className="min-w-0 flex-1 flex-row items-center gap-1.5 py-1.5 active:opacity-60"
      >
        <StatusIcon
          status={blocker.status}
          category={entry?.category}
          color={entry?.is_system ? undefined : (entry?.color ?? undefined)}
          size={14}
        />
        <Text className="shrink-0 text-caption text-muted-foreground">
          {blocker.identifier}
        </Text>
        <Text
          className={`flex-1 text-caption ${blocker.closed ? "text-muted-foreground" : "text-foreground"}`}
          numberOfLines={1}
        >
          {blocker.title}
        </Text>
      </Pressable>
      {blocker.via === "stage" ? (
        // Derived from the parent's stage barrier — explained, not removable.
        // The tag is terse ("Stage"); the sentence that says WHY it cannot be
        // removed is the accessibility label, which is where a phone can carry
        // it (web uses a `title` tooltip, which has no touch equivalent).
        <View
          className="shrink-0 rounded-sm bg-secondary px-1"
          accessible
          accessibilityLabel={t("relations.stageTagHint")}
        >
          <Text className="text-micro text-muted-foreground">
            {t("relations.stageTag")}
          </Text>
        </View>
      ) : null}
      {onRemove ? (
        removing ? (
          <ActivityIndicator size="small" />
        ) : (
          <IconButton
            name="close-outline"
            iconSize={16}
            onPress={onRemove}
            accessibilityLabel={t("relations.removeBlockedBy", {
              identifier: blocker.identifier,
            })}
          />
        )
      ) : null}
    </View>
  );
}

/** A group heading with its icon and an optional right-aligned aside. */
function RelationGroup({
  icon,
  label,
  aside,
}: {
  icon: React.ReactNode;
  label: string;
  aside?: string;
}) {
  return (
    <View className="min-w-0 flex-row items-center gap-1.5 pt-2 pb-0.5">
      {icon}
      <Text className="shrink text-caption font-medium text-muted-foreground" numberOfLines={1}>
        {label}
      </Text>
      {aside ? (
        <Text className="ml-auto shrink-0 text-caption tabular-nums text-muted-foreground">
          {aside}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The Relations section.
 *
 * Renders NOTHING when the payload carries no relations at all — an issue
 * nobody is waiting on and that waits for nothing gains no row, which is the
 * common case and the reason the section can be collapsed at all.
 *
 * `blocked_by === undefined` (an older backend) also reads as "nothing to
 * show": a missing field is not evidence of zero relations, but drawing an
 * empty section would be worse than drawing none.
 */
export function IssueRelationsSection({ issue }: { issue: Issue }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const [picker, setPicker] = useState<"blocker" | "blocking" | null>(null);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const blockersMutation = useUpdateIssueBlockers(issue.id);
  const blockingMutation = useUpdateIssueBlocking(issue.id);

  const relations = issueRelations(issue);
  if (relations.empty) return null;

  const pending = blockersMutation.isPending || blockingMutation.isPending;
  const count =
    relations.blockedBy.length + relations.restricted + relations.blocking.length;
  const waiting = isIssueWaiting(issue);

  const openPicker = (which: "blocker" | "blocking") => {
    if (!wsSlug) return;
    setPicker(null);
    router.push(`/${wsSlug}/issue/${issue.id}/picker/${which}`);
  };

  return (
    <View className="border-t border-border px-4 py-2">
      <View className="flex-row items-center gap-1">
        <Pressable
          onPress={() => setOpen((v) => !v)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="flex-row items-center gap-1 py-1 active:opacity-60"
        >
          <Text
            className={`text-caption font-medium ${open ? "text-foreground" : "text-muted-foreground"}`}
          >
            {t("relations.title")}
          </Text>
          {/* The count is why the section can collapse: the number stays
              visible when the rows do not. */}
          <View className="rounded-sm bg-secondary px-1">
            <Text className="text-micro font-medium tabular-nums text-muted-foreground">
              {count}
            </Text>
          </View>
          <Ionicons
            name={open ? "chevron-down" : "chevron-forward"}
            size={12}
            color="currentColor"
            className="text-muted-foreground"
          />
        </Pressable>
        <View className="ml-auto">
          <IconButton
            name="add-outline"
            iconSize={18}
            onPress={() => setPicker("blocker")}
            accessibilityLabel={t("relations.add")}
          />
        </View>
      </View>

      {open ? (
        <View className="pb-1">
          {relations.blockedBy.length > 0 || relations.restricted > 0 ? (
            <>
              <RelationGroup
                icon={
                  <Ionicons
                    name="flag"
                    size={14}
                    color="currentColor"
                    className="text-destructive"
                  />
                }
                label={t("relations.blockedBy")}
                aside={
                  relations.finished > 0
                    ? t("waiting.markerEnded", {
                        finished: relations.finished,
                        total: relations.total,
                      })
                    : undefined
                }
              />
              {relations.blockedBy.map((blocker) => (
                <RelationRow
                  key={blocker.id}
                  blocker={blocker}
                  removing={pending}
                  onRemove={
                    canRemoveBlocker(blocker)
                      ? () =>
                          blockersMutation.mutate({
                            targetId: blocker.id,
                            remove: true,
                          })
                      : undefined
                  }
                />
              ))}
              {relations.restricted > 0 ? (
                <Text className="py-1 text-caption text-muted-foreground">
                  {t("waiting.restricted", { count: relations.restricted })}
                </Text>
              ) : null}
              {waiting ? (
                <Text className="pt-0.5 pb-1 text-caption text-muted-foreground">
                  {issue.status === "backlog"
                    ? t("waiting.hintBacklog")
                    : t("waiting.hint")}
                </Text>
              ) : null}
            </>
          ) : null}

          {relations.blocking.length > 0 ? (
            <>
              <RelationGroup
                icon={
                  <Ionicons
                    name="flag"
                    size={14}
                    color="currentColor"
                    className="text-warning"
                  />
                }
                label={t("relations.blocking")}
              />
              {relations.blocking.map((dependent) => (
                <RelationRow
                  key={dependent.id}
                  blocker={dependent}
                  removing={pending}
                  onRemove={
                    canRemoveBlocker(dependent)
                      ? () =>
                          blockingMutation.mutate({
                            targetId: dependent.id,
                            remove: true,
                          })
                      : undefined
                  }
                />
              ))}
            </>
          ) : null}
        </View>
      ) : null}

      {/* Both directions share one sheet: the reader picks "prerequisite" or
          "dependent" first, which is the distinction that decides which issue
          the write goes to. */}
      <PickerSheet
        visible={picker !== null}
        onClose={() => setPicker(null)}
        title={t("relations.add")}
      >
        <View className="pb-2">
          <Pressable
            onPress={() => openPicker("blocker")}
            accessibilityRole="button"
            className="px-4 py-3 active:opacity-60"
          >
            <Text className="text-body font-medium text-foreground">
              {t("relations.addBlocker")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("relations.addBlockerHint")}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => openPicker("blocking")}
            accessibilityRole="button"
            className="px-4 py-3 active:opacity-60"
          >
            <Text className="text-body font-medium text-foreground">
              {t("relations.addBlocking")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("relations.addBlockingHint")}
            </Text>
          </Pressable>
        </View>
      </PickerSheet>
    </View>
  );
}

/**
 * The red flag on list rows, board cards and table rows.
 *
 * Reads `blocked_count` and the issue's category only — no request of its own,
 * which is what makes it free on a hundred-row list. The sheet it opens fetches
 * the blocker list from the detail cache, so tapping a flag on a row the reader
 * has not opened costs one read, not one per row.
 *
 * `numberOfLines` is deliberately not used on the count: a bare "3" is the
 * whole affordance, and the sheet explains it.
 */
export function IssueBlockedMarker({
  issue,
  className,
}: {
  issue: Issue;
  className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const statuses = useIssueStatuses();
  const { getName } = useActorLookup();
  // The two directories the footer's runner needs. Both are already cached by
  // other surfaces (assignee pickers, agent lists), so this costs no request on
  // a warm app; `enabled` keeps a row with no agent assignee from reading them
  // at all.
  const runsAgent = issue.assignee_type === "agent" || issue.assignee_type === "squad";
  const { data: agents } = useQuery({
    ...agentListAllOptions(wsId),
    enabled: open && runsAgent && !!wsId,
  });
  const { data: squads } = useQuery({
    ...squadListOptions(wsId),
    enabled: open && issue.assignee_type === "squad" && !!wsId,
  });

  // `enabled` keeps an unopened marker from reading anything at all.
  const { data: detail } = useQuery({
    ...issueDetailOptions(wsId, issue.id),
    enabled: open && !!wsId,
  });

  if (!isIssueWaiting(issue)) return null;
  const count = issue.blocked_count ?? 0;
  const relations = issueRelations(detail ?? issue);
  // Unfinished first; the sort is stable, so each group keeps the server order.
  const sorted = [...relations.blockedBy].sort(
    (a, b) => Number(a.closed) - Number(b.closed),
  );
  const shown = sorted.slice(0, MARKER_MAX_ROWS);

  // The runner an agent-backed assignee would use: the assignee itself, or a
  // squad's leader. `undefined` while a needed directory has not answered, so
  // the footer withholds its claim instead of guessing — the same rule
  // `lib/actor-name-state.ts` states for names.
  const runner = resolveBlockerRunner(issue, agents, squads);

  const footerKind = blockerFooterKind(issue, runner);
  const assigneeName =
    issue.assignee_type && issue.assignee_id
      ? getName(issue.assignee_type, issue.assignee_id)
      : null;
  const footer = footerCopy(footerKind, assigneeName, t);

  return (
    <>
      <Pressable
        onPress={(event) => {
          // Belt and braces alongside the responder system: on some Android
          // builds the outer row's Pressable still receives the touch after an
          // inner one handled it, which would open the issue on top of the
          // sheet. Same guard `IssueDuplicateOfMarker` carries.
          event.stopPropagation?.();
          setOpen(true);
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={t("waiting.markerTitle", { count })}
        className={`shrink-0 flex-row items-center gap-1 ${className ?? ""}`}
      >
        <Ionicons
          name="flag"
          size={12}
          color="currentColor"
          className="text-destructive"
        />
        <Text className="text-caption tabular-nums text-destructive">
          {count}
        </Text>
      </Pressable>

      <PickerSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={t("waiting.markerTitle", { count })}
      >
        <View className="px-4 pb-3">
          <View className="flex-row items-center gap-1.5 pb-1">
            <Text className="shrink text-caption font-medium text-foreground">
              {t("waiting.markerTitle", { count })}
            </Text>
            {relations.finished > 0 ? (
              <Text className="text-caption text-muted-foreground">
                ·{" "}
                {t("waiting.markerEnded", {
                  finished: relations.finished,
                  total: relations.total,
                })}
              </Text>
            ) : null}
          </View>
          {shown.map((blocker) => {
            const entry = statuses.entryOf(blocker.status);
            return (
              <Pressable
                key={blocker.id}
                onPress={() => {
                  const slug = wsSlug;
                  setOpen(false);
                  if (slug) router.push(`/${slug}/issue/${blocker.id}`);
                }}
                accessibilityRole="link"
                className="flex-row items-center gap-1.5 py-1.5 active:opacity-60"
              >
                <StatusIcon
                  status={blocker.status}
                  category={entry?.category}
                  color={entry?.is_system ? undefined : (entry?.color ?? undefined)}
                  size={14}
                />
                <Text className="shrink-0 text-caption text-muted-foreground">
                  {blocker.identifier}
                </Text>
                <Text
                  className={`flex-1 text-caption ${blocker.closed ? "text-muted-foreground" : "text-foreground"}`}
                  numberOfLines={1}
                >
                  {blocker.title}
                </Text>
              </Pressable>
            );
          })}
          {sorted.length > shown.length ? (
            <Text className="py-1 text-caption text-muted-foreground">
              {t("waiting.markerMore", { count: sorted.length - shown.length })}
            </Text>
          ) : null}
          {relations.restricted > 0 ? (
            <Text className="py-1 text-caption text-muted-foreground">
              {t("waiting.restricted", { count: relations.restricted })}
            </Text>
          ) : null}
          <Text className="mt-1.5 border-t border-border pt-2 text-caption text-muted-foreground">
            {footer}
          </Text>
        </View>
      </PickerSheet>
    </>
  );
}
