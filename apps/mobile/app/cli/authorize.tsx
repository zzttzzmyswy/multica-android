/**
 * Top-level CLI remote login authorization route (`/cli/authorize`) — mirrors
 * web `apps/web/app/cli/authorize/page.tsx` + `cli-remote-authorize-page.tsx`
 * (MUL-11130).
 *
 * Lives at ROOT (outside `(app)`) so a deep link from `multica login --remote`
 * arriving while signed out preserves `code_challenge` across
 * `/login?next=/cli/authorize?code_challenge=...` via `safeNextPath`, and waits
 * for `loadApiBaseUrl()` before hitting self-hosted deployments.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { MulticaLogo } from "@/components/brand/multica-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { clearDiskCache } from "@/data/disk-cache";
import { loadApiBaseUrl } from "@/data/server-config";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  buildCliAuthorizeNextPath,
  formatCliCodeExpiryMinutes,
  formatCliCountdown,
  isCliLoginLinkUsedError,
  isValidCliCodeChallenge,
} from "@/lib/cli-authorize";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

function readParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

function CliLinkNotice({
  title,
  description,
  backLabel,
  onBack,
}: {
  title: string;
  description: string;
  backLabel: string;
  onBack: () => void;
}) {
  return (
    <SafeAreaView className="flex-1 items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md items-center gap-3 p-5">
        <MulticaLogo size={36} />
        <Text className="text-title font-semibold text-foreground text-center">
          {title}
        </Text>
        <Text className="text-body text-muted-foreground text-center leading-5">
          {description}
        </Text>
        <Button variant="outline" className="mt-1" onPress={onBack}>
          <Text>{backLabel}</Text>
        </Button>
      </Card>
    </SafeAreaView>
  );
}

export default function CliAuthorizeRoute() {
  const rawParams = useLocalSearchParams<{
    code_challenge?: string | string[];
  }>();
  const codeChallenge = readParam(rawParams.code_challenge);

  const { t } = useTranslation();
  const palette = useThemePalette();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.isLoading);
  const logout = useAuthStore((s) => s.logout);
  const clearWorkspace = useWorkspaceStore((s) => s.clear);

  const [baseUrlReady, setBaseUrlReady] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [linkUsed, setLinkUsed] = useState(false);

  const returnPath = useMemo(
    () => buildCliAuthorizeNextPath(codeChallenge),
    [codeChallenge],
  );
  const challengeValid = useMemo(
    () => isValidCliCodeChallenge(codeChallenge),
    [codeChallenge],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await loadApiBaseUrl();
      } catch {
        // Fall back to default API base URL if SecureStore is unavailable.
      } finally {
        if (active) setBaseUrlReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Unauthenticated deep-link arrivals sign in first and return right here.
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace({
        pathname: "/login",
        params: { next: returnPath },
      });
    }
  }, [authLoading, user, returnPath]);

  // Live expiry countdown once a one-time code is issued.
  useEffect(() => {
    if (!code || remainingSeconds <= 0) return;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [code, remainingSeconds]);

  const navigateAway = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/select-workspace");
  };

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

  const handleAuthorize = async () => {
    if (submitting || !challengeValid) return;
    setSubmitting(true);
    setError(null);
    try {
      await loadApiBaseUrl().catch(() => {});
      const res = await api.createCliLoginCode(codeChallenge);
      if (!res.code) {
        throw new Error(t("cliAuthorize.authorizeFailed"));
      }
      setCode(res.code);
      setExpiresIn(res.expires_in);
      setRemainingSeconds(res.expires_in);
    } catch (err) {
      if (isCliLoginLinkUsedError(err)) {
        setLinkUsed(true);
        return;
      }
      setError(
        err instanceof Error && err.message
          ? err.message
          : t("cliAuthorize.authorizeFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  if (authLoading || !user || !baseUrlReady) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background p-6">
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  if (!challengeValid) {
    return (
      <CliLinkNotice
        title={t("cliAuthorize.invalidTitle")}
        description={t("cliAuthorize.invalidDescription")}
        backLabel={t("common.back")}
        onBack={navigateAway}
      />
    );
  }

  if (linkUsed) {
    return (
      <CliLinkNotice
        title={t("cliAuthorize.usedTitle")}
        description={t("cliAuthorize.usedDescription")}
        backLabel={t("common.back")}
        onBack={navigateAway}
      />
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow items-center justify-center px-5 py-6 gap-4"
      >
        <Card className="w-full max-w-md p-5 gap-5">
          {/* Header */}
          <View className="items-center gap-2">
            <View className="mb-1">
              <MulticaLogo size={40} />
            </View>
            <Text className="text-title font-semibold text-foreground text-center">
              {code ? t("cliAuthorize.codeTitle") : t("cliAuthorize.title")}
            </Text>
            {code ? (
              <Text className="text-caption text-muted-foreground text-center leading-5">
                {t("cliAuthorize.codeDescription", {
                  minutes: formatCliCodeExpiryMinutes(expiresIn),
                })}
              </Text>
            ) : (
              <View className="flex-row flex-wrap items-center justify-center gap-1.5">
                <Text className="text-caption text-muted-foreground">
                  {t("cliAuthorize.signedInAs", { email: user.email })}
                </Text>
                <Pressable
                  onPress={() => void handleSwitchAccount()}
                  accessibilityRole="button"
                >
                  <Text className="text-caption font-semibold text-brand">
                    {t("cliAuthorize.switchAccount")}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>

          {code ? (
            <View className="gap-3">
              <View className="flex-row items-center gap-2 rounded-xl border border-border bg-secondary p-3">
                <Text
                  selectable
                  className="min-w-0 flex-1 font-mono text-body font-medium text-foreground"
                >
                  {code}
                </Text>
                <Pressable
                  onPress={() => void handleCopy()}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t("cliAuthorize.copy")}
                  className="size-9 items-center justify-center rounded-lg active:bg-accent"
                >
                  <Ionicons
                    name={copied ? "checkmark-outline" : "copy-outline"}
                    size={18}
                    color={copied ? palette.success : palette.foreground}
                  />
                </Pressable>
              </View>

              <Button
                variant="outline"
                onPress={() => void handleCopy()}
              >
                <Ionicons
                  name={copied ? "checkmark-outline" : "copy-outline"}
                  size={15}
                  color={copied ? palette.success : palette.foreground}
                />
                <Text>
                  {copied ? t("cliAuthorize.copied") : t("cliAuthorize.copy")}
                </Text>
              </Button>

              {expiresIn > 0 ? (
                <Text className="text-center text-caption text-muted-foreground tabular-nums">
                  {remainingSeconds > 0
                    ? t("cliAuthorize.expiresCountdown", {
                        time: formatCliCountdown(remainingSeconds),
                      })
                    : t("cliAuthorize.codeExpired")}
                </Text>
              ) : null}

              {copyFailed ? (
                <Text className="text-center text-caption text-destructive">
                  {t("cliAuthorize.copyFailed")}
                </Text>
              ) : null}

              <Text className="text-center text-caption text-muted-foreground">
                {t("cliAuthorize.doNotShare")}
              </Text>

              <Button variant="ghost" onPress={navigateAway}>
                <Text>{t("common.done")}</Text>
              </Button>
            </View>
          ) : (
            <View className="gap-4">
              <View className="flex-row items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <Ionicons
                  name="warning-outline"
                  size={16}
                  color={palette.warning}
                  style={{ marginTop: 1 }}
                />
                <Text className="min-w-0 flex-1 text-caption text-foreground leading-5">
                  {t("cliAuthorize.phishingWarning")}
                </Text>
              </View>

              {error ? (
                <Text
                  accessibilityLiveRegion="polite"
                  className="text-center text-caption text-destructive"
                >
                  {error}
                </Text>
              ) : null}

              <View className="gap-2">
                <Button
                  size="lg"
                  disabled={submitting}
                  onPress={() => void handleAuthorize()}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : null}
                  <Text>
                    {submitting
                      ? t("cliAuthorize.authorizing")
                      : t("cliAuthorize.authorize")}
                  </Text>
                </Button>
                <Button
                  variant="ghost"
                  size="lg"
                  disabled={submitting}
                  onPress={navigateAway}
                >
                  <Text>{t("common.cancel")}</Text>
                </Button>
              </View>
            </View>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
