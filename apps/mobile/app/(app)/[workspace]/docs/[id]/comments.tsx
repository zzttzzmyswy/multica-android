/**
 * Workspace Doc comments & discussions screen.
 *
 * Mirrors `packages/views/docs/components/doc-comments-panel.tsx`:
 *   - Open / Resolved tabs with live counts
 *   - FlashList of thread cards showing optional `anchorQuote` excerpt,
 *     root message, replies, resolve / reopen action, own-comment deletion,
 *     and live/failed agent runs (`DocThreadRunRow`)
 *   - Docked bottom composer supporting both new doc-level discussions and
 *     thread replies, with `@` mention autocomplete (`useMentionInput` +
 *     `MentionSuggestionBar`) so users can invoke agents from mobile
 */
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DocComment, DocTaskRun } from "@multica/core/types";
import { MentionSuggestionBar } from "@/components/issue/mention-suggestion-bar";
import { DocThreadRunRow } from "@/components/docs/doc-thread-run-row";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MOBILE_PLACEHOLDER_COLOR } from "@/components/ui/input-tokens";
import { Text } from "@/components/ui/text";
import { useAuthStore } from "@/data/auth-store";
import {
  useCreateDocComment,
  useDeleteDocComment,
  useSetDocCommentResolved,
} from "@/data/mutations/docs";
import { docCommentsOptions, docTaskRunsOptions } from "@/data/queries/docs";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import {
  docThreadRuns,
  groupDocThreads,
  partitionDocThreads,
  type DocThread,
} from "@/lib/docs/comments";
import { canDeleteDocComment } from "@/lib/docs/permissions";
import { useTranslation } from "@/lib/i18n/react";
import { keyboardBehavior } from "@/lib/keyboard";
import { Markdown } from "@/lib/markdown/markdown";
import { useTimeAgo } from "@/lib/time-ago";
import { useMentionInput } from "@/lib/use-mention-input";

const CommentMessageBlock = memo(function CommentMessageBlock({
  comment,
  canDelete,
  onDelete,
  isReply = false,
}: {
  comment: DocComment;
  canDelete: boolean;
  onDelete: (comment: DocComment) => void;
  isReply?: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const { resolveActorName } = useActorLookup();

  return (
    <View className={isReply ? "mt-2.5 pl-4 border-l border-border/70 gap-1" : "gap-1"}>
      <View className="flex-row items-center gap-2">
        <ActorAvatar
          type={comment.authorType}
          id={comment.authorId}
          size={isReply ? 18 : 22}
        />
        <ActorNameText
          state={resolveActorName(comment.authorType, comment.authorId)}
          className="text-label font-medium text-foreground"
        />
        <Text className="text-micro text-muted-foreground">
          {timeAgo(comment.createdAt)}
        </Text>
        {canDelete ? (
          <Pressable
            onPress={() => onDelete(comment)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("docs.comments.delete")}
            className="ml-auto p-1 active:opacity-60"
          >
            <Ionicons
              name="trash-outline"
              size={14}
              color={palette.mutedForeground}
            />
          </Pressable>
        ) : null}
      </View>
      <View className={isReply ? "pl-6" : "pl-7"}>
        <Markdown content={comment.content} compact />
      </View>
    </View>
  );
});

const ThreadCardItem = memo(function ThreadCardItem({
  docId,
  thread,
  runs,
  userId,
  resolving,
  onReply,
  onToggleResolved,
  onDeleteComment,
}: {
  docId: string;
  thread: DocThread;
  runs: DocTaskRun[];
  userId: string | null;
  resolving: boolean;
  onReply: (thread: DocThread) => void;
  onToggleResolved: (commentId: string, resolved: boolean) => void;
  onDeleteComment: (comment: DocComment) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const { getName } = useActorLookup();

  const resolved = !!thread.root.resolvedAt;
  const hasQuote = thread.root.anchorQuote.trim().length > 0;

  return (
    <View className="mx-3 my-1.5 rounded-xl border border-border bg-card p-3.5 gap-2">
      {/* Quoted anchor passage */}
      {hasQuote ? (
        <View className="flex-row items-start gap-2 rounded-lg bg-surface-1 px-2.5 py-2">
          <View
            className="w-0.5 self-stretch rounded-full"
            style={{
              backgroundColor: resolved ? palette.border : palette.warning,
            }}
          />
          <Text
            className="min-w-0 flex-1 text-caption text-muted-foreground"
            numberOfLines={3}
          >
            {thread.root.anchorQuote.trim()}
          </Text>
        </View>
      ) : null}

      {/* Root comment */}
      <CommentMessageBlock
        comment={thread.root}
        canDelete={canDeleteDocComment(thread.root, userId)}
        onDelete={onDeleteComment}
      />

      {/* Replies */}
      {thread.replies.map((reply) => (
        <CommentMessageBlock
          key={reply.id}
          comment={reply}
          canDelete={canDeleteDocComment(reply, userId)}
          onDelete={onDeleteComment}
          isReply
        />
      ))}

      {/* Agent runs attached to this thread */}
      {runs.map((run) => (
        <DocThreadRunRow key={run.id} docId={docId} run={run} />
      ))}

      {/* Resolved attribution */}
      {resolved ? (
        <View className="flex-row items-center gap-1.5 pl-7 pt-1">
          <Ionicons
            name="checkmark-circle-outline"
            size={14}
            color={palette.success}
          />
          <Text className="text-micro text-muted-foreground" numberOfLines={1}>
            {t("docs.comments.resolvedBy", {
              name: getName(
                thread.root.resolvedByType ?? "member",
                thread.root.resolvedById ?? "",
              ),
            })}
            {thread.root.resolvedAt
              ? ` · ${timeAgo(thread.root.resolvedAt)}`
              : ""}
          </Text>
        </View>
      ) : null}

      {/* Thread action bar */}
      <View className="flex-row items-center justify-end gap-2 pt-1.5 border-t border-border/50">
        {!resolved ? (
          <Pressable
            onPress={() => onReply(thread)}
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-lg px-2.5 py-1 active:bg-secondary"
          >
            <Ionicons
              name="return-up-back-outline"
              size={14}
              color={palette.mutedForeground}
            />
            <Text className="text-caption font-medium text-muted-foreground">
              {t("docs.comments.reply")}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => onToggleResolved(thread.root.id, !resolved)}
          disabled={resolving}
          accessibilityRole="button"
          className="flex-row items-center gap-1 rounded-lg px-2.5 py-1 active:bg-secondary"
        >
          <Ionicons
            name={resolved ? "refresh-outline" : "checkmark-outline"}
            size={14}
            color={resolved ? palette.mutedForeground : palette.brand}
          />
          <Text
            className={
              resolved
                ? "text-caption font-medium text-muted-foreground"
                : "text-caption font-medium text-brand"
            }
          >
            {resolved ? t("docs.comments.reopen") : t("docs.comments.resolve")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

export default function DocCommentsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const docId = id ?? "";
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { getName } = useActorLookup();

  const commentsQuery = useQuery(docCommentsOptions(wsId, docId));
  const runsQuery = useQuery(docTaskRunsOptions(wsId, docId));
  const createComment = useCreateDocComment(docId);
  const setResolved = useSetDocCommentResolved(docId);
  const deleteComment = useDeleteDocComment(docId);

  const [tab, setTab] = useState<"open" | "resolved">("open");
  const [replyTarget, setReplyTarget] = useState<DocThread | null>(null);
  const inputRef = useRef<TextInput>(null);
  const composer = useMentionInput();

  const { open, resolved } = useMemo(() => {
    const grouped = groupDocThreads(commentsQuery.data ?? []);
    return partitionDocThreads(grouped);
  }, [commentsQuery.data]);

  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data]);
  const visibleThreads = tab === "open" ? open : resolved;

  const handleReply = useCallback((thread: DocThread) => {
    setReplyTarget(thread);
    setTab("open");
    setTimeout(() => inputRef.current?.focus(), 60);
  }, []);

  const handleToggleResolved = useCallback(
    (commentId: string, nextResolved: boolean) => {
      setResolved.mutate({ commentId, resolved: nextResolved });
    },
    [setResolved],
  );

  const handleDeleteComment = useCallback(
    (comment: DocComment) => {
      Alert.alert(
        t("docs.comments.delete"),
        t("docs.comments.deleteConfirm"),
        [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("docs.delete.confirm"),
            style: "destructive",
            onPress: () => deleteComment.mutate(comment.id),
          },
        ],
      );
    },
    [deleteComment, t],
  );

  const serialized = composer.serialize().trim();
  const canSubmit = serialized.length > 0 && !createComment.isPending;

  const handleSubmit = useCallback(() => {
    if (!canSubmit) return;
    const parentId = replyTarget?.root.id;
    createComment.mutate(
      parentId ? { content: serialized, parentId } : { content: serialized },
      {
        onSuccess: () => {
          composer.reset();
          setReplyTarget(null);
        },
      },
    );
  }, [canSubmit, composer, createComment, replyTarget, serialized]);

  const renderItem = useCallback(
    ({ item }: { item: DocThread }) => (
      <ThreadCardItem
        docId={docId}
        thread={item}
        runs={docThreadRuns(runs, item.root.id)}
        userId={userId}
        resolving={setResolved.isPending}
        onReply={handleReply}
        onToggleResolved={handleToggleResolved}
        onDeleteComment={handleDeleteComment}
      />
    ),
    [
      docId,
      handleDeleteComment,
      handleReply,
      handleToggleResolved,
      runs,
      setResolved.isPending,
      userId,
    ],
  );

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
      <KeyboardAvoidingView className="flex-1" behavior={keyboardBehavior}>
        {/* Open / Resolved tab switcher */}
        <View className="flex-row mx-3 mt-2 mb-1 rounded-xl bg-surface-1 p-1 gap-1">
          {(["open", "resolved"] as const).map((key) => {
            const active = tab === key;
            return (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={
                  active
                    ? "flex-1 rounded-lg bg-background py-1.5 items-center"
                    : "flex-1 rounded-lg py-1.5 items-center"
                }
              >
                <Text
                  className={
                    active
                      ? "text-label font-semibold text-foreground"
                      : "text-label text-muted-foreground"
                  }
                >
                  {key === "open"
                    ? t("docs.comments.openCount", { count: open.length })
                    : t("docs.comments.resolvedCount", {
                        count: resolved.length,
                      })}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {commentsQuery.isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={palette.mutedForeground} />
          </View>
        ) : commentsQuery.error ? (
          <View className="px-4 pt-6 gap-3">
            <Text className="text-body text-destructive">
              {commentsQuery.error instanceof Error
                ? commentsQuery.error.message
                : t("docs.page.loadErrorFallback")}
            </Text>
            <Button
              variant="outline"
              onPress={() => void commentsQuery.refetch()}
            >
              <Text>{t("docs.editor.retry")}</Text>
            </Button>
          </View>
        ) : (
          <FlashList
            data={visibleThreads}
            keyExtractor={(item) => item.root.id}
            renderItem={renderItem}
            extraData={runs}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingVertical: 6, paddingBottom: 16 }}
            refreshing={commentsQuery.isRefetching}
            onRefresh={() => {
              void commentsQuery.refetch();
              void runsQuery.refetch();
            }}
            ListEmptyComponent={
              <EmptyState
                icon="chatbubble-outline"
                title={t("docs.comments.title")}
                description={
                  tab === "open"
                    ? t("docs.comments.emptyOpen")
                    : t("docs.comments.emptyResolved")
                }
              />
            }
          />
        )}

        <MentionSuggestionBar {...composer.suggestionBar} />

        {/* Docked bottom composer */}
        <View className="border-t border-border bg-background px-3 py-2 gap-1.5">
          {replyTarget ? (
            <View className="flex-row items-center justify-between rounded-lg bg-surface-1 px-2.5 py-1.5">
              <Text
                className="min-w-0 flex-1 text-caption text-muted-foreground"
                numberOfLines={1}
              >
                {t("docs.comments.replyingTo", {
                  name: getName(
                    replyTarget.root.authorType,
                    replyTarget.root.authorId,
                  ),
                })}
              </Text>
              <Pressable
                onPress={() => setReplyTarget(null)}
                hitSlop={8}
                accessibilityLabel={t("common.cancel")}
              >
                <Ionicons
                  name="close"
                  size={15}
                  color={palette.mutedForeground}
                />
              </Pressable>
            </View>
          ) : null}

          <View className="flex-row items-end gap-2">
            <Pressable
              onPress={() => {
                composer.handlers.onAtButtonPress();
                inputRef.current?.focus();
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="@"
              className="size-9 items-center justify-center rounded-xl bg-surface-1 active:bg-secondary"
            >
              <Text className="text-body-lg font-semibold text-muted-foreground">
                @
              </Text>
            </Pressable>

            <TextInput
              ref={inputRef}
              value={composer.text}
              onChangeText={composer.handlers.onChangeText}
              onSelectionChange={composer.handlers.onSelectionChange}
              placeholder={
                replyTarget
                  ? t("docs.comments.replyPlaceholder")
                  : t("docs.comments.docPlaceholder")
              }
              placeholderTextColor={MOBILE_PLACEHOLDER_COLOR}
              multiline
              maxLength={8000}
              editable={!createComment.isPending}
              className="max-h-28 min-h-9 flex-1 rounded-xl border border-input bg-surface-1 px-3 py-2 text-body text-foreground"
            />

            <Pressable
              onPress={handleSubmit}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityLabel={
                replyTarget
                  ? t("docs.comments.reply")
                  : t("docs.comments.submit")
              }
              className={
                canSubmit
                  ? "size-9 items-center justify-center rounded-xl bg-brand active:opacity-80"
                  : "size-9 items-center justify-center rounded-xl bg-surface-2 opacity-50"
              }
            >
              {createComment.isPending ? (
                <ActivityIndicator
                  size="small"
                  color={palette.primaryForeground}
                />
              ) : (
                <Ionicons
                  name="arrow-up"
                  size={18}
                  color={
                    canSubmit
                      ? palette.primaryForeground
                      : palette.mutedForeground
                  }
                />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
