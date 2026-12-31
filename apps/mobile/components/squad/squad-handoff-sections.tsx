/**
 * Squad handoff mode selector (`leader` vs `direct`) & per-member server
 * run-briefs preview. Mirrors web
 * `packages/views/squads/components/squad-handoff-sections.tsx`.
 */
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useQuery } from "@tanstack/react-query";
import type { Squad, SquadHandoffMode } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { squadBriefsOptions } from "@/data/queries/squads";
import {
  resolveSquadHandoffMode,
  selectSquadBrief,
  squadDirectGuardrails,
} from "@/lib/squad-handoff";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function SquadHandoffSection({
  squad,
  leaderName,
  canManage,
  pending,
  onChange,
}: {
  squad: Squad;
  leaderName: string;
  canManage: boolean;
  pending: boolean;
  onChange: (mode: SquadHandoffMode) => void;
}) {
  const { t } = useTranslation();
  const mode = resolveSquadHandoffMode(squad);
  const guardrails = useMemo(() => squadDirectGuardrails(), []);

  const select = (next: SquadHandoffMode) => {
    if (!canManage || pending || next === mode) return;
    onChange(next);
  };

  return (
    <View className="mt-5 px-4 gap-2">
      <Text className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
        {t("squads.handoff.sectionTitle")}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("squads.handoff.sectionTitle")}
        className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border"
      >
        <HandoffModeOption
          title={t("squads.handoff.modeLeaderTitle")}
          description={t("squads.handoff.modeLeaderDescription", {
            leader: leaderName,
          })}
          selected={mode === "leader"}
          disabled={!canManage || pending}
          onSelect={() => select("leader")}
        />
        <HandoffModeOption
          title={t("squads.handoff.modeDirectTitle")}
          description={t("squads.handoff.modeDirectDescription")}
          selected={mode === "direct"}
          disabled={!canManage || pending}
          onSelect={() => select("direct")}
        >
          {mode === "direct" ? (
            <View className="mt-2 flex-row flex-wrap gap-1.5">
              {guardrails.map((g) => (
                <View
                  key={g.key}
                  className="rounded-md bg-secondary px-2 py-0.5"
                >
                  <Text className="text-micro text-muted-foreground">
                    {t(g.key, g.params)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </HandoffModeOption>
      </View>
    </View>
  );
}

function HandoffModeOption({
  title,
  description,
  selected,
  disabled,
  onSelect,
  children,
}: {
  title: string;
  description: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onSelect}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      className={`flex-row items-start gap-3 p-3 ${
        !disabled ? "active:bg-secondary" : ""
      }`}
    >
      <View
        className={`mt-0.5 size-4 items-center justify-center rounded-full border ${
          selected ? "border-primary" : "border-border"
        }`}
      >
        {selected ? <View className="size-2 rounded-full bg-primary" /> : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-body font-medium text-foreground">{title}</Text>
        <Text className="mt-0.5 text-caption text-muted-foreground">
          {description}
        </Text>
        {children}
      </View>
    </Pressable>
  );
}

export function SquadBriefsSection({
  wsId,
  squadId,
  getEntityName,
}: {
  wsId: string | null;
  squadId: string;
  getEntityName: (type: "agent" | "member", id: string) => string;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { data, isPending } = useQuery(squadBriefsOptions(wsId, squadId));
  const briefs = useMemo(() => data?.briefs ?? [], [data?.briefs]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => selectSquadBrief(briefs, selectedId),
    [briefs, selectedId],
  );

  const handleCopy = () => {
    if (!selected?.brief) return;
    void Clipboard.setStringAsync(selected.brief).then((ok) => {
      if (!ok) return;
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      Alert.alert(t("squads.handoff.briefCopied"));
    });
  };

  return (
    <View className="mt-5 px-4 gap-2">
      <View className="gap-0.5">
        <Text className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
          {t("squads.handoff.briefTitle")}
        </Text>
        <Text className="text-caption text-muted-foreground/80">
          {t("squads.handoff.briefHint")}
        </Text>
      </View>

      {isPending ? (
        <View className="items-center justify-center rounded-lg border border-border bg-card py-10">
          <ActivityIndicator />
        </View>
      ) : selected ? (
        <View className="overflow-hidden rounded-lg border border-border bg-card">
          <View className="flex-row items-center border-b border-border bg-surface-1 px-2 py-1.5 gap-1">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="flex-1"
              contentContainerClassName="gap-1 items-center"
            >
              {briefs.map((b) => {
                const active = b.member_id === selected.member_id;
                const name = getEntityName(b.member_type, b.member_id);
                return (
                  <Pressable
                    key={b.member_id}
                    onPress={() => setSelectedId(b.member_id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    className={`flex-row items-center gap-1.5 rounded-md px-2 py-1 ${
                      active ? "bg-card border border-border" : "active:bg-secondary"
                    }`}
                  >
                    <ActorAvatar
                      type={b.member_type}
                      id={b.member_id}
                      size={16}
                    />
                    <Text
                      numberOfLines={1}
                      className={`text-caption ${
                        active
                          ? "font-medium text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {name}
                    </Text>
                    {b.is_leader ? (
                      <Ionicons
                        name="medal-outline"
                        size={11}
                        color={palette.mutedForeground}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable
              onPress={handleCopy}
              accessibilityRole="button"
              accessibilityLabel={t("squads.handoff.copyBrief")}
              hitSlop={8}
              className="rounded-md p-1.5 active:bg-secondary"
            >
              <Ionicons
                name="copy-outline"
                size={15}
                color={palette.mutedForeground}
              />
            </Pressable>
          </View>
          <ScrollView
            nestedScrollEnabled
            style={{ maxHeight: 280 }}
            contentContainerClassName="p-3"
          >
            <Text selectable className="font-mono text-caption text-foreground">
              {selected.brief}
            </Text>
          </ScrollView>
        </View>
      ) : (
        <View className="items-center rounded-lg border border-dashed border-border px-4 py-6 gap-1">
          <Ionicons
            name="hardware-chip-outline"
            size={20}
            color={palette.mutedForeground}
          />
          <Text className="text-caption text-muted-foreground">
            {t("squads.handoff.briefEmpty")}
          </Text>
        </View>
      )}
    </View>
  );
}
