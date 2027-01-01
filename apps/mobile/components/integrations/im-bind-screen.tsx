/**
 * Unified 5-channel IM account binding redemption screen
 * (`/{lark,slack,dingtalk,wecom,telegram}/bind?token=<raw>`).
 *
 * Mirrors web's five `packages/views/<channel>/bind-page.tsx` views in one
 * shared mobile screen:
 *   - Lives outside `(app)` so signed-out arrivals see what they are linking
 *     and return right back here after `/login?next=/<channel>/bind?token=...`.
 *   - Awaits `loadApiBaseUrl()` before redeeming so custom self-hosted servers
 *     are honoured on cold-start deep links.
 *   - Auto-POSTs once authenticated (ref-guarded against StrictMode double fire),
 *     refreshes the workspace list on 200, and navigates cleanly into the bound
 *     workspace.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Workspace } from "@multica/core/types";
import { MulticaLogo } from "@/components/brand/multica-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { loadApiBaseUrl } from "@/data/server-config";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  buildImBindNextPath,
  classifyImBindingError,
  resolveBoundWorkspaceTarget,
  type ImBindingChannel,
  type ImBindingErrorReason,
} from "@/lib/im-binding";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

type RedeemState =
  | { kind: "idle" }
  | { kind: "redeeming" }
  | { kind: "needs-auth" }
  | {
      kind: "done";
      workspaceId: string;
      installationId: string;
      workspace: Workspace | null;
    }
  | { kind: "error"; reason: ImBindingErrorReason };

async function redeemByChannel(
  channel: ImBindingChannel,
  token: string,
): Promise<{ workspaceId: string; installationId: string }> {
  switch (channel) {
    case "lark": {
      const res = await api.redeemLarkBindingToken(token);
      if (!res.workspace_id || !res.installation_id) {
        throw new Error("Malformed Lark binding response");
      }
      return {
        workspaceId: res.workspace_id,
        installationId: res.installation_id,
      };
    }
    case "slack": {
      const res = await api.redeemSlackBindingToken(token);
      if (!res.workspace_id || !res.installation_id) {
        throw new Error("Malformed Slack binding response");
      }
      return {
        workspaceId: res.workspace_id,
        installationId: res.installation_id,
      };
    }
    case "dingtalk": {
      const res = await api.redeemDingTalkBindingToken(token);
      if (!res.workspace_id || !res.installation_id) {
        throw new Error("Malformed DingTalk binding response");
      }
      return {
        workspaceId: res.workspace_id,
        installationId: res.installation_id,
      };
    }
    case "wecom": {
      const res = await api.redeemWecomBindingToken(token);
      if (!res.workspace_id || !res.installation_id) {
        throw new Error("Malformed WeCom binding response");
      }
      return {
        workspaceId: res.workspace_id,
        installationId: res.installation_id,
      };
    }
    case "telegram": {
      const res = await api.redeemTelegramBindingToken(token);
      if (!res.workspace_id || !res.installation_id || !res.telegram_user_id) {
        throw new Error("Malformed Telegram binding response");
      }
      return {
        workspaceId: res.workspace_id,
        installationId: res.installation_id,
      };
    }
  }
}

function channelDisplayName(
  channel: ImBindingChannel,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (channel) {
    case "lark":
      return t("imBind.channels.lark");
    case "slack":
      return t("imBind.channels.slack");
    case "dingtalk":
      return t("imBind.channels.dingtalk");
    case "wecom":
      return t("imBind.channels.wecom");
    case "telegram":
      return t("imBind.channels.telegram");
  }
}

export function ImBindScreen({ channel }: { channel: ImBindingChannel }) {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = (
    Array.isArray(params.token) ? params.token[0] : params.token ?? ""
  ).trim();

  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.isLoading);
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);

  const [state, setState] = useState<RedeemState>({ kind: "idle" });
  const redeemedKeyRef = useRef<string | null>(null);
  const channelName = channelDisplayName(channel, t);

  const performRedeem = useCallback(
    async (rawToken: string) => {
      setState({ kind: "redeeming" });
      try {
        try {
          await loadApiBaseUrl();
        } catch {
          // Proceed with build default if SecureStore cannot be read.
        }
        const resp = await redeemByChannel(channel, rawToken);
        let matchedWorkspace: Workspace | null = null;
        try {
          const list = await qc.fetchQuery({
            ...workspaceListOptions(),
            staleTime: 0,
          });
          const target = resolveBoundWorkspaceTarget(resp.workspaceId, list);
          if (target.kind === "workspace") {
            matchedWorkspace = target.workspace;
            await setCurrentWorkspace(
              target.workspace.id,
              target.workspace.slug,
            );
          }
        } catch {
          // Binding succeeded; workspace list refresh is best-effort.
        }
        setState({
          kind: "done",
          workspaceId: resp.workspaceId,
          installationId: resp.installationId,
          workspace: matchedWorkspace,
        });
      } catch (err) {
        setState({
          kind: "error",
          reason: classifyImBindingError(err),
        });
      }
    },
    [channel, qc, setCurrentWorkspace],
  );

  useEffect(() => {
    if (!token) {
      setState({ kind: "error", reason: "missing_token" });
      return;
    }
    if (authLoading) return;
    if (!user) {
      setState({ kind: "needs-auth" });
      return;
    }
    const key = `${channel}:${user.id}:${token}`;
    if (redeemedKeyRef.current === key) return;
    redeemedKeyRef.current = key;
    void performRedeem(token);
  }, [channel, token, user, authLoading, performRedeem]);

  const handleOpenWorkspace = () => {
    if (state.kind === "done" && state.workspace) {
      router.replace(`/${state.workspace.slug}/inbox`);
      return;
    }
    router.replace("/select-workspace");
  };

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/select-workspace");
  };

  const handleRetry = () => {
    if (!token) return;
    redeemedKeyRef.current = null;
    void performRedeem(token);
  };

  const errorMessage = (reason: ImBindingErrorReason): string => {
    switch (reason) {
      case "missing_token":
        return t("imBind.error.missingToken", { channel: channelName });
      case "expired":
        return t("imBind.error.expired", { channel: channelName });
      case "already_bound":
        return t("imBind.error.alreadyBound", { channel: channelName });
      case "not_member":
        return t("imBind.error.notMember");
      case "network":
        return t("imBind.error.network");
      default:
        return t("imBind.error.unknown");
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow items-center justify-center px-6 py-8"
      >
        <Card className="w-full max-w-md p-6 gap-4 items-center">
          <MulticaLogo size={34} />
          <Text
            accessibilityRole="header"
            className="text-title font-semibold text-foreground text-center"
          >
            {t("imBind.pageTitle", { channel: channelName })}
          </Text>

          {state.kind === "idle" || state.kind === "redeeming" ? (
            <View className="items-center gap-3 py-2">
              <ActivityIndicator />
              <Text className="text-body text-muted-foreground text-center">
                {t("imBind.redeeming")}
              </Text>
            </View>
          ) : state.kind === "needs-auth" ? (
            <View className="w-full items-center gap-4">
              <Text className="text-body text-muted-foreground text-center">
                {t("imBind.needsAuthDescription", { channel: channelName })}
              </Text>
              <Button
                size="lg"
                className="w-full"
                onPress={() =>
                  router.push({
                    pathname: "/login",
                    params: { next: buildImBindNextPath(channel, token) },
                  })
                }
              >
                <Text>{t("imBind.signIn")}</Text>
              </Button>
            </View>
          ) : state.kind === "done" ? (
            <View className="w-full items-center gap-3">
              <Ionicons
                name="checkmark-circle"
                size={44}
                color={palette.success}
              />
              <Text className="text-title-sm font-semibold text-foreground text-center">
                {t("imBind.doneTitle")}
              </Text>
              <Text className="text-body text-muted-foreground text-center">
                {t("imBind.doneDescription", { channel: channelName })}
              </Text>
              {state.workspace ? (
                <Text className="text-caption font-medium text-foreground text-center">
                  {t("imBind.doneWorkspace", {
                    workspace: state.workspace.name,
                  })}
                </Text>
              ) : null}
              <Button
                size="lg"
                className="w-full mt-2"
                onPress={handleOpenWorkspace}
              >
                <Text>
                  {state.workspace
                    ? t("imBind.openWorkspace")
                    : t("imBind.goToWorkspaces")}
                </Text>
              </Button>
            </View>
          ) : (
            <View className="w-full items-center gap-3">
              <Ionicons
                name="alert-circle-outline"
                size={42}
                color={palette.destructive}
              />
              <Text className="text-title-sm font-semibold text-foreground text-center">
                {t("imBind.errorTitle")}
              </Text>
              <Text
                accessibilityLiveRegion="polite"
                className="text-body text-muted-foreground text-center"
              >
                {errorMessage(state.reason)}
              </Text>
              <Text className="text-caption text-muted-foreground/80 text-center">
                {t("imBind.errorAdminHint", { channel: channelName })}
              </Text>
              <View className="w-full gap-2 mt-2">
                {state.reason === "network" || state.reason === "unknown" ? (
                  <Button
                    size="lg"
                    className="w-full"
                    onPress={handleRetry}
                  >
                    <Text>{t("common.retry")}</Text>
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onPress={handleBack}
                >
                  <Text>{t("common.back")}</Text>
                </Button>
              </View>
            </View>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
