/**
 * Compact unread dot for issue list rows (`IssueRow` — covers My Issues, All
 * Issues, Pinned, Actor Issues, and Sub-issues).
 *
 * Subscribes only to this single issue's slice of `issueUnreadOptions(wsId)`
 * via `useIssueUnread`, so unrelated unread changes do not re-render unaffected
 * rows. Renders `null` when read.
 *
 * Colors align with web: `failed` uses destructive/alert hue; `completed` and
 * `manual` (plus any future unknown outcome) use the theme's primary hue.
 */
import { memo } from "react";
import { View } from "react-native";
import { useIssueUnread } from "@/data/queries/issue-unread";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

export const IssueUnreadDot = memo(function IssueUnreadDot({
  issueId,
  compact = false,
}: {
  issueId: string;
  /** Inline pill alignment (e.g. Workspace Hub pinned chips) without top offset. */
  compact?: boolean;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const unread = useIssueUnread(wsId, issueId);
  const palette = useThemePalette();
  const { t } = useTranslation();

  if (!unread) return null;

  const isFailed = unread.outcome === "failed";
  const color = isFailed ? palette.destructive : palette.primary;

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={
        isFailed ? t("issueUnread.dotFailed") : t("issueUnread.dotUnread")
      }
      className={
        compact
          ? "size-1.5 rounded-full shrink-0"
          : "size-2 rounded-full shrink-0 mt-[7px]"
      }
      style={{ backgroundColor: color }}
    />
  );
});
