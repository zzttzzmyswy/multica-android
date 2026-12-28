/**
 * Export Squad (`SQUAD.md`) modal sheet — mobile counterpart of Web's
 * `ExportSquadModal` (`packages/views/modals/export-squad.tsx`).
 *
 * Fetches `GET /api/squads/:id/export-preview`, lets the user pick which
 * members (leader locked, inaccessible disabled) and linked skills to bundle,
 * then either exports & shares the `.squad` ZIP via the OS share sheet or
 * hands it directly to another workspace's Squads screen for one-tap import.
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
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { SquadExportMember, Workspace } from "@multica/core/types";
import { api } from "@/data/api";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  useSquadImportHandoffStore,
  type PendingSquadImportHandoff,
} from "@/data/stores/squad-import-handoff-store";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActionSheet } from "@/lib/action-sheet";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

const EMPTY_WORKSPACES: Workspace[] = [];

interface Props {
  visible: boolean;
  squadId: string;
  squadName: string;
  onClose: () => void;
  onCopyToSameWorkspace?: (handoff: Omit<PendingSquadImportHandoff, "targetSlug">) => void;
}

export function ExportSquadSheet({
  visible,
  squadId,
  squadName: initialSquadName,
  onClose,
  onCopyToSameWorkspace,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);

  const {
    data: preview,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["squads", wsId, squadId, "export-preview"] as const,
    queryFn: ({ signal }) => api.getSquadExportPreview(squadId, { signal }),
    enabled: visible && !!wsId && !!squadId,
  });

  const { data: workspaces = EMPTY_WORKSPACES } = useQuery(
    workspaceListOptions(),
  );

  const [selectedMemberKeys, setSelectedMemberKeys] =
    useState<Set<string> | null>(null);
  const [selectedSkillIds, setSelectedSkillIds] = useState<Set<string> | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState<"download" | "copy" | null>(
    null,
  );

  // Reset local selection whenever the sheet opens for a different squad.
  useEffect(() => {
    if (!visible) {
      setSelectedMemberKeys(null);
      setSelectedSkillIds(null);
      setBusyAction(null);
    }
  }, [visible, squadId]);

  useEffect(() => {
    if (!preview || !visible) return;
    setSelectedMemberKeys(
      (prev) =>
        prev ??
        new Set(
          preview.members
            .filter((m) => m.accessible && (!m.is_archived || m.is_leader))
            .map((m) => m.key),
        ),
    );
    setSelectedSkillIds(
      (prev) => prev ?? new Set(preview.skills.map((s) => s.id)),
    );
  }, [preview, visible]);

  const squadName = preview?.squad.name || initialSquadName;

  const activeMemberKeys = useMemo(
    () => selectedMemberKeys ?? new Set<string>(),
    [selectedMemberKeys],
  );
  const activeSkillIds = useMemo(
    () => selectedSkillIds ?? new Set<string>(),
    [selectedSkillIds],
  );

  const selectedAgentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of preview?.members ?? []) {
      if (m.member_type === "agent" && activeMemberKeys.has(m.key)) {
        ids.add(m.member_id);
      }
    }
    return ids;
  }, [preview, activeMemberKeys]);

  const visibleSkills = useMemo(
    () =>
      (preview?.skills ?? []).filter((s) =>
        s.agent_ids.some((aid) => selectedAgentIds.has(aid)),
      ),
    [preview, selectedAgentIds],
  );

  const selectedVisibleSkillIds = useMemo(
    () =>
      visibleSkills
        .filter((s) => activeSkillIds.has(s.id))
        .map((s) => s.id),
    [visibleSkills, activeSkillIds],
  );

  const selectableMembers = useMemo(
    () => (preview?.members ?? []).filter((m) => m.accessible),
    [preview],
  );

  const currentWorkspace = useMemo(
    () =>
      workspaces.find((w) => w.id === wsId || w.slug === wsSlug) ?? null,
    [workspaces, wsId, wsSlug],
  );

  const otherWorkspaces = useMemo(
    () =>
      workspaces.filter(
        (w) => w.id !== currentWorkspace?.id && w.slug !== currentWorkspace?.slug,
      ),
    [workspaces, currentWorkspace],
  );

  if (!visible) return null;

  const toggleMember = (member: SquadExportMember) => {
    if (member.is_leader || !member.accessible || busyAction) return;
    setSelectedMemberKeys((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(member.key)) next.delete(member.key);
      else next.add(member.key);
      return next;
    });
  };

  const toggleSkill = (skillId: string) => {
    if (busyAction) return;
    setSelectedSkillIds((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(skillId)) next.delete(skillId);
      else next.add(skillId);
      return next;
    });
  };

  const exportPayload = () => ({
    include_member_keys: Array.from(activeMemberKeys),
    include_skill_ids: selectedVisibleSkillIds,
  });

  const handleDownloadAndShare = async () => {
    if (!squadId || busyAction) return;
    setBusyAction("download");
    try {
      const { uri, filename } = await api.exportSquad(squadId, exportPayload());
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/zip",
          dialogTitle: filename,
          UTI: "public.zip-archive",
        });
      } else {
        Alert.alert(t("squads.export.downloadedTitle"), filename);
      }
      onClose();
    } catch (err) {
      Alert.alert(
        t("squads.export.failedTitle"),
        err instanceof Error ? err.message : t("common.unknownError"),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const executeCopyToWorkspace = async (target: Workspace) => {
    if (!squadId || busyAction) return;
    setBusyAction("copy");
    try {
      const { uri, filename, sizeBytes } = await api.exportSquad(
        squadId,
        exportPayload(),
      );
      const sourceWorkspaceName = currentWorkspace?.name ?? "";

      if (target.slug === currentWorkspace?.slug && onCopyToSameWorkspace) {
        onClose();
        onCopyToSameWorkspace({
          uri,
          filename,
          sizeBytes,
          squadName,
          sourceWorkspaceName,
        });
        return;
      }

      useSquadImportHandoffStore.getState().setPending({
        targetSlug: target.slug,
        uri,
        filename,
        sizeBytes,
        squadName,
        sourceWorkspaceName,
      });
      if (target.slug !== currentWorkspace?.slug) {
        await setCurrentWorkspace(target.id, target.slug);
      }
      onClose();
      router.push(`/${target.slug}/more/squads`);
    } catch (err) {
      Alert.alert(
        t("squads.export.failedTitle"),
        err instanceof Error ? err.message : t("common.unknownError"),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const openCopyWorkspacePicker = () => {
    if (!currentWorkspace || busyAction) return;
    const targets: Workspace[] = [...otherWorkspaces, currentWorkspace];
    const labels = [
      ...otherWorkspaces.map((w) => w.name),
      t("squads.export.copySameWorkspace", {
        workspace: currentWorkspace.name,
      }),
      t("common.cancel"),
    ];
    const cancelIndex = labels.length - 1;
    ActionSheet.showActionSheetWithOptions(
      {
        title: t("squads.export.copyMenuHint"),
        options: labels,
        cancelButtonIndex: cancelIndex,
      },
      (idx) => {
        if (idx === undefined || idx < 0 || idx >= targets.length) return;
        const target = targets[idx];
        if (target) void executeCopyToWorkspace(target);
      },
    );
  };

  const canExport =
    !!preview && activeMemberKeys.size > 0 && busyAction === null;

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busyAction) onClose();
      }}
    >
      <View className="flex-1 justify-end bg-black/50">
        <Pressable
          className="flex-1"
          onPress={() => {
            if (!busyAction) onClose();
          }}
        />
        <View className="max-h-[85%] rounded-t-2xl border-t border-border bg-background pb-6">
          {/* Header */}
          <View className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3">
            <View className="flex-1 min-w-0">
              <Text
                className="text-body font-semibold text-foreground"
                numberOfLines={1}
              >
                {t("squads.export.title", { name: squadName })}
              </Text>
              <Text className="mt-0.5 text-caption text-muted-foreground">
                {t("squads.export.description")}
              </Text>
            </View>
            <Pressable
              disabled={busyAction !== null}
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              className="size-8 items-center justify-center rounded-full active:bg-secondary"
            >
              <Ionicons name="close" size={18} color={palette.foreground} />
            </Pressable>
          </View>

          <ScrollView contentContainerClassName="px-4 py-3 gap-4">
            {isPending ? (
              <View className="items-center py-8">
                <ActivityIndicator />
              </View>
            ) : isError || !preview ? (
              <View className="gap-3 py-4">
                <Text className="text-caption text-destructive">
                  {t("squads.export.loadFailed")}
                </Text>
                <Button variant="outline" size="sm" onPress={() => refetch()}>
                  <Text>{t("workspace.retry")}</Text>
                </Button>
              </View>
            ) : (
              <>
                {/* Members */}
                <View className="gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-caption font-medium text-muted-foreground">
                      {t("squads.export.membersLabel")}
                    </Text>
                    <Text className="text-caption tabular-nums text-muted-foreground">
                      {t("squads.export.selectedCount", {
                        selected: activeMemberKeys.size,
                        total: selectableMembers.length,
                      })}
                    </Text>
                  </View>
                  <View className="divide-y divide-border rounded-lg border border-border bg-card overflow-hidden">
                    {preview.members.map((m) => {
                      const checked = activeMemberKeys.has(m.key);
                      const disabled =
                        m.is_leader || !m.accessible || busyAction !== null;
                      const isHuman = m.member_type === "member";
                      return (
                        <Pressable
                          key={m.key}
                          disabled={disabled}
                          onPress={() => toggleMember(m)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked, disabled }}
                          className={cn(
                            "flex-row items-center gap-2.5 px-3 py-2.5",
                            !disabled && "active:bg-secondary/60",
                            (!checked || !m.accessible) && "opacity-60",
                          )}
                        >
                          <Ionicons
                            name={checked ? "checkbox" : "square-outline"}
                            size={18}
                            color={
                              checked
                                ? palette.primary
                                : palette.mutedForeground
                            }
                          />
                          {m.accessible ? (
                            <ActorAvatar
                              type={m.member_type}
                              id={m.member_id}
                              size={24}
                            />
                          ) : (
                            <View className="size-6 items-center justify-center rounded-full bg-secondary">
                              <Ionicons
                                name="lock-closed-outline"
                                size={12}
                                color={palette.mutedForeground}
                              />
                            </View>
                          )}
                          <View className="flex-1 min-w-0 gap-0.5">
                            <View className="flex-row items-center gap-1.5 flex-wrap">
                              <Text
                                className="text-caption font-medium text-foreground"
                                numberOfLines={1}
                              >
                                {isHuman
                                  ? m.role || t("squads.export.humanSlotDefault")
                                  : m.name}
                              </Text>
                              {m.is_leader ? (
                                <View className="rounded bg-amber-100 dark:bg-amber-900/30 px-1.5 py-px">
                                  <Text className="text-micro font-medium text-amber-700 dark:text-amber-400">
                                    {t("squads.detail.leaderChip")}
                                  </Text>
                                </View>
                              ) : isHuman ? (
                                <View className="rounded bg-secondary px-1.5 py-px">
                                  <Text className="text-micro text-muted-foreground">
                                    {t("squads.export.humanSlotBadge")}
                                  </Text>
                                </View>
                              ) : !m.accessible ? (
                                <View className="rounded bg-secondary px-1.5 py-px">
                                  <Text className="text-micro text-muted-foreground">
                                    {t("squads.export.inaccessibleBadge")}
                                  </Text>
                                </View>
                              ) : m.is_archived ? (
                                <View className="rounded bg-secondary px-1.5 py-px">
                                  <Text className="text-micro text-muted-foreground">
                                    {t("squads.archived")}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            {(isHuman || m.role) ? (
                              <Text
                                className="text-micro text-muted-foreground"
                                numberOfLines={1}
                              >
                                {isHuman
                                  ? t("squads.export.humanSlotHint")
                                  : m.role}
                              </Text>
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Linked Skills */}
                {visibleSkills.length > 0 ? (
                  <View className="gap-1.5">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-caption font-medium text-muted-foreground">
                        {t("squads.export.skillsLabel")}
                      </Text>
                      <Text className="text-caption tabular-nums text-muted-foreground">
                        {t("squads.export.selectedCount", {
                          selected: selectedVisibleSkillIds.length,
                          total: visibleSkills.length,
                        })}
                      </Text>
                    </View>
                    <View className="gap-1.5">
                      {visibleSkills.map((sk) => {
                        const checked = activeSkillIds.has(sk.id);
                        const external =
                          !!sk.source_url &&
                          (sk.origin_type === "github" ||
                            sk.origin_type === "skills_sh" ||
                            sk.origin_type === "clawhub");
                        return (
                          <Pressable
                            key={sk.id}
                            disabled={busyAction !== null}
                            onPress={() => toggleSkill(sk.id)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked }}
                            className={cn(
                              "flex-row items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 active:bg-secondary/60",
                              !checked && "opacity-60",
                            )}
                          >
                            <View className="flex-row items-center gap-2 min-w-0 flex-1">
                              <Ionicons
                                name={checked ? "checkbox" : "square-outline"}
                                size={18}
                                color={
                                  checked
                                    ? palette.primary
                                    : palette.mutedForeground
                                }
                              />
                              <Text
                                className="font-mono text-caption text-foreground flex-1"
                                numberOfLines={1}
                              >
                                {sk.name}
                              </Text>
                            </View>
                            <Text className="text-micro text-muted-foreground shrink-0">
                              {external
                                ? t("squads.export.skillOriginLink")
                                : t("squads.export.skillOriginBundled")}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* Review reminder */}
                <View className="flex-row items-start gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color={palette.mutedForeground}
                    style={{ marginTop: 1 }}
                  />
                  <Text className="flex-1 text-caption text-muted-foreground">
                    {t("squads.export.reviewNotice")}
                  </Text>
                </View>
              </>
            )}
          </ScrollView>

          {/* Footer actions */}
          <View className="border-t border-border px-4 pt-3 gap-2">
            <View className="flex-row items-center gap-2">
              {currentWorkspace ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={!canExport}
                  onPress={openCopyWorkspacePicker}
                >
                  {busyAction === "copy" ? (
                    <ActivityIndicator size="small" />
                  ) : (
                    <Ionicons
                      name="business-outline"
                      size={14}
                      color={palette.foreground}
                    />
                  )}
                  <Text numberOfLines={1}>
                    {t("squads.export.copyToWorkspace")}
                  </Text>
                </Button>
              ) : null}
              <Button
                size="sm"
                className="flex-1"
                disabled={!canExport}
                onPress={() => void handleDownloadAndShare()}
              >
                {busyAction === "download" ? (
                  <>
                    <ActivityIndicator size="small" color={palette.primaryForeground} />
                    <Text>{t("squads.export.exporting")}</Text>
                  </>
                ) : (
                  <>
                    <Ionicons
                      name="share-outline"
                      size={14}
                      color={palette.primaryForeground}
                    />
                    <Text>{t("squads.export.download")}</Text>
                  </>
                )}
              </Button>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
