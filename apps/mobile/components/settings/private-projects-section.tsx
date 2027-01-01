/**
 * Owner-only private project recovery section — mirrors web
 * `packages/views/settings/components/private-projects-section.tsx`.
 *
 * Rendered ONLY for workspace owners; non-owners never mount this component
 * and fire zero requests to `/api/projects/private`.
 */
import { useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { PrivateProjectOverview } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { ProjectIcon } from "@/components/ui/project-icon";
import { Separator } from "@/components/ui/separator";
import { Text } from "@/components/ui/text";
import { privateProjectOverviewOptions } from "@/data/queries/projects";
import { useJoinPrivateProject } from "@/data/mutations/projects";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  formatPrivateProjectMembersSummary,
  shouldShowPrivateProjectsSection,
} from "@/lib/private-projects";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

export function PrivateProjectsSection({ isOwner }: { isOwner: boolean }) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);

  const { data: projects, isError, refetch } = useQuery(
    privateProjectOverviewOptions(wsId, { enabled: isOwner }),
  );
  const joinProject = useJoinPrivateProject();
  const [joining, setJoining] = useState<PrivateProjectOverview | null>(null);

  if (!shouldShowPrivateProjectsSection({ isOwner, isError, projects })) {
    return null;
  }

  const openProject = (projectId: string) => {
    if (!wsSlug) return;
    router.push(`/${wsSlug}/project/${projectId}`);
  };

  const confirmJoin = async () => {
    if (!joining || joinProject.isPending) return;
    const { id, title } = joining;
    try {
      await joinProject.mutateAsync(id);
      setJoining(null);
      Alert.alert(
        t("privateProjects.joinedTitle", { title }),
        undefined,
        [
          { text: t("common.done"), style: "cancel" },
          ...(wsSlug
            ? [
                {
                  text: t("privateProjects.open"),
                  onPress: () => openProject(id),
                },
              ]
            : []),
        ],
      );
    } catch (err) {
      Alert.alert(
        t("privateProjects.joinFailed"),
        err instanceof Error && err.message ? err.message : undefined,
      );
    }
  };

  return (
    <View className="gap-2">
      <View className="px-1 gap-0.5">
        <Text className="text-caption uppercase tracking-wider text-muted-foreground">
          {t("privateProjects.title")}
        </Text>
        <Text className="text-caption text-muted-foreground">
          {t("privateProjects.description")}
        </Text>
      </View>

      <View className="rounded-md border border-border bg-card overflow-hidden">
        {isError ? (
          <View className="flex-row items-center justify-between gap-3 px-4 py-3.5">
            <Text className="flex-1 text-body text-muted-foreground">
              {t("privateProjects.loadFailed")}
            </Text>
            <Button variant="outline" size="sm" onPress={() => void refetch()}>
              <Text>{t("common.retry")}</Text>
            </Button>
          </View>
        ) : (
          (projects ?? []).map((project, idx) => {
            const summary = formatPrivateProjectMembersSummary(project, {
              noMembers: t("privateProjects.noMembers"),
              leadName: (name) => t("privateProjects.leadName", { name }),
              moreMembers: (count) =>
                t("privateProjects.moreMembers", { count }),
            });
            return (
              <View key={project.id}>
                {idx > 0 ? <Separator /> : null}
                <View className="flex-row items-center gap-3 px-4 py-3.5">
                  <View className="min-w-0 flex-1 gap-1">
                    <View className="flex-row items-center gap-2">
                      <ProjectIcon icon={project.icon} size="md" />
                      <Text
                        numberOfLines={1}
                        className="shrink text-body font-medium text-foreground"
                      >
                        {project.title}
                      </Text>
                      {project.archived_at ? (
                        <View className="shrink-0 rounded bg-secondary px-1.5 py-0.5">
                          <Text className="text-micro text-muted-foreground">
                            {t("privateProjects.archived")}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      numberOfLines={2}
                      className="text-caption text-muted-foreground"
                    >
                      {summary}
                    </Text>
                  </View>

                  {project.is_member ? (
                    <View className="shrink-0 items-end gap-1.5">
                      <View className="flex-row items-center gap-1">
                        <Ionicons
                          name="checkmark"
                          size={13}
                          color={theme.mutedForeground}
                        />
                        <Text className="text-micro text-muted-foreground">
                          {t("privateProjects.member")}
                        </Text>
                      </View>
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => openProject(project.id)}
                      >
                        <Text>{t("privateProjects.open")}</Text>
                      </Button>
                    </View>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={joinProject.isPending}
                      onPress={() => setJoining(project)}
                    >
                      <Text>{t("privateProjects.join")}</Text>
                    </Button>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>

      <Modal
        visible={joining !== null}
        transparent
        animationType="fade"
        onRequestClose={joinProject.isPending ? undefined : () => setJoining(null)}
      >
        <Pressable
          className="flex-1 bg-black/40"
          onPress={joinProject.isPending ? undefined : () => setJoining(null)}
        >
          <View className="flex-1 items-center justify-center px-6">
            <Pressable onPress={() => {}} className="w-full max-w-sm">
              <View className="bg-popover rounded-2xl p-4 gap-3">
                <Text className="text-title-sm font-semibold text-foreground">
                  {t("privateProjects.joinTitle", {
                    title: joining?.title ?? "",
                  })}
                </Text>
                <Text className="text-body text-muted-foreground">
                  {joining && joining.members.length === 0
                    ? t("privateProjects.joinDescriptionEmpty")
                    : t("privateProjects.joinDescription")}
                </Text>
                <View className="flex-row justify-end gap-2 mt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={joinProject.isPending}
                    onPress={() => setJoining(null)}
                  >
                    <Text>{t("common.cancel")}</Text>
                  </Button>
                  <Button
                    size="sm"
                    disabled={joinProject.isPending}
                    onPress={() => void confirmJoin()}
                  >
                    {joinProject.isPending ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : null}
                    <Text>{t("privateProjects.joinConfirm")}</Text>
                  </Button>
                </View>
              </View>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}
