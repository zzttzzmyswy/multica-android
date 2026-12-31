/**
 * Skill version history & restore modal sheet. Mirrors web
 * `packages/views/skills/components/skill-versions-tab.tsx`:
 *   - Lists recorded versions with source badge, author, relative time, and Current pill
 *   - Read-only preview of historical SKILL.md and attached files (Preview Markdown / Raw)
 *   - Restore action (when `canEdit` and viewing a non-latest version) with
 *     double confirmation and unsaved-changes warning
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MemberWithUser, Skill } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import {
  skillVersionDetailOptions,
  skillVersionsOptions,
} from "@/data/queries/skills";
import { useRestoreSkillVersion } from "@/data/mutations/skills";
import { SKILL_MD } from "@/lib/skill-file-paths";
import {
  buildSkillVersionFiles,
  resolveSelectedSkillVersion,
  skillVersionSourceLabel,
} from "@/lib/skill-versions";
import { Markdown } from "@/lib/markdown";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

function isMarkdownPath(path: string): boolean {
  return path.endsWith(".md") || path.endsWith(".mdx");
}

export function SkillVersionsSheet({
  visible,
  skill,
  wsId,
  canEdit,
  hasUnsavedChanges,
  members,
  onRestored,
  onClose,
}: {
  visible: boolean;
  skill: Skill;
  wsId: string | null;
  canEdit: boolean;
  hasUnsavedChanges: boolean;
  members: readonly MemberWithUser[];
  onRestored: (updated: Skill) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const palette = useThemePalette();
  const insets = useSafeAreaInsets();

  const versionsQuery = useQuery({
    ...skillVersionsOptions(wsId, skill.id),
    enabled: visible && Boolean(wsId && skill.id),
  });
  const versions = useMemo(
    () => versionsQuery.data ?? [],
    [versionsQuery.data],
  );

  const [selected, setSelected] = useState<number | null>(null);
  const { latest, selectedVersion } = useMemo(
    () => resolveSelectedSkillVersion(versions, selected),
    [versions, selected],
  );

  const detailQuery = useQuery({
    ...skillVersionDetailOptions(wsId, skill.id, selectedVersion),
    enabled: visible && Boolean(wsId && skill.id && selectedVersion !== null),
  });

  const { fileMap, filePaths } = useMemo(
    () => buildSkillVersionFiles(detailQuery.data),
    [detailQuery.data],
  );
  const [selectedPath, setSelectedPath] = useState<string>(SKILL_MD);
  const [viewMode, setViewMode] = useState<"preview" | "raw">("preview");

  useEffect(() => {
    if (!filePaths.includes(selectedPath)) {
      setSelectedPath(SKILL_MD);
    }
  }, [filePaths, selectedPath]);

  const restoreMutation = useRestoreSkillVersion(skill.id);

  const memberName = (userId: string | null): string => {
    if (!userId) return t("skills.detail.versions.unknownAuthor");
    return (
      members.find((m) => m.user_id === userId)?.name ||
      t("skills.detail.versions.unknownAuthor")
    );
  };

  const isLatest = selectedVersion !== null && selectedVersion === latest;
  const selectedContent = fileMap.get(selectedPath) ?? "";

  const handleRestorePress = () => {
    if (selectedVersion === null || restoreMutation.isPending) return;
    const baseBody = t("skills.detail.versions.dialogDescription", {
      version: selectedVersion,
    });
    const fullBody = hasUnsavedChanges
      ? `${baseBody}\n\n${t("skills.detail.versions.dialogUnsavedWarning")}`
      : baseBody;
    Alert.alert(
      t("skills.detail.versions.dialogTitle", { version: selectedVersion }),
      fullBody,
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("skills.detail.versions.dialogConfirm"),
          onPress: () => {
            restoreMutation.mutate(selectedVersion, {
              onSuccess: (updated) => {
                Alert.alert(
                  t("skills.detail.versions.toastRestored", {
                    version: selectedVersion,
                  }),
                );
                setSelected(null);
                if (updated.id === skill.id) {
                  onRestored(updated);
                }
                onClose();
              },
              onError: (err) => {
                Alert.alert(
                  t("skills.detail.versions.toastRestoreFailed"),
                  err instanceof Error ? err.message : t("common.unknownError"),
                );
              },
            });
          },
        },
      ],
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
          <View className="flex-row items-center gap-2 min-w-0 flex-1">
            <Ionicons
              name="time-outline"
              size={18}
              color={palette.mutedForeground}
            />
            <Text
              numberOfLines={1}
              className="text-title-sm font-semibold text-foreground"
            >
              {t("skills.detail.versions.title")}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            {canEdit && selectedVersion !== null && !isLatest ? (
              <Button
                size="sm"
                variant="outline"
                disabled={restoreMutation.isPending}
                onPress={handleRestorePress}
              >
                {restoreMutation.isPending ? (
                  <ActivityIndicator size="small" color={palette.foreground} />
                ) : (
                  <Ionicons
                    name="refresh-outline"
                    size={14}
                    color={palette.foreground}
                  />
                )}
                <Text>
                  {restoreMutation.isPending
                    ? t("skills.detail.versions.dialogRestoring")
                    : t("skills.detail.versions.restore")}
                </Text>
              </Button>
            ) : null}
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t("a11y.close")}
              hitSlop={8}
              className="rounded-md p-1 active:bg-secondary"
            >
              <Ionicons name="close" size={20} color={palette.mutedForeground} />
            </Pressable>
          </View>
        </View>

        {versionsQuery.isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : versionsQuery.error ? (
          <View className="flex-1 items-center justify-center gap-3 px-6">
            <Text className="text-center text-body text-muted-foreground">
              {t("skills.detail.versions.loadFailed")}
            </Text>
            <Button
              variant="outline"
              size="sm"
              onPress={() => void versionsQuery.refetch()}
            >
              <Text>{t("issue.retry")}</Text>
            </Button>
          </View>
        ) : versions.length === 0 ? (
          <View className="flex-1 items-center justify-center gap-2 px-8">
            <Ionicons
              name="time-outline"
              size={28}
              color={palette.mutedForeground}
            />
            <Text className="text-center text-caption text-muted-foreground">
              {t("skills.detail.versions.empty")}
            </Text>
          </View>
        ) : (
          <View className="flex-1">
            {/* Version selector strip */}
            <View className="border-b border-border bg-surface-1">
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2 px-4 py-2.5"
              >
                {versions.map((v) => {
                  const active = v.version === selectedVersion;
                  const src = skillVersionSourceLabel(v);
                  return (
                    <Pressable
                      key={v.id}
                      onPress={() => setSelected(v.version)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      className={`rounded-lg border px-3 py-2 ${
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border bg-card active:bg-secondary"
                      }`}
                    >
                      <View className="flex-row items-center gap-1.5">
                        <Text className="font-mono text-caption font-semibold text-foreground">
                          {t("skills.detail.versions.versionLabel", {
                            version: v.version,
                          })}
                        </Text>
                        {v.version === latest ? (
                          <View className="rounded-full border border-border px-1.5 py-px">
                            <Text className="text-micro text-muted-foreground">
                              {t("skills.detail.versions.current")}
                            </Text>
                          </View>
                        ) : null}
                        <Text className="text-micro text-muted-foreground">
                          {v.created_at ? timeAgo(v.created_at) : ""}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={1}
                        className="mt-0.5 text-micro text-muted-foreground"
                      >
                        {t(src.key, src.params)} · {memberName(v.created_by)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* File tabs & preview/raw switch */}
            <View className="flex-row items-center gap-2 border-b border-border px-3 py-2">
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="flex-1"
                contentContainerClassName="gap-1.5"
              >
                {filePaths.map((p) => {
                  const active = p === selectedPath;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => setSelectedPath(p)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      className={`rounded-md px-2.5 py-1 ${
                        active ? "bg-secondary" : "active:bg-secondary/60"
                      }`}
                    >
                      <Text
                        className={`font-mono text-caption ${
                          active
                            ? "font-medium text-foreground"
                            : "text-muted-foreground"
                        }`}
                      >
                        {p}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {isMarkdownPath(selectedPath) ? (
                <View className="flex-row items-center rounded-lg bg-muted p-0.5">
                  {(["preview", "raw"] as const).map((mode) => {
                    const active = viewMode === mode;
                    return (
                      <Pressable
                        key={mode}
                        onPress={() => setViewMode(mode)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        className={`rounded-md px-2 py-1 ${
                          active ? "bg-card" : ""
                        }`}
                      >
                        <Text
                          className={`text-micro font-medium ${
                            active
                              ? "text-foreground"
                              : "text-muted-foreground"
                          }`}
                        >
                          {mode === "preview"
                            ? t("skills.detail.versions.modePreview")
                            : t("skills.detail.versions.modeRaw")}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Snapshot content viewer */}
            <ScrollView
              className="flex-1"
              contentContainerClassName="px-4 py-4 pb-10"
            >
              {detailQuery.isLoading ? (
                <View className="py-12 items-center">
                  <ActivityIndicator />
                </View>
              ) : detailQuery.error || !detailQuery.data ? (
                <View className="py-10 items-center gap-2">
                  <Text className="text-caption text-muted-foreground">
                    {t("skills.detail.versions.loadFailed")}
                  </Text>
                </View>
              ) : !selectedContent.trim() ? (
                <Text className="text-caption italic text-muted-foreground">
                  {t("skills.detail.versions.emptyContent")}
                </Text>
              ) : isMarkdownPath(selectedPath) && viewMode === "preview" ? (
                <Markdown content={selectedContent} selectable />
              ) : (
                <View className="rounded-lg border border-border bg-card p-3">
                  <Text
                    selectable
                    className="font-mono text-caption text-foreground"
                  >
                    {selectedContent}
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}
