/**
 * Workspace Agent Git identity mode card (`bot` vs `host`, MUL-10855).
 *
 * Mirrors web `packages/views/settings/components/code-tab.tsx:121-140, 397-495`:
 *   - Persists `workspace.settings.agent_git_identity_mode` via
 *     `PATCH /api/workspaces/:id` while preserving unrelated workspace settings.
 *   - Only Owner / Admin can change the mode; regular members see it read-only.
 *   - After saving, updates the cached `["workspaces"]` list with the
 *     authoritative server response and invalidates `["github", wsId]`.
 */
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import type { Workspace } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { api } from "@/data/api";
import { githubKeys } from "@/data/queries/github";
import {
  deriveAgentGitIdentityMode,
  mergeAgentGitIdentityMode,
  type AgentGitIdentityMode,
} from "@/lib/git-identity";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

const WORKSPACES_KEY = ["workspaces"] as const;

export function AgentGitIdentityCard({
  workspace,
  canManage,
  githubInstalled,
}: {
  workspace: Workspace | null | undefined;
  canManage: boolean;
  githubInstalled: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);

  if (!workspace) return null;

  const currentMode = deriveAgentGitIdentityMode(workspace);

  const persistMode = async (mode: AgentGitIdentityMode) => {
    if (!canManage || saving || currentMode === mode) return;
    setSaving(true);
    try {
      const merged = mergeAgentGitIdentityMode(
        workspace.settings as Record<string, unknown> | undefined,
        mode,
      );
      const updated = await api.updateWorkspace(workspace.id, {
        settings: merged,
      });
      qc.setQueryData<Workspace[]>(WORKSPACES_KEY, (old) =>
        old?.map((w) => (w.id === updated.id ? updated : w)) ?? [updated],
      );
      await qc.invalidateQueries({ queryKey: githubKeys.all(workspace.id) });
    } catch (err) {
      Alert.alert(
        t("agentGitIdentity.failedTitle"),
        err instanceof Error ? err.message : t("agentGitIdentity.failed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const options: {
    mode: AgentGitIdentityMode;
    label: string;
    badge: string;
    badgeTone: "success" | "muted";
    description: string;
  }[] = [
    {
      mode: "bot",
      label: t("agentGitIdentity.botLabel"),
      badge: t("agentGitIdentity.botBadge"),
      badgeTone: "success",
      description: t("agentGitIdentity.botDescription"),
    },
    {
      mode: "host",
      label: t("agentGitIdentity.hostLabel"),
      badge: t("agentGitIdentity.hostBadge"),
      badgeTone: "muted",
      description: t("agentGitIdentity.hostDescription"),
    },
  ];

  return (
    <View className="px-4 pt-4 pb-3 gap-2.5">
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-title-sm font-semibold text-foreground">
            {t("agentGitIdentity.sectionTitle")}
          </Text>
          <Text className="text-caption text-muted-foreground leading-4">
            {t("agentGitIdentity.sectionDescription")}
          </Text>
        </View>
        {saving ? <ActivityIndicator size="small" /> : null}
      </View>

      <Card className="overflow-hidden">
        {options.map((option, index) => {
          const selected = currentMode === option.mode;
          const disabled = !canManage || saving;
          return (
            <View key={option.mode}>
              {index > 0 ? <View className="h-px bg-border" /> : null}
              <Pressable
                onPress={() => void persistMode(option.mode)}
                disabled={disabled}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled }}
                className={cn(
                  "flex-row items-start gap-3 px-4 py-3",
                  selected && "bg-secondary/50",
                  disabled ? "opacity-70" : "active:bg-secondary/70",
                )}
              >
                <View className="pt-0.5">
                  <Ionicons
                    name={selected ? "radio-button-on" : "radio-button-off"}
                    size={18}
                    color={
                      selected ? palette.primary : palette.mutedForeground
                    }
                  />
                </View>
                <View className="min-w-0 flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-body font-medium text-foreground">
                      {option.label}
                    </Text>
                    <View
                      className={cn(
                        "rounded-full px-2 py-0.5",
                        option.badgeTone === "success"
                          ? "bg-emerald-500/15"
                          : "bg-secondary",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-micro font-medium",
                          option.badgeTone === "success"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {option.badge}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-caption text-muted-foreground leading-4">
                    {option.description}
                  </Text>
                </View>
              </Pressable>
            </View>
          );
        })}

        {githubInstalled && currentMode === "host" && canManage ? (
          <>
            <View className="h-px bg-border" />
            <View className="bg-secondary/40 px-4 py-3 gap-2.5">
              <View className="flex-row items-start gap-2">
                <Ionicons
                  name="sparkles-outline"
                  size={15}
                  color={palette.primary}
                  style={{ marginTop: 1 }}
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-caption font-medium text-foreground">
                    {t("agentGitIdentity.upgradeTitle")}
                  </Text>
                  <Text className="text-caption text-muted-foreground leading-4">
                    {t("agentGitIdentity.upgradeDescription")}
                  </Text>
                </View>
              </View>
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onPress={() => void persistMode("bot")}
              >
                <Text>{t("agentGitIdentity.upgradeAction")}</Text>
              </Button>
            </View>
          </>
        ) : null}
      </Card>
    </View>
  );
}
