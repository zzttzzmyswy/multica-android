import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { AppAccountScope } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import { ConnectLarkAppSheet } from "@/components/apps/connect-lark-app-sheet";
import { api } from "@/data/api";
import {
  appsOverviewOptions,
  connectedAppsKeys,
  useViewerAppsOverview,
} from "@/data/queries/connected-apps";
import { refreshFeaturesOnLockedError } from "@/data/mutations/connected-apps";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import {
  APP_ACTION_CLASSES,
  isFeatureLockedError,
  isLarkCliApp,
} from "@/lib/connected-apps";
import { appClassDescription, appClassLabel } from "@/components/apps/app-labels";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

/**
 * Unified connect sheet for every Connected App:
 *   - Native Feishu / Lark CLI → delegates to `ConnectLarkAppSheet`
 *   - Standard OAuth / Composio app → shows capability disclosure & affected
 *     agents, then calls `POST /api/apps/{scope}/connect` and launches the
 *     system browser. Returning to the foreground triggers automatic refresh
 *     via `useConnectedAppsRealtime`.
 */
export function ConnectAppSheet({
  visible,
  onClose,
  scope,
  slug,
  name,
  logo,
  initialStep,
  requestedScopes,
  onConnected,
}: {
  visible: boolean;
  onClose: () => void;
  scope: AppAccountScope;
  slug: string;
  name: string;
  logo?: string;
  initialStep?: "disclosure" | "auth";
  requestedScopes?: string[];
  onConnected?: () => void;
}) {
  if (isLarkCliApp(slug)) {
    return (
      <ConnectLarkAppSheet
        visible={visible}
        onClose={onClose}
        scope={scope}
        name={name}
        initialStep={initialStep}
        requestedScopes={requestedScopes}
        onConnected={onConnected}
      />
    );
  }
  return (
    <StandardConnectAppSheet
      visible={visible}
      onClose={onClose}
      scope={scope}
      slug={slug}
      name={name}
      logo={logo}
    />
  );
}

function StandardConnectAppSheet({
  visible,
  onClose,
  scope,
  slug,
  name,
  logo,
}: {
  visible: boolean;
  onClose: () => void;
  scope: AppAccountScope;
  slug: string;
  name: string;
  logo?: string;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const qc = useQueryClient();
  const { resolveActorName } = useActorLookup();
  const overview = useQuery({ ...appsOverviewOptions(wsId), enabled: visible });
  const viewerOverview = useViewerAppsOverview(wsId, overview.data);
  const [pending, setPending] = useState(false);

  const agentNames = useMemo(
    () =>
      (viewerOverview?.agent_apps ?? [])
        .filter((a) => a.toolkit_slug === slug && a.account_scope === scope)
        .map((a) => actorNameText(resolveActorName("agent", a.agent_id))),
    [viewerOverview, slug, scope, resolveActorName],
  );

  const handleStart = async () => {
    setPending(true);
    try {
      const { redirect_url } = await api.connectApp(scope, slug);
      await Linking.openURL(redirect_url);
      void qc.invalidateQueries({ queryKey: connectedAppsKeys.all(wsId) });
      setPending(false);
      onClose();
    } catch (e) {
      refreshFeaturesOnLockedError(qc, wsId, e);
      const message = isFeatureLockedError(e)
        ? t("apps.paidFeatureLockedError")
        : e instanceof Error && e.message
          ? e.message
          : t("apps.toast.failed");
      Alert.alert(t("common.error"), message);
      setPending(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !pending && onClose()}
    >
      <Pressable
        className="flex-1 justify-end bg-black/50"
        onPress={() => !pending && onClose()}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="max-h-[85%] rounded-t-2xl border-t border-border bg-background px-5 pt-4 pb-6"
        >
          <View className="mb-3 flex-row items-center gap-2.5">
            <AppLogo slug={slug} name={name} logo={logo} size={28} />
            <Text
              className="flex-1 text-title-sm font-semibold text-foreground"
              numberOfLines={1}
            >
              {t("apps.disclosure.title", { app: name })}
            </Text>
            <Pressable
              onPress={() => !pending && onClose()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
            >
              <Ionicons name="close" size={20} color={theme.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View className="gap-3.5">
              <Text className="text-caption leading-5 text-muted-foreground">
                {scope === "team"
                  ? t("apps.disclosure.teamSubtitle")
                  : t("apps.disclosure.personalSubtitle")}
              </Text>

              <View className="rounded-xl bg-muted/60 p-3.5 gap-2">
                <Text className="text-body font-medium text-foreground">
                  {t("apps.disclosure.withoutAsking")}
                </Text>
                {APP_ACTION_CLASSES.map((cls) => (
                  <View key={cls} className="flex-row items-start gap-2">
                    <Ionicons
                      name="checkmark"
                      size={15}
                      color={theme.success}
                      style={{ marginTop: 2 }}
                    />
                    <Text className="flex-1 text-caption leading-5 text-foreground">
                      <Text className="font-medium text-foreground">
                        {appClassLabel(cls, t)}
                      </Text>
                      {" · "}
                      <Text className="text-muted-foreground">
                        {appClassDescription(cls, t)}
                      </Text>
                    </Text>
                  </View>
                ))}
                <Text className="text-micro text-muted-foreground">
                  {t("apps.disclosure.logged")}
                </Text>
              </View>

              <View className="gap-2">
                <View className="flex-row items-start gap-2">
                  <Ionicons
                    name="hardware-chip-outline"
                    size={15}
                    color={theme.mutedForeground}
                    style={{ marginTop: 2 }}
                  />
                  <Text className="flex-1 text-caption leading-5 text-foreground">
                    {agentNames.length > 0
                      ? t("apps.disclosure.usedBy", {
                          agents: agentNames.join(", "),
                          app: name,
                        })
                      : t("apps.disclosure.usedByNone")}
                  </Text>
                </View>
                <View className="flex-row items-start gap-2">
                  <Ionicons
                    name={scope === "team" ? "people-outline" : "lock-closed-outline"}
                    size={15}
                    color={theme.mutedForeground}
                    style={{ marginTop: 2 }}
                  />
                  <Text className="flex-1 text-caption leading-5 text-foreground">
                    {scope === "team"
                      ? t("apps.disclosure.visibilityTeam")
                      : t("apps.disclosure.visibilityPersonal")}
                  </Text>
                </View>
              </View>
            </View>
          </ScrollView>

          <View className="mt-5 flex-row justify-end gap-2.5">
            <Button variant="ghost" disabled={pending} onPress={onClose}>
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button disabled={pending} onPress={() => void handleStart()}>
              {pending ? (
                <ActivityIndicator size="small" color={theme.primaryForeground} />
              ) : (
                <Ionicons
                  name="open-outline"
                  size={16}
                  color={theme.primaryForeground}
                />
              )}
              <Text>{t("apps.disclosure.continue")}</Text>
            </Button>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
