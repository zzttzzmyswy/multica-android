/**
 * Dedicated Agent Connected Apps route (`/[workspace]/more/agents/[id]/apps`).
 * Shares `AgentAppsSection` with the inline agent detail screen so deep links
 * and focused app management work consistently.
 */
import { ScrollView, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CatalogStatus } from "@/components/catalog/catalog-status";
import { AgentAppsSection } from "@/components/agent/agent-apps-section";
import { agentListAllOptions } from "@/data/queries/agents";
import { useWorkspaceStore } from "@/data/workspace-store";
import { recordRead } from "@/lib/catalog-read";
import { useTranslation } from "@/lib/i18n/react";

export default function AgentAppsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { t } = useTranslation();

  const agents = useQuery(agentListAllOptions(wsId));
  const agent = agents.data?.find((a) => a.id === id);
  const read = recordRead(agent, [agents]);

  if (!read.isResolved) {
    return (
      <View className="flex-1 justify-center bg-background">
        <Stack.Screen options={{ title: t("screen.apps") }} />
        <CatalogStatus state={read.state} onRetry={read.retry} layout="centered" />
      </View>
    );
  }

  if (!agent) {
    return (
      <View className="flex-1 justify-center bg-background">
        <Stack.Screen options={{ title: t("screen.apps") }} />
        <CatalogStatus
          state="empty"
          onRetry={read.retry}
          emptyMessage={t("agents.notFound")}
          layout="centered"
        />
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ paddingBottom: 32 }}>
      <Stack.Screen options={{ title: `${agent.name} · ${t("screen.apps")}` }} />
      <AgentAppsSection agent={agent} standalone />
    </ScrollView>
  );
}
