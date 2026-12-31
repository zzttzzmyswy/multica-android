/**
 * Workspace Billing subscreen (iteration-67) — mirrors web
 * `packages/views/settings/components/billing-tab.tsx` semantics on the phone:
 *
 *   - Current plan card: plan + status badges, human-seat count, period end.
 *   - Upgrade to Pro (free workspaces only): month/year interval toggle,
 *     per-seat unit price × current seats estimate, Stripe Checkout confirm,
 *     then `Linking.openURL` to the hosted Checkout session.
 *   - Subscription management (existing subscription): Billing Portal session
 *     via idempotency-keyed POST, then open.
 *   - Usage & limits + Seats cards; seat reconcile for managers.
 *
 * Permission gate mirrors billing-tab.tsx:251-254 (`owner || admin` for
 * purchase/manage/reconcile affordances); the server is the authoritative
 * gate on every POST. Read-only members still see plan + limits.
 *
 * Divergence from web (intentional — phone, not a port):
 *   - No `?result=success` return-URL banner: mobile opens the Stripe session
 *     in the system browser, so the "payment done" signal is the user coming
 *     back — the entitlements query polls every 2s while `isSyncingCheckout`
 *     and refetches on AppState focus, so the plan flips to Pro shortly after
 *     return (billing-tab.tsx:285-296 uses the same refetchInterval trick).
 *   - Checkout confirm is a native `Alert.alert` (web uses an AlertDialog);
 *     Android has no single-dialog flow difference that matters here.
 */
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { Stack } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { WorkspaceSubscriptionInterval } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ApiError } from "@/data/api";
import {
  workspaceSubscriptionEntitlementsOptions,
  workspaceSubscriptionPricesOptions,
} from "@/data/queries/workspace-subscriptions";
import { appCallUsageOptions } from "@/data/queries/connected-apps";
import { resolveAppCallRow } from "@/lib/connected-apps";
import { storageUsageOptions } from "@/data/queries/storage";
import {
  formatStorageBytes,
  resolveStorageRow,
  storageUsageProgress,
} from "@/lib/storage-usage";
import { StorageCleanupSheet } from "@/components/settings/storage-cleanup-sheet";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import {
  useCreateWorkspaceSubscriptionCheckout,
  useCreateWorkspaceSubscriptionPortal,
  useReconcileWorkspaceSubscriptionSeats,
} from "@/data/mutations/workspace-subscriptions";
import { memberListOptions } from "@/data/queries/members";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import {
  BILLING_WORKSPACE_SUBSCRIPTIONS_FLAG,
  billingScreenState,
} from "@/lib/billing-capability";
import { useFeatureEnabled } from "@/data/queries/config";
import { cn } from "@/lib/utils";
import {
  formatStripeMinorAmount,
  planBadgeClass,
  statusBadgeClass,
} from "@/lib/billing-format";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const CHECKOUT_SYNC_TIMEOUT_MS = 30_000;

function formatDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
      date,
    );
  } catch {
    return null;
  }
}

function createIdempotencyKey(prefix: string, wsId: string | null): string {
  const suffix =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${wsId ?? "ws"}-${suffix}`.slice(0, 255);
}

const planLabel = (plan: string, t: (k: string) => string): string => {
  switch (plan) {
    case "free":
      return t("billing.planFree");
    case "pro":
      return t("billing.planPro");
    default:
      return t("billing.planUnknown");
  }
};

const statusLabel = (status: string, t: (k: string) => string): string => {
  switch (status) {
    case "inactive":
      return t("billing.statusInactive");
    case "active":
      return t("billing.statusActive");
    case "trialing":
      return t("billing.statusTrialing");
    case "past_due":
      return t("billing.statusPastDue");
    case "canceled":
      return t("billing.statusCanceled");
    default:
      return t("billing.statusUnknown");
  }
};

type SyncState = "idle" | "syncing" | "timedOut";

export default function BillingScreen() {
  const { t, locale } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const user = useAuthStore((s) => s.user);
  const theme = useThemePalette();
  const { resolveActorName } = useActorLookup();
  const [appCallsExpanded, setAppCallsExpanded] = useState(false);
  const [cleanupSheetOpen, setCleanupSheetOpen] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null);

  const { data: members = [], isFetched: membersFetched } = useQuery(
    memberListOptions(wsId),
  );
  const currentMember = members.find((m) => m.user_id === user?.id) ?? null;
  const canManage =
    currentMember?.role === "owner" || currentMember?.role === "admin";

  const [interval, setInterval] =
    useState<WorkspaceSubscriptionInterval>("month");
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [portalUnavailable, setPortalUnavailable] = useState(false);
  const [reconcileMessage, setReconcileMessage] = useState<string | null>(null);
  const checkoutIntentRef = useRef<{
    wsId: string | null;
    interval: WorkspaceSubscriptionInterval;
    key: string;
  } | null>(null);
  const portalIntentKeyRef = useRef<string | null>(null);
  const checkoutMutation = useCreateWorkspaceSubscriptionCheckout();
  const portalMutation = useCreateWorkspaceSubscriptionPortal();
  const reconcileMutation = useReconcileWorkspaceSubscriptionSeats();

  // Reset per-workspace transient state — mirrors billing-tab.tsx:265-273.
  useEffect(() => {
    checkoutIntentRef.current = null;
    portalIntentKeyRef.current = null;
    setPortalUnavailable(false);
    setActionError(null);
    setReconcileMessage(null);
    setCleanupMessage(null);
    setSyncState("idle");
  }, [wsId]);

  const isSyncingCheckout = syncState === "syncing";

  // Deployment capability (`billing_workspace_subscriptions`). While it is off
  // the read is not issued at all: the server answers 503 for every
  // cloud-subscription endpoint (`server/internal/handler/cloud_billing.go:76`),
  // so the query could only ever produce an error — and that error would be
  // rendered as "temporarily unavailable", which invites a retry the
  // deployment will never honour. Web refuses to render the tab at all in this
  // state (`settings-page.tsx:141`).
  const billingEnabled = useFeatureEnabled(BILLING_WORKSPACE_SUBSCRIPTIONS_FLAG);

  const entitlementQuery = useQuery({
    ...workspaceSubscriptionEntitlementsOptions(wsId),
    enabled: !!wsId && billingEnabled,
    refetchInterval: isSyncingCheckout ? 2_000 : false,
  });
  const entitlements = entitlementQuery.data;
  const appCallUsageQuery = useQuery({
    ...appCallUsageOptions(wsId),
    enabled: !!wsId && billingEnabled,
  });
  const appCallRow = resolveAppCallRow(
    appCallUsageQuery.data,
    appCallUsageQuery.isError,
    entitlements?.limits?.appToolCalls,
  );
  const storageUsageQuery = useQuery({
    ...storageUsageOptions(wsId),
    enabled: !!wsId && billingEnabled,
  });
  const storageRow = resolveStorageRow(
    storageUsageQuery.data,
    storageUsageQuery.isError,
    entitlements?.limits?.storageBytes,
  );
  const screenState = billingScreenState({
    enabled: billingEnabled,
    isPending: entitlementQuery.isPending,
    isError: entitlementQuery.isError,
  });

  const canUpgrade =
    entitlements?.plan === "free" &&
    entitlements.status !== "active" &&
    entitlements.status !== "trialing" &&
    entitlements.status !== "past_due";
  const pricesQuery = useQuery({
    ...workspaceSubscriptionPricesOptions(wsId),
    enabled: !!wsId && canUpgrade,
  });

  // Stop polling on success — mirrors billing-tab.tsx:308-313.
  useEffect(() => {
    if (isSyncingCheckout && entitlements?.plan === "pro") {
      setSyncState("idle");
    }
  }, [entitlements?.plan, isSyncingCheckout]);

  // After 30s of no Pro, keep the page usable; the query's focus refetch
  // still picks up the change when the user returns from the browser.
  useEffect(() => {
    if (!isSyncingCheckout) return;
    const timeout = setTimeout(() => setSyncState("timedOut"), CHECKOUT_SYNC_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [isSyncingCheckout]);

  const reportActionError = (error: unknown, fallback: string) => {
    if (error instanceof ApiError && error.status === 503) {
      setActionError(t("billing.errorTemporarilyUnavailable"));
      return;
    }
    if (error instanceof ApiError && error.status === 403) {
      setActionError(t("billing.errorPermissionChanged"));
      return;
    }
    setActionError(fallback);
  };

  const handleCheckout = async () => {
    setActionError(null);
    const existing = checkoutIntentRef.current;
    const intent =
      existing?.wsId === wsId && existing.interval === interval
        ? existing
        : { wsId, interval, key: createIdempotencyKey("workspace-checkout", wsId) };
    checkoutIntentRef.current = intent;
    try {
      const response = await checkoutMutation.mutateAsync({
        interval,
        idempotencyKey: intent.key,
      });
      if (!response?.url) {
        setActionError(t("billing.errorCheckoutResponse"));
        return;
      }
      checkoutIntentRef.current = null;
      await Linking.openURL(response.url).catch(() => {
        setActionError(t("billing.errorCheckoutFailed"));
      });
      // No `?result=success` return param on mobile (system browser): start
      // the 2s entitlements poll now; it stops when plan flips to pro.
      if (entitlements?.plan !== "pro") {
        setSyncState("syncing");
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        checkoutIntentRef.current = null;
        setActionError(t("billing.errorAlreadySubscribed"));
        await entitlementQuery.refetch();
        return;
      }
      if (
        !(error instanceof Error) ||
        !error.message.includes("timed out")
      ) {
        reportActionError(error, t("billing.errorCheckoutFailed"));
      }
    }
  };

  const handlePortal = async () => {
    setActionError(null);
    const key =
      portalIntentKeyRef.current ??
      createIdempotencyKey("workspace-portal", wsId);
    portalIntentKeyRef.current = key;
    try {
      const response = await portalMutation.mutateAsync(key);
      if (!response?.url) {
        setActionError(t("billing.errorPortalResponse"));
        return;
      }
      // A Portal URL is single-use; a later click is a new intent, while a
      // network failure above deliberately retains the key for safe retry.
      portalIntentKeyRef.current = null;
      await Linking.openURL(response.url).catch(() =>
        setActionError(t("billing.errorPortalFailed")),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        portalIntentKeyRef.current = null;
        setPortalUnavailable(true);
        setActionError(t("billing.errorPortalUnavailable"));
        await entitlementQuery.refetch();
        return;
      }
      reportActionError(error, t("billing.errorPortalFailed"));
    }
  };

  const handleReconcile = async () => {
    setActionError(null);
    setReconcileMessage(null);
    try {
      const response = await reconcileMutation.mutateAsync();
      if (!response) {
        setActionError(t("billing.errorReconcileResponse"));
        return;
      }
      setReconcileMessage(
        t("billing.seatsReconciled", {
          actual: response.actualSeats,
          billed: response.billedSeats,
        }),
      );
    } catch (error) {
      reportActionError(error, t("billing.errorReconcileFailed"));
    }
  };

  const startCheckoutConfirm = () => {
    Alert.alert(t("billing.confirmTitle"), t("billing.confirmDescription", {
      interval:
        interval === "month"
          ? t("billing.upgradeMonthly")
          : t("billing.upgradeYearly"),
      count: entitlements?.seats ?? 0,
    }), [
      { text: t("billing.actionCancel"), style: "cancel" },
      {
        text: t("billing.actionContinueToStripe"),
        onPress: () => void handleCheckout(),
      },
    ]);
  };

  // Capability absent — NOT a failure. There is no Retry here on purpose:
  // the deployment does not offer workspace subscriptions, so retrying the
  // read can never change the answer (web does not even render the tab).
  if (screenState === "disabled") {
    return (
      <ScrollView className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("screen.billing") }} />
        <View className="px-4 pt-4 gap-3">
          <View className="rounded-xl border border-border bg-card p-4 gap-2">
            <Text className="text-body font-semibold text-foreground">
              {t("billing.notEnabledTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("billing.notEnabledDescription")}
            </Text>
          </View>
        </View>
      </ScrollView>
    );
  }

  if (screenState === "loading") {
    return (
      <ScrollView className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("screen.billing") }} />
        <View className="px-4 py-6 gap-4">
          <View className="rounded-xl border border-border bg-card p-4 gap-3">
            <View className="h-5 w-40 rounded bg-muted" />
            <View className="h-4 w-full rounded bg-muted" />
            <View className="h-4 w-2/3 rounded bg-muted" />
          </View>
        </View>
      </ScrollView>
    );
  }

  if (entitlementQuery.isError || !entitlements) {
    return (
      <ScrollView className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("screen.billing") }} />
        <View className="px-4 pt-4 gap-3">
          <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 gap-2">
            <Text className="text-body font-semibold text-destructive">
              {t("billing.loadFailedTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("billing.loadFailedDescription")}
            </Text>
            <View className="pt-1">
              <Button variant="outline" onPress={() => entitlementQuery.refetch()}>
                <Ionicons name="refresh" size={15} color={theme.mutedForeground} />
                <Text>{t("billing.actionRetry")}</Text>
              </Button>
            </View>
          </View>
        </View>
      </ScrollView>
    );
  }

  const periodEnd = formatDate(entitlements.currentPeriodEnd, locale);
  const isPro = entitlements.plan === "pro";
  const hasManagedSubscription =
    isPro ||
    entitlements.status === "active" ||
    entitlements.status === "trialing" ||
    entitlements.status === "past_due";
  const isMutating =
    checkoutMutation.isPending ||
    portalMutation.isPending ||
    reconcileMutation.isPending;
  const selectedPrice = pricesQuery.data?.[interval] ?? null;
  const formattedUnitPrice = selectedPrice
    ? formatStripeMinorAmount(selectedPrice.unitAmount, selectedPrice.currency, locale)
    : null;
  const formattedEstimatedTotal =
    selectedPrice && entitlements.seats > 0
      ? formatStripeMinorAmount(
          selectedPrice.unitAmount * entitlements.seats,
          selectedPrice.currency,
          locale,
        )
      : null;
  const canRetryPrice = !pricesQuery.isLoading && selectedPrice === null;

  return (
    <ScrollView className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("screen.billing") }} />
      <View className="px-4 py-4 gap-5">
        <Text className="text-caption text-muted-foreground leading-4">
          {t("billing.description")}
        </Text>

        {syncState === "syncing" ? (
          <View className="rounded-xl border border-border bg-card px-4 py-3 gap-1 flex-row items-center gap-2">
            <ActivityIndicator size="small" />
            <View className="flex-1 gap-0.5">
              <Text className="text-body font-semibold text-foreground">
                {t("billing.returnSyncingTitle")}
              </Text>
              <Text className="text-caption text-muted-foreground">
                {t("billing.returnSyncingDescription")}
              </Text>
            </View>
          </View>
        ) : syncState === "timedOut" ? (
          <View className="rounded-xl border border-border bg-card px-4 py-3 gap-1">
            <Text className="text-body font-semibold text-foreground">
              {t("billing.returnSyncingTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("billing.returnTimeoutDescription")}
            </Text>
          </View>
        ) : null}

        {entitlements.status === "past_due" ? (
          <View className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 gap-1">
            <Text className="text-body font-semibold text-destructive">
              {t("billing.pastDueTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("billing.pastDueDescription")}
            </Text>
          </View>
        ) : null}

        {!canManage && membersFetched ? (
          <View className="rounded-xl border border-border bg-card px-4 py-3 gap-1">
            <Text className="text-body font-semibold text-foreground">
              {t("billing.readOnlyTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              {t("billing.readOnlyDescription")}
            </Text>
          </View>
        ) : null}

        {actionError ? (
          <View className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 gap-1">
            <Text className="text-body font-semibold text-destructive">
              {t("billing.errorTitle")}
            </Text>
            <Text className="text-caption text-muted-foreground">{actionError}</Text>
          </View>
        ) : null}

        {/* Current plan */}
        <Section
          title={t("billing.currentTitle")}
        >
          <View className="rounded-xl border border-border bg-card p-4 gap-3">
            <InfoRow
              label={t("billing.currentPlan")}
              description={t("billing.currentPlanDescription")}
              value={
                <View className="flex-row flex-wrap items-center gap-1.5">
                  <Badge className={planBadgeClass(entitlements.plan)}>
                    {planLabel(entitlements.plan, t)}
                  </Badge>
                  <Badge className={statusBadgeClass(entitlements.status)}>
                    {statusLabel(entitlements.status, t)}
                  </Badge>
                </View>
              }
            />
            <Separator />
            <InfoRow
              label={t("billing.currentMembers")}
              description={t("billing.currentMembersDescription")}
              value={
                <Text className="text-body font-medium text-foreground tabular-nums">
                  {t("billing.currentMemberCount", { count: entitlements.seats })}
                </Text>
              }
            />
            {periodEnd ? (
              <>
                <Separator />
                <InfoRow
                  label={t("billing.currentPeriodEnd")}
                  description={t("billing.currentPeriodEndDescription")}
                  value={
                    <Text className="text-body font-medium text-foreground tabular-nums">
                      {periodEnd}
                    </Text>
                  }
                />
              </>
            ) : null}
          </View>
        </Section>

        {/* Upgrade to Pro */}
        {canUpgrade ? (
          <Section
            title={t("billing.upgradeTitle")}
            description={t("billing.upgradeDescription")}
          >
            <View className="rounded-xl border border-border bg-card px-4 py-4 gap-3">
              <View className="flex-row gap-1 rounded-lg border border-border bg-background p-1">
                {(["month", "year"] as const).map((value) => (
                  <Pressable
                    key={value}
                    onPress={() => {
                      setInterval(value);
                      checkoutIntentRef.current = null;
                    }}
                    className={cn(
                      "flex-1 items-center rounded-md px-3 py-2",
                      interval === value ? "bg-foreground" : "bg-transparent",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-body font-medium",
                        interval === value
                          ? "text-background"
                          : "text-muted-foreground",
                      )}
                    >
                      {value === "month"
                        ? t("billing.upgradeMonthly")
                        : t("billing.upgradeYearly")}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text className="text-body font-medium text-foreground">
                {t("billing.upgradeProForTeam", { count: entitlements.seats })}
              </Text>

              {pricesQuery.isLoading ? (
                <View className="gap-2">
                  <View className="h-5 w-48 rounded bg-muted" />
                  <View className="h-4 w-64 rounded bg-muted" />
                </View>
              ) : formattedUnitPrice ? (
                <View className="gap-0.5">
                  <Text className="text-body font-semibold text-foreground tabular-nums">
                    {t("billing.upgradeUnitPrice", { price: formattedUnitPrice })}
                  </Text>
                  {formattedEstimatedTotal ? (
                    <Text className="text-caption text-muted-foreground tabular-nums">
                      {t(
                        interval === "month"
                          ? "billing.upgradeEstimatedMonthlyTotal"
                          : "billing.upgradeEstimatedYearlyTotal",
                        { price: formattedEstimatedTotal },
                      )}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <Text className="text-caption text-muted-foreground">
                {t("billing.upgradePriceAtCheckout")}
              </Text>

              {canRetryPrice ? (
                <View className="flex-row items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pricesQuery.isFetching}
                    onPress={() => pricesQuery.refetch()}
                  >
                    <Ionicons name="refresh" size={14} color={theme.mutedForeground} />
                    <Text>{t("billing.actionRetry")}</Text>
                  </Button>
                  {pricesQuery.isFetching ? (
                    <ActivityIndicator size="small" />
                  ) : null}
                </View>
              ) : null}

              {canManage ? (
                <Button
                  className="mt-1"
                  disabled={isMutating}
                  onPress={startCheckoutConfirm}
                >
                  <Ionicons name="card-outline" size={16} color={theme.primaryForeground} />
                  <Text>{t("billing.actionUpgrade")}</Text>
                </Button>
              ) : null}
            </View>
          </Section>
        ) : null}

        {/* Subscription management */}
        {hasManagedSubscription && canManage ? (
          <Section
            title={t("billing.managementTitle")}
            description={t("billing.managementDescription")}
          >
            <View className="rounded-xl border border-border bg-card p-4 gap-2">
              {!portalUnavailable ? (
                <Button
                  disabled={isMutating}
                  variant="outline"
                  onPress={() => void handlePortal()}
                >
                  {portalMutation.isPending ? (
                    <ActivityIndicator size="small" />
                  ) : (
                    <Ionicons name="open-outline" size={15} color={theme.mutedForeground} />
                  )}
                  <Text>{t("billing.actionManage")}</Text>
                </Button>
              ) : (
                <Text className="text-caption text-muted-foreground">
                  {t("billing.managementPortalUnavailable")}
                </Text>
              )}
            </View>
          </Section>
        ) : null}

        {/* Usage and limits */}
        <Section
          title={t("billing.limitsTitle")}
          description={t("billing.limitsDescription")}
        >
          <View className="rounded-xl border border-border bg-card p-4 gap-3">
            <InfoRow
              label={t("billing.limitsIssues")}
              description={t("billing.limitsIssuesDescription")}
              value={
                <Text className="text-body font-medium text-foreground tabular-nums">
                  {entitlements.issueWindow === null
                    ? t("billing.limitsUnlimited")
                    : new Intl.NumberFormat(locale).format(entitlements.issueWindow)}
                </Text>
              }
            />
            <Separator />
            <InfoRow
              label={t("billing.limitsAutopilots")}
              description={t("billing.limitsAutopilotsDescription")}
              value={
                <Text className="text-body font-medium text-foreground tabular-nums">
                  {entitlements.autopilotRuns === null
                    ? t("billing.limitsUnlimited")
                    : t("billing.limitsPerMonth", {
                        count: entitlements.autopilotRuns,
                      })}
                </Text>
              }
            />
            {appCallRow ? (
              <>
                <Separator />
                {appCallRow.kind === "unavailable" ? (
                  <InfoRow
                    label={t("billing.limitsAppCalls")}
                    description={t("billing.limitsAppCallsUnavailable")}
                    value={
                      <Button
                        variant="outline"
                        size="sm"
                        onPress={() => void appCallUsageQuery.refetch()}
                      >
                        <Text>{t("billing.actionRetry")}</Text>
                      </Button>
                    }
                  />
                ) : (
                  <View className="gap-2">
                    <InfoRow
                      label={t("billing.limitsAppCalls")}
                      description={
                        appCallRow.resetAt && formatDate(appCallRow.resetAt, locale)
                          ? t("billing.limitsAppCallsResets", {
                              date: formatDate(appCallRow.resetAt, locale) ?? "",
                            })
                          : t("billing.limitsAppCallsDescription")
                      }
                      value={
                        <Text
                          className={cn(
                            "text-body font-medium tabular-nums",
                            appCallRow.reached
                              ? "text-destructive"
                              : "text-foreground",
                          )}
                        >
                          {new Intl.NumberFormat(locale).format(appCallRow.used)}
                          {" / "}
                          {new Intl.NumberFormat(locale).format(appCallRow.limit)}
                        </Text>
                      }
                    />
                    <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <View
                        style={{
                          width: `${Math.min(
                            100,
                            appCallRow.limit > 0
                              ? Math.round((appCallRow.used / appCallRow.limit) * 100)
                              : 0,
                          )}%`,
                        }}
                        className={cn(
                          "h-full rounded-full",
                          appCallRow.reached ? "bg-destructive" : "bg-primary",
                        )}
                      />
                    </View>
                    {appCallRow.reached ? (
                      <Text className="text-caption text-destructive">
                        {t("billing.limitsAppCallsReached")}
                      </Text>
                    ) : null}
                    {appCallRow.members.length > 0 ? (
                      <View className="gap-1.5 pt-1">
                        <Pressable
                          onPress={() => setAppCallsExpanded((v) => !v)}
                          className="flex-row items-center gap-1"
                        >
                          <Ionicons
                            name={
                              appCallsExpanded ? "chevron-down" : "chevron-forward"
                            }
                            size={14}
                            color={theme.mutedForeground}
                          />
                          <Text className="text-caption font-medium text-muted-foreground">
                            {t("billing.limitsAppCallsByMember", {
                              count: appCallRow.members.length,
                            })}
                          </Text>
                        </Pressable>
                        {appCallsExpanded ? (
                          <View className="rounded-lg border border-border/70 bg-background/60 overflow-hidden">
                            {appCallRow.members.map((m, idx) => (
                              <View
                                key={m.userId ?? `system-${idx}`}
                                className={cn(
                                  "flex-row items-center justify-between px-3 py-2",
                                  idx > 0 && "border-t border-border/60",
                                )}
                              >
                                <Text
                                  className="flex-1 text-caption text-foreground"
                                  numberOfLines={1}
                                >
                                  {m.userId
                                    ? actorNameText(
                                        resolveActorName("member", m.userId),
                                      )
                                    : t("billing.limitsAppCallsSystem")}
                                </Text>
                                <Text className="text-caption font-medium tabular-nums text-muted-foreground">
                                  {new Intl.NumberFormat(locale).format(m.calls)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                )}
              </>
            ) : null}
            {storageRow ? (
              <>
                <Separator />
                {storageRow.kind === "unavailable" ? (
                  <InfoRow
                    label={t("billing.limitsStorage")}
                    description={t("billing.limitsStorageUnavailable")}
                    value={
                      <View className="items-end gap-1.5">
                        {storageRow.limitBytes !== null ? (
                          <Text className="text-body font-medium tabular-nums text-foreground">
                            {formatStorageBytes(storageRow.limitBytes, locale)}
                          </Text>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={storageUsageQuery.isFetching}
                          onPress={() => void storageUsageQuery.refetch()}
                        >
                          <Text>{t("billing.actionRetry")}</Text>
                        </Button>
                      </View>
                    }
                  />
                ) : (
                  <View className="gap-2">
                    <InfoRow
                      label={t("billing.limitsStorage")}
                      description={t("billing.limitsStorageDescription")}
                      value={
                        <Text
                          className={cn(
                            "text-body font-medium tabular-nums",
                            storageRow.reached
                              ? "text-destructive"
                              : "text-foreground",
                          )}
                        >
                          {formatStorageBytes(storageRow.usedBytes, locale)}
                          {" / "}
                          {formatStorageBytes(storageRow.limitBytes, locale)}
                        </Text>
                      }
                    />
                    <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <View
                        style={{
                          width: `${Math.round(
                            storageUsageProgress(
                              storageRow.usedBytes,
                              storageRow.limitBytes,
                            ),
                          )}%`,
                        }}
                        className={cn(
                          "h-full rounded-full",
                          storageRow.reached ? "bg-destructive" : "bg-primary",
                        )}
                      />
                    </View>
                    {storageRow.reached ? (
                      <Text className="text-caption text-destructive">
                        {t("billing.limitsStorageReached")}
                      </Text>
                    ) : null}
                    {cleanupMessage ? (
                      <Text className="text-caption text-emerald-600 dark:text-emerald-400">
                        {cleanupMessage}
                      </Text>
                    ) : null}
                    {canManage ? (
                      <View className="pt-0.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="self-start"
                          onPress={() => {
                            setCleanupMessage(null);
                            setCleanupSheetOpen(true);
                          }}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color={theme.mutedForeground}
                          />
                          <Text>{t("billing.storageCleanup.action")}</Text>
                        </Button>
                      </View>
                    ) : null}
                  </View>
                )}
              </>
            ) : null}
          </View>
        </Section>

        {/* Seats */}
        <Section
          title={t("billing.seatsTitle")}
          description={t("billing.seatsDescription")}
        >
          <View className="rounded-xl border border-border bg-card p-4 gap-3">
            {reconcileMessage ? (
              <View className="rounded-lg border border-border bg-secondary/40 px-3 py-2">
                <Text className="text-caption text-foreground">
                  {t("billing.seatsUpdated")} — {reconcileMessage}
                </Text>
              </View>
            ) : null}
            <InfoRow
              label={t("billing.seatsHumanMembers")}
              description={t("billing.seatsHumanMembersDescription")}
              value={
                <View className="gap-2 items-end">
                  <Text className="text-body font-medium text-foreground tabular-nums">
                    {t("billing.currentMemberCount", { count: entitlements.seats })}
                  </Text>
                  {canManage && hasManagedSubscription ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isMutating}
                      onPress={() => void handleReconcile()}
                    >
                      {reconcileMutation.isPending ? (
                        <ActivityIndicator size="small" />
                      ) : (
                        <Ionicons name="refresh" size={14} color={theme.mutedForeground} />
                      )}
                      <Text>{t("billing.actionRefreshSeats")}</Text>
                    </Button>
                  ) : null}
                </View>
              }
            />
          </View>
        </Section>
      </View>

      <StorageCleanupSheet
        visible={cleanupSheetOpen}
        wsId={wsId}
        usage={storageUsageQuery.data}
        onClose={() => setCleanupSheetOpen(false)}
        onCleaned={(result) => {
          const size = formatStorageBytes(result.freedBytes, locale);
          setCleanupMessage(
            result.remainingCount > 0 || result.hasMore
              ? t("billing.storageCleanup.partial", { size })
              : t("billing.storageCleanup.success", { size }),
          );
        }}
      />
    </ScrollView>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="px-0.5 gap-0.5">
        <Text className="text-body font-semibold text-foreground">{title}</Text>
        {description ? (
          <Text className="text-caption text-muted-foreground">{description}</Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Badge({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <View className={cn("rounded-full px-2 py-0.5", className ?? "bg-muted")}>
      <Text className="text-micro font-medium text-background">{children}</Text>
    </View>
  );
}

function InfoRow({
  label,
  description,
  value,
}: {
  label: string;
  description?: string;
  value: React.ReactNode;
}) {
  return (
    <View className="flex-row items-start justify-between gap-3">
      <View className="flex-1 gap-0.5">
        <Text className="text-body font-medium text-foreground">{label}</Text>
        {description ? (
          <Text className="text-caption text-muted-foreground leading-4">
            {description}
          </Text>
        ) : null}
      </View>
      {value}
    </View>
  );
}