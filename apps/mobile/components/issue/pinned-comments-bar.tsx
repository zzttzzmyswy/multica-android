/**
 * Pinned comments summary bar rendered above the issue timeline.
 * Mirrors web `packages/views/issues/components/pinned-comments.tsx`:
 * each row shows pin icon, author avatar + name, one-line preview, and time,
 * and tapping jumps smoothly to that comment in the timeline.
 */
import { memo } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { TimelineEntry } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { actorNameText } from "@/lib/actor-name-state";
import { pinnedCommentPreview } from "@/lib/pinned-comments";
import { useActorLookup } from "@/data/use-actor-name";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTimelineShared } from "./timeline-shared-context";

export const PinnedCommentsBar = memo(function PinnedCommentsBar({
  comments,
  onJump,
}: {
  comments: readonly TimelineEntry[];
  onJump: (commentId: string) => void;
}) {
  const { t } = useTranslation();
  const shared = useTimelineShared();
  const fallbackLookup = useActorLookup();
  const fallbackTimeAgo = useTimeAgo();
  const fallbackPalette = useThemePalette();

  if (comments.length === 0) return null;

  const resolveActorName = shared
    ? shared.actorLookup.resolveActorName
    : fallbackLookup.resolveActorName;
  const timeAgo = shared ? shared.timeAgo : fallbackTimeAgo;
  const palette = shared ? shared.palette : fallbackPalette;

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={t("comment.pin.listLabel")}
      className="mx-4 mb-2 overflow-hidden rounded-xl border border-border bg-card"
    >
      {comments.map((entry, idx) => {
        const actorName = actorNameText(
          resolveActorName(
            entry.actor_type as "member" | "agent" | null | undefined,
            entry.actor_id,
          ),
        );
        const preview = pinnedCommentPreview(entry.content);
        return (
          <Pressable
            key={entry.id}
            onPress={() => onJump(entry.id)}
            accessibilityRole="button"
            className={`flex-row items-center gap-2 px-3 py-2.5 active:bg-secondary ${
              idx > 0 ? "border-t border-border/60" : ""
            }`}
          >
            <Ionicons
              name="pin"
              size={13}
              color={palette.mutedForeground}
            />
            <ActorAvatar
              type={entry.actor_type as "member" | "agent"}
              id={entry.actor_id}
              size={18}
            />
            {actorName ? (
              <Text
                numberOfLines={1}
                className="shrink-0 text-caption font-medium text-foreground"
              >
                {actorName}
              </Text>
            ) : null}
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              className="min-w-0 flex-1 text-caption text-muted-foreground"
            >
              {preview || t("comment.pin.pinnedMarker")}
            </Text>
            <Text className="shrink-0 text-micro text-muted-foreground">
              {timeAgo(entry.created_at)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});
