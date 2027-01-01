/**
 * Top-level OAuth 2.1 consent page (`/oauth/authorize`) — mirrors web
 * `apps/web/app/oauth/authorize/page.tsx` + `mcp-oauth-authorize-page.tsx`.
 *
 * Lives at ROOT (outside `(app)`) so a deep link arriving while signed out
 * preserves the full query string through `/login?next=/oauth/authorize?...`
 * via `safeNextPath`, and waits for `loadApiBaseUrl()` before querying custom
 * self-hosted deployments.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { McpOAuthClientInfo, Workspace } from "@multica/core/types";
import { MulticaLogo } from "@/components/brand/multica-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { clearDiskCache } from "@/data/disk-cache";
import { loadApiBaseUrl } from "@/data/server-config";
import { useWorkspaceStore } from "@/data/workspace-store";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useAuthorizeMcpOAuth } from "@/data/mutations/multica-mcp";
import {
  buildMcpOAuthDenyRedirectUrl,
  buildMcpOAuthNextPath,
  initialMcpOAuthAccess,
  isSafeOAuthRedirectUrl,
  mcpClientInitials,
  validateMcpOAuthParams,
  type McpAccess,
  type McpOAuthAuthorizeParams,
} from "@/lib/multica-mcp";
import { sortWorkspacesByPin } from "@/lib/workspace-pin-sort";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

function readParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

export default function McpOAuthAuthorizeRoute() {
  const rawParams = useLocalSearchParams<{
    client_id?: string | string[];
    redirect_uri?: string | string[];
    response_type?: string | string[];
    code_challenge?: string | string[];
    code_challenge_method?: string | string[];
    state?: string | string[];
    scope?: string | string[];
    resource?: string | string[];
  }>();

  const params: McpOAuthAuthorizeParams = useMemo(
    () => ({
      clientId: readParam(rawParams.client_id),
      redirectUri: readParam(rawParams.redirect_uri),
      responseType: readParam(rawParams.response_type),
      codeChallenge: readParam(rawParams.code_challenge),
      codeChallengeMethod: readParam(rawParams.code_challenge_method),
      state: readParam(rawParams.state),
      scope: readParam(rawParams.scope),
      resource: readParam(rawParams.resource),
    }),
    [
      rawParams.client_id,
      rawParams.redirect_uri,
      rawParams.response_type,
      rawParams.code_challenge,
      rawParams.code_challenge_method,
      rawParams.state,
      rawParams.scope,
      rawParams.resource,
    ],
  );

  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.isLoading);
  const logout = useAuthStore((s) => s.logout);
  const clearWorkspace = useWorkspaceStore((s) => s.clear);

  const returnPath = useMemo(() => buildMcpOAuthNextPath(params), [params]);

  const { data: rawWorkspaces = [], isLoading: workspacesLoading } = useQuery({
    ...workspaceListOptions(),
    enabled: Boolean(user),
  });
  const workspaces = useMemo(
    () => sortWorkspacesByPin(rawWorkspaces),
    [rawWorkspaces],
  );

  const authorizeMutation = useAuthorizeMcpOAuth();
  const [clientInfo, setClientInfo] = useState<McpOAuthClientInfo | null>(null);
  const [clientLoading, setClientLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState("");
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [access, setAccess] = useState<McpAccess>("rw");
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Redirect unauthenticated visitors to sign in and return here automatically.
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace({
        pathname: "/login",
        params: { next: returnPath },
      });
    }
  }, [authLoading, user, returnPath]);

  const paramError = useMemo(() => validateMcpOAuthParams(params), [params]);

  useEffect(() => {
    if (authLoading || !user) return;
    if (paramError) {
      setClientLoading(false);
      setLoadError(
        paramError === "missing_params"
          ? t("mcpOAuth.errors.missingParams")
          : paramError === "unsupported_response_type"
            ? t("mcpOAuth.errors.unsupportedResponseType")
            : t("mcpOAuth.errors.pkceRequired"),
      );
      return;
    }

    let cancelled = false;
    setClientLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        await loadApiBaseUrl();
      } catch {
        // Proceed with default API base URL if SecureStore is unavailable.
      }
      if (cancelled) return;
      try {
        const info = await api.getMcpOAuthClientInfo({
          client_id: params.clientId,
          redirect_uri: params.redirectUri,
          resource: params.resource || undefined,
          scope: params.scope || undefined,
        });
        if (cancelled) return;
        setClientInfo(info);
        setAccess(initialMcpOAuthAccess(info.requested_scopes));
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error && err.message
            ? err.message
            : t("mcpOAuth.errors.loadFailed"),
        );
      } finally {
        if (!cancelled) setClientLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- avoid refetching on locale change
  }, [authLoading, user, paramError, params]);

  const lockedWorkspace: Workspace | null = useMemo(() => {
    if (!clientInfo?.locked_workspace_slug) return null;
    const target = clientInfo.locked_workspace_slug.toLowerCase();
    return workspaces.find((ws) => ws.slug.toLowerCase() === target) ?? null;
  }, [clientInfo?.locked_workspace_slug, workspaces]);

  useEffect(() => {
    if (lockedWorkspace) {
      setSelectedWorkspaceId(lockedWorkspace.id);
      return;
    }
    if (workspaces.length > 0 && !selectedWorkspaceId) {
      setSelectedWorkspaceId(workspaces[0].id);
    }
  }, [lockedWorkspace, workspaces, selectedWorkspaceId]);

  const selectedWorkspace =
    lockedWorkspace ??
    workspaces.find((ws) => ws.id === selectedWorkspaceId) ??
    null;

  const lockedMissing =
    Boolean(clientInfo?.locked_workspace_slug) &&
    !workspacesLoading &&
    !lockedWorkspace;

  const handleSwitchAccount = async () => {
    await clearWorkspace();
    await logout();
    clearDiskCache();
    qc.clear();
    router.replace({
      pathname: "/login",
      params: { next: returnPath },
    });
  };

  const openCallbackUrl = async (url: string) => {
    if (!isSafeOAuthRedirectUrl(url)) {
      setSubmitError(t("mcpOAuth.errors.unsafeRedirect"));
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        t("mcpOAuth.errors.title"),
        t("mcpOAuth.errors.redirectOpenFailed"),
      );
    }
  };

  const handleApprove = async () => {
    const effectiveWorkspaceId = lockedWorkspace?.id ?? selectedWorkspaceId;
    if (!clientInfo || !effectiveWorkspaceId || authorizeMutation.isPending) {
      return;
    }
    setSubmitError(null);
    try {
      const res = await authorizeMutation.mutateAsync({
        client_id: clientInfo.client_id,
        redirect_uri: clientInfo.redirect_uri,
        code_challenge: params.codeChallenge,
        code_challenge_method: params.codeChallengeMethod,
        state: params.state || undefined,
        workspace_id: effectiveWorkspaceId,
        access,
        resource: params.resource || undefined,
      });
      await openCallbackUrl(res.redirect_to);
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : t("mcpOAuth.errors.authorizeFailed"),
      );
    }
  };

  const handleDeny = () => {
    if (authorizeMutation.isPending) return;
    const denyUrl = clientInfo
      ? buildMcpOAuthDenyRedirectUrl(clientInfo.redirect_uri, params.state)
      : null;
    if (denyUrl) {
      void openCallbackUrl(denyUrl);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/select-workspace");
  };

  if (authLoading || !user || clientLoading || workspacesLoading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background p-6">
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  if (loadError || !clientInfo) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md p-5 items-center gap-3">
          <MulticaLogo size={36} />
          <Text className="text-title font-semibold text-foreground text-center">
            {t("mcpOAuth.errors.title")}
          </Text>
          <Text className="text-body text-muted-foreground text-center">
            {loadError ?? t("mcpOAuth.errors.loadFailed")}
          </Text>
          <Button
            variant="outline"
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace("/select-workspace");
            }}
          >
            <Text>{t("common.back")}</Text>
          </Button>
        </Card>
      </SafeAreaView>
    );
  }

  const effectiveWorkspaceId = lockedWorkspace?.id ?? selectedWorkspaceId;
  const canApprove =
    Boolean(effectiveWorkspaceId) &&
    !lockedMissing &&
    !authorizeMutation.isPending;

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow items-center justify-center px-5 py-6 gap-4"
      >
        <Card className="w-full max-w-md p-5 gap-5">
          {/* Header */}
          <View className="items-center gap-2">
            <View className="flex-row items-center gap-3 mb-1">
              <View className="size-10 items-center justify-center rounded-xl border border-border bg-secondary">
                <Text className="text-body font-semibold text-foreground">
                  {mcpClientInitials(clientInfo.client_name)}
                </Text>
              </View>
              <Ionicons
                name="swap-horizontal"
                size={18}
                color={palette.mutedForeground}
              />
              <MulticaLogo size={36} />
            </View>
            <Text className="text-title font-semibold text-foreground text-center">
              {t("mcpOAuth.title", { client: clientInfo.client_name })}
            </Text>
            <View className="flex-row flex-wrap items-center justify-center gap-1.5">
              <Text className="text-caption text-muted-foreground">
                {t("mcpOAuth.signedInAs", { email: user.email })}
              </Text>
              <Pressable
                onPress={() => void handleSwitchAccount()}
                accessibilityRole="button"
              >
                <Text className="text-caption font-semibold text-brand">
                  {t("mcpOAuth.switchAccount")}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Workspace */}
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-caption font-medium text-muted-foreground">
                {t("mcpOAuth.workspaceLabel")}
              </Text>
              <Text className="text-micro text-muted-foreground">
                {t("mcpOAuth.singleWorkspaceHint")}
              </Text>
            </View>

            {lockedWorkspace ? (
              <View className="flex-row items-center justify-between gap-2 rounded-xl border border-border bg-secondary px-3 py-2.5">
                <View className="min-w-0 flex-1">
                  <Text
                    numberOfLines={1}
                    className="text-body font-medium text-foreground"
                  >
                    {lockedWorkspace.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="font-mono text-micro text-muted-foreground"
                  >
                    {`/w/${lockedWorkspace.slug}/mcp`}
                  </Text>
                </View>
                <View className="flex-row items-center gap-1">
                  <Ionicons
                    name="lock-closed-outline"
                    size={13}
                    color={palette.mutedForeground}
                  />
                  <Text className="text-micro text-muted-foreground">
                    {t("mcpOAuth.workspaceLocked")}
                  </Text>
                </View>
              </View>
            ) : lockedMissing ? (
              <View className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5">
                <Text className="text-caption text-destructive">
                  {t("mcpOAuth.errors.workspaceInaccessible", {
                    slug: clientInfo.locked_workspace_slug,
                  })}
                </Text>
              </View>
            ) : workspaces.length === 0 ? (
              <View className="rounded-xl border border-border bg-secondary px-3 py-2.5">
                <Text className="text-caption text-muted-foreground">
                  {t("mcpOAuth.errors.noWorkspaces")}
                </Text>
              </View>
            ) : (
              <Pressable
                onPress={() => setWorkspacePickerOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={t("mcpOAuth.workspaceLabel")}
                className="min-h-12 flex-row items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 active:bg-secondary"
              >
                <View className="min-w-0 flex-1">
                  <Text
                    numberOfLines={1}
                    className="text-body font-medium text-foreground"
                  >
                    {selectedWorkspace?.name ?? "—"}
                  </Text>
                  {selectedWorkspace ? (
                    <Text className="text-micro text-muted-foreground">
                      /{selectedWorkspace.slug}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name="chevron-down"
                  size={16}
                  color={palette.mutedForeground}
                />
              </Pressable>
            )}
          </View>

          {/* Permission */}
          <View className="gap-1.5">
            <Text className="text-caption font-medium text-muted-foreground">
              {t("mcpOAuth.accessLabel")}
            </Text>
            <View className="flex-row gap-2">
              {(["rw", "ro"] as const).map((option) => {
                const selected = access === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => setAccess(option)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    className={cn(
                      "flex-1 rounded-xl border p-3 gap-1",
                      selected
                        ? "border-foreground bg-secondary/70"
                        : "border-border bg-card",
                    )}
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-label font-semibold text-foreground">
                        {option === "rw"
                          ? t("mcpOAuth.access.rw.title")
                          : t("mcpOAuth.access.ro.title")}
                      </Text>
                      <Ionicons
                        name={
                          selected
                            ? "radio-button-on"
                            : "radio-button-off"
                        }
                        size={16}
                        color={
                          selected
                            ? palette.foreground
                            : palette.mutedForeground
                        }
                      />
                    </View>
                    <Text className="text-micro leading-4 text-muted-foreground">
                      {option === "rw"
                        ? t("mcpOAuth.access.rw.description")
                        : t("mcpOAuth.access.ro.description")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Security boundaries */}
          <View className="border-t border-border pt-3 gap-2">
            <View className="flex-row items-start gap-2">
              <Ionicons
                name="checkmark-circle-outline"
                size={15}
                color={palette.success}
              />
              <Text className="flex-1 text-caption text-muted-foreground">
                {t("mcpOAuth.boundaries.inheritsAcl")}
              </Text>
            </View>
            <View className="flex-row items-start gap-2">
              <Ionicons
                name="shield-checkmark-outline"
                size={15}
                color={palette.mutedForeground}
              />
              <Text className="flex-1 text-caption text-muted-foreground">
                {t("mcpOAuth.boundaries.restrictedRoutes")}
              </Text>
            </View>
          </View>

          {/* Redirect preview */}
          <View className="rounded-xl border border-border bg-secondary/60 px-3 py-2.5 gap-0.5">
            <Text className="text-micro text-muted-foreground">
              {t("mcpOAuth.redirectLabel")}
            </Text>
            <Text className="font-mono text-caption font-medium text-foreground">
              {clientInfo.redirect_host || clientInfo.redirect_uri}
            </Text>
          </View>

          {submitError ? (
            <Text
              accessibilityLiveRegion="polite"
              className="text-caption text-destructive text-center"
            >
              {submitError}
            </Text>
          ) : null}

          <View className="gap-2">
            <Button
              size="lg"
              disabled={!canApprove}
              onPress={() => void handleApprove()}
            >
              {authorizeMutation.isPending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : null}
              <Text>
                {authorizeMutation.isPending
                  ? t("mcpOAuth.authorizing")
                  : t("mcpOAuth.allow")}
              </Text>
            </Button>
            <Button
              variant="ghost"
              size="lg"
              disabled={authorizeMutation.isPending}
              onPress={handleDeny}
            >
              <Text>{t("mcpOAuth.cancel")}</Text>
            </Button>
          </View>
        </Card>

        <Text className="text-caption text-muted-foreground text-center px-4">
          {t("mcpOAuth.footerNote")}
        </Text>
      </ScrollView>

      <PickerSheet
        visible={workspacePickerOpen}
        onClose={() => setWorkspacePickerOpen(false)}
        title={t("mcpOAuth.workspaceLabel")}
      >
        <ScrollView className="max-h-96 px-4 pb-4">
          {workspaces.map((ws) => {
            const selected = ws.id === selectedWorkspaceId;
            return (
              <Pressable
                key={ws.id}
                onPress={() => {
                  setSelectedWorkspaceId(ws.id);
                  setWorkspacePickerOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                className="flex-row items-center justify-between py-3 px-2 rounded-lg active:bg-secondary"
              >
                <View className="min-w-0 flex-1">
                  <Text className="text-body font-medium text-foreground">
                    {ws.name}
                  </Text>
                  <Text className="text-caption text-muted-foreground">
                    /{ws.slug}
                  </Text>
                </View>
                {selected ? (
                  <Ionicons name="checkmark" size={18} color={palette.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </PickerSheet>
    </SafeAreaView>
  );
}
