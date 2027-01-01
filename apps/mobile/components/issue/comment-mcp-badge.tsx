/**
 * Explicit source badge for comments authored through external Multica MCP
 * (v0.17.4-myswy.2).
 *
 * PERFORMANCE CONTRACT (MYS-2293):
 * Renders `null` immediately before invoking ANY hooks or store subscriptions
 * whenever `entry.actor_source !== "mcp"`, ensuring zero per-row overhead on
 * ordinary comments.
 *
 * The comment's own non-guest author can tap the badge to jump straight to
 * `Settings -> Multica MCP -> Logs` focused on this `comment_id`.
 */
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { TimelineEntry } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import {
  buildMcpCommentLogRoute,
  canOpenMcpCommentLog,
} from "@/lib/multica-mcp";

type CommentMcpBadgeProps = {
  entry: Pick<
    TimelineEntry,
    "id" | "actor_type" | "actor_id" | "actor_source" | "actor_source_label"
  >;
};

export function CommentMcpBadge(props: CommentMcpBadgeProps) {
  if (props.entry.actor_source !== "mcp") return null;
  return <CommentMcpBadgeInner entry={props.entry} />;
}

function CommentMcpBadgeInner({ entry }: CommentMcpBadgeProps) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const workspaceSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { role: memberRole } = useCurrentMemberRole();

  const clientLabel = entry.actor_source_label?.trim() || "";
  const label = clientLabel
    ? t("comment.mcpSource.badgeWithClient", { client: clientLabel })
    : t("comment.mcpSource.badge");

  const canOpenLogs = canOpenMcpCommentLog({
    entry,
    currentUserId,
    memberRole,
    workspaceSlug,
  });

  if (canOpenLogs && workspaceSlug) {
    return (
      <Pressable
        onPress={() =>
          router.push(buildMcpCommentLogRoute(workspaceSlug, entry.id))
        }
        accessibilityRole="button"
        accessibilityLabel={`${label} — ${t("comment.mcpSource.viewLog")}`}
        className="max-w-44 shrink-0 flex-row items-center gap-1 rounded border border-border bg-secondary px-1.5 py-0.5 active:opacity-70"
      >
        <Ionicons name="link-outline" size={11} color={palette.mutedForeground} />
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          className="shrink text-micro font-medium text-muted-foreground"
        >
          {label}
        </Text>
        <Ionicons
          name="open-outline"
          size={10}
          color={palette.mutedForeground}
        />
      </Pressable>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={label}
      className="max-w-44 shrink-0 flex-row items-center gap-1 rounded border border-border bg-secondary px-1.5 py-0.5"
    >
      <Ionicons name="link-outline" size={11} color={palette.mutedForeground} />
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        className="shrink text-micro font-medium text-muted-foreground"
      >
        {label}
      </Text>
    </View>
  );
}
