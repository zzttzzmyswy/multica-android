/**
 * Workspace Doc reading screen.
 *
 * Reuses mobile's LRU-cached hybrid Markdown renderer (`lib/markdown/markdown.tsx`),
 * surfaces breadcrumb path, visibility badge, revision/version info, last editor,
 * quick actions (Edit, Comments with open count, Version History), and a More
 * sheet (Move, Publish/Make Private, Copy link, Delete).
 */
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorNameText } from "@/components/ui/actor-name";
import { Button } from "@/components/ui/button";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { IconButton } from "@/components/ui/icon-button";
import { RefreshErrorBanner } from "@/components/ui/refresh-error-banner";
import { Text } from "@/components/ui/text";
import {
  DocMoveModal,
  type DocMoveTarget,
} from "@/components/docs/doc-move-modal";
import { useAuthStore } from "@/data/auth-store";
import { useDeleteDoc, useMoveDoc } from "@/data/mutations/docs";
import { agentListAllOptions } from "@/data/queries/agents";
import {
  docCommentsOptions,
  docDetailOptions,
  docTreeOptions,
} from "@/data/queries/docs";
import { getWebBaseUrl } from "@/data/server-config";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { ActionSheet } from "@/lib/action-sheet";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { groupDocThreads, partitionDocThreads } from "@/lib/docs/comments";
import { isDocNotFound } from "@/lib/docs/errors";
import { canDeleteDoc, canReclaimDoc } from "@/lib/docs/permissions";
import { folderAncestry } from "@/lib/docs/tree";
import { useTranslation } from "@/lib/i18n/react";
import { Markdown } from "@/lib/markdown/markdown";
import { useTimeAgo } from "@/lib/time-ago";
import { useSkillRole } from "@/lib/use-skill-role";

export default function DocDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const role = useSkillRole(wsId);
  const { resolveActorName } = useActorLookup();

  const detail = useQuery(docDetailOptions(wsId, id ?? ""));
  const tree = useQuery(docTreeOptions(wsId));
  const comments = useQuery(docCommentsOptions(wsId, id ?? ""));
  const { data: agents = [] } = useQuery(agentListAllOptions(wsId));

  const moveDoc = useMoveDoc();
  const deleteDoc = useDeleteDoc();
  const [moveTarget, setMoveTarget] = useState<DocMoveTarget | null>(null);

  const doc = detail.data;
  const folders = useMemo(() => tree.data?.folders ?? [], [tree.data]);

  const ancestry = useMemo(
    () => (doc ? folderAncestry(folders, doc.folderId) : []),
    [doc, folders],
  );

  const openCommentCount = useMemo(() => {
    if (!comments.data) return 0;
    return partitionDocThreads(groupDocThreads(comments.data)).open.length;
  }, [comments.data]);

  const copyLink = useCallback(() => {
    const base = getWebBaseUrl();
    if (!base || !wsSlug || !id) return;
    const url = `${base}/${wsSlug}/docs/${encodeURIComponent(id)}`;
    void Clipboard.setStringAsync(url).then((ok) => {
      if (ok) {
        Alert.alert(t("docs.linkCopied"));
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
    });
  }, [id, t, wsSlug]);

  const openMoreMenu = useCallback(() => {
    if (!doc || !wsSlug) return;
    const title = doc.title || t("docs.untitled");
    const deletable = canDeleteDoc(doc, userId, role, agents);
    const reclaimable = canReclaimDoc(doc, userId, role, agents);

    const actions: { label: string; destructive?: boolean; run: () => void }[] =
      [
        {
          label: t("docs.actions.edit"),
          run: () => router.push(`/${wsSlug}/docs/${doc.id}/edit`),
        },
        {
          label: t("docs.comments.title"),
          run: () => router.push(`/${wsSlug}/docs/${doc.id}/comments`),
        },
        {
          label: t("docs.actions.history"),
          run: () => router.push(`/${wsSlug}/docs/${doc.id}/history`),
        },
        {
          label: t("docs.actions.move"),
          run: () =>
            setMoveTarget({
              kind: "doc",
              id: doc.id,
              title,
              currentFolderId: doc.folderId,
              visibility: doc.visibility,
              canReclaim: reclaimable,
            }),
        },
        {
          label: t("docs.actions.copyLink"),
          run: copyLink,
        },
      ];

    if (doc.visibility === "private") {
      actions.push({
        label: t("docs.visibility.publishToWorkspace"),
        run: () => {
          Alert.alert(
            t("docs.visibility.publishDialogTitle", { title }),
            t("docs.visibility.publishNote"),
            [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("docs.visibility.publishConfirm"),
                onPress: () =>
                  moveDoc.mutate({
                    id: doc.id,
                    folderId: null,
                    visibility: "workspace",
                  }),
              },
            ],
          );
        },
      });
    } else if (reclaimable) {
      actions.push({
        label: t("docs.visibility.makePrivate"),
        run: () => {
          Alert.alert(
            t("docs.visibility.makePrivateTitle", { title }),
            t("docs.visibility.makePrivateDescription"),
            [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("docs.visibility.makePrivateConfirm"),
                onPress: () =>
                  moveDoc.mutate({
                    id: doc.id,
                    folderId: null,
                    visibility: "private",
                  }),
              },
            ],
          );
        },
      });
    }

    if (deletable) {
      actions.push({
        label: t("docs.actions.delete"),
        destructive: true,
        run: () => {
          Alert.alert(
            t("docs.delete.title"),
            t("docs.delete.description", { title }),
            [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("docs.delete.confirm"),
                style: "destructive",
                onPress: () =>
                  deleteDoc.mutate(doc.id, {
                    onSuccess: () => router.back(),
                  }),
              },
            ],
          );
        },
      });
    }

    const labels = [...actions.map((a) => a.label), t("common.cancel")];
    const destructiveIndex = actions.findIndex((a) => a.destructive);
    ActionSheet.showActionSheetWithOptions(
      {
        title,
        options: labels,
        cancelButtonIndex: labels.length - 1,
        ...(destructiveIndex >= 0
          ? { destructiveButtonIndex: destructiveIndex }
          : {}),
      },
      (index) => {
        actions[index]?.run();
      },
    );
  }, [agents, copyLink, deleteDoc, doc, moveDoc, role, t, userId, wsSlug]);

  const headerRight = useCallback(
    () => (
      <HeaderSearchGroup>
        {doc && wsSlug ? (
          <View className="flex-row items-center gap-1">
            <IconButton
              name="create-outline"
              onPress={() => router.push(`/${wsSlug}/docs/${doc.id}/edit`)}
              accessibilityLabel={t("docs.actions.edit")}
              toolbar
            />
            <IconButton
              name="ellipsis-horizontal"
              onPress={openMoreMenu}
              accessibilityLabel={t("docs.actions.more")}
              toolbar
            />
          </View>
        ) : null}
      </HeaderSearchGroup>
    ),
    [doc, openMoreMenu, t, wsSlug],
  );

  const screenTitle = doc?.title || t("screen.docDetail");

  return (
    <>
      <Stack.Screen options={{ title: screenTitle, headerRight }} />
      <View className="flex-1 bg-background">
        {detail.isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={palette.mutedForeground} />
          </View>
        ) : isDocNotFound(detail.error) ? (
          <View className="flex-1 items-center justify-center px-6 gap-2">
            <Ionicons
              name="document-outline"
              size={36}
              color={palette.mutedForeground}
            />
            <Text className="text-title-sm font-semibold text-foreground text-center mt-2">
              {t("docs.notFound.title")}
            </Text>
            <Text className="text-body text-muted-foreground text-center">
              {t("docs.notFound.description")}
            </Text>
            <Button
              variant="outline"
              className="mt-3"
              onPress={() =>
                wsSlug ? router.replace(`/${wsSlug}/more/docs`) : router.back()
              }
            >
              <Text>{t("screen.docs")}</Text>
            </Button>
          </View>
        ) : !doc ? (
          <View className="px-4 pt-6 gap-3">
            <Text className="text-body text-destructive">
              {detail.error instanceof Error
                ? detail.error.message
                : t("docs.page.loadErrorFallback")}
            </Text>
            <Button variant="outline" onPress={() => void detail.refetch()}>
              <Text>{t("docs.editor.retry")}</Text>
            </Button>
          </View>
        ) : (
          <View className="flex-1">
            {detail.error ? (
              <RefreshErrorBanner
                retrying={detail.isRefetching}
                onRetry={() => {
                  void detail.refetch();
                  void comments.refetch();
                }}
              />
            ) : null}
            <ScrollView
            className="flex-1"
            contentContainerClassName="px-4 pt-3 pb-12 gap-4"
            refreshControl={
              <RefreshControl
                refreshing={detail.isRefetching}
                onRefresh={() => {
                  void detail.refetch();
                  void comments.refetch();
                }}
              />
            }
          >
            {/* Breadcrumb path */}
            <View className="flex-row flex-wrap items-center gap-1">
              <Ionicons
                name={
                  doc.visibility === "private"
                    ? "lock-closed-outline"
                    : "book-outline"
                }
                size={13}
                color={palette.mutedForeground}
              />
              <Text className="text-caption text-muted-foreground">
                {doc.visibility === "private"
                  ? t("docs.visibility.private")
                  : t("docs.visibility.workspace")}
              </Text>
              {ancestry.map((folder) => (
                <View key={folder.id} className="flex-row items-center gap-1">
                  <Ionicons
                    name="chevron-forward"
                    size={12}
                    color={palette.mutedForeground}
                  />
                  <Text
                    className="text-caption text-muted-foreground max-w-[160px]"
                    numberOfLines={1}
                  >
                    {folder.title}
                  </Text>
                </View>
              ))}
            </View>

            {/* Title */}
            <Text className="text-display-sm font-semibold text-foreground">
              {doc.title || t("docs.untitled")}
            </Text>

            {/* Metadata strip */}
            <View className="flex-row flex-wrap items-center gap-2">
              <View className="flex-row items-center gap-1.5">
                <ActorAvatar
                  type={doc.updatedByType}
                  id={doc.updatedById}
                  size={18}
                />
                <ActorNameText
                  state={resolveActorName(doc.updatedByType, doc.updatedById)}
                  className="text-caption font-medium text-foreground"
                />
              </View>
              <Text className="text-caption text-muted-foreground">
                · {t("docs.edited", { time: timeAgo(doc.updatedAt) })}
              </Text>
              <View className="rounded-full bg-surface-1 border border-border/60 px-2 py-0.5">
                <Text className="text-micro font-medium text-muted-foreground">
                  {t("docs.versionNumber", { number: doc.versionCount })}
                </Text>
              </View>
            </View>

            {/* Quick action pills */}
            <View className="flex-row flex-wrap gap-2 pb-2 border-b border-border/70">
              <Pressable
                onPress={() => wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/edit`)}
                accessibilityRole="button"
                className="flex-row items-center gap-1.5 rounded-lg border border-border bg-surface-1 px-3 py-1.5 active:bg-secondary"
              >
                <Ionicons
                  name="create-outline"
                  size={15}
                  color={palette.foreground}
                />
                <Text className="text-label font-medium text-foreground">
                  {t("docs.actions.edit")}
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/comments`)
                }
                accessibilityRole="button"
                className="flex-row items-center gap-1.5 rounded-lg border border-border bg-surface-1 px-3 py-1.5 active:bg-secondary"
              >
                <Ionicons
                  name="chatbubble-outline"
                  size={15}
                  color={palette.foreground}
                />
                <Text className="text-label font-medium text-foreground">
                  {t("docs.comments.title")}
                </Text>
                {openCommentCount > 0 ? (
                  <View className="min-w-[18px] rounded-full bg-brand px-1.5 py-0.5 items-center">
                    <Text className="text-micro font-semibold text-primary-foreground">
                      {openCommentCount}
                    </Text>
                  </View>
                ) : null}
              </Pressable>

              <Pressable
                onPress={() =>
                  wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/history`)
                }
                accessibilityRole="button"
                className="flex-row items-center gap-1.5 rounded-lg border border-border bg-surface-1 px-3 py-1.5 active:bg-secondary"
              >
                <Ionicons
                  name="time-outline"
                  size={15}
                  color={palette.foreground}
                />
                <Text className="text-label font-medium text-foreground">
                  {t("docs.actions.history")}
                </Text>
              </Pressable>
            </View>

            {/* Body */}
            {doc.content.trim().length > 0 ? (
              <Markdown content={doc.content} selectable />
            ) : (
              <Pressable
                onPress={() =>
                  wsSlug && router.push(`/${wsSlug}/docs/${doc.id}/edit`)
                }
                className="rounded-xl border border-dashed border-border bg-surface-1/60 px-4 py-8 items-center gap-2 active:bg-secondary"
              >
                <Ionicons
                  name="create-outline"
                  size={22}
                  color={palette.mutedForeground}
                />
                <Text className="text-body text-muted-foreground text-center">
                  {t("docs.reader.emptyBody")}
                </Text>
              </Pressable>
            )}
            </ScrollView>
          </View>
        )}
      </View>

      <DocMoveModal
        target={moveTarget}
        folders={folders}
        pending={moveDoc.isPending}
        onClose={() => setMoveTarget(null)}
        onConfirm={({ folderId, visibility }) => {
          if (!moveTarget) return;
          moveDoc.mutate(
            { id: moveTarget.id, folderId, visibility },
            { onSuccess: () => setMoveTarget(null) },
          );
        }}
      />
    </>
  );
}
