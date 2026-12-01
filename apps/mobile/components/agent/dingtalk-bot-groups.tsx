/**
 * DingTalk observed-group inventory — the mobile port of web's
 * `packages/views/settings/components/dingtalk-bot-groups.tsx`.
 *
 * ## What this shows, and why it is not "group routing"
 *
 * Upstream retired mutable DingTalk group routing in MUL-6426. There is no
 * "reassign this group to another Agent" call any more: an inbound group
 * message always targets the installation's own `agent_id`, and the
 * `group-routes` endpoints were deleted. What replaced it is this — a
 * read-only inventory of the groups a given bot has been @mentioned in, with
 * per-group activity counters and a *forget* action that removes the
 * observation without touching a single DingTalk message.
 *
 * ## Why it hangs off the AGENT screen, not workspace settings
 *
 * The group inventory is per-installation, and an installation belongs to one
 * Agent. Worse, the workspace-level endpoint (`GET /workspace/{id}/dingtalk/
 * groups`) applies a *different* permission filter for members — it silently
 * drops bots of Agents the caller cannot open. Mounting the list in workspace
 * settings would therefore show a member a filtered list they cannot
 * distinguish from a complete one. `GET /agents/{id}/dingtalk/groups` instead
 * reuses the Agent-detail view gate, so if you can see this screen at all you
 * can see the whole truth about this bot.
 *
 * ## Five states, each with its own sentence
 *
 * Loading, failed (with retry), no groups ever, no *recent* groups (but some
 * long-inactive ones exist), and the populated list are five different facts.
 * Collapsing them — "'no groups' when the read failed" being the dangerous one
 * — tells the user a bot is unused when the truth is that the phone could not
 * ask.
 */
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DingTalkGroup } from "@multica/core/types";
import {
  classifyGroupForgetError,
  dingTalkBotIdentity,
  inactiveGroupCount,
  isUntitledGroup,
  mentionCountKey,
  needsChatManagePermission,
  selectObservedGroups,
  shouldShowGroupInventory,
  DINGTALK_CHAT_MANAGE_ISSUE,
  type ObservedGroup,
} from "@multica/core/dingtalk";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  dingtalkGroupInventoryOptions,
  dingtalkInactiveInventoryOptions,
  type DingTalkGroupScope,
} from "@/data/queries/integrations";
import { useForgetDingTalkGroup } from "@/data/mutations/channels";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

/** Whether a connected installation should show the group inventory block AT
 *  ALL, including its surrounding border.
 *
 *  Separate from the component's own early return because the padding/border
 *  live in the CALLER's wrapper: a component that renders `null` still leaves
 *  the caller's container behind, and the device shows an empty bordered strip
 *  under the connected card (measured, `discovery_supported: false`). The caller
 *  therefore asks this first and skips its whole wrapper — so the decision is
 *  exported rather than duplicated.
 *
 *  `status` matters too: a revoked installation keeps its rows but cannot
 *  receive messages, so its group list would be a frozen snapshot presented as
 *  live activity. */
export function shouldMountGroupInventory(args: {
  channel: string;
  installStatus: string | undefined;
  hasAgentId: boolean;
}): boolean {
  return (
    args.channel === "dingtalk" &&
    args.installStatus === "active" &&
    args.hasAgentId
  );
}

interface Props {
  wsId: string | null;
  installationId: string;
  /** Which server endpoint to read. The agent scope is the one the Agent
   *  detail screen uses; the workspace scope exists for callers that already
   *  know the caller is an owner/admin. */
  scope: DingTalkGroupScope;
  /** Owners/admins only — the server 403s anyone else on forget. */
  canForget: boolean;
}

export function DingTalkBotGroups({
  wsId,
  installationId,
  scope,
  canForget,
}: Props) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const timeAgo = useTimeAgo();
  const [inactiveExpanded, setInactiveExpanded] = useState(false);
  const forget = useForgetDingTalkGroup();

  const agentId = scope.kind === "agent" ? scope.agentId : null;
  const groups = useQuery(dingtalkGroupInventoryOptions(wsId, scope));

  const inactiveCount = inactiveGroupCount(groups.data, installationId);

  // The tail is only fetched once the user opens it: an installation with 200
  // stale groups would otherwise page through them on every card render for a
  // list nobody asked to see.
  const inactive = useInfiniteQuery({
    ...dingtalkInactiveInventoryOptions(wsId, scope, installationId),
    enabled:
      inactiveExpanded &&
      inactiveCount > 0 &&
      !!wsId &&
      (scope.kind !== "agent" || !!agentId),
  });

  if (
    !shouldShowGroupInventory({
      isPending: groups.isPending,
      isError: groups.isError,
      discoverySupported: groups.data?.group_discovery_supported,
    })
  ) {
    // The server answered and said it has no group discovery. Saying nothing is
    // correct: there is no "no groups" fact to report, only an absent feature.
    //
    // The CALLER skips its whole bordered wrapper in this case (see
    // `shouldMountGroupInventory`) — returning null here alone would still
    // leave that container on screen as an empty strip. This guard remains as
    // the local defence for any other caller.
    return null;
  }

  const observed = selectObservedGroups(groups.data?.groups, installationId);
  const identity = dingTalkBotIdentity(groups.data, installationId);
  const inactiveObserved = selectObservedGroups(
    inactive.data?.pages.flatMap((page) => page.groups) ?? [],
    installationId,
  );

  const confirmForget = (group: DingTalkGroup) => {
    const title = isUntitledGroup(group)
      ? t("agents.integrations.dingtalkGroupUntitled")
      : group.conversation_title;
    Alert.alert(
      t("agents.integrations.dingtalkGroupForgetTitle"),
      `${title}\n\n${t("agents.integrations.dingtalkGroupForgetDesc")}`,
      [
        {
          text: t("agents.integrations.dingtalkGroupForgetCancel"),
          style: "cancel",
        },
        {
          text: t("agents.integrations.dingtalkGroupForgetConfirm"),
          style: "destructive",
          onPress: () =>
            forget.mutate(
              { installationId, conversationId: group.conversation_id },
              {
                onSuccess: () =>
                  Alert.alert(
                    t("agents.integrations.dingtalkGroupForgetSuccess"),
                  ),
                onError: (error: unknown) => {
                  // Three statuses, three sentences. Only "failed" is worth a
                  // retry: a member's 403 will never succeed, and a 404 means
                  // the row they tapped is already gone — the useful response
                  // there is "the list has been refreshed", not an apology.
                  const kind = classifyGroupForgetError(error);
                  Alert.alert(
                    t(
                      kind === "forbidden"
                        ? "agents.integrations.dingtalkGroupForgetForbidden"
                        : kind === "gone"
                          ? "agents.integrations.dingtalkGroupForgetGone"
                          : "agents.integrations.dingtalkGroupForgetFailed",
                    ),
                  );
                },
              },
            ),
        },
      ],
    );
  };

  return (
    <View className="gap-2 border-t border-border px-4 py-3">
      <Text className="text-caption font-medium text-foreground">
        {t("agents.integrations.dingtalkGroupsTitle")}
      </Text>
      <Text className="text-caption text-muted-foreground leading-4">
        {t("agents.integrations.dingtalkGroupsDescription")}
      </Text>

      {/* The permission hint sits ABOVE the list: it explains why every bot name
          below reads "identity unavailable", so it must not be buried after the
          rows it explains. */}
      {needsChatManagePermission(identity) ? (
        <View
          className="rounded-md border border-border bg-secondary/50 px-3 py-2"
          accessibilityRole="alert"
        >
          <Text className="text-caption text-muted-foreground leading-4">
            {t("agents.integrations.dingtalkBotPermissionHintPrefix")}{" "}
            <Text className="font-mono text-micro text-foreground">
              {DINGTALK_CHAT_MANAGE_ISSUE.replace("missing_", "")}
            </Text>{" "}
            {t("agents.integrations.dingtalkBotPermissionHintSuffix")}
          </Text>
        </View>
      ) : null}

      {groups.isPending ? (
        <View className="gap-2">
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-4/5 rounded-md" />
        </View>
      ) : groups.isError ? (
        <View className="gap-2" accessibilityRole="alert">
          <Text className="text-caption text-muted-foreground">
            {t("agents.integrations.dingtalkGroupsError")}
          </Text>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            disabled={groups.isFetching}
            onPress={() => void groups.refetch()}
          >
            <Text>{t("agents.integrations.dingtalkGroupsRetry")}</Text>
          </Button>
        </View>
      ) : observed.length === 0 ? (
        <Text className="text-caption text-muted-foreground leading-4">
          {inactiveCount > 0
            ? t("agents.integrations.dingtalkGroupsNoRecent")
            : t("agents.integrations.dingtalkGroupsEmpty")}
        </Text>
      ) : (
        <View className="overflow-hidden rounded-md border border-border">
          {observed.map((entry, index) => (
            <GroupRow
              key={entry.group.conversation_id}
              entry={entry}
              first={index === 0}
              timeAgo={timeAgo}
              canForget={canForget}
              onForget={() => confirmForget(entry.group)}
              botLabel={identity?.bot_name ?? ""}
            />
          ))}
        </View>
      )}

      {!groups.isPending && !groups.isError && inactiveCount > 0 ? (
        <View className="gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: inactiveExpanded }}
            onPress={() => setInactiveExpanded((value) => !value)}
            hitSlop={6}
            className="flex-row items-center gap-1.5 self-start py-1"
          >
            <Ionicons
              name={inactiveExpanded ? "chevron-down" : "chevron-forward"}
              size={13}
              color={theme.mutedForeground}
            />
            <Text className="text-caption font-medium text-muted-foreground">
              {t("agents.integrations.dingtalkGroupsInactive", {
                count: inactiveCount,
              })}
            </Text>
          </Pressable>

          {inactiveExpanded ? (
            inactive.isPending ? (
              <Text className="text-caption text-muted-foreground">
                {t("agents.integrations.dingtalkGroupsLoading")}
              </Text>
            ) : inactive.isError ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void inactive.refetch()}
                className="py-1"
              >
                <Text className="text-caption font-medium text-primary underline">
                  {t("agents.integrations.dingtalkGroupsRetry")}
                </Text>
              </Pressable>
            ) : (
              <View className="gap-2">
                {inactiveObserved.length > 0 ? (
                  <View className="overflow-hidden rounded-md border border-border">
                    {inactiveObserved.map((entry, index) => (
                      <GroupRow
                        key={entry.group.conversation_id}
                        entry={entry}
                        first={index === 0}
                        timeAgo={timeAgo}
                        canForget={canForget}
                        onForget={() => confirmForget(entry.group)}
                        botLabel={identity?.bot_name ?? ""}
                      />
                    ))}
                  </View>
                ) : null}
                {inactive.hasNextPage ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    disabled={inactive.isFetchingNextPage}
                    onPress={() => void inactive.fetchNextPage()}
                  >
                    <Text>
                      {inactive.isFetchingNextPage
                        ? t("agents.integrations.dingtalkGroupsLoading")
                        : t("agents.integrations.dingtalkGroupsLoadMore")}
                    </Text>
                  </Button>
                ) : null}
              </View>
            )
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function GroupRow({
  entry,
  first,
  timeAgo,
  canForget,
  onForget,
  botLabel,
}: {
  entry: ObservedGroup;
  first: boolean;
  timeAgo: (value: string) => string;
  canForget: boolean;
  onForget: () => void;
  botLabel: string;
}) {
  const { t } = useTranslation();
  const { group, bot } = entry;
  const title = isUntitledGroup(group)
    ? t("agents.integrations.dingtalkGroupUntitled")
    : group.conversation_title;
  const lastActive = bot.last_active_at ? Date.parse(bot.last_active_at) : Number.NaN;
  const hasActivity = !Number.isNaN(lastActive);

  return (
    <View
      className={cn(
        "gap-1.5 px-3 py-2.5",
        // The card border already draws the outer edge; an inner top border on
        // every row but the first separates rows without doubling it.
        !first && "border-t border-border",
      )}
    >
      <View className="flex-row items-baseline gap-3">
        <Text
          className={cn(
            "min-w-0 flex-1 text-caption font-medium",
            isUntitledGroup(group) && "text-muted-foreground italic",
          )}
          numberOfLines={1}
        >
          {title}
        </Text>
        {canForget ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("agents.integrations.dingtalkGroupForget")} ${title}`}
            onPress={onForget}
            hitSlop={8}
            className="shrink-0"
          >
            <Text className="text-micro text-primary underline">{t("agents.integrations.dingtalkGroupForget")}</Text>
          </Pressable>
        ) : null}
      </View>

      <Text
        className="font-mono text-micro text-muted-foreground"
        numberOfLines={1}
        accessibilityLabel={`${t("agents.integrations.dingtalkGroupConversationIdLabel")} ${group.conversation_id}`}
      >
        {group.conversation_id}
      </Text>

      {hasActivity ? (
        <View className="flex-row items-center gap-1.5">
          <Text className="text-micro text-muted-foreground">
            {t("agents.integrations.dingtalkGroupLastActive", {
              time: timeAgo(bot.last_active_at as string),
            })}
          </Text>
          <Text className="text-micro text-muted-foreground/60" aria-hidden>
            ·
          </Text>
          <Text className="text-micro text-muted-foreground">
            {t(mentionCountKey(bot.mention_count), {
              count: bot.mention_count ?? 0,
            })}
          </Text>
        </View>
      ) : (
        // No durable message survives for this observation — it exists as a row
        // but has nothing to time. Printing "last active Invalid Date" would be
        // worse than printing nothing.
        <Text className="text-micro text-muted-foreground/60">
          {t("agents.integrations.dingtalkBotIdentityUnavailable")}
        </Text>
      )}

      {botLabel ? (
        <Text className="text-micro text-muted-foreground/70" numberOfLines={1}>
          {botLabel}
        </Text>
      ) : null}
    </View>
  );
}
