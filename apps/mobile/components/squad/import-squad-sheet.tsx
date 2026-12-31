/**
 * Import Squad (`SQUAD.md`) modal sheet — mobile counterpart of Web's
 * `ImportSquadModal` (`packages/views/modals/import-squad.tsx`).
 *
 * Supports two blueprint sources:
 *   1. Local `.squad` / `.zip` archive via `expo-document-picker` (or handed off
 *      from `ExportSquadSheet` across workspaces)
 *   2. Public GitHub repository/subdirectory URL (validated with credential &
 *      token rejection via `parseGitHubSquadUrl`)
 *
 * Automatically picks the best online runtime-bound agent (preferring Mika),
 * creates an Import Issue via `buildSquadImportIssuePayload`, invalidates
 * issues, and routes directly to the new issue detail page.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import Ionicons from "@expo/vector-icons/Ionicons";
import {
  buildSquadImportIssuePayload,
  parseGitHubSquadUrl,
  validateSquadArchiveMeta,
  type PreparedSquadArchiveError,
} from "@multica/core/squads/pack-archive";
import type { Agent } from "@multica/core/types";
import type { AgentPresenceDetail } from "@multica/core/agents";
import { api } from "@/data/api";
import { agentListOptions } from "@/data/queries/agents";
import { issueKeys } from "@/data/queries/issue-keys";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useWorkspacePresenceMap } from "@/lib/use-agent-presence";
import { isMikaAgent } from "@/lib/mika";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { AutosizeTextArea } from "@/components/ui/autosize-textarea";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { useTranslation } from "@/lib/i18n/react";
import { formatStorageLimitErrorMessage } from "@/lib/storage-usage";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

type ImportSourceMode = "local" | "github";

export interface InitialSquadArchive {
  uri: string;
  filename: string;
  sizeBytes: number;
  squadName?: string;
  sourceWorkspaceName?: string;
}

interface PickedLocalArchive {
  uri: string;
  filename: string;
  sizeBytes: number;
  squadName: string;
  sourceWorkspaceName?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAgentOnline(
  agent: Agent,
  presenceByAgent: Map<string, AgentPresenceDetail>,
): boolean {
  return presenceByAgent.get(agent.id)?.availability === "online";
}

function pickDefaultImportAgent(
  agents: Agent[],
  presenceByAgent: Map<string, AgentPresenceDetail>,
): Agent | null {
  const online = agents
    .filter(
      (a) => !a.archived_at && !!a.runtime_id && isAgentOnline(a, presenceByAgent),
    )
    .sort((a, b) => {
      const aMika = isMikaAgent(a) ? 0 : 1;
      const bMika = isMikaAgent(b) ? 0 : 1;
      if (aMika !== bMika) return aMika - bMika;
      return a.name.localeCompare(b.name);
    });
  return online[0] ?? null;
}

interface Props {
  visible: boolean;
  initialArchive?: InitialSquadArchive | null;
  onClose: () => void;
}

export function ImportSquadSheet({ visible, initialArchive, onClose }: Props) {
  const { t, locale } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const queryClient = useQueryClient();

  const { data: agents = [], isPending: agentsLoading } = useQuery(
    agentListOptions(wsId),
  );
  const { byAgent: presenceByAgent, loading: presenceLoading } =
    useWorkspacePresenceMap(wsId);

  const eligibleAgents = useMemo(() => {
    const active = agents.filter((a) => !a.archived_at && !!a.runtime_id);
    return [...active].sort((a, b) => {
      const aOnline = isAgentOnline(a, presenceByAgent) ? 0 : 1;
      const bOnline = isAgentOnline(b, presenceByAgent) ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      const aMika = isMikaAgent(a) ? 0 : 1;
      const bMika = isMikaAgent(b) ? 0 : 1;
      if (aMika !== bMika) return aMika - bMika;
      return a.name.localeCompare(b.name);
    });
  }, [agents, presenceByAgent]);

  const onlineAgents = useMemo(
    () => eligibleAgents.filter((a) => isAgentOnline(a, presenceByAgent)),
    [eligibleAgents, presenceByAgent],
  );

  const defaultAgent = useMemo(
    () => pickDefaultImportAgent(agents, presenceByAgent),
    [agents, presenceByAgent],
  );

  const [mode, setMode] = useState<ImportSourceMode>("local");
  const [picked, setPicked] = useState<PickedLocalArchive | null>(null);
  const [archiveError, setArchiveError] =
    useState<PreparedSquadArchiveError | null>(null);
  const [githubUrl, setGithubUrl] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [agentListOpen, setAgentListOpen] = useState(false);
  const [customization, setCustomization] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    setError("");
    setArchiveError(null);
    setAgentListOpen(false);
    setSubmitting(false);
    if (initialArchive) {
      const checked = validateSquadArchiveMeta({
        name: initialArchive.filename,
        size: initialArchive.sizeBytes,
      });
      setMode("local");
      if (checked.ok) {
        setPicked({
          uri: initialArchive.uri,
          filename: checked.preview.filename,
          sizeBytes: checked.preview.sizeBytes,
          squadName: initialArchive.squadName || checked.preview.squadName,
          sourceWorkspaceName: initialArchive.sourceWorkspaceName,
        });
      } else {
        setPicked(null);
        setArchiveError(checked.error);
      }
    } else {
      setPicked(null);
      setGithubUrl("");
      setCustomization("");
    }
  }, [visible, initialArchive]);

  useEffect(() => {
    const selectedStillOnline = onlineAgents.some(
      (a) => a.id === selectedAgentId,
    );
    if (!selectedStillOnline) {
      setSelectedAgentId(defaultAgent?.id ?? "");
    }
  }, [selectedAgentId, onlineAgents, defaultAgent]);

  const selectedAgent = useMemo(
    () => onlineAgents.find((a) => a.id === selectedAgentId) ?? defaultAgent,
    [onlineAgents, selectedAgentId, defaultAgent],
  );

  const parsedGithub = useMemo(
    () => parseGitHubSquadUrl(githubUrl),
    [githubUrl],
  );

  const githubInlineError = useMemo(() => {
    if (mode !== "github" || !githubUrl.trim() || parsedGithub.ok) return "";
    return parsedGithub.reason === "credentials"
      ? t("squads.import.errorGithubCredentials")
      : t("squads.import.errorInvalidGithubUrl");
  }, [mode, githubUrl, parsedGithub, t]);

  if (!visible) return null;

  const archiveErrorText = (err: PreparedSquadArchiveError) =>
    ({
      missing_squad_md: t("squads.import.errorMissingSquadMd"),
      empty: t("squads.import.errorEmpty"),
      too_large: t("squads.import.errorTooLarge"),
      too_many_files: t("squads.import.errorTooManyFiles"),
      invalid_extension: t("squads.import.errorInvalidExtension"),
      unreadable: t("squads.import.errorUnreadable"),
    })[err];

  const handlePickArchive = async () => {
    if (submitting) return;
    setError("");
    setArchiveError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/zip", "application/octet-stream", "*/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const checked = validateSquadArchiveMeta({
        name: asset.name,
        size: asset.size ?? 1,
      });
      if (!checked.ok) {
        setPicked(null);
        setArchiveError(checked.error);
        return;
      }
      setPicked({
        uri: asset.uri,
        filename: checked.preview.filename,
        sizeBytes: asset.size ?? checked.preview.sizeBytes,
        squadName: checked.preview.squadName,
      });
    } catch {
      setArchiveError("unreadable");
    }
  };

  const availabilityLoading = agentsLoading || presenceLoading;
  const hasValidSource = mode === "local" ? !!picked : parsedGithub.ok;
  const canSubmit =
    hasValidSource &&
    !!selectedAgent &&
    !availabilityLoading &&
    !submitting;

  const handleSubmit = async () => {
    if (!canSubmit || !selectedAgent) return;
    setSubmitting(true);
    setError("");
    try {
      let attachmentId: string | null = null;
      let squadName = "Squad";
      let source:
        | {
            kind: "attachment";
            filename: string;
            attachmentId: string;
            attachmentUrl: string;
          }
        | { kind: "github"; url: string };

      if (mode === "local") {
        if (!picked) return;
        const uploaded = await api.uploadFile({
          uri: picked.uri,
          name: picked.filename,
          type: "application/zip",
          size: picked.sizeBytes,
        });
        attachmentId = uploaded.id;
        squadName = picked.squadName;
        source = {
          kind: "attachment",
          filename: uploaded.filename || picked.filename,
          attachmentId: uploaded.id,
          attachmentUrl:
            uploaded.markdown_url || uploaded.url || uploaded.download_url,
        };
      } else {
        if (!parsedGithub.ok) {
          setError(
            parsedGithub.reason === "credentials"
              ? t("squads.import.errorGithubCredentials")
              : t("squads.import.errorInvalidGithubUrl"),
          );
          setSubmitting(false);
          return;
        }
        squadName = parsedGithub.displayName;
        source = {
          kind: "github",
          url: parsedGithub.normalizedUrl,
        };
      }

      const { title, description } = buildSquadImportIssuePayload({
        squadName,
        titlePrefix: t("squads.import.issueTitlePrefix"),
        source,
        sourceWorkspaceName: picked?.sourceWorkspaceName,
        customization,
      });

      const issue = await api.createIssue({
        title,
        description,
        status: "todo",
        assignee_type: "agent",
        assignee_id: selectedAgent.id,
        attachment_ids: attachmentId ? [attachmentId] : undefined,
      });

      void queryClient.invalidateQueries({ queryKey: issueKeys.all(wsId) });
      onClose();
      if (wsSlug) {
        router.push(`/${wsSlug}/issue/${issue.id}`);
      }
    } catch (err) {
      setError(
        formatStorageLimitErrorMessage(err, t, locale) ??
          (err instanceof Error && err.message
            ? err.message
            : t("squads.import.failed")),
      );
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!submitting) onClose();
      }}
    >
      <View className="flex-1 justify-end bg-black/50">
        <Pressable
          className="flex-1"
          onPress={() => {
            if (!submitting) onClose();
          }}
        />
        <View className="max-h-[88%] rounded-t-2xl border-t border-border bg-background pb-6">
          {/* Header */}
          <View className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3">
            <View className="flex-1 min-w-0">
              <Text className="text-body font-semibold text-foreground">
                {t("squads.import.title")}
              </Text>
              <Text className="mt-0.5 text-caption text-muted-foreground">
                {t("squads.import.description")}
              </Text>
            </View>
            <Pressable
              disabled={submitting}
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              className="size-8 items-center justify-center rounded-full active:bg-secondary"
            >
              <Ionicons name="close" size={18} color={palette.foreground} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="px-4 py-3 gap-4"
          >
            {/* 1. Source mode + input */}
            <View className="gap-2">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-caption font-medium text-foreground">
                  {t("squads.import.sourceLabel")}
                </Text>
                <View
                  accessibilityRole="tablist"
                  className="flex-row rounded-lg bg-secondary p-0.5"
                >
                  <SourceTab
                    label={t("squads.import.tabLocal")}
                    active={mode === "local"}
                    disabled={submitting}
                    onPress={() => {
                      setMode("local");
                      setError("");
                    }}
                  />
                  <SourceTab
                    label={t("squads.import.tabGithub")}
                    active={mode === "github"}
                    disabled={submitting}
                    onPress={() => {
                      setMode("github");
                      setError("");
                    }}
                  />
                </View>
              </View>

              {mode === "local" ? (
                <View className="rounded-lg border border-border bg-card p-3">
                  {picked ? (
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
                        <View className="size-9 items-center justify-center rounded-lg border border-border bg-secondary/50">
                          <Ionicons
                            name="archive-outline"
                            size={18}
                            color={palette.mutedForeground}
                          />
                        </View>
                        <View className="flex-1 min-w-0">
                          <Text
                            className="font-mono text-caption font-medium text-foreground"
                            numberOfLines={1}
                          >
                            {picked.filename}
                          </Text>
                          <Text
                            className="text-micro text-muted-foreground"
                            numberOfLines={1}
                          >
                            {formatFileSize(picked.sizeBytes)}
                            {picked.sourceWorkspaceName
                              ? ` · ${t("squads.import.fromWorkspace", { workspace: picked.sourceWorkspaceName })}`
                              : ""}
                          </Text>
                        </View>
                      </View>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={submitting}
                        onPress={() => setPicked(null)}
                      >
                        <Text>{t("squads.import.replaceFile")}</Text>
                      </Button>
                    </View>
                  ) : (
                    <View className="items-center gap-2 py-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={submitting}
                        onPress={() => void handlePickArchive()}
                      >
                        <Ionicons
                          name="document-attach-outline"
                          size={15}
                          color={palette.foreground}
                        />
                        <Text>{t("squads.import.chooseArchive")}</Text>
                      </Button>
                      <Text className="text-micro text-muted-foreground text-center">
                        {t("squads.import.archiveHint")}
                      </Text>
                    </View>
                  )}
                </View>
              ) : (
                <View className="gap-1.5">
                  <TextField
                    value={githubUrl}
                    onChangeText={(text) => {
                      setGithubUrl(text);
                      setError("");
                    }}
                    placeholder="https://github.com/owner/squad-repo"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    editable={!submitting}
                  />
                  <Text className="text-micro text-muted-foreground">
                    {t("squads.import.githubHint")}
                  </Text>
                  {githubInlineError ? (
                    <Text className="text-caption text-destructive">
                      {githubInlineError}
                    </Text>
                  ) : null}
                </View>
              )}

              {mode === "local" && archiveError ? (
                <Text className="text-caption text-destructive">
                  {archiveErrorText(archiveError)}
                </Text>
              ) : null}
            </View>

            {/* 2. Assignee agent */}
            <View className="gap-1.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-caption font-medium text-foreground">
                  {t("squads.import.agentLabel")}
                </Text>
                <Text className="text-micro text-muted-foreground">
                  {t("squads.import.agentHint")}
                </Text>
              </View>

              {!availabilityLoading && onlineAgents.length === 0 ? (
                <View className="rounded-lg border border-border bg-secondary/30 p-3 gap-2">
                  <View className="flex-row items-start gap-2">
                    <Ionicons
                      name="alert-circle-outline"
                      size={16}
                      color={palette.mutedForeground}
                      style={{ marginTop: 1 }}
                    />
                    <Text className="flex-1 text-caption text-muted-foreground">
                      {eligibleAgents.length === 0
                        ? t("squads.import.noAgents")
                        : t("squads.import.noOnlineAgents")}
                    </Text>
                  </View>
                  {wsSlug ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="self-start"
                      onPress={() => {
                        onClose();
                        router.push(`/${wsSlug}/more/runtimes`);
                      }}
                    >
                      <Text>{t("squads.import.connectRuntimeCta")}</Text>
                    </Button>
                  ) : null}
                </View>
              ) : (
                <View className="rounded-lg border border-border bg-card overflow-hidden">
                  <Pressable
                    disabled={submitting || availabilityLoading}
                    onPress={() => setAgentListOpen((v) => !v)}
                    accessibilityRole="button"
                    className="flex-row items-center justify-between gap-2 px-3 py-2.5 active:bg-secondary/60"
                  >
                    {selectedAgent ? (
                      <View className="flex-row items-center gap-2 min-w-0 flex-1">
                        <ActorAvatar
                          type="agent"
                          id={selectedAgent.id}
                          size={22}
                        />
                        <Text
                          className="text-caption font-medium text-foreground"
                          numberOfLines={1}
                        >
                          {selectedAgent.name}
                        </Text>
                        <View className="rounded bg-success/15 px-1.5 py-px">
                          <Text className="text-micro text-success">
                            {t("squads.import.agentOnline")}
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <Text className="text-caption text-muted-foreground">
                        {t("squads.import.selectAgent")}
                      </Text>
                    )}
                    <Ionicons
                      name={agentListOpen ? "chevron-up" : "chevron-down"}
                      size={15}
                      color={palette.mutedForeground}
                    />
                  </Pressable>

                  {agentListOpen ? (
                    <View className="border-t border-border divide-y divide-border/70">
                      {eligibleAgents.map((agent) => {
                        const online = isAgentOnline(agent, presenceByAgent);
                        const active = agent.id === selectedAgent?.id;
                        return (
                          <Pressable
                            key={agent.id}
                            disabled={!online}
                            onPress={() => {
                              if (!online) return;
                              setSelectedAgentId(agent.id);
                              setAgentListOpen(false);
                            }}
                            className={cn(
                              "flex-row items-center gap-2 px-3 py-2",
                              online ? "active:bg-secondary/60" : "opacity-50",
                              active && "bg-secondary/40",
                            )}
                          >
                            <ActorAvatar
                              type="agent"
                              id={agent.id}
                              size={22}
                            />
                            <Text
                              className="flex-1 text-caption text-foreground"
                              numberOfLines={1}
                            >
                              {agent.name}
                            </Text>
                            <Text
                              className={cn(
                                "text-micro",
                                online
                                  ? "text-success"
                                  : "text-muted-foreground",
                              )}
                            >
                              {online
                                ? t("squads.import.agentOnline")
                                : t("squads.status.offline")}
                            </Text>
                            {active ? (
                              <Ionicons
                                name="checkmark"
                                size={15}
                                color={palette.primary}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              )}
            </View>

            {/* 3. Customization prompt */}
            <View className="gap-1.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-caption font-medium text-foreground">
                  {t("squads.import.customizationLabel")}
                </Text>
                <Text className="text-micro text-muted-foreground">
                  {t("squads.import.customizationHint")}
                </Text>
              </View>
              <AutosizeTextArea
                value={customization}
                onChangeText={setCustomization}
                placeholder={t("squads.import.customizationPlaceholder")}
                editable={!submitting}
                className="min-h-[72px] rounded-lg border border-border bg-card px-3 py-2 text-caption text-foreground"
              />
            </View>

            {error ? (
              <View className="flex-row items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2">
                <Ionicons
                  name="alert-circle-outline"
                  size={15}
                  color={palette.destructive}
                  style={{ marginTop: 1 }}
                />
                <Text className="flex-1 text-caption text-destructive">
                  {error}
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer */}
          <View className="border-t border-border px-4 pt-3 gap-2">
            <Text className="text-micro text-muted-foreground">
              {t("squads.import.footerHint")}
            </Text>
            <View className="flex-row items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={submitting}
                onPress={onClose}
              >
                <Text>{t("common.cancel")}</Text>
              </Button>
              <Button
                size="sm"
                className="flex-1"
                disabled={!canSubmit}
                onPress={() => void handleSubmit()}
              >
                {submitting ? (
                  <>
                    <ActivityIndicator
                      size="small"
                      color={palette.primaryForeground}
                    />
                    <Text>{t("squads.import.submitting")}</Text>
                  </>
                ) : (
                  <>
                    <Ionicons
                      name="sparkles-outline"
                      size={14}
                      color={palette.primaryForeground}
                    />
                    <Text>{t("squads.import.submit")}</Text>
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

function SourceTab({
  label,
  active,
  disabled,
  onPress,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      className={cn(
        "rounded-md px-2.5 py-1",
        active ? "bg-background" : "bg-transparent",
      )}
    >
      <Text
        className={cn(
          "text-micro font-medium",
          active ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
    </Pressable>
  );
}
