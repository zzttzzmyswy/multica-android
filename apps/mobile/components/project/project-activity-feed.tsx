/**
 * The project's issue activity as one readable column (iteration 304) — phone
 * port of web's `ProjectActivityPage`
 * (`packages/views/projects/components/project-activity.tsx`).
 *
 * Answers "what has been happening in this project" without making the user
 * open issues one by one: each row is an avatar, the same sentence the issue
 * timeline renders for that action, the issue it happened on, and when.
 *
 * Three contracts carried over from the issue timeline's own row
 * (`components/issue/activity-row.tsx`), because this is the same data seen
 * from a different angle:
 *
 *   - `formatActivity` is the shared formatter. It resolves known actions
 *     through the dictionary and returns the RAW action string for one it does
 *     not know — so a server that adds an action enum renders a readable-ish
 *     row instead of dropping it or crashing (API Response Compatibility).
 *   - The status icon shows the issue's CURRENT status, which is what the
 *     server sends on the entry (`issue_status`), not the action's `to`. The
 *     row is a pointer to the issue as it stands now.
 *   - Paging is by `next_cursor` (`projectActivityOptions`), never an offset.
 */
import { useCallback } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import type {
  IssueStatus,
  ProjectActivityEntry,
  TimelineEntry,
} from "@multica/core/types";


import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { projectActivityOptions } from "@/data/queries/projects";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useStatusLabel } from "@/lib/status-options";
import { useTimeAgo } from "@/lib/time-ago";
import { formatActivity } from "@/lib/format-activity";
import { useTranslation, useIntlLocale } from "@/lib/i18n/react";

/**
 * Narrow the wire's actor type to the kinds this app can render. The feed's
 * `actor_type` is a free string (server-side vocabularies grow); an unknown
 * value must not take the whole row down, so it degrades to "no actor" and the
 * avatar falls back to the system chip.
 */
function asActorType(
  raw: string | null | undefined,
): "member" | "agent" | "squad" | null {
  return raw === "member" || raw === "agent" || raw === "squad" ? raw : null;
}

export function ProjectActivityFeed({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const query = useInfiniteQuery(projectActivityOptions(wsId, projectId));

  const entries = query.data?.pages.flatMap((page) => page.entries) ?? [];

  const openIssue = useCallback(
    (entry: ProjectActivityEntry) => {
      if (!wsSlug) return;
      router.push(`/${wsSlug}/issue/${entry.issue_id}`);
    },
    [wsSlug],
  );

  if (query.isPending) {
    return (
      <View className="gap-3 px-4 py-3">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-md" />
        ))}
      </View>
    );
  }

  if (query.error && entries.length === 0) {
    return (
      <View className="items-center gap-3 px-6 py-8">
        <Text className="text-body text-destructive text-center">
          {t("project.activityLoadError")}
        </Text>
        <Button variant="outline" onPress={() => query.refetch()}>
          <Text>{t("issue.retry")}</Text>
        </Button>
      </View>
    );
  }

  if (entries.length === 0) {
    return (
      <Text className="px-4 py-6 text-caption text-muted-foreground">
        {t("project.activityEmpty")}
      </Text>
    );
  }

  return (
    <View>
      {entries.map((entry) => (
        <ProjectActivityRow key={entry.id} entry={entry} onPress={() => openIssue(entry)} />
      ))}
      {query.hasNextPage ? (
        <View className="items-center py-3">
          {query.isFetchingNextPage ? (
            <ActivityIndicator />
          ) : (
            <Button variant="ghost" onPress={() => void query.fetchNextPage()}>
              <Text className="text-muted-foreground">{t("project.activityLoadMore")}</Text>
            </Button>
          )}
        </View>
      ) : null}
    </View>
  );
}

function ProjectActivityRow({
  entry,
  onPress,
}: {
  entry: ProjectActivityEntry;
  onPress: () => void;
}) {
  const locale = useIntlLocale();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { getName } = useActorLookup();
  const statuses = useIssueStatuses(wsId);
  const resolveStatusLabel = useStatusLabel(wsId);
  const timeAgo = useTimeAgo();

  // `entry.actor_type` is a plain string on the wire (the server may introduce
  // an actor kind this client does not know). Normalise once, to the three
  // assignee/author kinds the avatars and name lookup understand; anything
  // else renders as the neutral system chip rather than crashing the row.
  const actorType = asActorType(entry.actor_type);
  const actor = actorType ? getName(actorType, entry.actor_id) : "System";
  // The issue's CURRENT status, which is what the feed carries — the row
  // points at the issue as it stands now, not at the moment of the action.
  const statusEntry = statuses.entryOf(entry.issue_status);

  // `formatActivity` takes the issue-timeline entry shape. The project
  // activity entry carries the same fields under the same names plus the
  // issue context, so this is a structural pass-through rather than a
  // translation — and it means both surfaces phrase an action identically.
  const text = formatActivity(
    {
      id: entry.id,
      issue_id: entry.issue_id,
      actor_type: entry.actor_type,
      actor_id: entry.actor_id,
      action: entry.action,
      details: entry.details,
      created_at: entry.created_at,
    } as unknown as TimelineEntry,
    (type, id) =>
      type === "member" || type === "agent" || type === "squad"
        ? getName(type, id)
        : // A platform-authored action names a constant, not a directory row.
          "System",
    { statusLabel: resolveStatusLabel, locale },
  );

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${actor} ${text} ${entry.issue_identifier}`}
      className="flex-row gap-2.5 px-4 py-2 active:bg-secondary/50"
    >
      <ActorAvatar type={actorType} id={entry.actor_id} size={24} />
      <View className="min-w-0 flex-1">
        <Text className="text-body text-muted-foreground">
          <Text className="font-medium text-foreground">{actor}</Text> {text}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-1.5">
          <StatusIcon
            status={entry.issue_status as IssueStatus}
            category={statusEntry?.category}
            color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
            size={12}
          />
          <Text className="shrink-0 text-caption tabular-nums text-muted-foreground">
            {entry.issue_identifier}
          </Text>
          <Text
            className="min-w-0 flex-1 text-caption text-muted-foreground"
            numberOfLines={1}
          >
            {entry.issue_title}
          </Text>
          <Text className="shrink-0 text-caption tabular-nums text-muted-foreground">
            {timeAgo(entry.created_at)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
