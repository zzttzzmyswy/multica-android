/**
 * Horizontal quick-launch capsule bar for pinned Chat agents (v0.17.4).
 *
 * Mounted at the top of Chat empty state and the session-switch sheet so
 * users in multi-agent workspaces can jump to a favorite agent in one tap.
 */
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Agent } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

interface Props {
  agents: readonly Agent[];
  activeAgentId?: string | null;
  onSelectAgent: (agent: Agent) => void;
  className?: string;
}

export function PinnedAgentsBar({
  agents,
  activeAgentId = null,
  onSelectAgent,
  className,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();

  if (agents.length === 0) return null;

  return (
    <View className={cn("gap-1.5", className)}>
      <View className="flex-row items-center gap-1.5 px-4">
        <Ionicons name="star" size={12} color={palette.brand} />
        <Text className="text-micro font-medium text-muted-foreground">
          {t("chat.pinnedAgents.quickBar")}
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 px-4"
        keyboardShouldPersistTaps="handled"
      >
        {agents.map((agent) => {
          const selected = agent.id === activeAgentId;
          return (
            <Pressable
              key={agent.id}
              onPress={() => onSelectAgent(agent)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={agent.name}
              className={cn(
                "min-h-10 max-w-[180] flex-row items-center gap-2 rounded-full border px-3 py-1.5 active:bg-secondary",
                selected
                  ? "border-brand/50 bg-brand/10"
                  : "border-border bg-card",
              )}
            >
              <ActorAvatar type="agent" id={agent.id} size={22} showPresence />
              <Text
                numberOfLines={1}
                className="shrink text-caption font-medium text-foreground"
              >
                {agent.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
