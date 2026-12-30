import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { AppAccountScope } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import {
  personalAppImpactOptions,
  teamAppImpactOptions,
} from "@/data/queries/connected-apps";
import {
  useDisconnectPersonalApp,
  useDisconnectTeamApp,
} from "@/data/mutations/connected-apps";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

/**
 * Confirmation modal shown before disconnecting a team or personal connected
 * app account. Previews affected agents, active tasks, active autopilots, and
 * pending requests.
 */
export function DisconnectAppSheet({
  visible,
  scope,
  connectionId,
  slug,
  name,
  logo,
  onClose,
  onDisconnected,
}: {
  visible: boolean;
  scope: AppAccountScope;
  connectionId: string;
  slug: string;
  name: string;
  logo?: string;
  onClose: () => void;
  onDisconnected?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const isTeam = scope === "team";

  const teamImpact = useQuery({
    ...teamAppImpactOptions(wsId, slug),
    enabled: visible && isTeam,
  });
  const personalImpact = useQuery({
    ...personalAppImpactOptions(wsId, connectionId),
    enabled: visible && !isTeam,
  });

  const disconnectTeam = useDisconnectTeamApp();
  const disconnectPersonal = useDisconnectPersonalApp();

  const impact = isTeam ? teamImpact : personalImpact;
  const pending = isTeam
    ? disconnectTeam.isPending
    : disconnectPersonal.isPending;

  const agents: { id: string; name: string; running?: boolean }[] = isTeam
    ? (teamImpact.data?.agents ?? [])
    : (personalImpact.data?.agents ?? []);
  const activeTasks = isTeam ? (teamImpact.data?.active_tasks ?? 0) : 0;
  const activeAutopilots = isTeam
    ? (teamImpact.data?.active_autopilots ?? 0)
    : 0;
  const pendingRequests = isTeam ? (teamImpact.data?.pending_requests ?? 0) : 0;

  const handleConfirm = async () => {
    try {
      if (isTeam) {
        await disconnectTeam.mutateAsync(connectionId);
      } else {
        await disconnectPersonal.mutateAsync(connectionId);
      }
      onClose();
      onDisconnected?.();
    } catch (e) {
      Alert.alert(
        t("common.error"),
        e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
      );
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => !pending && onClose()}
    >
      <Pressable
        className="flex-1 justify-end bg-black/50"
        onPress={() => !pending && onClose()}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="max-h-[82%] rounded-t-2xl border-t border-border bg-background px-5 pt-4 pb-6"
        >
          <View className="mb-3 flex-row items-center gap-3">
            <AppLogo slug={slug} name={name} logo={logo} size={36} />
            <View className="min-w-0 flex-1">
              <Text className="text-title-sm font-semibold text-foreground" numberOfLines={1}>
                {t("apps.disconnect.title", { app: name })}
              </Text>
              <Text className="text-caption text-muted-foreground">
                {isTeam ? t("apps.owner.team") : t("apps.owner.personal")}
              </Text>
            </View>
          </View>

          <ScrollView className="max-h-72" showsVerticalScrollIndicator={false}>
            <Text className="text-body leading-5 text-muted-foreground">
              {isTeam
                ? t("apps.disconnect.teamBody", { app: name })
                : t("apps.disconnect.personalBody", { app: name })}
            </Text>

            <View className="mt-4">
              {impact.isLoading ? (
                <View className="flex-row items-center gap-2 py-2">
                  <ActivityIndicator size="small" color={theme.mutedForeground} />
                  <Text className="text-caption text-muted-foreground">
                    {t("apps.disconnect.loadingImpact")}
                  </Text>
                </View>
              ) : impact.isError ? (
                <Text className="text-caption text-muted-foreground">
                  {t("apps.disconnect.impactFailed")}
                </Text>
              ) : agents.length === 0 ? (
                <Text className="text-caption text-muted-foreground">
                  {t("apps.disconnect.noAgents")}
                </Text>
              ) : (
                <View className="rounded-xl border border-border bg-card overflow-hidden">
                  {agents.map((agent, idx) => (
                    <View
                      key={agent.id}
                      className={`flex-row items-center justify-between px-3 py-2.5 ${idx > 0 ? "border-t border-border/60" : ""}`}
                    >
                      <Text className="flex-1 text-body font-medium text-foreground" numberOfLines={1}>
                        {agent.name}
                      </Text>
                      {agent.running ? (
                        <Text className="text-caption font-medium text-amber-600 dark:text-amber-400">
                          {t("apps.disconnect.running")}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}

              {activeTasks > 0 ? (
                <View className="mt-2.5 flex-row items-center gap-1.5">
                  <Ionicons name="alert-circle-outline" size={14} color={theme.warning} />
                  <Text className="text-caption text-amber-600 dark:text-amber-400">
                    {t("apps.disconnect.activeRuns", { count: activeTasks })}
                  </Text>
                </View>
              ) : null}

              {activeAutopilots > 0 ? (
                <View className="mt-1.5 flex-row items-center gap-1.5">
                  <Ionicons name="flash-outline" size={14} color={theme.warning} />
                  <Text className="text-caption text-amber-600 dark:text-amber-400">
                    {t("apps.disconnect.activeAutopilots", { count: activeAutopilots })}
                  </Text>
                </View>
              ) : null}

              {pendingRequests > 0 ? (
                <View className="mt-1.5 flex-row items-center gap-1.5">
                  <Ionicons name="time-outline" size={14} color={theme.warning} />
                  <Text className="text-caption text-amber-600 dark:text-amber-400">
                    {t("apps.disconnect.pendingRequests", { count: pendingRequests })}
                  </Text>
                </View>
              ) : null}
            </View>
          </ScrollView>

          <View className="mt-5 flex-row justify-end gap-2.5">
            <Button variant="ghost" disabled={pending} onPress={onClose}>
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onPress={() => void handleConfirm()}
            >
              {pending ? <ActivityIndicator size="small" color="#ffffff" /> : null}
              <Text>{t("apps.disconnect.confirm")}</Text>
            </Button>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
