/**
 * Long-press handler for a comment bubble. Exposes `onLongPress` (drives a
 * native iOS ActionSheetIOS) and `isPressed` (drives the caller's highlight
 * ring while the sheet is on screen).
 *
 * iOS-native first per apps/mobile/CLAUDE.md §UI components → waterfall step
 * 1: `ActionSheetIOS.showActionSheetWithOptions`. Zero custom layout, zero
 * animation, zero overflow math, zero new deps.
 *
 * Item set (conditional, mirrors web's comment context menu):
 *   Reply (stub) · React… (opens nested sheet) · Copy · Select Text ·
 *   Copy Link · Resolve/Unresolve Thread (root) · Resolve thread with
 *   comment / Unresolve (reply) · Delete (own only) · Cancel
 *
 * The nested React… sheet (5 quick emojis + More reactions… + Cancel) is
 * fired from INSIDE the outer sheet's completion callback rather than
 * inline, because iOS will refuse to present a second ActionSheet while the
 * first is still dismissing — the callback runs after dismissal completes.
 */
import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActionSheet } from "@/lib/action-sheet";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import type { Reaction, TimelineEntry } from "@multica/core/types";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useCommentSelectStore } from "@/data/comment-select-store";
import { useReplyTargetStore } from "@/data/stores/reply-target-store";
import { useSourceContextTargetStore } from "@/data/stores/source-context-target-store";
import { canCreateSubIssueFromComment } from "@/lib/source-context";
import { getWebBaseUrl } from "@/data/server-config";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import {
  useDeleteComment,
  usePinComment,
  useResolveComment,
  useToggleCommentReaction,
} from "@/data/mutations/issues";
import { QUICK_EMOJIS } from "@/lib/quick-emojis";
import { commentDeleteKeepsReplies, isDeletedComment } from "@/lib/comment-deletion";
import { commentVisibleText } from "@/lib/comment-reply-actions";
import { serverConfigOptions } from "@/data/queries/config";
import { canManageRole } from "@/lib/member-guards";
import { useCurrentMemberRole } from "@/data/use-current-member-role";
import { useTranslation } from "@/lib/i18n/react";
import type { TimelineSharedValue } from "./timeline-shared-context";

const QUICK_ROW_SIZE = 5;

interface LongPressDeps {
  wsSlug: string | null;
  userId: string | undefined;
  toggleReaction: ReturnType<typeof useToggleCommentReaction>;
  deleteComment: ReturnType<typeof useDeleteComment>;
  resolveComment: ReturnType<typeof useResolveComment>;
  pinComment: ReturnType<typeof usePinComment>;
  resolveActorName: ReturnType<typeof useActorLookup>["resolveActorName"];
  role: ReturnType<typeof useCurrentMemberRole>["role"];
  keepReplies: boolean;
}

/** Zero-observer long-press hook used inside `<TimelineSharedProvider>`. */
export function useSharedCommentLongPress(
  entry: TimelineEntry,
  issueId: string,
  issueIdentifier: string | undefined,
  shared: TimelineSharedValue,
  onEdit?: () => void,
): { onLongPress: () => void; isPressed: boolean } {
  return useCommentLongPressCore(entry, issueId, issueIdentifier, onEdit, {
    wsSlug: shared.wsSlug,
    userId: shared.userId,
    toggleReaction: shared.toggleReaction,
    deleteComment: shared.deleteComment,
    resolveComment: shared.resolveComment,
    pinComment: shared.pinComment,
    resolveActorName: shared.actorLookup.resolveActorName,
    role: shared.role,
    keepReplies: shared.keepReplies,
  });
}

export function useCommentLongPress(
  entry: TimelineEntry,
  issueId: string,
  issueIdentifier: string | undefined,
  onEdit?: () => void,
): { onLongPress: () => void; isPressed: boolean } {
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id);
  const toggleReaction = useToggleCommentReaction(issueId);
  const deleteComment = useDeleteComment(issueId);
  const resolveComment = useResolveComment(issueId);
  const pinComment = usePinComment(issueId);
  const { resolveActorName } = useActorLookup();
  const { role } = useCurrentMemberRole();
  // Same config cache `useDeleteComment` reads when it runs, so the promise
  // the confirmation makes and the route the delete takes cannot disagree.
  const { data: config } = useQuery(serverConfigOptions());
  const keepReplies = commentDeleteKeepsReplies(config);

  return useCommentLongPressCore(entry, issueId, issueIdentifier, onEdit, {
    wsSlug,
    userId,
    toggleReaction,
    deleteComment,
    resolveComment,
    pinComment,
    resolveActorName,
    role,
    keepReplies,
  });
}

function useCommentLongPressCore(
  entry: TimelineEntry,
  issueId: string,
  issueIdentifier: string | undefined,
  onEdit: (() => void) | undefined,
  deps: LongPressDeps,
): { onLongPress: () => void; isPressed: boolean } {
  const [isPressed, setIsPressed] = useState(false);
  const { t } = useTranslation();
  const {
    wsSlug,
    userId,
    toggleReaction,
    deleteComment,
    resolveComment,
    pinComment,
    resolveActorName,
    role,
    keepReplies,
  } = deps;

  const onLongPress = useCallback(() => {
    const isOwn = entry.actor_type === "member" && entry.actor_id === userId;
    // G23 — workspace owners and admins moderate anyone's comment (web
    // comment-card.tsx:539-540; server re-checks at comment.go:507-512).
    // `canModerate` is null-role safe: an unresolved list is not a manager.
    const canModerate = canManageRole(role);
    const canEditEntry =
      !entry.question &&
      !entry.question_answer &&
      (isOwn || (canModerate && entry.actor_type === "member"));
    const canDeleteEntry = isOwn || canModerate;
    // Resolved once — the delete confirmation and the reply target both want
    // the author's display name, and they want the SAME one: the user opened
    // this sheet from a card that drew the author through the read-state-aware
    // primitive, so a second, raw lookup here could print a different word for
    // the same person in the same breath (MYS-2227).
    //
    // `authorName` stays empty while the directory is unread, and each of the
    // two consumers has its own honest fallback:
    //   - the reply chip gets a generic 「comment」, preserving the old
    //     behaviour for an author this build cannot name;
    //   - the delete confirmation uses the unqualified title, the same one the
    //     author's own delete already shows — asking 「Delete 's comment?」 would
    //     be worse than not naming them.
    const authorName = actorNameText(
      resolveActorName(
        entry.actor_type as "member" | "agent" | null | undefined,
        entry.actor_id,
      ),
    );
    const isRoot = !entry.parent_id;
    const resolved = !!entry.resolved_at;
    const pinned = !!entry.pinned_at;
    const canPin = entry.type === "comment" && !isDeletedComment(entry);
    const visibleCopyText = commentVisibleText(entry);
    const hasContent = !!visibleCopyText;
    const webUrl = getWebBaseUrl();
    const canCopyLink = !!(webUrl && wsSlug && issueIdentifier);
    const canCreateSubIssue =
      canCreateSubIssueFromComment(entry) && !!wsSlug;
    const reactions = (entry.reactions ?? []) as Reaction[];

    Haptics.selectionAsync().catch(() => {});
    setIsPressed(true);

    type Action =
      | { kind: "reply" }
      | { kind: "edit" }
      | { kind: "react" }
      | { kind: "copy" }
      | { kind: "select" }
      | { kind: "copyLink" }
      | { kind: "createSubIssue" }
      | { kind: "pin" }
      | { kind: "resolve" }
      | { kind: "delete" }
      | { kind: "cancel" };

    const options: string[] = [];
    const actions: Action[] = [];
    const push = (label: string, action: Action) => {
      options.push(label);
      actions.push(action);
    };

    push(t("menu.reply"), { kind: "reply" });
    // Web gates the edit entry on `canEditEntry` (comment-card.tsx:539) and
    // opens a rich editor. Mobile's editor is text-only, so an
    // attachment-only comment (no content) has nothing to edit and stays
    // out of the sheet rather than opening an empty editor.
    if (canEditEntry && hasContent && onEdit) push(t("menu.edit"), { kind: "edit" });
    push(t("menu.react"), { kind: "react" });
    if (hasContent) {
      push(t("menu.copy"), { kind: "copy" });
      push(t("menu.selectText"), { kind: "select" });
    }
    if (canCopyLink) push(t("menu.copyLink"), { kind: "copyLink" });
    // "Create sub-issue from comment" (MYS-2137) — web's
    // `source_context.create_action`, which its comment kebab gates on the same
    // `comment_type === "comment"` test. The gate is load-bearing, not
    // cosmetic: the write endpoint is keyed on a COMMENT id, so an activity row
    // has nothing to capture and would 404.
    //
    // `canCreateSubIssue` needs BOTH the comment type and a workspace slug:
    // the confirm route is a workspace-scoped push, and the store it reads from
    // is what carries the parent issue. Without a slug there is no route to
    // open, so offering the entry would be a button that does nothing.
    if (canCreateSubIssue) {
      push(t("sourceContext.action"), { kind: "createSubIssue" });
    }
    if (canPin) {
      push(
        pinned ? t("comment.pin.unpinAction") : t("comment.pin.pinAction"),
        { kind: "pin" },
      );
    }
    if (isRoot) {
      push(
        resolved ? t("menu.unresolveThread") : t("menu.resolveThread"),
        { kind: "resolve" },
      );
    } else {
      // Resolving a REPLY is "Resolve thread with comment" — that reply
      // becomes the thread's resolution and the other replies fold around
      // it (web's `resolve_with_comment_action`). The server accepts a
      // resolve on any comment in the thread and clears the previous
      // resolution (`ClearOtherThreadResolutions`), so there is no
      // root-only restriction to honour here.
      push(
        resolved ? t("comment.unresolve") : t("comment.resolveWithComment"),
        { kind: "resolve" },
      );
    }
    if (canDeleteEntry) push(t("menu.delete"), { kind: "delete" });
    push(t("menu.cancel"), { kind: "cancel" });

    const cancelButtonIndex = options.length - 1;
    const destructiveButtonIndex = canDeleteEntry
      ? actions.findIndex((a) => a.kind === "delete")
      : undefined;

    ActionSheet.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex,
        ...(destructiveButtonIndex !== undefined &&
        destructiveButtonIndex >= 0
          ? { destructiveButtonIndex }
          : {}),
      },
      (i) => {
        setIsPressed(false);
        const action = actions[i];
        if (!action || action.kind === "cancel") return;

        switch (action.kind) {
          case "reply": {
            // Set the reply target — the InlineCommentComposer subscribes
            // to this store, auto-expands, and threads the next submit
            // under entry.id via useCreateComment's `parentId`.
            useReplyTargetStore.getState().setTarget({
              commentId: entry.id,
              actorName: authorName || "comment",
              preview: entry.content ?? "",
            });
            return;
          }
          case "edit":
            onEdit?.();
            return;
          case "react":
            // Present the nested React sheet from inside this completion
            // callback — see file header for why.
            presentReactSheet({
              t,
              entry,
              reactions,
              userId,
              wsSlug,
              issueId,
              toggle: (emoji, existing) =>
                toggleReaction.mutate({
                  commentId: entry.id,
                  emoji,
                  existing,
                }),
            });
            return;
          case "copy":
            if (visibleCopyText) {
              Clipboard.setStringAsync(visibleCopyText);
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
            }
            return;
          case "select":
            useCommentSelectStore.getState().setSelecting(entry.id);
            return;
          case "copyLink": {
            if (!canCopyLink) return;
            const url = `${webUrl}/${wsSlug}/issue/${issueIdentifier}#comment-${entry.id}`;
            Clipboard.setStringAsync(url);
            Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Success,
            ).catch(() => {});
            return;
          }
          case "createSubIssue": {
            if (!canCreateSubIssue) return;
            // The target rides through the store rather than route params
            // because the action sheet has no router handle and the identifier
            // is not recoverable from a comment id downstream. The route ALSO
            // accepts params — see the confirm route — which is what keeps it
            // deep-linkable.
            useSourceContextTargetStore.getState().setTarget({
              commentId: entry.id,
              issueId,
              issueIdentifier,
            });
            router.push({
              pathname:
                "/[workspace]/issue/[id]/comment/[commentId]/create-sub-issue",
              params: {
                workspace: wsSlug!,
                id: issueId,
                commentId: entry.id,
                ...(issueIdentifier ? { identifier: issueIdentifier } : {}),
              },
            });
            return;
          }
          case "pin":
            pinComment.mutate({
              commentId: entry.id,
              pinned: !entry.pinned_at,
            });
            return;
          case "resolve":
            resolveComment.mutate({
              commentId: entry.id,
              resolved: !entry.resolved_at,
            });
            return;
          case "delete":
            // Deleting someone ELSE's comment is only reachable as a moderator,
            // so the confirmation names the author: an admin working through a
            // long thread should not have to scroll back to check whose comment
            // the sheet belonged to before confirming an irreversible delete.
            // One's own delete keeps the unqualified wording — there is no
            // ambiguity to resolve. (Web uses one message for both:
            // comment-card.tsx's `comment.deleteCommentMessage`.)
            //
            // The BODY, unlike the title, has to follow the deployment: only
            // #8296+ keeps the replies (#commentDeleteKeepsReplies). Promising
            // "replies stay" on an older server, or removing them on the
            // deployment we talk to, is the same class of lie in both
            // directions.
            Alert.alert(
              // A moderated delete names the author so an admin working through
              // a long thread does not have to scroll back — but only when
              // there IS a name to give. Withheld, the unqualified title is
              // still true and still asks the same question.
              isOwn || !authorName
                ? t("comment.deleteCommentTitle")
                : t("comment.moderateDeleteTitle", { name: authorName }),
              keepReplies
                ? t("comment.deleteKeepsRepliesMessage")
                : t("comment.deleteCommentMessage"),
              [
                { text: t("menu.cancel"), style: "cancel" },
                {
                  text: t("menu.delete"),
                  style: "destructive",
                  onPress: () => deleteComment.mutate(entry.id),
                },
              ],
            );
            return;
        }
      },
    );
  }, [
    t,
    entry,
    issueId,
    issueIdentifier,
    userId,
    wsSlug,
    toggleReaction,
    deleteComment,
    resolveComment,
    pinComment,
    resolveActorName,
    role,
    keepReplies,
    onEdit,
  ]);
  return { onLongPress, isPressed };
}

function presentReactSheet(args: {
  t: (id: string, params?: Record<string, string | number>) => string;
  entry: TimelineEntry;
  reactions: Reaction[];
  userId: string | undefined;
  wsSlug: string | null;
  issueId: string;
  toggle: (emoji: string, existing: Reaction | undefined) => void;
}) {
  const { t, entry, reactions, userId, wsSlug, issueId, toggle } = args;
  const emojis = QUICK_EMOJIS.slice(0, QUICK_ROW_SIZE);
  const options = [
    ...emojis,
    t("menu.moreReactions"),
    t("menu.cancel"),
  ];
  const cancelButtonIndex = options.length - 1;

  ActionSheet.showActionSheetWithOptions(
    { options, cancelButtonIndex },
    (i) => {
      if (i === cancelButtonIndex) return;
      if (i === emojis.length) {
        if (!wsSlug) return;
        router.push({
          pathname:
            "/[workspace]/issue/[id]/comment/[commentId]/emoji-picker",
          params: {
            workspace: wsSlug,
            id: issueId,
            commentId: entry.id,
          },
        });
        return;
      }
      const emoji = emojis[i];
      if (!emoji) return;
      const existing = reactions.find(
        (r) =>
          r.emoji === emoji &&
          r.actor_type === "member" &&
          r.actor_id === userId,
      );
      toggle(emoji, existing);
    },
  );
}
