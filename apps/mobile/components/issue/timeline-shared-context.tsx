/**
 * Issue-scoped shared context for timeline rows (`CommentCard`, `CommentBody`,
 * `ActivityRow`, `ResolvedThreadBar`, `CommentsFoldBar`, `ResolvedIndicator`).
 *
 * Hoists all per-issue / workspace-level queries, mutations, and formatting
 * hooks ONCE at the `TimelineList` level instead of mounting 16–35 TanStack
 * Query/Mutation observers and 12 `new Map` constructions inside every single
 * FlashList cell during scrolling.
 *
 * Consumers outside `<TimelineSharedProvider>` (e.g. isolated component tests)
 * fall back to their standalone hooks.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Attachment, MemberRole } from "@multica/core/types";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorProfileStore } from "@/data/stores/actor-profile-store";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { serverConfigOptions } from "@/data/queries/config";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import {
  useDeleteComment,
  useResolveComment,
  useToggleCommentReaction,
} from "@/data/mutations/issues";
import { commentDeleteKeepsReplies } from "@/lib/comment-deletion";
import { useStatusLabel } from "@/lib/status-options";
import { useTimeAgo } from "@/lib/time-ago";
import { useIntlLocale } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import {
  useActorDisplayContext,
  type ActorLookupValue,
  type IssueStatusesValue,
} from "@/data/actor-display-context";
import { useActorLookup } from "@/data/use-actor-name";
import type { DownloadSource } from "@/lib/download-store";

export interface TimelineSharedValue {
  wsId: string | null;
  wsSlug: string | null;
  userId: string | undefined;
  role: MemberRole | null;
  issueAttachments: Attachment[] | undefined;
  keepReplies: boolean;
  actorLookup: ActorLookupValue;
  toggleReaction: ReturnType<typeof useToggleCommentReaction>;
  deleteComment: ReturnType<typeof useDeleteComment>;
  resolveComment: ReturnType<typeof useResolveComment>;
  statusLabel: ReturnType<typeof useStatusLabel>;
  statusCatalog: ReturnType<typeof useIssueStatuses>;
  timeAgo: ReturnType<typeof useTimeAgo>;
  intlLocale: string;
  palette: ReturnType<typeof useThemePalette>;
  openProfile: (type: "member" | "agent", id: string) => void;
  downloadSource: DownloadSource;
}

const TimelineSharedContext = createContext<TimelineSharedValue | null>(null);

export function TimelineSharedProvider({
  issueId,
  issueIdentifier,
  issueAttachments,
  children,
}: {
  issueId: string;
  issueIdentifier: string | undefined;
  issueAttachments: Attachment[] | undefined;
  children: ReactNode;
}) {
  const sharedDisplay = useActorDisplayContext();
  if (sharedDisplay) {
    return (
      <TimelineSharedProviderInner
        issueId={issueId}
        issueIdentifier={issueIdentifier}
        issueAttachments={issueAttachments}
        actorLookup={sharedDisplay.lookup}
        statusCatalog={sharedDisplay.statusCatalog}
      >
        {children}
      </TimelineSharedProviderInner>
    );
  }
  return (
    <TimelineSharedProviderFallback
      issueId={issueId}
      issueIdentifier={issueIdentifier}
      issueAttachments={issueAttachments}
    >
      {children}
    </TimelineSharedProviderFallback>
  );
}

function TimelineSharedProviderFallback(props: {
  issueId: string;
  issueIdentifier: string | undefined;
  issueAttachments: Attachment[] | undefined;
  children: ReactNode;
}) {
  const actorLookup = useActorLookup();
  const statusCatalog = useIssueStatuses();
  return (
    <TimelineSharedProviderInner
      {...props}
      actorLookup={actorLookup}
      statusCatalog={statusCatalog}
    />
  );
}

function TimelineSharedProviderInner({
  issueId,
  issueIdentifier,
  issueAttachments,
  actorLookup,
  statusCatalog,
  children,
}: {
  issueId: string;
  issueIdentifier: string | undefined;
  issueAttachments: Attachment[] | undefined;
  actorLookup: ActorLookupValue;
  statusCatalog: IssueStatusesValue;
  children: ReactNode;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id);
  const openProfile = useActorProfileStore((s) => s.open);
  const { role } = useCurrentMemberRole();
  const { data: config } = useQuery(serverConfigOptions());
  const keepReplies = commentDeleteKeepsReplies(config);

  const toggleReaction = useToggleCommentReaction(issueId);
  const deleteComment = useDeleteComment(issueId);
  const resolveComment = useResolveComment(issueId);
  const statusLabel = useStatusLabel();
  const timeAgo = useTimeAgo();
  const intlLocale = useIntlLocale();
  const palette = useThemePalette();

  const downloadSource = useMemo<DownloadSource>(
    () => ({ kind: "issue", name: issueIdentifier }),
    [issueIdentifier],
  );

  const value = useMemo<TimelineSharedValue>(
    () => ({
      wsId,
      wsSlug,
      userId,
      role,
      issueAttachments,
      keepReplies,
      actorLookup,
      toggleReaction,
      deleteComment,
      resolveComment,
      statusLabel,
      statusCatalog,
      timeAgo,
      intlLocale,
      palette,
      openProfile,
      downloadSource,
    }),
    [
      wsId,
      wsSlug,
      userId,
      role,
      issueAttachments,
      keepReplies,
      actorLookup,
      toggleReaction,
      deleteComment,
      resolveComment,
      statusLabel,
      statusCatalog,
      timeAgo,
      intlLocale,
      palette,
      openProfile,
      downloadSource,
    ],
  );

  return (
    <TimelineSharedContext.Provider value={value}>
      {children}
    </TimelineSharedContext.Provider>
  );
}

export function useTimelineShared(): TimelineSharedValue | null {
  return useContext(TimelineSharedContext);
}
