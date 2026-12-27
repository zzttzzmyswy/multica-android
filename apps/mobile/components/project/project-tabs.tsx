/**
 * The project detail's sub-tab strip (iteration 304) — 概览 / 进度 / 活动,
 * mirroring web's `overview` / `activity` split plus the progress page this
 * iteration adds.
 *
 * Why a hand-rolled strip rather than `SegmentedControl`: on a 1080px phone
 * three equal segments with `numberOfLines={1}` ellipsize 「活动」-length
 * labels at larger system font scales (the same failure `all-views.tsx`
 * records for its four-way toggle). A scrolling row of pills has no width
 * budget to blow and keeps web's full labels.
 *
 * Deliberately NOT a route-level tab: the three panels share one project read,
 * one realtime subscription and one pull-to-refresh, and splitting them into
 * routes would refetch all three on every switch.
 */
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/ui/text";
import type { ProjectReplyStatus } from "@/lib/project-chat-activity";
import { cn } from "@/lib/utils";

export type ProjectDetailTab = "chat" | "overview" | "progress" | "activity";

export interface ProjectTabItem {
  value: ProjectDetailTab;
  label: string;
  badge?: ProjectReplyStatus | null;
  badgeLabel?: string;
}

export function ProjectTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: ProjectTabItem[];
  value: ProjectDetailTab;
  onChange: (tab: ProjectDetailTab) => void;
}) {
  return (
    <View className="border-b border-border">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 4, paddingHorizontal: 16, paddingVertical: 8 }}
      >
        {tabs.map((tab) => {
          const active = tab.value === value;
          return (
            <Pressable
              key={tab.value}
              onPress={() => onChange(tab.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              className={cn(
                "min-h-9 flex-row items-center justify-center gap-1.5 rounded-full px-3",
                active ? "bg-secondary" : "bg-transparent",
              )}
            >
              <Text
                className={cn(
                  "text-body",
                  active ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {tab.label}
              </Text>
              {tab.badge ? (
                <View
                  accessible={Boolean(tab.badgeLabel)}
                  accessibilityLabel={tab.badgeLabel}
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    tab.badge === "failed" ? "bg-destructive" : "bg-brand",
                  )}
                />
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
