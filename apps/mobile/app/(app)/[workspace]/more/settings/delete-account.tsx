/**
 * Self-service account deletion subscreen (`GET /api/me/deletion/preflight`,
 * `POST /api/me/deletion/code`, `POST /api/me/deletion`; MUL-10578).
 *
 * Mirrors web `packages/views/settings/components/delete-account-dialog.tsx`:
 *  - Loads a fresh preflight (`staleTime: 0`, `gcTime: 0`) on entry and
 *    supports pull-to-refresh to re-check after resolving blockers.
 *  - When blockers exist, lists every blocker with actionable guidance and
 *    blocks the deletion form completely.
 *  - When allowed, snapshots `workspace_ids_to_delete` upon leaving the review
 *    step and submits that exact confirmed snapshot. On 409
 *    `account_deletion_changed`, returns to the review step with the updated
 *    impact list and requires explicit re-confirmation (never silently
 *    overwriting the confirmed snapshot).
 *  - On success, clears credentials, workspace state, disk cache, and query
 *    cache via `logout()` and returns to the sign-in screen.
 */
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  AccountDeletionBlocker,
  AccountDeletionWorkspace,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { OtpInput, type OtpInputRef } from "@/components/ui/otp-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { WorkspaceAvatar } from "@/components/workspace/workspace-avatar";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { accountDeletionPreflightOptions } from "@/data/queries/account-deletion";
import { workspaceListOptions } from "@/data/queries/workspaces";
import {
  useDeleteAccount,
  useSendAccountDeletionCode,
} from "@/data/mutations/account-deletion";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { getIntlLocale } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n/react";
import { keyboardBehavior } from "@/lib/keyboard";
import {
  accountDeletionEmailMatches,
  classifyAccountDeletionError,
} from "@/lib/account-deletion-errors";
import {
  formatRetryAfterClock,
  retryAfterCooldownSeconds,
} from "@/lib/two-factor-errors";
import { normalizeTotpCode, TOTP_CODE_LENGTH } from "@/lib/totp-format";

const RESEND_SECONDS = 60;

type Step = "review" | "verify";

export default function DeleteAccountScreen() {
  const { t, locale } = useTranslation();
  const intlLocale = getIntlLocale(locale);
  const palette = useThemePalette();
  const qc = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const clearWorkspace = useWorkspaceStore((s) => s.clear);
  const userId = user?.id ?? "";

  const preflightQuery = useQuery({
    ...accountDeletionPreflightOptions(userId),
    enabled: Boolean(userId),
  });
  // Read cached workspace avatars without firing a separate network request.
  const { data: workspaces } = useQuery({
    ...workspaceListOptions(),
    enabled: false,
  });

  const sendCode = useSendAccountDeletionCode();
  const deleteAccount = useDeleteAccount();

  const [step, setStep] = useState<Step>("review");
  const [listChanged, setListChanged] = useState(false);
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);
  const [typedEmail, setTypedEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const otpRef = useRef<OtpInputRef>(null);
  const submitGuardRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const preflight = preflightQuery.data;
  const deleting = deleteAccount.isPending;

  const avatarOf = (id: string) =>
    workspaces?.find((ws) => ws.id === id)?.avatar_url ?? null;

  const effectiveBlockers: AccountDeletionBlocker[] = (() => {
    if (!preflight) return [];
    if (preflight.can_delete || preflight.blockers.length > 0) {
      return preflight.blockers;
    }
    return [{ kind: "unknown", workspace: null }];
  })();

  const hasBlockers = effectiveBlockers.length > 0;
  const canConfirmReview =
    step === "review" &&
    Boolean(preflight?.can_delete) &&
    !hasBlockers &&
    !preflightQuery.isFetching &&
    !preflightQuery.isError;

  const emailMatches = accountDeletionEmailMatches(typedEmail, preflight?.email);
  const canSubmitDelete =
    emailMatches &&
    normalizeTotpCode(code).length === TOTP_CODE_LENGTH &&
    !deleting;

  const continueToVerify = () => {
    if (!preflight || !canConfirmReview) return;
    setConfirmedIds(preflight.workspaces_to_delete.map((ws) => ws.id));
    setListChanged(false);
    setFormError(null);
    setStep("verify");
  };

  const handleFailure = (err: unknown, request: "send" | "delete") => {
    const failure = classifyAccountDeletionError(err);
    switch (failure.kind) {
      case "changed":
        setListChanged(true);
        setStep("review");
        return;
      case "blocked":
        setListChanged(false);
        setStep("review");
        return;
      case "email_mismatch":
        setEmailError(t("accountDeletion.verify.emailMismatch"));
        return;
      case "invalid_code":
        otpRef.current?.clear();
        setCode("");
        setCodeError(t("accountDeletion.verify.codeInvalid"));
        return;
      case "rate_limited":
        if (request === "send") {
          setCooldown(
            Math.max(
              RESEND_SECONDS,
              retryAfterCooldownSeconds(failure.retryAfterMs, RESEND_SECONDS),
            ),
          );
          setFormError(t("accountDeletion.verify.sendRateLimited"));
          return;
        }
        otpRef.current?.clear();
        setCode("");
        setCodeError(
          failure.retryAfterMs != null && failure.retryAfterMs > 0
            ? t("accountDeletion.verify.tooManyAttemptsUntil", {
                time: formatRetryAfterClock(failure.retryAfterMs, intlLocale),
              })
            : t("accountDeletion.verify.tooManyAttempts"),
        );
        return;
      default:
        setFormError(
          failure.message ??
            (request === "send"
              ? t("accountDeletion.verify.sendFailed")
              : t("accountDeletion.verify.deleteFailed")),
        );
    }
  };

  const handleSendCode = async () => {
    if (!emailMatches || sendCode.isPending || cooldown > 0 || deleting) return;
    setEmailError(null);
    setFormError(null);
    try {
      await sendCode.mutateAsync({ userId, email: typedEmail.trim() });
      setCodeSent(true);
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      handleFailure(err, "send");
    }
  };

  const handleSubmitDelete = async () => {
    if (!canSubmitDelete || submitGuardRef.current) return;
    submitGuardRef.current = true;
    setEmailError(null);
    setCodeError(null);
    setFormError(null);
    const requester = userId;
    const cleanedCode = normalizeTotpCode(code);
    try {
      await deleteAccount.mutateAsync({
        userId: requester,
        email: typedEmail.trim(),
        code: cleanedCode,
        workspace_ids_to_delete: confirmedIds,
      });
      // Guard against an account switch having landed while the request was in flight.
      const activeUserId = useAuthStore.getState().user?.id;
      if (activeUserId && activeUserId !== requester) return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await clearWorkspace();
      await logout();
      qc.clear();
      Alert.alert(t("accountDeletion.toastDeleted"));
      router.replace("/(auth)/login");
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      handleFailure(err, "delete");
    } finally {
      submitGuardRef.current = false;
    }
  };

  const onCopyWorkspaceId = async (id: string) => {
    try {
      await Clipboard.setStringAsync(id);
      Alert.alert(t("accountDeletion.blocker.copiedWorkspaceId"));
    } catch {
      Alert.alert(t("twoFactor.settings.copyFailed"));
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={keyboardBehavior}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-5 px-4 pt-4 pb-10"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          step === "review" ? (
            <RefreshControl
              refreshing={preflightQuery.isRefetching}
              onRefresh={() => void preflightQuery.refetch()}
            />
          ) : undefined
        }
      >
        {/* Irreversible warning header */}
        <View className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 flex-row items-start gap-3">
          <Ionicons
            name="warning-outline"
            size={22}
            color={palette.destructive}
          />
          <View className="flex-1 gap-1">
            <Text className="text-title-sm font-semibold text-destructive">
              {t("accountDeletion.title")}
            </Text>
            <Text className="text-body text-foreground">
              {t("accountDeletion.description")}
            </Text>
          </View>
        </View>

        {preflightQuery.isPending ? (
          <View className="gap-3">
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </View>
        ) : preflightQuery.isError || !preflight ? (
          <View className="rounded-2xl border border-border bg-card p-4 gap-3">
            <Text className="text-body text-destructive">
              {t("accountDeletion.loadFailed")}
            </Text>
            <Button
              variant="outline"
              disabled={preflightQuery.isFetching}
              onPress={() => void preflightQuery.refetch()}
            >
              <Text>{t("accountDeletion.retry")}</Text>
            </Button>
          </View>
        ) : step === "review" ? (
          <>
            {listChanged ? (
              <View className="rounded-xl border border-warning/40 bg-warning/10 p-3.5 flex-row items-start gap-2.5">
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={palette.warning}
                />
                <Text className="flex-1 text-body text-foreground">
                  {t("accountDeletion.listChanged")}
                </Text>
              </View>
            ) : null}

            {/* Blockers section (blocks the deletion form completely when non-empty) */}
            {hasBlockers ? (
              <View className="rounded-2xl border border-destructive/40 bg-card overflow-hidden">
                <View className="px-4 py-3 bg-destructive/10 flex-row items-center gap-2">
                  <Ionicons
                    name="close-circle-outline"
                    size={18}
                    color={palette.destructive}
                  />
                  <Text className="text-title-sm font-semibold text-destructive flex-1">
                    {t("accountDeletion.blockersTitle")}
                  </Text>
                </View>
                {effectiveBlockers.map((blocker, idx) => (
                  <View key={`${blocker.kind}:${blocker.workspace?.id ?? idx}`}>
                    {idx > 0 ? <Separator /> : null}
                    <BlockerRow
                      blocker={blocker}
                      retrying={preflightQuery.isFetching}
                      onRetry={() => void preflightQuery.refetch()}
                      onCopyWorkspaceId={(id) => void onCopyWorkspaceId(id)}
                    />
                  </View>
                ))}
              </View>
            ) : null}

            {/* Workspaces permanently deleted */}
            {preflight.workspaces_to_delete.length > 0 ? (
              <WorkspaceImpactCard
                title={t("accountDeletion.toDeleteTitle")}
                hint={t("accountDeletion.toDeleteHint")}
                workspaces={preflight.workspaces_to_delete}
                avatarOf={avatarOf}
                destructive
              />
            ) : null}

            {/* Workspaces automatically left */}
            {preflight.workspaces_to_leave.length > 0 ? (
              <WorkspaceImpactCard
                title={t("accountDeletion.toLeaveTitle")}
                hint={t("accountDeletion.toLeaveHint")}
                workspaces={preflight.workspaces_to_leave}
                avatarOf={avatarOf}
              />
            ) : null}

            {/* Consequence summary */}
            <View className="rounded-2xl border border-border/70 bg-card p-4 gap-2">
              <Text className="text-label font-semibold text-muted-foreground">
                {t("accountDeletion.effectsTitle")}
              </Text>
              <View className="flex-row items-start gap-2">
                <Text className="text-body text-muted-foreground">•</Text>
                <Text className="flex-1 text-body text-muted-foreground">
                  {t("accountDeletion.privateData")}
                </Text>
              </View>
              <View className="flex-row items-start gap-2">
                <Text className="text-body text-muted-foreground">•</Text>
                <Text className="flex-1 text-body text-muted-foreground">
                  {t("accountDeletion.signOut")}
                </Text>
              </View>
            </View>

            {hasBlockers ? (
              <Button
                variant="outline"
                disabled={preflightQuery.isFetching}
                onPress={() => void preflightQuery.refetch()}
              >
                <Text>{t("accountDeletion.blocker.checkAgain")}</Text>
              </Button>
            ) : (
              <Button
                variant="destructive"
                size="lg"
                disabled={!canConfirmReview}
                onPress={continueToVerify}
              >
                <Text>{t("accountDeletion.continue")}</Text>
              </Button>
            )}
          </>
        ) : (
          /* Two-step confirmation form (email match + deletion OTP code) */
          <View className="gap-5">
            <View className="rounded-2xl border border-border/70 bg-card p-4 gap-4">
              {/* Sub-step 1: confirm email and send deletion code */}
              <View className="gap-2">
                <Text className="text-body text-foreground">
                  {t("accountDeletion.verify.emailPrompt", {
                    email: preflight.email,
                  })}
                </Text>
                <TextField
                  value={typedEmail}
                  onChangeText={(next) => {
                    setTypedEmail(next);
                    if (emailError) setEmailError(null);
                    if (formError) setFormError(null);
                  }}
                  placeholder={preflight.email}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  spellCheck={false}
                  editable={!deleting}
                  invalid={Boolean(emailError)}
                  accessibilityLabel={t("accountDeletion.verify.emailInputLabel")}
                />
                {emailError ? (
                  <Text className="text-caption text-destructive">
                    {emailError}
                  </Text>
                ) : null}

                <Button
                  variant="outline"
                  disabled={
                    !emailMatches ||
                    sendCode.isPending ||
                    cooldown > 0 ||
                    deleting
                  }
                  onPress={() => void handleSendCode()}
                >
                  {sendCode.isPending ? <ActivityIndicator size="small" /> : null}
                  <Text className="tabular-nums">
                    {cooldown > 0
                      ? t("accountDeletion.verify.resendIn", {
                          seconds: cooldown,
                        })
                      : codeSent
                        ? t("accountDeletion.verify.resendCode")
                        : t("accountDeletion.verify.sendCode")}
                  </Text>
                </Button>

                {codeSent ? (
                  <Text className="text-caption text-muted-foreground">
                    {t("accountDeletion.verify.codeSent", {
                      email: preflight.email,
                    })}
                  </Text>
                ) : null}
              </View>

              <Separator />

              {/* Sub-step 2: enter 6-digit deletion code */}
              <View className="gap-2.5 items-center">
                <Text className="text-caption font-medium text-muted-foreground self-start">
                  {t("accountDeletion.verify.codeLabel")}
                </Text>
                <OtpInput
                  ref={otpRef}
                  numberOfDigits={TOTP_CODE_LENGTH}
                  value={code}
                  onChange={(raw) => {
                    setCode(normalizeTotpCode(raw));
                    if (codeError) setCodeError(null);
                    if (formError) setFormError(null);
                  }}
                  editable={!deleting}
                />
                {codeError ? (
                  <Text className="text-caption text-destructive text-center">
                    {codeError}
                  </Text>
                ) : null}
              </View>

              {formError ? (
                <Text className="text-body text-destructive text-center">
                  {formError}
                </Text>
              ) : null}
            </View>

            <View className="gap-2.5">
              <Button
                variant="destructive"
                size="lg"
                disabled={!canSubmitDelete}
                onPress={() => void handleSubmitDelete()}
              >
                {deleting ? <ActivityIndicator size="small" color="#ffffff" /> : null}
                <Text>
                  {deleting
                    ? t("accountDeletion.verify.deleting")
                    : t("accountDeletion.verify.submit")}
                </Text>
              </Button>
              <Button
                variant="outline"
                disabled={deleting}
                onPress={() => {
                  setFormError(null);
                  setStep("review");
                }}
              >
                <Text>{t("accountDeletion.back")}</Text>
              </Button>
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function WorkspaceImpactCard({
  title,
  hint,
  workspaces,
  avatarOf,
  destructive = false,
}: {
  title: string;
  hint: string;
  workspaces: readonly AccountDeletionWorkspace[];
  avatarOf: (id: string) => string | null;
  destructive?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View className="gap-2">
      <View className="px-1 gap-0.5">
        <Text
          accessibilityRole="header"
          className={
            destructive
              ? "text-label font-semibold text-destructive"
              : "text-label font-semibold text-muted-foreground"
          }
        >
          {title}
        </Text>
        <Text className="text-caption text-muted-foreground">{hint}</Text>
      </View>
      <View className="overflow-hidden rounded-2xl border border-border/70 bg-card">
        {workspaces.map((ws, idx) => (
          <View key={ws.id}>
            {idx > 0 ? <Separator /> : null}
            <View className="flex-row items-center gap-3 px-4 py-3">
              <WorkspaceAvatar
                name={ws.name}
                avatarUrl={avatarOf(ws.id)}
                size={34}
              />
              <View className="flex-1 min-w-0">
                <Text
                  className="text-title-sm font-medium text-foreground"
                  numberOfLines={1}
                >
                  {ws.name}
                </Text>
                <Text className="text-caption text-muted-foreground" numberOfLines={1}>
                  {t("accountDeletion.workspaceMembers", {
                    count: ws.member_count,
                  })}
                </Text>
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function BlockerRow({
  blocker,
  retrying,
  onRetry,
  onCopyWorkspaceId,
}: {
  blocker: AccountDeletionBlocker;
  retrying: boolean;
  onRetry: () => void;
  onCopyWorkspaceId: (id: string) => void;
}) {
  const { t } = useTranslation();
  const ws = blocker.workspace;

  let message: string;
  let actions: React.ReactNode = null;

  switch (blocker.kind) {
    case "sole_owner":
      if (!ws) {
        message = t("accountDeletion.blocker.unknown");
      } else {
        message = t("accountDeletion.blocker.soleOwner", {
          workspace: ws.name,
        });
        actions = ws.slug ? (
          <View className="flex-row flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onPress={() => router.push(`/${ws.slug}/more/members`)}
            >
              <Text>{t("accountDeletion.blocker.openMembers")}</Text>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onPress={() =>
                router.push(`/${ws.slug}/more/settings/workspace`)
              }
            >
              <Text>{t("accountDeletion.blocker.openDeleteWorkspace")}</Text>
            </Button>
          </View>
        ) : null;
      }
      break;
    case "billing_payer":
      if (!ws || !ws.slug || !ws.role) {
        message = t("accountDeletion.blocker.billingPayerUnavailable");
        actions = ws ? (
          <View className="flex-row items-center gap-2">
            <Text className="text-caption text-muted-foreground">
              {t("accountDeletion.blocker.workspaceId")}:
            </Text>
            <Text selectable className="font-mono text-caption text-foreground">
              {ws.id}
            </Text>
            <Button
              size="sm"
              variant="outline"
              onPress={() => onCopyWorkspaceId(ws.id)}
            >
              <Text>{t("twoFactor.codes.copy")}</Text>
            </Button>
          </View>
        ) : null;
      } else {
        message = t("accountDeletion.blocker.billingPayer", {
          workspace: ws.name,
        });
        actions = (
          <Button
            size="sm"
            variant="outline"
            onPress={() => router.push(`/${ws.slug}/more/settings/billing`)}
          >
            <Text>{t("accountDeletion.blocker.openBilling")}</Text>
          </Button>
        );
      }
      break;
    case "subscription_active":
      if (!ws) {
        message = t("accountDeletion.blocker.unknown");
      } else {
        message = t("accountDeletion.blocker.subscriptionActive", {
          workspace: ws.name,
        });
        actions = ws.slug ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() => router.push(`/${ws.slug}/more/settings/billing`)}
          >
            <Text>{t("accountDeletion.blocker.openBilling")}</Text>
          </Button>
        ) : null;
      }
      break;
    case "billing_check_failed":
      message = t("accountDeletion.blocker.billingCheckFailed");
      actions = (
        <Button
          size="sm"
          variant="outline"
          disabled={retrying}
          onPress={onRetry}
        >
          <Text>{t("accountDeletion.blocker.checkAgain")}</Text>
        </Button>
      );
      break;
    default:
      message = t("accountDeletion.blocker.unknown");
      break;
  }

  return (
    <View className="px-4 py-3.5 gap-2.5">
      <Text className="text-body text-foreground">{message}</Text>
      {actions}
    </View>
  );
}
