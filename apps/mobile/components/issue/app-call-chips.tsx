/**
 * Comment-level external app call tool chips (`AppCallChips`) + shared
 * `useIssueAppCalls` query hook (shared with `IssueAppsSection`).
 *
 * Shows up to 4 chips per agent comment (`MAX_CHIPS = 4`) plus `+N more`,
 * with stripped semantic tool labels, grouped call counts (`×N`), outcome
 * status icons, and tap-to-inspect details modal (showing full `tool_slug`,
 * outcome, account scope, and owner-visible error text).
 */
import { memo, useMemo, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { COMPOSIO_MCP_APPS_FLAG } from "@multica/core/feature-flags";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import {
  appCallOutcomeLabel,
  appScopeLabel,
} from "@/components/apps/app-labels";
import { useFeatureEnabled } from "@/data/queries/config";
import {
  appCatalogOptions,
  issueAppCallsOptions,
} from "@/data/queries/connected-apps";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  groupIssueAppCallsByTask,
  toolLabel,
  type TaskAppCallChipGroup,
} from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

const MAX_CHIPS = 4;

export function useIssueAppCalls(issueId: string) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const enabled = useFeatureEnabled(COMPOSIO_MCP_APPS_FLAG, false) && !!wsId;
  const calls = useQuery({
    ...issueAppCallsOptions(wsId, issueId),
    enabled,
  });
  const hasCalls = (calls.data?.length ?? 0) > 0;
  const catalog = useQuery({
    ...appCatalogOptions(wsId),
    enabled: enabled && hasCalls,
  });

  const appMeta = useMemo(() => {
    const map = new Map<string, { name: string; logo?: string }>();
    for (const entry of catalog.data?.apps ?? []) {
      map.set(entry.slug, { name: entry.name || entry.slug, logo: entry.logo });
    }
    return (slug: string) => map.get(slug) ?? { name: slug };
  }, [catalog.data]);

  return {
    calls: calls.data ?? [],
    appName: (slug: string) => appMeta(slug).name,
    appLogo: (slug: string) => appMeta(slug).logo,
  };
}

export function AppCallOutcomeIcon({
  outcome,
  size = 13,
}: {
  outcome: string;
  size?: number;
}) {
  const theme = useThemePalette();
  switch (outcome) {
    case "ok":
    case "approved":
      return (
        <Ionicons
          name="checkmark-circle"
          size={size}
          color={theme.success}
        />
      );
    case "pending":
    case "rate_limited":
      return (
        <Ionicons
          name="time-outline"
          size={size}
          color={theme.warning}
        />
      );
    case "blocked":
      return (
        <Ionicons
          name="ban-outline"
          size={size}
          color={theme.mutedForeground}
        />
      );
    case "quota_exceeded":
      return (
        <Ionicons
          name="ban-outline"
          size={size}
          color={theme.warning}
        />
      );
    default:
      return (
        <Ionicons
          name="close-circle"
          size={size}
          color={theme.destructive}
        />
      );
  }
}

export const AppCallChips = memo(function AppCallChips({
  issueId,
  taskId,
}: {
  issueId: string;
  taskId: string;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const { calls, appName, appLogo } = useIssueAppCalls(issueId);
  const [selected, setSelected] = useState<TaskAppCallChipGroup | null>(null);

  const groups = useMemo(
    () => groupIssueAppCallsByTask(calls, taskId),
    [calls, taskId],
  );

  if (groups.length === 0) return null;

  const shown = groups.slice(0, MAX_CHIPS);
  const hidden = groups.length - shown.length;

  return (
    <>
      <View className="mt-1.5 flex-row flex-wrap items-center gap-1.5">
        {shown.map((group) => {
          const app = appName(group.toolkit);
          return (
            <Pressable
              key={group.key}
              onPress={() => setSelected(group)}
              className="flex-row items-center gap-1 rounded-md border border-border bg-card px-2 py-1 active:bg-secondary"
            >
              <AppLogo
                slug={group.toolkit}
                name={app}
                logo={appLogo(group.toolkit)}
                size={15}
              />
              <Text
                className="max-w-[140px] text-micro font-medium text-foreground"
                numberOfLines={1}
              >
                {toolLabel(group.toolkit, group.tool)}
              </Text>
              {group.calls.length > 1 ? (
                <Text className="text-micro tabular-nums text-muted-foreground">
                  ×{group.calls.length}
                </Text>
              ) : null}
              <AppCallOutcomeIcon outcome={group.latest.outcome} size={12} />
            </Pressable>
          );
        })}
        {hidden > 0 ? (
          <Pressable
            onPress={() => setSelected(groups[MAX_CHIPS] ?? null)}
            className="rounded-md px-1.5 py-1 active:bg-secondary"
          >
            <Text className="text-micro font-medium text-muted-foreground">
              {t("apps.calls.more", { count: hidden })}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {selected ? (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setSelected(null)}
        >
          <Pressable
            className="flex-1 justify-end bg-black/45"
            onPress={() => setSelected(null)}
          >
            <Pressable
              onPress={(e) => e.stopPropagation()}
              className="rounded-t-2xl border-t border-border bg-background px-5 pt-4 pb-6 gap-3"
            >
              <View className="flex-row items-center gap-2.5">
                <AppLogo
                  slug={selected.toolkit}
                  name={appName(selected.toolkit)}
                  logo={appLogo(selected.toolkit)}
                  size={28}
                />
                <View className="min-w-0 flex-1">
                  <Text
                    className="text-body font-semibold text-foreground"
                    numberOfLines={1}
                  >
                    {appName(selected.toolkit)} ·{" "}
                    {toolLabel(selected.toolkit, selected.tool)}
                  </Text>
                  <Text
                    className="font-mono text-micro text-muted-foreground"
                    numberOfLines={1}
                  >
                    {selected.tool}
                  </Text>
                </View>
                <Pressable onPress={() => setSelected(null)} hitSlop={8}>
                  <Ionicons
                    name="close"
                    size={20}
                    color={theme.mutedForeground}
                  />
                </Pressable>
              </View>

              <View className="flex-row flex-wrap items-center gap-2">
                <View className="flex-row items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1">
                  <AppCallOutcomeIcon
                    outcome={selected.latest.outcome}
                    size={13}
                  />
                  <Text className="text-caption font-medium text-foreground">
                    {appCallOutcomeLabel(selected.latest.outcome, t)}
                  </Text>
                </View>
                <View className="rounded-full border border-border bg-card px-2.5 py-1">
                  <Text className="text-caption text-muted-foreground">
                    {appScopeLabel(selected.latest.account_scope, t)}
                  </Text>
                </View>
                {selected.calls.length > 1 ? (
                  <Text className="text-caption tabular-nums text-muted-foreground">
                    {t("apps.calls.callsCount", {
                      count: selected.calls.length,
                    })}
                  </Text>
                ) : null}
              </View>

              {selected.latest.error ? (
                <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3">
                  <Text className="text-caption leading-5 text-destructive">
                    {selected.latest.error}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
});
