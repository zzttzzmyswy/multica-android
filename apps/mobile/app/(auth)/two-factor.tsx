/**
 * Second step of sign-in for accounts with two-step verification enabled
 * (`POST /auth/two-factor`, MUL-11964).
 *
 * Reads the sensitive challenge token from the in-memory
 * `useTwoFactorChallengeStore` (never from URL params) and clears it when
 * leaving the screen, expiring, or completing sign-in.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useNavigation } from "expo-router";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { TwoFactorCodeMethod } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import type { OtpInputRef } from "@/components/ui/otp-input";
import { MulticaLogo } from "@/components/brand/multica-logo";
import { ServerUnreachableNotice } from "@/components/ui/server-unreachable-notice";
import {
  availableCodeMethods,
  isTwoFactorCodeReady,
  prepareTwoFactorCode,
  TwoFactorCodeInput,
  TwoFactorMethodToggle,
} from "@/components/auth/two-factor-code-input";
import { useAuthStore } from "@/data/auth-store";
import {
  useTwoFactorChallengeStore,
  type PendingTwoFactorChallenge,
} from "@/data/stores/two-factor-challenge-store";
import {
  getDisplayBaseUrl,
  getServerResetTarget,
  hasCustomApiBaseUrl,
  resetApiBaseUrl,
} from "@/data/server-config";
import { isConnectionError } from "@/lib/auth-error";
import { keyboardBehavior } from "@/lib/keyboard";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { getIntlLocale } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n/react";
import {
  classifyTwoFactorError,
  formatTwoFactorFailureMessage,
  retryAfterCooldownSeconds,
} from "@/lib/two-factor-errors";

export default function TwoFactorSignInScreen() {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);
  const palette = useThemePalette();
  const navigation = useNavigation();
  const verifyTwoFactorLogin = useAuthStore((s) => s.verifyTwoFactorLogin);

  // Snapshot the in-memory challenge on mount so clearing the store on success
  // or navigation never flashes a missing-challenge state mid-transition.
  const storePending = useTwoFactorChallengeStore((s) => s.pending);
  const [snapshot] = useState<PendingTwoFactorChallenge | null>(
    () => storePending,
  );
  const activeChallenge = storePending ?? snapshot;

  const offeredMethods = useMemo(
    () => availableCodeMethods(activeChallenge?.methods ?? []),
    [activeChallenge?.methods],
  );
  const serverMethods = activeChallenge?.methods ?? [];
  const hasPasskey = serverMethods.includes("passkey");
  const passkeyOutOfReach =
    hasPasskey && !offeredMethods.includes("totp");

  const [chosenMethod, setChosenMethod] = useState<TwoFactorCodeMethod | null>(
    () => offeredMethods[0] ?? null,
  );
  const method: TwoFactorCodeMethod | null =
    chosenMethod && offeredMethods.includes(chosenMethod)
      ? chosenMethod
      : (offeredMethods[0] ?? null);

  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [failedServer, setFailedServer] = useState<string | null>(null);

  const otpRef = useRef<OtpInputRef>(null);
  const actionPending = useRef(false);
  const busy = submitting || switching;

  // Wipe the sensitive challenge token whenever this screen is actually left
  // (back button, swipe-back, or redirect). `beforeRemove` is immune to React
  // StrictMode's dev-only double-mount cleanup.
  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", () => {
      useTwoFactorChallengeStore.getState().clear();
    });
    return unsubscribe;
  }, [navigation]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const backToLogin = () => {
    useTwoFactorChallengeStore.getState().clear();
    router.replace("/(auth)/login");
  };

  const onResetServer = async (expected: string) => {
    if (actionPending.current || !getServerResetTarget(expected)) return;
    actionPending.current = true;
    setSwitching(true);
    try {
      if (await resetApiBaseUrl(expected)) {
        backToLogin();
      }
    } catch {
      setError(t("login.serverResetFailed"));
    } finally {
      actionPending.current = false;
      setSwitching(false);
    }
  };

  const submit = async (rawCode: string) => {
    if (
      !activeChallenge ||
      !method ||
      actionPending.current ||
      cooldown > 0 ||
      !isTwoFactorCodeReady(method, rawCode)
    ) {
      return;
    }
    const prepared = prepareTwoFactorCode(method, rawCode);
    const serverAtSubmit = hasCustomApiBaseUrl() ? getDisplayBaseUrl() : null;
    actionPending.current = true;
    void Haptics.selectionAsync();
    setSubmitting(true);
    setError(null);
    setFailedServer(null);

    try {
      await verifyTwoFactorLogin({
        challenge: activeChallenge.challenge,
        method,
        code: prepared,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(activeChallenge.next ?? "/");
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (isConnectionError(err)) {
        setError(t("auth.networkError"));
        if (serverAtSubmit && serverAtSubmit === getDisplayBaseUrl()) {
          setFailedServer(serverAtSubmit);
        }
        return;
      }

      const failure = classifyTwoFactorError(err);
      if (failure.kind === "challenge_expired") {
        useTwoFactorChallengeStore.getState().clear();
        setExpired(true);
        setError(t("twoFactor.error.challengeExpired"));
        otpRef.current?.clear();
        setCode("");
        return;
      }

      if (failure.kind === "rate_limited") {
        const secs = retryAfterCooldownSeconds(failure.retryAfterMs, 0);
        if (secs > 0) setCooldown(secs);
        setError(
          formatTwoFactorFailureMessage(failure, t, intlLocale, {
            context: "login",
          }),
        );
        otpRef.current?.clear();
        setCode("");
        return;
      }

      setError(
        formatTwoFactorFailureMessage(failure, t, intlLocale, {
          context: "login",
        }),
      );
      if (failure.kind === "invalid_code") {
        otpRef.current?.clear();
        setCode("");
      }
    } finally {
      actionPending.current = false;
      setSubmitting(false);
    }
  };

  const handleMethodChange = (nextMethod: TwoFactorCodeMethod) => {
    setChosenMethod(nextMethod);
    otpRef.current?.clear();
    setCode("");
    setError(null);
  };

  const description = !activeChallenge || expired
    ? t("twoFactor.error.challengeExpired")
    : passkeyOutOfReach
      ? method === "recovery_code"
        ? t("twoFactor.login.passkeyOutOfReach")
        : t("twoFactor.login.passkeyBrowserOnly")
      : method === null
        ? t("twoFactor.login.unsupported")
        : method === "totp"
          ? t("twoFactor.login.totpDescription")
          : t("twoFactor.login.recoveryDescription");

  const canSubmit =
    !!activeChallenge &&
    !expired &&
    method !== null &&
    !busy &&
    cooldown === 0 &&
    isTwoFactorCodeReady(method, code);

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView className="flex-1" behavior={keyboardBehavior}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="grow justify-center px-6 py-5 gap-6"
          keyboardShouldPersistTaps="handled"
        >
          <View className="items-center gap-3">
            <MulticaLogo size={32} />
            <View className="items-center gap-1.5">
              <Text className="text-display-sm font-semibold text-foreground text-center">
                {t("twoFactor.login.title")}
              </Text>
              <Text className="text-body text-muted-foreground text-center">
                {description}
              </Text>
              {activeChallenge?.email ? (
                <Text className="text-caption text-muted-foreground text-center">
                  {activeChallenge.email}
                </Text>
              ) : null}
            </View>
          </View>

          {!activeChallenge || expired || method === null ? (
            <View className="gap-4">
              <View className="flex-row items-start gap-3 rounded-xl border border-border bg-card p-4">
                <Ionicons
                  name={
                    !activeChallenge || expired
                      ? "time-outline"
                      : "key-outline"
                  }
                  size={20}
                  color={palette.mutedForeground}
                />
                <Text className="flex-1 text-body text-muted-foreground">
                  {!activeChallenge || expired
                    ? t("twoFactor.login.restartHint")
                    : passkeyOutOfReach
                      ? t("twoFactor.login.passkeyDesktopHint")
                      : t("twoFactor.login.unsupported")}
                </Text>
              </View>
              <Button size="lg" onPress={backToLogin}>
                <Text>{t("twoFactor.login.backToLogin")}</Text>
              </Button>
            </View>
          ) : (
            <>
              <View className="gap-3 items-center">
                <TwoFactorCodeInput
                  method={method}
                  code={code}
                  onChangeCode={(next) => {
                    setCode(next);
                    if (error) setError(null);
                  }}
                  onCompleteTotp={(digits) => {
                    void submit(digits);
                  }}
                  onSubmitRecovery={() => {
                    void submit(code);
                  }}
                  disabled={busy || cooldown > 0}
                  invalid={Boolean(error)}
                  autoFocus
                  otpRef={otpRef}
                />

                {error ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    className="text-body text-destructive text-center"
                  >
                    {error}
                  </Text>
                ) : null}

                {cooldown > 0 ? (
                  <Text className="text-caption text-muted-foreground text-center tabular-nums">
                    {t("twoFactor.login.cooldownRemaining", {
                      seconds: cooldown,
                    })}
                  </Text>
                ) : null}

                {error &&
                failedServer &&
                failedServer === getDisplayBaseUrl() ? (
                  <ServerUnreachableNotice
                    failedBaseUrl={failedServer}
                    defaultUrl={getServerResetTarget(failedServer)}
                    switching={switching}
                    disabled={busy}
                    onSwitch={() => void onResetServer(failedServer)}
                  />
                ) : null}
              </View>

              <View className="gap-3">
                <Button
                  size="lg"
                  disabled={!canSubmit}
                  onPress={() => void submit(code)}
                >
                  <Text>
                    {submitting
                      ? t("twoFactor.login.verifying")
                      : t("twoFactor.login.verify")}
                  </Text>
                </Button>

                <TwoFactorMethodToggle
                  methods={offeredMethods}
                  method={method}
                  onChangeMethod={handleMethodChange}
                  disabled={busy}
                />

                <Button variant="ghost" disabled={busy} onPress={backToLogin}>
                  <Text>{t("twoFactor.login.backToLogin")}</Text>
                </Button>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
