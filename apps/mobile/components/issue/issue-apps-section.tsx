/**
 * Issue detail "Apps" summary section (`IssueAppsSection`).
 *
 * Reads the same `issueAppCallsOptions(wsId, issueId)` query as
 * `AppCallChips`, groups calls by `(account_scope, toolkit_slug)`, surfaces
 * notable non-ok outcomes, and allows expanding each app row to inspect every
 * individual tool call. Renders nothing when no calls were made.
 */
import { memo, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import {
  appCallOutcomeLabel,
  appScopeLabel,
} from "@/components/apps/app-labels";
import {
  AppCallOutcomeIcon,
  useIssueAppCalls,
} from "@/components/issue/app-call-chips";
import { groupIssueAppCallsByApp, toolLabel } from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

export const IssueAppsSection = memo(function IssueAppsSection({
  issueId,
}: {
  issueId: string;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const timeAgo = useTimeAgo();
  const { calls, appName, appLogo } = useIssueAppCalls(issueId);
  const [sectionOpen, setSectionOpen] = useState(true);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => groupIssueAppCallsByApp(calls), [calls]);
  if (groups.length === 0) return null;

  const toggleGroup = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <View className="border-t border-border px-4 py-3">
      <Pressable
        onPress={() => setSectionOpen((v) => !v)}
        className="flex-row items-center justify-between py-0.5"
      >
        <View className="flex-row items-center gap-1.5">
          <Ionicons
            name={sectionOpen ? "chevron-down" : "chevron-forward"}
            size={14}
            color={theme.mutedForeground}
          />
          <Text className="text-caption font-medium uppercase tracking-wider text-muted-foreground">
            {t("apps.calls.sectionTitle")}
          </Text>
          <Text className="text-caption tabular-nums text-muted-foreground">
            {groups.length}
          </Text>
        </View>
      </Pressable>

      {sectionOpen ? (
        <View className="mt-2 gap-2">
          {groups.map((group) => {
            const name = appName(group.toolkit);
            const expanded = Boolean(expandedKeys[group.key]);
            const toolsSummary = [...group.tools.entries()]
              .map(([tool, count]) =>
                count > 1
                  ? `${toolLabel(group.toolkit, tool)} ×${count}`
                  : toolLabel(group.toolkit, tool),
              )
              .join(", ");

            return (
              <View
                key={group.key}
                className="rounded-xl border border-border/70 bg-card overflow-hidden"
              >
                <Pressable
                  onPress={() => toggleGroup(group.key)}
                  className="flex-row items-start gap-2.5 px-3 py-2.5 active:bg-secondary"
                >
                  <AppLogo
                    slug={group.toolkit}
                    name={name}
                    logo={appLogo(group.toolkit)}
                    size={24}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <View className="flex-row items-center gap-1.5">
                      <Text
                        className="text-body font-medium text-foreground"
                        numberOfLines={1}
                      >
                        {name}
                      </Text>
                      <Text className="text-caption text-muted-foreground">
                        {appScopeLabel(group.scope, t)}
                      </Text>
                    </View>
                    <Text
                      className="text-caption text-muted-foreground"
                      numberOfLines={1}
                    >
                      {toolsSummary}
                    </Text>
                    {group.notable.length > 0 ? (
                      <View className="mt-0.5 flex-row flex-wrap items-center gap-x-2.5 gap-y-1">
                        {group.notable.map(({ outcome, count }) => (
                          <View
                            key={outcome}
                            className="flex-row items-center gap-1"
                          >
                            <AppCallOutcomeIcon outcome={outcome} size={12} />
                            <Text className="text-micro text-muted-foreground">
                              {count} {appCallOutcomeLabel(outcome, t)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                  <View className="items-end gap-1">
                    <Text className="text-micro tabular-nums text-muted-foreground">
                      {t("apps.calls.callsCount", {
                        count: group.calls.length,
                      })}
                    </Text>
                    <Ionicons
                      name={expanded ? "chevron-up" : "chevron-down"}
                      size={14}
                      color={theme.mutedForeground}
                    />
                  </View>
                </Pressable>

                {expanded ? (
                  <View className="border-t border-border/60 bg-background/60">
                    {group.calls.map((call, idx) => (
                      <View
                        key={call.id}
                        className={cn(
                          "px-3 py-2 gap-0.5",
                          idx > 0 && "border-t border-border/50",
                        )}
                      >
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                            <AppCallOutcomeIcon outcome={call.outcome} size={12} />
                            <Text
                              className="flex-1 text-caption font-medium text-foreground"
                              numberOfLines={1}
                            >
                              {toolLabel(call.toolkit_slug, call.tool_slug)}
                            </Text>
                          </View>
                          <Text className="text-micro text-muted-foreground">
                            {appCallOutcomeLabel(call.outcome, t)} ·{" "}
                            {timeAgo(call.created_at)}
                          </Text>
                        </View>
                        <Text
                          className="font-mono text-micro text-muted-foreground"
                          numberOfLines={1}
                        >
                          {call.tool_slug}
                        </Text>
                        {call.error ? (
                          <Text className="text-micro text-destructive">
                            {call.error}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
});
