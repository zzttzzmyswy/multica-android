/**
 * On-demand Runtime Quota Overview BottomSheet (mobile counterpart of Web's
 * `RuntimeQuotaStatus` popover — MUL-11840).
 *
 * Opened lazily from the Runtimes page header so it costs zero rendering/layout
 * work while closed. Partitions runtimes into "My online" vs "Others"
 * (my offline + shared) and orders each runtime's windows by model pool.
 */
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { hasActiveRateLimitCredits } from "@multica/core/runtimes";
import type { AgentRuntime, RuntimeRateLimits } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import {
  latestQuotaObservedAt,
  partitionRuntimeQuotas,
  type RuntimeQuotaEntry,
} from "@/lib/runtime-groups";
import {
  RateLimitMeterBar,
  useMinuteTick,
  useRateLimitText,
} from "@/components/runtimes/runtime-rate-limit-section";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

type QuotaTab = "my_online" | "others";

interface Props {
  visible: boolean;
  runtimes: readonly AgentRuntime[];
  rateLimitsByRuntimeId: Readonly<Record<string, RuntimeRateLimits>>;
  currentUserId: string | null;
  onSelectRuntime: (runtime: AgentRuntime) => void;
  onClose: () => void;
}

export function RuntimeQuotaSheet({
  visible,
  runtimes,
  rateLimitsByRuntimeId,
  currentUserId,
  onSelectRuntime,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const timeAgo = useTimeAgo();
  const now = useMinuteTick();
  const [selectedTab, setSelectedTab] = useState<QuotaTab | null>(null);

  const partitioned = useMemo(
    () =>
      visible
        ? partitionRuntimeQuotas(
            runtimes,
            rateLimitsByRuntimeId,
            currentUserId,
            now,
          )
        : { myOnline: [], myOffline: [], shared: [] },
    [visible, runtimes, rateLimitsByRuntimeId, currentUserId, now],
  );

  if (!visible) return null;

  const othersCount = partitioned.myOffline.length + partitioned.shared.length;
  const showTabs = partitioned.myOnline.length > 0 && othersCount > 0;
  const activeTab: QuotaTab = !showTabs
    ? partitioned.myOnline.length > 0
      ? "my_online"
      : "others"
    : selectedTab === "others"
      ? "others"
      : "my_online";

  const visibleEntries =
    activeTab === "my_online"
      ? partitioned.myOnline
      : [...partitioned.myOffline, ...partitioned.shared];
  const syncedAt = latestQuotaObservedAt(visibleEntries);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/50">
        <Pressable className="flex-1" onPress={onClose} />
        <View className="max-h-[82%] rounded-t-2xl border-t border-border bg-background pb-6">
          {/* Header */}
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3 gap-3">
            <View className="flex-row items-center gap-2 min-w-0 flex-1">
              <Ionicons
                name="speedometer-outline"
                size={18}
                color={palette.foreground}
              />
              <Text
                className="text-body font-semibold text-foreground"
                numberOfLines={1}
              >
                {t("runtimes.rateLimits.overviewTitle")}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              className="size-8 items-center justify-center rounded-full active:bg-secondary"
            >
              <Ionicons name="close" size={18} color={palette.foreground} />
            </Pressable>
          </View>

          {showTabs ? (
            <View
              accessibilityRole="tablist"
              className="flex-row items-center gap-2 border-b border-border/70 px-4 py-2"
            >
              <TabPill
                label={t("runtimes.rateLimits.tabMyOnline")}
                count={partitioned.myOnline.length}
                active={activeTab === "my_online"}
                onPress={() => setSelectedTab("my_online")}
              />
              <TabPill
                label={t("runtimes.rateLimits.tabOthers")}
                count={othersCount}
                active={activeTab === "others"}
                onPress={() => setSelectedTab("others")}
              />
            </View>
          ) : null}

          <ScrollView contentContainerClassName="pb-2">
            {visibleEntries.length === 0 ? (
              <View className="items-center px-6 py-10 gap-2">
                <Ionicons
                  name="speedometer-outline"
                  size={28}
                  color={palette.mutedForeground}
                />
                <Text className="text-body text-muted-foreground text-center">
                  {t("runtimes.rateLimits.emptyTitle")}
                </Text>
                <Text className="text-caption text-muted-foreground/80 text-center">
                  {t("runtimes.rateLimits.emptyHint")}
                </Text>
              </View>
            ) : activeTab === "my_online" ? (
              <View className="divide-y divide-border/70">
                {partitioned.myOnline.map((entry) => (
                  <QuotaRuntimeCard
                    key={entry.runtime.id}
                    entry={entry}
                    onOpen={() => {
                      onClose();
                      onSelectRuntime(entry.runtime);
                    }}
                  />
                ))}
              </View>
            ) : (
              <View>
                {partitioned.myOffline.length > 0 ? (
                  <View>
                    <View className="bg-secondary/40 px-4 py-1.5">
                      <Text className="text-micro font-medium text-muted-foreground">
                        {t("runtimes.rateLimits.groupMyOffline")}
                      </Text>
                    </View>
                    <View className="divide-y divide-border/70">
                      {partitioned.myOffline.map((entry) => (
                        <QuotaRuntimeCard
                          key={entry.runtime.id}
                          entry={entry}
                          muted
                          onOpen={() => {
                            onClose();
                            onSelectRuntime(entry.runtime);
                          }}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {partitioned.shared.length > 0 ? (
                  <View>
                    <View className="bg-secondary/40 px-4 py-1.5 border-t border-border/60">
                      <Text className="text-micro font-medium text-muted-foreground">
                        {t("runtimes.rateLimits.groupShared")}
                      </Text>
                    </View>
                    <View className="divide-y divide-border/70">
                      {partitioned.shared.map((entry) => (
                        <QuotaRuntimeCard
                          key={entry.runtime.id}
                          entry={entry}
                          onOpen={() => {
                            onClose();
                            onSelectRuntime(entry.runtime);
                          }}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            )}
          </ScrollView>

          {syncedAt ? (
            <View className="border-t border-border/70 px-4 pt-2.5">
              <Text className="text-micro text-muted-foreground tabular-nums">
                {t("runtimes.rateLimits.syncedAgo", { ago: timeAgo(syncedAt) })}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function TabPill({
  label,
  count,
  active,
  onPress,
}: {
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      className={cn(
        "flex-row items-center gap-1.5 rounded-full px-3 py-1 active:opacity-75",
        active ? "bg-brand/15" : "bg-secondary/60",
      )}
    >
      <Text
        className={cn(
          "text-caption font-medium",
          active ? "text-brand" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
      <Text className="text-micro text-muted-foreground tabular-nums">
        {count}
      </Text>
    </Pressable>
  );
}

function QuotaRuntimeCard({
  entry,
  muted = false,
  onOpen,
}: {
  entry: RuntimeQuotaEntry;
  muted?: boolean;
  onOpen: () => void;
}) {
  const palette = useThemePalette();
  const text = useRateLimitText();
  const credits = entry.rateLimits.credits;
  const showCredits = hasActiveRateLimitCredits(credits);

  return (
    <View className="px-4 py-3 gap-2.5">
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        className="flex-row items-center justify-between gap-2 active:opacity-70"
      >
        <View className="flex-row items-center gap-1.5 min-w-0 flex-1">
          <Text
            className={cn(
              "text-body font-medium",
              muted ? "text-muted-foreground" : "text-foreground",
            )}
            numberOfLines={1}
          >
            {entry.label}
          </Text>
          {entry.machine ? (
            <Text
              className="text-caption text-muted-foreground shrink"
              numberOfLines={1}
            >
              · {entry.machine}
            </Text>
          ) : null}
        </View>
        <Ionicons
          name="chevron-forward"
          size={14}
          color={palette.mutedForeground}
        />
      </Pressable>

      <View className="gap-2 pl-1">
        {entry.views.map((view, idx) => {
          const label = text.windowLabel(view.window);
          const usageShort = text.usageShort(view);
          const reset = view.hasReset ? null : text.reset(view);
          return (
            <View
              key={`${view.window.kind}-${view.window.label ?? idx}`}
              className="gap-1"
            >
              <View className="flex-row items-baseline justify-between gap-2">
                <Text
                  className={cn(
                    "flex-1 text-caption",
                    muted ? "text-muted-foreground" : "text-foreground",
                  )}
                  numberOfLines={1}
                >
                  {label}
                </Text>
                <View className="flex-row items-baseline gap-1.5 shrink-0">
                  <Text
                    className={cn(
                      "text-caption font-medium tabular-nums",
                      view.hasReset || muted
                        ? "text-muted-foreground"
                        : view.tone === "critical"
                          ? "text-destructive"
                          : view.tone === "warning"
                            ? "text-warning"
                            : "text-foreground",
                    )}
                  >
                    {usageShort ?? "—"}
                  </Text>
                  {reset ? (
                    <Text className="text-micro text-muted-foreground">
                      {reset}
                    </Text>
                  ) : null}
                </View>
              </View>
              <RateLimitMeterBar view={view} muted={muted} compact />
            </View>
          );
        })}

        {showCredits && credits ? (
          <View className="flex-row items-center justify-between pt-0.5">
            <Text className="text-caption text-muted-foreground">
              {text.t("runtimes.rateLimits.credits")}
            </Text>
            <Text className="text-caption font-medium text-foreground tabular-nums">
              {credits.unlimited
                ? text.t("runtimes.rateLimits.creditsUnlimited")
                : text.creditBalance(credits.balance)}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
