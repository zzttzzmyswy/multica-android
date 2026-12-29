/**
 * Agent picker — centered modal listing agents the current user can assign /
 * chat with. Shown when the user taps `+ New Chat` and the workspace has
 * more than one usable agent; with exactly one, the chat screen skips this
 * sheet and goes straight to the blank state for that agent.
 *
 * Filtering is delegated to the caller (the screen passes a pre-filtered
 * `agents` list) so the same filter logic — archived + canAssignAgent +
 * order — stays in one place.
 *
 * The sheet preserves that order and does not change eligibility.
 */
import { useMemo } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Agent, ChatPinnedAgent } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { cn } from "@/lib/utils";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import { partitionPinnedAgents } from "@/lib/chat-pinned-agents";
import { useTranslation } from "@/lib/i18n/react";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";

interface Props {
  visible: boolean;
  agents: Agent[];
  currentAgentId: string | null;
  /** Optional override title (e.g. Project Lead Agent activation / swap). */
  title?: string;
  /** Optional helper copy shown under the sheet header. */
  subtitle?: string;
  /** Allow picking an agent without a bound runtime (Project Lead swap guards it separately). */
  allowUnbound?: boolean;
  /** Per-user pinned quick agents (ordered by position). */
  pinnedAgents?: readonly ChatPinnedAgent[];
  /** True when the viewer has write access to pin/unpin (hidden for guests). */
  canPinAgents?: boolean;
  /** Toggle pin state for an agent without closing the sheet. */
  onTogglePin?: (agentId: string, currentlyPinned: boolean) => void;
  onPick: (agent: Agent) => void;
  onClose: () => void;
}

export function AgentPickerSheet({
  visible,
  agents,
  currentAgentId,
  title,
  subtitle,
  allowUnbound = false,
  pinnedAgents = [],
  canPinAgents = false,
  onTogglePin,
  onPick,
  onClose,
}: Props) {
  const reduceMotion = useReducedMotion();
  const { t } = useTranslation();
  const palette = useThemePalette();
  const needsRuntime = t("picker.needsRuntime");
  const { pinned, unpinned } = useMemo(
    () => partitionPinnedAgents(agents, pinnedAgents),
    [agents, pinnedAgents],
  );
  const pinnedIdSet = useMemo(
    () => new Set(pinned.map((a) => a.id)),
    [pinned],
  );
  const showPinButton = Boolean(canPinAgents && onTogglePin);

  const renderAgentRow = (agent: Agent) => {
    const selected = agent.id === currentAgentId;
    const runtimeBound = isAgentRuntimeBound(agent);
    const rowDisabled = !allowUnbound && !runtimeBound;
    const isPinned = pinnedIdSet.has(agent.id);

    return (
      <View
        key={agent.id}
        className={cn(
          "flex-row items-center rounded-xl border border-transparent",
          selected && "border-primary/30 bg-primary/5",
        )}
      >
        <Pressable
          accessible
          accessibilityRole="button"
          accessibilityState={{ selected, disabled: rowDisabled }}
          disabled={rowDisabled}
          onPress={() => {
            onPick(agent);
            onClose();
          }}
          className={cn(
            "min-h-12 min-w-0 flex-1 flex-row items-start gap-3 rounded-xl px-3 py-3",
            !rowDisabled && "active:bg-secondary",
          )}
        >
          <ActorAvatar type="agent" id={agent.id} size={32} showPresence />
          <View className="min-w-0 flex-1 gap-1">
            <Text
              className="text-body font-semibold text-foreground"
              numberOfLines={2}
            >
              {agent.name}
            </Text>
            {!runtimeBound ? (
              <View className="flex-row items-start gap-1.5">
                <Ionicons
                  name="server-outline"
                  size={14}
                  color={palette.mutedForeground}
                />
                <Text className="min-w-0 flex-1 text-caption font-medium text-foreground">
                  {needsRuntime}
                </Text>
              </View>
            ) : null}
            {agent.description ? (
              <Text
                className="text-caption text-muted-foreground"
                numberOfLines={2}
              >
                {agent.description}
              </Text>
            ) : null}
          </View>
          {selected ? (
            <Ionicons
              name="checkmark-circle"
              size={18}
              color={palette.primary}
            />
          ) : null}
        </Pressable>
        {showPinButton ? (
          <Pressable
            onPress={() => onTogglePin?.(agent.id, isPinned)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={
              isPinned
                ? t("chat.pinnedAgents.unpin")
                : t("chat.pinnedAgents.pin")
            }
            accessibilityState={{ selected: isPinned }}
            className="size-11 shrink-0 items-center justify-center rounded-xl active:bg-secondary"
          >
            <Ionicons
              name={isPinned ? "star" : "star-outline"}
              size={18}
              color={isPinned ? palette.brand : palette.mutedForeground}
            />
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <View className="flex-1 items-center justify-center px-4">
        <Pressable
          className="absolute inset-0 bg-black/40"
          accessible={false}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          className="max-h-[85%] w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-popover"
        >
          <View className="border-b border-border py-1 pl-4 pr-2">
            <View className="flex-row items-center gap-2">
              <Text
                accessibilityRole="header"
                className="min-w-0 flex-1 text-title-sm font-semibold text-foreground"
              >
                {title ?? t("chat.chooseAgent")}
              </Text>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t("common.close")}
                className="size-12 shrink-0 items-center justify-center rounded-xl active:bg-secondary"
              >
                <Ionicons name="close" size={22} color={palette.mutedForeground} />
              </Pressable>
            </View>
            {subtitle ? (
              <Text className="pb-2 pr-2 text-caption text-muted-foreground">
                {subtitle}
              </Text>
            ) : null}
          </View>

          <ScrollView className="shrink" contentContainerClassName="gap-1 px-2 py-2">
            {agents.length === 0 ? (
              <View className="px-4 py-8">
                <Text className="text-center text-body text-muted-foreground">
                  {t("chat.noAgentsEmpty")}
                </Text>
              </View>
            ) : pinned.length > 0 ? (
              <>
                <Text className="px-3 pb-1 pt-1 text-micro font-semibold uppercase text-muted-foreground">
                  {t("chat.pinnedAgents.section")}
                </Text>
                {pinned.map(renderAgentRow)}
                {unpinned.length > 0 ? (
                  <>
                    <Text className="px-3 pb-1 pt-2.5 text-micro font-semibold uppercase text-muted-foreground">
                      {t("chat.pinnedAgents.others")}
                    </Text>
                    {unpinned.map(renderAgentRow)}
                  </>
                ) : null}
              </>
            ) : (
              unpinned.map(renderAgentRow)
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
