/**
 * Account Security subscreen — two-step verification (2FA) management
 * (`GET /api/me/two-factor`, TOTP setup/remove, recovery codes, Passkeys
 * rename/remove, and disable 2FA; MUL-11964).
 *
 * Mirrors web `packages/views/settings/components/two-factor-section.tsx` and
 * `two-factor-dialogs.tsx`, adapted to native Android/iOS push-screen + Modal
 * patterns (one-shot secrets and recovery codes stay strictly in component
 * memory and never enter navigation/URL state).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  TwoFactorCodeMethod,
  TwoFactorPasskey,
  TwoFactorSetupAuthorization,
  TwoFactorTotpSetup,
  TwoFactorVerification,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { OtpInput, type OtpInputRef } from "@/components/ui/otp-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  isTwoFactorCodeReady,
  prepareTwoFactorCode,
  TwoFactorCodeInput,
  TwoFactorMethodToggle,
} from "@/components/auth/two-factor-code-input";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { twoFactorStatusOptions } from "@/data/queries/two-factor";
import {
  useConfirmTwoFactorTotp,
  useDisableTwoFactor,
  useRegenerateTwoFactorRecoveryCodes,
  useRemoveTwoFactorPasskey,
  useRemoveTwoFactorTotp,
  useRenameTwoFactorPasskey,
  useSendTwoFactorEmailCode,
  useSetupTwoFactorTotp,
} from "@/data/mutations/two-factor";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { getIntlLocale } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n/react";
import {
  formatRecoveryCodesForCopy,
  formatTotpSecret,
  normalizeTotpCode,
  sanitizeOtpAuthUrl,
  TOTP_CODE_LENGTH,
} from "@/lib/totp-format";
import {
  classifyTwoFactorError,
  formatTwoFactorFailureMessage,
  retryAfterCooldownSeconds,
} from "@/lib/two-factor-errors";
import { cn } from "@/lib/utils";

const LOW_RECOVERY_CODES = 2;
const EMAIL_RESEND_SECONDS = 60;
const PASSKEY_NAME_MAX = 64;

type ConfirmAction =
  | { kind: "regenerate" }
  | { kind: "disable" }
  | { kind: "remove_totp" }
  | { kind: "remove_passkey"; passkey: TwoFactorPasskey };

type ActiveModal =
  | { kind: "none" }
  | {
      kind: "setup_totp";
      session: number;
      enabledAtOpen: boolean;
      proofMethods: readonly TwoFactorCodeMethod[];
    }
  | {
      kind: "confirm";
      session: number;
      action: ConfirmAction;
      proofMethods: readonly TwoFactorCodeMethod[];
    }
  | {
      kind: "rename_passkey";
      session: number;
      passkey: TwoFactorPasskey;
    };

function formatMediumDate(value: string | null, intlLocale: string): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium" }).format(
    parsed,
  );
}

export default function SecuritySettingsScreen() {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);
  const palette = useThemePalette();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? "";
  const currentSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);

  const { data: status, isLoading, error, refetch, isRefetching } = useQuery({
    ...twoFactorStatusOptions(userId),
    enabled: Boolean(userId),
  });

  const [modal, setModal] = useState<ActiveModal>({ kind: "none" });
  const sessionCounter = useRef(0);

  const enabled = status?.enabled ?? false;
  const passkeys = status?.passkeys ?? [];
  const passkeysAvailable = status?.passkeys_available ?? false;
  const totpAvailable = status?.totp_available ?? false;
  const totpEnabled = status?.totp_enabled ?? false;
  const totpUsable = totpEnabled && totpAvailable;
  const remaining = status?.recovery_codes_remaining ?? 0;
  const lowRecoveryCodes = enabled && remaining <= LOW_RECOVERY_CODES;

  const proofMethods = useMemo<readonly TwoFactorCodeMethod[]>(
    () => (totpUsable ? ["totp", "recovery_code"] : ["recovery_code"]),
    [totpUsable],
  );

  const canRemovePasskey = totpUsable || passkeys.length > 1;
  const canRemoveTotp = passkeys.length > 0;

  const openSetupTotp = () => {
    sessionCounter.current += 1;
    setModal({
      kind: "setup_totp",
      session: sessionCounter.current,
      enabledAtOpen: enabled,
      proofMethods,
    });
  };

  const openConfirm = (action: ConfirmAction) => {
    sessionCounter.current += 1;
    setModal({
      kind: "confirm",
      session: sessionCounter.current,
      action,
      proofMethods,
    });
  };

  const openRenamePasskey = (passkey: TwoFactorPasskey) => {
    sessionCounter.current += 1;
    setModal({
      kind: "rename_passkey",
      session: sessionCounter.current,
      passkey,
    });
  };

  const closeModal = () => setModal({ kind: "none" });

  const enabledSinceLabel = (() => {
    const formatted = formatMediumDate(status?.enabled_at ?? null, intlLocale);
    return formatted
      ? t("twoFactor.settings.onSince", { date: formatted })
      : t("twoFactor.settings.on");
  })();

  const totpSinceLabel = (() => {
    if (!totpUsable) return t("twoFactor.settings.authenticatorUnavailable");
    const formatted = formatMediumDate(
      status?.totp_enabled_at ?? status?.enabled_at ?? null,
      intlLocale,
    );
    return formatted
      ? t("twoFactor.settings.onSince", { date: formatted })
      : t("twoFactor.settings.on");
  })();

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-5 px-4 pt-4 pb-10"
      refreshControl={
        <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />
      }
    >
      {isLoading ? (
        <View className="gap-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </View>
      ) : error ? (
        <View className="rounded-2xl border border-border bg-card p-4 gap-3">
          <Text className="text-body text-destructive">
            {t("twoFactor.settings.loadFailed")}
          </Text>
          <Button variant="outline" onPress={() => void refetch()}>
            <Text>{t("workspace.retry")}</Text>
          </Button>
        </View>
      ) : !status?.available ? (
        <View className="rounded-2xl border border-border bg-card p-4 gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons
              name="shield-outline"
              size={20}
              color={palette.mutedForeground}
            />
            <Text className="text-title-sm font-semibold text-foreground">
              {t("twoFactor.settings.unavailableTitle")}
            </Text>
          </View>
          <Text className="text-body text-muted-foreground">
            {t("twoFactor.settings.unavailableDescription")}
          </Text>
        </View>
      ) : (
        <>
          {/* Status overview card */}
          <View className="rounded-2xl border border-border/70 bg-card p-4 gap-3">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-row items-center gap-3 flex-1 min-w-0">
                <View
                  className={cn(
                    "size-10 shrink-0 items-center justify-center rounded-xl",
                    enabled ? "bg-success/15" : "bg-secondary",
                  )}
                >
                  <Ionicons
                    name={
                      enabled
                        ? "shield-checkmark-outline"
                        : "shield-outline"
                    }
                    size={22}
                    color={enabled ? palette.success : palette.mutedForeground}
                  />
                </View>
                <View className="flex-1 min-w-0">
                  <Text className="text-title-sm font-semibold text-foreground">
                    {t("twoFactor.settings.title")}
                  </Text>
                  <Text className="text-caption text-muted-foreground mt-0.5">
                    {enabled
                      ? enabledSinceLabel
                      : t("twoFactor.settings.offDescription")}
                  </Text>
                </View>
              </View>
              <View
                className={cn(
                  "flex-row items-center gap-1.5 rounded-full px-2.5 py-1",
                  enabled ? "bg-success/15" : "bg-secondary",
                )}
              >
                <View
                  className={cn(
                    "size-2 rounded-full",
                    enabled ? "bg-success" : "bg-muted-foreground",
                  )}
                />
                <Text
                  className={cn(
                    "text-caption font-semibold",
                    enabled ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {enabled
                    ? t("twoFactor.settings.on")
                    : t("twoFactor.settings.off")}
                </Text>
              </View>
            </View>

            {lowRecoveryCodes ? (
              <View className="rounded-xl border border-warning/40 bg-warning/10 p-3 gap-2.5">
                <View className="flex-row items-start gap-2">
                  <Ionicons
                    name="warning-outline"
                    size={18}
                    color={palette.warning}
                  />
                  <View className="flex-1 gap-0.5">
                    <Text className="text-body font-medium text-foreground">
                      {t("twoFactor.settings.recoveryLowTitle", {
                        count: remaining,
                      })}
                    </Text>
                    <Text className="text-caption text-muted-foreground">
                      {t("twoFactor.settings.recoveryLow")}
                    </Text>
                  </View>
                </View>
                <Button
                  size="sm"
                  onPress={() => openConfirm({ kind: "regenerate" })}
                >
                  <Text>{t("twoFactor.settings.regenerate")}</Text>
                </Button>
              </View>
            ) : null}
          </View>

          {/* Authenticator app (TOTP) section */}
          {totpEnabled || totpAvailable ? (
            <SectionBlock title={t("twoFactor.settings.authenticatorLabel")}>
              <View className="p-4 gap-3">
                <View className="flex-row items-center gap-3">
                  <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
                    <Ionicons
                      name="phone-portrait-outline"
                      size={18}
                      color={palette.mutedForeground}
                    />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text className="text-title-sm font-medium text-foreground">
                      {t("twoFactor.settings.authenticatorLabel")}
                    </Text>
                    <Text className="text-caption text-muted-foreground mt-0.5">
                      {totpEnabled
                        ? totpSinceLabel
                        : enabled
                          ? t("twoFactor.settings.notSetUp")
                          : t("twoFactor.settings.offDescription")}
                    </Text>
                  </View>
                </View>

                {totpEnabled ? (
                  canRemoveTotp ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-destructive/40"
                      onPress={() => openConfirm({ kind: "remove_totp" })}
                    >
                      <Text className="text-destructive">
                        {t("twoFactor.settings.removeAuthenticator")}
                      </Text>
                    </Button>
                  ) : null
                ) : (
                  <Button
                    variant={enabled ? "outline" : "default"}
                    size="sm"
                    onPress={openSetupTotp}
                  >
                    <Text>
                      {enabled
                        ? t("twoFactor.settings.setUp")
                        : t("twoFactor.settings.turnOn")}
                    </Text>
                  </Button>
                )}
              </View>
            </SectionBlock>
          ) : null}

          {/* Recovery codes section */}
          {enabled ? (
            <SectionBlock title={t("twoFactor.settings.recoveryLabel")}>
              <View className="p-4 gap-3">
                <View className="flex-row items-center gap-3">
                  <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
                    <Ionicons
                      name="document-text-outline"
                      size={18}
                      color={palette.mutedForeground}
                    />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text className="text-title-sm font-medium text-foreground">
                      {t("twoFactor.settings.recoveryLabel")}
                    </Text>
                    <Text className="text-caption text-muted-foreground mt-0.5 tabular-nums">
                      {t("twoFactor.settings.recoveryRemaining", {
                        count: remaining,
                      })}
                    </Text>
                  </View>
                  <Button
                    size="sm"
                    variant={lowRecoveryCodes ? "default" : "outline"}
                    onPress={() => openConfirm({ kind: "regenerate" })}
                  >
                    <Text>{t("twoFactor.settings.regenerate")}</Text>
                  </Button>
                </View>
              </View>
            </SectionBlock>
          ) : null}

          {/* Passkeys section */}
          {passkeysAvailable || passkeys.length > 0 ? (
            <SectionBlock title={t("twoFactor.settings.passkeysLabel")}>
              <View className="px-4 py-3 flex-row items-start gap-2.5 bg-secondary/40">
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={palette.mutedForeground}
                />
                <Text className="flex-1 text-caption text-muted-foreground">
                  {t("twoFactor.settings.passkeyBrowserOnly")}
                </Text>
              </View>

              {passkeys.length === 0 ? (
                <View className="px-4 py-4">
                  <Text className="text-body text-muted-foreground">
                    {t("twoFactor.settings.passkeysEmpty")}
                  </Text>
                </View>
              ) : (
                passkeys.map((passkey, index) => {
                  const added = formatMediumDate(
                    passkey.created_at,
                    intlLocale,
                  );
                  const lastUsed = formatMediumDate(
                    passkey.last_used_at,
                    intlLocale,
                  );
                  const metaParts: string[] = [];
                  if (added) {
                    metaParts.push(
                      t("twoFactor.settings.passkeyAddedOn", { date: added }),
                    );
                  }
                  metaParts.push(
                    lastUsed
                      ? t("twoFactor.settings.passkeyLastUsed", {
                          date: lastUsed,
                        })
                      : t("twoFactor.settings.passkeyNeverUsed"),
                  );
                  return (
                    <View key={passkey.id}>
                      {index > 0 ? <Separator /> : null}
                      <View className="px-4 py-3 gap-2.5">
                        <View className="flex-row items-center gap-3">
                          <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
                            <Ionicons
                              name="key-outline"
                              size={18}
                              color={palette.mutedForeground}
                            />
                          </View>
                          <View className="flex-1 min-w-0">
                            <Text
                              className="text-title-sm font-medium text-foreground"
                              numberOfLines={1}
                            >
                              {passkey.name ||
                                t("twoFactor.settings.passkeyUnnamed")}
                            </Text>
                            <Text className="text-caption text-muted-foreground mt-0.5">
                              {metaParts.join(" · ")}
                            </Text>
                          </View>
                        </View>
                        <View className="flex-row items-center gap-2 pl-12">
                          <Button
                            size="sm"
                            variant="outline"
                            onPress={() => openRenamePasskey(passkey)}
                          >
                            <Text>{t("twoFactor.settings.rename")}</Text>
                          </Button>
                          {canRemovePasskey ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-destructive/40"
                              onPress={() =>
                                openConfirm({ kind: "remove_passkey", passkey })
                              }
                            >
                              <Text className="text-destructive">
                                {t("twoFactor.settings.remove")}
                              </Text>
                            </Button>
                          ) : (
                            <Text className="flex-1 text-caption text-muted-foreground">
                              {t("twoFactor.settings.passkeyLastMethodHint")}
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </SectionBlock>
          ) : null}

          {/* Danger actions: disable 2FA & delete account */}
          <SectionBlock title={t("twoFactor.settings.dangerZoneTitle")}>
            {enabled ? (
              <>
                <View className="p-4 gap-2.5">
                  <Text className="text-title-sm font-medium text-foreground">
                    {t("twoFactor.confirm.disableTitle")}
                  </Text>
                  <Text className="text-caption text-muted-foreground">
                    {t("twoFactor.confirm.disableDescription")}
                  </Text>
                  <Button
                    variant="outline"
                    className="border-destructive/40"
                    onPress={() => openConfirm({ kind: "disable" })}
                  >
                    <Text className="text-destructive">
                      {t("twoFactor.confirm.disableTitle")}
                    </Text>
                  </Button>
                </View>
                <Separator />
              </>
            ) : null}
            <Pressable
              onPress={() =>
                router.push(`/${currentSlug}/more/settings/delete-account`)
              }
              accessibilityRole="button"
              className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-secondary"
            >
              <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
                <Ionicons
                  name="trash-outline"
                  size={18}
                  color={palette.destructive}
                />
              </View>
              <View className="flex-1 min-w-0">
                <Text className="text-title-sm font-semibold text-destructive">
                  {t("settings.deleteAccount.title")}
                </Text>
                <Text className="text-caption text-muted-foreground mt-0.5">
                  {t("settings.deleteAccount.subtitle")}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={palette.mutedForeground}
              />
            </Pressable>
          </SectionBlock>
        </>
      )}

      {/* TOTP setup wizard modal */}
      {modal.kind === "setup_totp" ? (
        <TotpSetupModal
          key={modal.session}
          userId={userId}
          email={user?.email ?? ""}
          enabledAtOpen={modal.enabledAtOpen}
          proofMethods={modal.proofMethods}
          onClose={closeModal}
        />
      ) : null}

      {/* Second-factor confirmation modal (regenerate / disable / remove totp / remove passkey) */}
      {modal.kind === "confirm" ? (
        <TwoFactorConfirmModal
          key={modal.session}
          userId={userId}
          action={modal.action}
          proofMethods={modal.proofMethods}
          onClose={closeModal}
        />
      ) : null}

      {/* Passkey rename modal */}
      {modal.kind === "rename_passkey" ? (
        <PasskeyRenameModal
          key={modal.session}
          userId={userId}
          passkey={modal.passkey}
          onClose={closeModal}
        />
      ) : null}
    </ScrollView>
  );
}

function SectionBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-2">
      <Text
        accessibilityRole="header"
        className="px-1 text-label font-semibold text-muted-foreground"
      >
        {title}
      </Text>
      <View className="overflow-hidden rounded-2xl border border-border/70 bg-card">
        {children}
      </View>
    </View>
  );
}

/**
 * Reusable one-time recovery codes sheet content with copy-all and an explicit
 * "I have saved these codes" confirmation gate.
 */
function RecoveryCodesPanel({
  codes,
  onSaved,
}: {
  codes: readonly string[];
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const onCopyAll = async () => {
    const payload = formatRecoveryCodesForCopy(codes);
    if (!payload) return;
    try {
      const ok = await Clipboard.setStringAsync(payload);
      if (ok) {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
        return;
      }
    } catch {
      // Fall through to alert.
    }
    Alert.alert(t("twoFactor.settings.copyFailed"));
  };

  return (
    <View className="gap-4">
      <View className="gap-1">
        <Text className="text-title font-semibold text-foreground">
          {t("twoFactor.codes.title")}
        </Text>
        <Text className="text-body text-muted-foreground">
          {t("twoFactor.codes.description")}
        </Text>
      </View>

      <View className="rounded-xl border border-border bg-muted/50 p-3 flex-row flex-wrap">
        {codes.map((code) => (
          <View key={code} className="w-1/2 py-1 px-1">
            <Text
              selectable
              className="text-center font-mono text-body text-foreground"
            >
              {code}
            </Text>
          </View>
        ))}
      </View>

      <Button variant="outline" onPress={() => void onCopyAll()}>
        <Ionicons
          name={copied ? "checkmark" : "copy-outline"}
          size={16}
          color={copied ? palette.success : palette.foreground}
        />
        <Text>
          {copied ? t("twoFactor.codes.copied") : t("twoFactor.codes.copyAll")}
        </Text>
      </Button>

      <Pressable
        onPress={() => setConfirmed((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: confirmed }}
        className="flex-row items-center gap-2.5 py-1"
      >
        <Ionicons
          name={confirmed ? "checkbox" : "square-outline"}
          size={22}
          color={confirmed ? palette.primary : palette.mutedForeground}
        />
        <Text className="flex-1 text-body text-foreground">
          {t("twoFactor.codes.savedConfirm")}
        </Text>
      </Pressable>

      <Button disabled={!confirmed} onPress={onSaved}>
        <Text>{t("twoFactor.codes.done")}</Text>
      </Button>
    </View>
  );
}

/**
 * 3-step TOTP setup wizard:
 *  1. Authorize (email code when 2FA is off, or existing 2FA proof when on)
 *  2. Bind authenticator secret (grouped Base32 + copy + safe `otpauth://` open)
 *     and confirm with a 6-digit TOTP code
 *  3. One-time recovery codes (shown only when enabling 2FA for the first time)
 */
function TotpSetupModal({
  userId,
  email,
  enabledAtOpen,
  proofMethods,
  onClose,
}: {
  userId: string;
  email: string;
  enabledAtOpen: boolean;
  proofMethods: readonly TwoFactorCodeMethod[];
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);
  const palette = useThemePalette();

  const sendEmailCode = useSendTwoFactorEmailCode();
  const setupTotp = useSetupTwoFactorTotp();
  const confirmTotp = useConfirmTwoFactorTotp();

  const [totpSetup, setTotpSetup] = useState<TwoFactorTotpSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  // Step 1 state: email code (when !enabledAtOpen) or 2FA proof (when enabledAtOpen)
  const [emailCode, setEmailCode] = useState("");
  const [emailSendState, setEmailSendState] = useState<
    "idle" | "sending" | "sent" | "failed"
  >(enabledAtOpen ? "idle" : "sending");
  const [cooldown, setCooldown] = useState(0);
  const [proofMethod, setProofMethod] = useState<TwoFactorCodeMethod>(
    () => proofMethods[0] ?? "recovery_code",
  );
  const [proofCode, setProofCode] = useState("");

  // Step 2 state: 6-digit TOTP confirm
  const [totpCode, setTotpCode] = useState("");
  const [secretCopied, setSecretCopied] = useState(false);
  const [otpAppHint, setOtpAppHint] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sendingRef = useRef(false);
  const submitGuardRef = useRef(false);
  const initializedRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailOtpRef = useRef<OtpInputRef>(null);
  const totpOtpRef = useRef<OtpInputRef>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const requestEmailCode = () => {
    if (!userId || sendingRef.current) return;
    sendingRef.current = true;
    setEmailSendState("sending");
    setError(null);
    sendEmailCode.mutateAsync({ userId }).then(
      () => {
        sendingRef.current = false;
        setEmailSendState("sent");
        setCooldown(EMAIL_RESEND_SECONDS);
      },
      (err: unknown) => {
        sendingRef.current = false;
        const failure = classifyTwoFactorError(err);
        if (failure.kind === "rate_limited") {
          setEmailSendState("sent");
          setCooldown(
            retryAfterCooldownSeconds(
              failure.retryAfterMs,
              EMAIL_RESEND_SECONDS,
            ),
          );
          return;
        }
        setEmailSendState("failed");
        setError(
          failure.kind === "other"
            ? (failure.message ?? t("twoFactor.setup.sendFailed"))
            : formatTwoFactorFailureMessage(failure, t, intlLocale, {
                alreadyEnabledMeansTotpAdded: enabledAtOpen,
              }),
        );
      },
    );
  };

  useEffect(() => {
    if (enabledAtOpen || initializedRef.current || !userId) return;
    initializedRef.current = true;
    requestEmailCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per modal open
  }, [userId]);

  const submitAuthorization = async () => {
    if (submitGuardRef.current || busy) return;
    let authorization: TwoFactorSetupAuthorization;
    if (!enabledAtOpen) {
      const cleaned = normalizeTotpCode(emailCode);
      if (cleaned.length !== TOTP_CODE_LENGTH) return;
      authorization = { emailCode: cleaned };
    } else {
      if (!isTwoFactorCodeReady(proofMethod, proofCode)) return;
      authorization = {
        method: proofMethod,
        code: prepareTwoFactorCode(proofMethod, proofCode),
      };
    }

    submitGuardRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await setupTotp.mutateAsync({ userId, authorization });
      setTotpSetup(result);
      setTotpCode("");
      setOtpAppHint(null);
    } catch (err) {
      const failure = classifyTwoFactorError(err);
      if (failure.kind === "invalid_code") {
        if (!enabledAtOpen) {
          setEmailCode("");
          emailOtpRef.current?.clear();
          setError(t("twoFactor.setup.emailCodeInvalid"));
        } else {
          setProofCode("");
          setError(t("twoFactor.error.invalidCode"));
        }
      } else {
        setError(
          formatTwoFactorFailureMessage(failure, t, intlLocale, {
            alreadyEnabledMeansTotpAdded: enabledAtOpen,
          }),
        );
      }
    } finally {
      submitGuardRef.current = false;
      setBusy(false);
    }
  };

  const submitTotpConfirm = async (codeValue: string) => {
    const cleaned = normalizeTotpCode(codeValue);
    if (cleaned.length !== TOTP_CODE_LENGTH || submitGuardRef.current || busy) {
      return;
    }
    submitGuardRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const codes = await confirmTotp.mutateAsync({ userId, code: cleaned });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (codes.length > 0) {
        setRecoveryCodes(codes);
      } else {
        Alert.alert(t("twoFactor.settings.toastTotpAdded"));
        onClose();
      }
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const failure = classifyTwoFactorError(err);
      if (failure.kind === "setup_expired") {
        setTotpSetup(null);
        setTotpCode("");
        setEmailCode("");
        setProofCode("");
        setError(t("twoFactor.error.setupExpired"));
        if (!enabledAtOpen) requestEmailCode();
      } else {
        if (failure.kind === "invalid_code" || failure.kind === "rate_limited") {
          setTotpCode("");
          totpOtpRef.current?.clear();
        }
        setError(
          formatTwoFactorFailureMessage(failure, t, intlLocale, {
            alreadyEnabledMeansTotpAdded: enabledAtOpen,
          }),
        );
      }
    } finally {
      submitGuardRef.current = false;
      setBusy(false);
    }
  };

  const onCopySecret = async () => {
    if (!totpSetup) return;
    try {
      const ok = await Clipboard.setStringAsync(totpSetup.secret);
      if (ok) {
        setSecretCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setSecretCopied(false), 2000);
        return;
      }
    } catch {
      // Fall through to alert.
    }
    Alert.alert(t("twoFactor.settings.copyFailed"));
  };

  const safeOtpAuthUrl = totpSetup
    ? sanitizeOtpAuthUrl(totpSetup.otpauth_url)
    : null;

  const onOpenAuthenticatorApp = async () => {
    if (!safeOtpAuthUrl) {
      setOtpAppHint(t("twoFactor.setup.openAppFallback"));
      return;
    }
    setOtpAppHint(null);
    try {
      const supported = await Linking.canOpenURL(safeOtpAuthUrl);
      if (!supported) {
        setOtpAppHint(t("twoFactor.setup.openAppFallback"));
        return;
      }
      await Linking.openURL(safeOtpAuthUrl);
    } catch {
      setOtpAppHint(t("twoFactor.setup.openAppFallback"));
    }
  };

  const locked = busy || recoveryCodes !== null;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!locked) onClose();
      }}
    >
      <View className="flex-1 bg-black/50 items-center justify-center px-5">
        <ScrollView
          className="w-full max-w-md max-h-[88%]"
          contentContainerClassName="bg-popover rounded-2xl p-5 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          {recoveryCodes ? (
            <RecoveryCodesPanel codes={recoveryCodes} onSaved={onClose} />
          ) : totpSetup ? (
            <>
              <View className="gap-1">
                <Text className="text-title font-semibold text-foreground">
                  {enabledAtOpen
                    ? t("twoFactor.setup.addTitle")
                    : t("twoFactor.setup.title")}
                </Text>
                <Text className="text-body text-muted-foreground">
                  {t("twoFactor.setup.bindDescription")}
                </Text>
              </View>

              <View className="rounded-xl border border-border bg-muted/50 p-3.5 gap-2.5">
                <Text className="text-caption text-muted-foreground">
                  {t("twoFactor.setup.secretLabel")}
                </Text>
                <View className="flex-row items-center gap-2">
                  <Text
                    selectable
                    className="flex-1 font-mono text-body font-semibold text-foreground"
                  >
                    {formatTotpSecret(totpSetup.secret)}
                  </Text>
                  <Pressable
                    onPress={() => void onCopySecret()}
                    accessibilityLabel={t("twoFactor.setup.copySecret")}
                    hitSlop={8}
                    className="p-1.5"
                  >
                    <Ionicons
                      name={secretCopied ? "checkmark" : "copy-outline"}
                      size={18}
                      color={
                        secretCopied ? palette.success : palette.mutedForeground
                      }
                    />
                  </Pressable>
                </View>

                {safeOtpAuthUrl ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => void onOpenAuthenticatorApp()}
                  >
                    <Ionicons
                      name="open-outline"
                      size={15}
                      color={palette.foreground}
                    />
                    <Text>{t("twoFactor.setup.openAuthenticatorApp")}</Text>
                  </Button>
                ) : null}

                {otpAppHint ? (
                  <Text className="text-caption text-muted-foreground">
                    {otpAppHint}
                  </Text>
                ) : null}
              </View>

              <View className="gap-2.5 items-center">
                <Text className="text-caption font-medium text-muted-foreground">
                  {t("twoFactor.setup.enterCodeLabel")}
                </Text>
                <TwoFactorCodeInput
                  method="totp"
                  code={totpCode}
                  onChangeCode={(next) => {
                    setTotpCode(next);
                    if (error) setError(null);
                  }}
                  onCompleteTotp={(digits) => void submitTotpConfirm(digits)}
                  disabled={busy}
                  invalid={Boolean(error)}
                  otpRef={totpOtpRef}
                />
                {error ? (
                  <Text className="text-body text-destructive text-center">
                    {error}
                  </Text>
                ) : null}
              </View>

              <View className="flex-row gap-2.5">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={busy}
                  onPress={onClose}
                >
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  className="flex-1"
                  disabled={
                    busy ||
                    normalizeTotpCode(totpCode).length !== TOTP_CODE_LENGTH
                  }
                  onPress={() => void submitTotpConfirm(totpCode)}
                >
                  {busy ? <ActivityIndicator size="small" /> : null}
                  <Text>
                    {enabledAtOpen
                      ? t("twoFactor.settings.setUp")
                      : busy
                        ? t("twoFactor.setup.submitting")
                        : t("twoFactor.setup.submit")}
                  </Text>
                </Button>
              </View>
            </>
          ) : (
            <>
              <View className="gap-1">
                <Text className="text-title font-semibold text-foreground">
                  {enabledAtOpen
                    ? t("twoFactor.setup.addTitle")
                    : t("twoFactor.setup.title")}
                </Text>
                <Text className="text-body text-muted-foreground">
                  {enabledAtOpen
                    ? proofMethod === "totp"
                      ? t("twoFactor.login.totpDescription")
                      : t("twoFactor.login.recoveryDescription")
                    : emailSendState === "sending"
                      ? t("twoFactor.setup.emailSending", { email })
                      : t("twoFactor.setup.emailDescription", { email })}
                </Text>
              </View>

              {!enabledAtOpen ? (
                <View className="gap-3 items-center">
                  <OtpInput
                    ref={emailOtpRef}
                    numberOfDigits={TOTP_CODE_LENGTH}
                    value={emailCode}
                    onChange={(raw) => {
                      setEmailCode(normalizeTotpCode(raw));
                      if (error) setError(null);
                    }}
                    editable={!busy}
                    autoFocus
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={
                      busy || emailSendState === "sending" || cooldown > 0
                    }
                    onPress={requestEmailCode}
                  >
                    <Text className="tabular-nums">
                      {emailSendState === "sending"
                        ? t("verify.sending")
                        : cooldown > 0
                          ? t("twoFactor.setup.resendIn", {
                              seconds: cooldown,
                            })
                          : t("twoFactor.setup.resendCode")}
                    </Text>
                  </Button>
                </View>
              ) : (
                <View className="gap-3 items-center">
                  <TwoFactorCodeInput
                    method={proofMethod}
                    code={proofCode}
                    onChangeCode={(next) => {
                      setProofCode(next);
                      if (error) setError(null);
                    }}
                    disabled={busy}
                    invalid={Boolean(error)}
                    autoFocus
                  />
                  <TwoFactorMethodToggle
                    methods={proofMethods}
                    method={proofMethod}
                    onChangeMethod={(next) => {
                      setProofMethod(next);
                      setProofCode("");
                      setError(null);
                    }}
                    disabled={busy}
                  />
                </View>
              )}

              {error ? (
                <Text className="text-body text-destructive text-center">
                  {error}
                </Text>
              ) : null}

              <View className="flex-row gap-2.5">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={busy}
                  onPress={onClose}
                >
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  className="flex-1"
                  disabled={
                    busy ||
                    (!enabledAtOpen
                      ? normalizeTotpCode(emailCode).length !== TOTP_CODE_LENGTH
                      : !isTwoFactorCodeReady(proofMethod, proofCode))
                  }
                  onPress={() => void submitAuthorization()}
                >
                  {busy ? <ActivityIndicator size="small" /> : null}
                  <Text>{t("twoFactor.setup.continue")}</Text>
                </Button>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * Second-factor confirmation modal shared by:
 *  - Regenerate recovery codes (transitions into RecoveryCodesPanel)
 *  - Disable 2FA
 *  - Remove authenticator app
 *  - Remove a passkey
 */
function TwoFactorConfirmModal({
  userId,
  action,
  proofMethods,
  onClose,
}: {
  userId: string;
  action: ConfirmAction;
  proofMethods: readonly TwoFactorCodeMethod[];
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);

  const regenerate = useRegenerateTwoFactorRecoveryCodes();
  const disable = useDisableTwoFactor();
  const removeTotp = useRemoveTwoFactorTotp();
  const removePasskey = useRemoveTwoFactorPasskey();

  const [method, setMethod] = useState<TwoFactorCodeMethod>(
    () => proofMethods[0] ?? "recovery_code",
  );
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const submitGuardRef = useRef(false);
  const otpRef = useRef<OtpInputRef>(null);

  const copy = (() => {
    switch (action.kind) {
      case "regenerate":
        return {
          title: t("twoFactor.confirm.regenerateTitle"),
          description: t("twoFactor.confirm.regenerateDescription"),
          submit: t("twoFactor.confirm.regenerateSubmit"),
          destructive: false,
        };
      case "disable":
        return {
          title: t("twoFactor.confirm.disableTitle"),
          description: t("twoFactor.confirm.disableDescription"),
          submit: t("twoFactor.confirm.disableSubmit"),
          destructive: true,
        };
      case "remove_totp":
        return {
          title: t("twoFactor.confirm.removeTotpTitle"),
          description: t("twoFactor.confirm.removeTotpDescription"),
          submit: t("twoFactor.settings.remove"),
          destructive: true,
        };
      case "remove_passkey":
        return {
          title: t("twoFactor.confirm.removePasskeyTitle"),
          description: t("twoFactor.confirm.removePasskeyDescription", {
            name:
              action.passkey.name || t("twoFactor.settings.passkeyUnnamed"),
          }),
          submit: t("twoFactor.settings.remove"),
          destructive: true,
        };
    }
  })();

  const submit = async (rawCode: string) => {
    if (submitGuardRef.current || busy || !isTwoFactorCodeReady(method, rawCode)) {
      return;
    }
    const proof: TwoFactorVerification = {
      method,
      code: prepareTwoFactorCode(method, rawCode),
    };
    submitGuardRef.current = true;
    setBusy(true);
    setError(null);
    try {
      switch (action.kind) {
        case "regenerate": {
          const codes = await regenerate.mutateAsync({ userId, proof });
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
          setRecoveryCodes(codes);
          return;
        }
        case "disable":
          await disable.mutateAsync({ userId, proof });
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
          Alert.alert(t("twoFactor.settings.toastDisabled"));
          onClose();
          return;
        case "remove_totp":
          await removeTotp.mutateAsync({ userId, proof });
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
          Alert.alert(t("twoFactor.settings.toastTotpRemoved"));
          onClose();
          return;
        case "remove_passkey":
          await removePasskey.mutateAsync({
            userId,
            id: action.passkey.id,
            proof,
          });
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
          Alert.alert(t("twoFactor.settings.toastPasskeyRemoved"));
          onClose();
          return;
      }
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const failure = classifyTwoFactorError(err);
      if (failure.kind === "invalid_code" || failure.kind === "rate_limited") {
        otpRef.current?.clear();
        setCode("");
      }
      setError(formatTwoFactorFailureMessage(failure, t, intlLocale));
    } finally {
      submitGuardRef.current = false;
      setBusy(false);
    }
  };

  const locked = busy || recoveryCodes !== null;

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!locked) onClose();
      }}
    >
      <View className="flex-1 bg-black/50 items-center justify-center px-5">
        <ScrollView
          className="w-full max-w-md max-h-[88%]"
          contentContainerClassName="bg-popover rounded-2xl p-5 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          {recoveryCodes ? (
            <RecoveryCodesPanel codes={recoveryCodes} onSaved={onClose} />
          ) : (
            <>
              <View className="gap-1">
                <Text className="text-title font-semibold text-foreground">
                  {copy.title}
                </Text>
                <Text className="text-body text-muted-foreground">
                  {copy.description}
                </Text>
              </View>

              <View className="gap-3 items-center">
                <Text className="text-caption text-muted-foreground text-center">
                  {method === "totp"
                    ? t("twoFactor.login.totpDescription")
                    : t("twoFactor.login.recoveryDescription")}
                </Text>
                <TwoFactorCodeInput
                  method={method}
                  code={code}
                  onChangeCode={(next) => {
                    setCode(next);
                    if (error) setError(null);
                  }}
                  onSubmitRecovery={() => void submit(code)}
                  disabled={busy}
                  invalid={Boolean(error)}
                  autoFocus
                  otpRef={otpRef}
                />
                {error ? (
                  <Text className="text-body text-destructive text-center">
                    {error}
                  </Text>
                ) : null}
                <TwoFactorMethodToggle
                  methods={proofMethods}
                  method={method}
                  onChangeMethod={(next) => {
                    setMethod(next);
                    otpRef.current?.clear();
                    setCode("");
                    setError(null);
                  }}
                  disabled={busy}
                />
              </View>

              <View className="flex-row gap-2.5">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={busy}
                  onPress={onClose}
                >
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  variant={copy.destructive ? "destructive" : "default"}
                  className="flex-1"
                  disabled={busy || !isTwoFactorCodeReady(method, code)}
                  onPress={() => void submit(code)}
                >
                  {busy ? <ActivityIndicator size="small" /> : null}
                  <Text>{copy.submit}</Text>
                </Button>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Rename a registered passkey (`PATCH /api/me/two-factor/passkeys/{id}`). */
function PasskeyRenameModal({
  userId,
  passkey,
  onClose,
}: {
  userId: string;
  passkey: TwoFactorPasskey;
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);
  const rename = useRenameTwoFactorPasskey();
  const [name, setName] = useState(passkey.name);
  const [error, setError] = useState<string | null>(null);
  const submitGuardRef = useRef(false);

  const trimmed = name.trim();
  const changed = trimmed.length > 0 && trimmed !== passkey.name;

  const submit = async () => {
    if (!changed || rename.isPending || submitGuardRef.current) return;
    submitGuardRef.current = true;
    setError(null);
    try {
      await rename.mutateAsync({ userId, id: passkey.id, name: trimmed });
      onClose();
    } catch (err) {
      const failure = classifyTwoFactorError(err);
      setError(
        failure.kind === "not_found"
          ? formatTwoFactorFailureMessage(failure, t, intlLocale)
          : failure.kind === "other" && failure.message
            ? failure.message
            : t("twoFactor.passkey.renameFailed"),
      );
    } finally {
      submitGuardRef.current = false;
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!rename.isPending) onClose();
      }}
    >
      <View className="flex-1 bg-black/50 items-center justify-center px-5">
        <View className="w-full max-w-md bg-popover rounded-2xl p-5 gap-4">
          <Text className="text-title font-semibold text-foreground">
            {t("twoFactor.passkey.renameTitle")}
          </Text>

          <View className="gap-2">
            <TextField
              value={name}
              onChangeText={(next) => {
                setName(next);
                if (error) setError(null);
              }}
              maxLength={PASSKEY_NAME_MAX}
              placeholder={t("twoFactor.passkey.nameLabel")}
              accessibilityLabel={t("twoFactor.passkey.nameLabel")}
              autoFocus
              autoComplete="off"
              editable={!rename.isPending}
              invalid={Boolean(error)}
              returnKeyType="done"
              onSubmitEditing={() => void submit()}
            />
            {error ? (
              <Text className="text-caption text-destructive">{error}</Text>
            ) : null}
          </View>

          <View className="flex-row gap-2.5">
            <Button
              variant="outline"
              className="flex-1"
              disabled={rename.isPending}
              onPress={onClose}
            >
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button
              className="flex-1"
              disabled={rename.isPending || !changed}
              onPress={() => void submit()}
            >
              {rename.isPending ? <ActivityIndicator size="small" /> : null}
              <Text>{t("common.save")}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
