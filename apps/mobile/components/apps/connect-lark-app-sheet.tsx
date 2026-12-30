import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import type {
  AppAccountScope,
  LarkAuthBeginResponse,
  LarkDomainPreset,
  LarkRegisterBeginResponse,
} from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { AppLogo } from "@/components/apps/app-logo";
import { api } from "@/data/api";
import {
  appsOverviewOptions,
  connectedAppsKeys,
  useViewerAppsOverview,
} from "@/data/queries/connected-apps";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import { APP_ACTION_CLASSES, DEFAULT_LARK_DOMAINS } from "@/lib/connected-apps";
import { appClassDescription, appClassLabel } from "@/components/apps/app-labels";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

type Step = "disclosure" | "register" | "auth";

/**
 * Multi-step connect & scope-management sheet for the native Feishu / Lark CLI
 * app (MUL-11014):
 *   1. Disclosure + Feishu/Lark region switch + optional manual App ID/Secret
 *   2. One-click device-flow registration (open verification URL + copy user
 *      code + poll until app is created)
 *   3. Domain presets + incremental scopes + OAuth device-flow authorization &
 *      polling
 */
export function ConnectLarkAppSheet({
  visible,
  onClose,
  scope,
  name,
  initialStep = "disclosure",
  requestedScopes,
  onConnected,
}: {
  visible: boolean;
  onClose: () => void;
  scope: AppAccountScope;
  name: string;
  initialStep?: "disclosure" | "auth";
  requestedScopes?: string[];
  onConnected?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const qc = useQueryClient();
  const { resolveActorName } = useActorLookup();
  const overview = useQuery({ ...appsOverviewOptions(wsId), enabled: visible });
  const viewerOverview = useViewerAppsOverview(wsId, overview.data);

  const [step, setStep] = useState<Step>(initialStep);
  const [brand, setBrand] = useState<"feishu" | "lark">("feishu");
  const [manualOpen, setManualOpen] = useState(false);
  const [manualAppId, setManualAppId] = useState("");
  const [manualAppSecret, setManualAppSecret] = useState("");
  const [domainsCatalog, setDomainsCatalog] =
    useState<readonly LarkDomainPreset[]>(DEFAULT_LARK_DOMAINS);
  const [selectedDomains, setSelectedDomains] = useState<string[]>(() =>
    DEFAULT_LARK_DOMAINS.filter((d) => d.recommended).map((d) => d.key),
  );
  const [existingAppId, setExistingAppId] = useState<string | null>(null);
  const [existingAppBrand, setExistingAppBrand] = useState<
    "feishu" | "lark" | null
  >(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [registerSession, setRegisterSession] =
    useState<LarkRegisterBeginResponse | null>(null);
  const [authSession, setAuthSession] =
    useState<LarkAuthBeginResponse | null>(null);
  const closedRef = useRef(false);

  const agentNames = useMemo(
    () =>
      (viewerOverview?.agent_apps ?? [])
        .filter((a) => a.toolkit_slug === "feishu" && a.account_scope === scope)
        .map((a) => actorNameText(resolveActorName("agent", a.agent_id))),
    [viewerOverview, scope, resolveActorName],
  );

  const startRegisterSession = async (targetBrand: "feishu" | "lark") => {
    setBusy(true);
    setErrorMsg(null);
    setCopiedCode(false);
    setRegisterSession(null);
    try {
      const res = await api.beginLarkAppRegister(scope, targetBrand);
      if (closedRef.current) return;
      setRegisterSession(res);
      setStep("register");
    } catch (e) {
      if (closedRef.current) return;
      setErrorMsg(
        e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
      );
    } finally {
      if (!closedRef.current) setBusy(false);
    }
  };

  const startAuthSession = async (
    domains: string[],
    extraScopes?: string[],
    replaceScopes?: boolean,
  ) => {
    setBusy(true);
    setErrorMsg(null);
    setCopiedCode(false);
    setAuthSession(null);
    try {
      const res = await api.beginLarkAppAuth(scope, {
        domains,
        scopes: extraScopes && extraScopes.length > 0 ? extraScopes : undefined,
        replaceScopes: replaceScopes ? true : undefined,
      });
      if (closedRef.current) return;
      const nextBrand = res.brand === "lark" ? "lark" : "feishu";
      setAuthSession(res);
      setExistingAppId(res.app_id);
      setExistingAppBrand(nextBrand);
      setBrand(nextBrand);
      setStep("auth");
    } catch (e) {
      if (closedRef.current) return;
      setErrorMsg(
        e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
      );
    } finally {
      if (!closedRef.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    closedRef.current = false;
    setStep(initialStep);
    setErrorMsg(null);
    setCopiedCode(false);
    setRegisterSession(null);
    setAuthSession(null);
    setManualOpen(false);

    void (async () => {
      try {
        const info = await api.getLarkAppDomains();
        if (closedRef.current) return;
        if (info.domains?.length) {
          setDomainsCatalog(info.domains);
        }
        if (info.existing_app?.app_id) {
          const savedBrand =
            info.existing_app.brand === "lark" ? "lark" : "feishu";
          setExistingAppId(info.existing_app.app_id);
          setExistingAppBrand(savedBrand);
          setBrand(savedBrand);
          const granted = info.existing_app.granted_domains ?? [];
          if (granted.length > 0) {
            setSelectedDomains(granted);
          }
          if (initialStep === "auth") {
            const domainsToUse =
              granted.length > 0
                ? granted
                : DEFAULT_LARK_DOMAINS.filter((d) => d.recommended).map(
                    (d) => d.key,
                  );
            await startAuthSession(domainsToUse, requestedScopes);
          }
        } else {
          setExistingAppId(null);
          setExistingAppBrand(null);
          if (initialStep === "auth") {
            setStep("disclosure");
          }
        }
      } catch {
        // Keep default domains; errors surface on submit.
      }
    })();

    return () => {
      closedRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialStep]);

  // Poll registration device flow
  useEffect(() => {
    if (!visible || step !== "register" || !registerSession) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let currentToken = registerSession.session_token;
    let intervalMs = Math.max(2000, (registerSession.interval || 5) * 1000);

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await api.pollLarkAppRegister(scope, currentToken);
        if (cancelled) return;
        if (res.session_token) currentToken = res.session_token;
        if (res.brand === "lark" || res.brand === "feishu") {
          setBrand(res.brand);
        }
        if (res.status === "ready" && res.app_id) {
          setExistingAppId(res.app_id);
          if (res.brand === "lark" || res.brand === "feishu") {
            setExistingAppBrand(res.brand);
          }
          await startAuthSession(selectedDomains, requestedScopes);
          return;
        }
        if (
          res.status === "expired" ||
          res.status === "denied" ||
          res.status === "error"
        ) {
          setErrorMsg(res.message || t("apps.lark.qrExpired"));
          return;
        }
        if (res.interval && res.interval > 0) {
          intervalMs = Math.max(2000, res.interval * 1000);
        }
        timer = setTimeout(poll, intervalMs);
      } catch (e) {
        if (cancelled) return;
        setErrorMsg(
          e instanceof Error && e.message
            ? e.message
            : t("apps.toast.connectFailed"),
        );
      }
    };

    timer = setTimeout(poll, intervalMs);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, step, registerSession?.session_token]);

  // Poll OAuth device flow
  useEffect(() => {
    if (!visible || step !== "auth" || !authSession) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let intervalMs = Math.max(2000, (authSession.interval || 5) * 1000);

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await api.pollLarkAppAuth(scope, authSession.session_token);
        if (cancelled) return;
        if (res.status === "connected") {
          await qc.invalidateQueries({
            queryKey: connectedAppsKeys.all(wsId),
          });
          onClose();
          onConnected?.();
          return;
        }
        if (
          res.status === "expired" ||
          res.status === "denied" ||
          res.status === "error"
        ) {
          setErrorMsg(res.message || t("apps.lark.qrExpired"));
          return;
        }
        if (res.interval && res.interval > 0) {
          intervalMs = Math.max(2000, res.interval * 1000);
        }
        timer = setTimeout(poll, intervalMs);
      } catch (e) {
        if (cancelled) return;
        setErrorMsg(
          e instanceof Error && e.message
            ? e.message
            : t("apps.toast.connectFailed"),
        );
      }
    };

    timer = setTimeout(poll, intervalMs);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, step, authSession?.session_token]);

  const handleContinueFromDisclosure = async () => {
    if (manualOpen) {
      if (!manualAppId.trim() || !manualAppSecret.trim()) {
        setErrorMsg(t("apps.lark.manualRequired"));
        return;
      }
      setBusy(true);
      setErrorMsg(null);
      try {
        const saved = await api.saveLarkManualApp(
          scope,
          brand,
          manualAppId.trim(),
          manualAppSecret.trim(),
        );
        if (closedRef.current) return;
        setExistingAppId(saved.app_id);
        setExistingAppBrand(saved.brand === "lark" ? "lark" : "feishu");
        await startAuthSession(selectedDomains, requestedScopes);
      } catch (e) {
        if (closedRef.current) return;
        setErrorMsg(
          e instanceof Error && e.message ? e.message : t("apps.toast.failed"),
        );
        setBusy(false);
      }
      return;
    }
    if (existingAppId && existingAppBrand === brand) {
      await startAuthSession(selectedDomains, requestedScopes);
      return;
    }
    await startRegisterSession(brand);
  };

  const toggleDomain = (key: string) => {
    const next = selectedDomains.includes(key)
      ? selectedDomains.filter((d) => d !== key)
      : [...selectedDomains, key];
    if (next.length === 0) return;
    setSelectedDomains(next);
    if (step === "auth") {
      const replaceScopes = !(requestedScopes && requestedScopes.length > 0);
      void startAuthSession(next, requestedScopes, replaceScopes);
    }
  };

  const domainLabel = (key: string): string => {
    const map: Record<string, string> = {
      docs: t("apps.lark.domain.docs"),
      drive: t("apps.lark.domain.drive"),
      calendar: t("apps.lark.domain.calendar"),
      im: t("apps.lark.domain.im"),
      base: t("apps.lark.domain.base"),
      sheets: t("apps.lark.domain.sheets"),
      task: t("apps.lark.domain.task"),
      wiki: t("apps.lark.domain.wiki"),
      contact: t("apps.lark.domain.contact"),
      mail: t("apps.lark.domain.mail"),
      approval: t("apps.lark.domain.approval"),
      minutes: t("apps.lark.domain.minutes"),
      okr: t("apps.lark.domain.okr"),
    };
    return map[key] ?? key;
  };

  const verificationUrl =
    step === "register"
      ? registerSession?.verification_url
      : authSession?.verification_url;
  const userCode =
    step === "register" ? registerSession?.user_code : authSession?.user_code;

  const openVerification = () => {
    if (!verificationUrl) return;
    void Linking.openURL(verificationUrl).catch(() => {
      Alert.alert(t("common.error"), t("apps.toast.connectFailed"));
    });
  };

  const copyCode = async () => {
    if (!userCode) return;
    await Clipboard.setStringAsync(userCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !busy && onClose()}
    >
      <Pressable
        className="flex-1 justify-end bg-black/50"
        onPress={() => !busy && onClose()}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="max-h-[90%] rounded-t-2xl border-t border-border bg-background px-5 pt-4 pb-6"
        >
          <View className="mb-3 flex-row items-center gap-2.5">
            <AppLogo slug="feishu" name={name} size={28} />
            <Text
              className="flex-1 text-title-sm font-semibold text-foreground"
              numberOfLines={1}
            >
              {step === "disclosure"
                ? t("apps.disclosure.title", { app: name })
                : step === "register"
                  ? brand === "lark"
                    ? t("apps.lark.registerTitleLark")
                    : t("apps.lark.registerTitleFeishu")
                  : t("apps.lark.authTitle")}
            </Text>
            <Pressable
              onPress={() => !busy && onClose()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
            >
              <Ionicons name="close" size={20} color={theme.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {step === "disclosure" ? (
              <View className="gap-3.5">
                <Text className="text-caption text-muted-foreground">
                  {t("apps.disclosure.personalSubtitle")}
                </Text>

                {/* Region switcher */}
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-caption font-medium text-foreground">
                    {t("apps.lark.regionLabel")}
                  </Text>
                  <View className="flex-row rounded-lg border border-border bg-muted p-0.5">
                    {(["feishu", "lark"] as const).map((region) => (
                      <Pressable
                        key={region}
                        onPress={() => setBrand(region)}
                        className={cn(
                          "rounded-md px-3 py-1",
                          brand === region ? "bg-background" : "bg-transparent",
                        )}
                      >
                        <Text
                          className={cn(
                            "text-caption font-medium",
                            brand === region
                              ? "text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {region === "feishu"
                            ? t("apps.lark.regionFeishu")
                            : t("apps.lark.regionLark")}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Capabilities */}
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

                {/* Affected agents + privacy */}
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
                      name="lock-closed-outline"
                      size={15}
                      color={theme.mutedForeground}
                      style={{ marginTop: 2 }}
                    />
                    <Text className="flex-1 text-caption leading-5 text-foreground">
                      {t("apps.disclosure.visibilityPersonal")}
                    </Text>
                  </View>
                </View>

                {/* Collapsible manual App ID / Secret */}
                <View className="gap-2">
                  <Pressable
                    onPress={() => {
                      setManualOpen((v) => !v);
                      setErrorMsg(null);
                    }}
                    className="flex-row items-center gap-1.5 py-1"
                  >
                    <Ionicons
                      name={manualOpen ? "chevron-down" : "chevron-forward"}
                      size={15}
                      color={theme.mutedForeground}
                    />
                    <Text className="text-caption font-medium text-muted-foreground">
                      {t("apps.lark.manualToggle")}
                    </Text>
                  </Pressable>
                  {manualOpen ? (
                    <View className="gap-2 rounded-xl border border-border bg-card p-3">
                      <TextInput
                        value={manualAppId}
                        onChangeText={setManualAppId}
                        placeholder={t("apps.lark.manualAppIdPlaceholder")}
                        placeholderTextColor={theme.mutedForeground}
                        autoCapitalize="none"
                        autoCorrect={false}
                        className="rounded-lg border border-border bg-background px-3 py-2 text-body text-foreground"
                      />
                      <TextInput
                        value={manualAppSecret}
                        onChangeText={setManualAppSecret}
                        placeholder={t("apps.lark.manualAppSecretPlaceholder")}
                        placeholderTextColor={theme.mutedForeground}
                        secureTextEntry
                        autoCapitalize="none"
                        autoCorrect={false}
                        className="rounded-lg border border-border bg-background px-3 py-2 text-body text-foreground"
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            {step === "register" ? (
              <View className="gap-3.5">
                <LarkStepIndicator step="register" />
                <Text className="text-caption leading-5 text-muted-foreground">
                  {t("apps.lark.registerDescription")}
                </Text>

                <View className="rounded-xl border border-border bg-card p-4 gap-3 items-center">
                  {userCode ? (
                    <View className="items-center gap-1">
                      <Text className="text-micro text-muted-foreground">
                        {t("apps.lark.userCodeLabel")}
                      </Text>
                      <View className="flex-row items-center gap-2">
                        <Text className="text-title-md font-bold tracking-widest text-foreground">
                          {userCode}
                        </Text>
                        <Pressable
                          onPress={() => void copyCode()}
                          className="rounded-md border border-border bg-muted px-2.5 py-1"
                        >
                          <Text className="text-caption font-medium text-foreground">
                            {copiedCode ? t("common.copied") : t("common.copy")}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                  <Button
                    disabled={!verificationUrl}
                    onPress={openVerification}
                    className="w-full"
                  >
                    <Ionicons
                      name="open-outline"
                      size={16}
                      color={theme.primaryForeground}
                    />
                    <Text>{t("apps.lark.openInBrowser")}</Text>
                  </Button>

                  <Text className="text-caption text-center text-muted-foreground">
                    {t("apps.lark.crossBrandHint")}
                  </Text>
                </View>

                {!errorMsg ? (
                  <View className="flex-row items-center gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5">
                    <ActivityIndicator size="small" color={theme.brand} />
                    <Text className="flex-1 text-caption text-muted-foreground">
                      {t("apps.lark.waitingScan")}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {step === "auth" ? (
              <View className="gap-3.5">
                <LarkStepIndicator step="auth" />
                <Text className="text-caption text-muted-foreground">
                  {existingAppId
                    ? t("apps.lark.authDescription", { appId: existingAppId })
                    : t("apps.loading")}
                </Text>

                {/* Domain selection */}
                <View className="gap-2">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-caption font-medium text-foreground">
                      {t("apps.lark.selectedDomains", {
                        count: selectedDomains.length,
                      })}
                    </Text>
                    {requestedScopes && requestedScopes.length > 0 ? (
                      <View className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5">
                        <Text className="text-micro font-medium text-brand">
                          +{requestedScopes.length}{" "}
                          {t("apps.lark.incrementalScopesBadge")}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View className="flex-row flex-wrap gap-1.5">
                    {domainsCatalog.map((d) => {
                      const active = selectedDomains.includes(d.key);
                      return (
                        <Pressable
                          key={d.key}
                          disabled={busy}
                          onPress={() => toggleDomain(d.key)}
                          className={cn(
                            "flex-row items-center gap-1 rounded-full border px-2.5 py-1",
                            active
                              ? "border-brand bg-brand/15"
                              : "border-border bg-background",
                          )}
                        >
                          <Ionicons
                            name={active ? "checkmark" : "add"}
                            size={12}
                            color={
                              active ? theme.brand : theme.mutedForeground
                            }
                          />
                          <Text
                            className={cn(
                              "text-caption",
                              active
                                ? "font-medium text-brand"
                                : "text-muted-foreground",
                            )}
                          >
                            {domainLabel(d.key)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Device auth card */}
                <View className="rounded-xl border border-border bg-card p-4 gap-3 items-center">
                  {busy && !verificationUrl ? (
                    <ActivityIndicator size="small" color={theme.brand} />
                  ) : null}
                  {userCode ? (
                    <View className="items-center gap-1">
                      <Text className="text-micro text-muted-foreground">
                        {t("apps.lark.userCodeLabel")}
                      </Text>
                      <View className="flex-row items-center gap-2">
                        <Text className="text-title-md font-bold tracking-widest text-foreground">
                          {userCode}
                        </Text>
                        <Pressable
                          onPress={() => void copyCode()}
                          className="rounded-md border border-border bg-muted px-2.5 py-1"
                        >
                          <Text className="text-caption font-medium text-foreground">
                            {copiedCode ? t("common.copied") : t("common.copy")}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                  <Button
                    disabled={!verificationUrl}
                    onPress={openVerification}
                    className="w-full"
                  >
                    <Ionicons
                      name="open-outline"
                      size={16}
                      color={theme.primaryForeground}
                    />
                    <Text>{t("apps.lark.openInBrowser")}</Text>
                  </Button>

                  <Text className="text-caption text-center text-muted-foreground">
                    {t("apps.lark.tokenManagedNote")}
                  </Text>
                </View>

                {!errorMsg ? (
                  <View className="flex-row items-center gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5">
                    <ActivityIndicator size="small" color={theme.brand} />
                    <Text className="flex-1 text-caption text-muted-foreground">
                      {t("apps.lark.autoResumeNote")}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {errorMsg ? (
              <View className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2">
                <Text className="text-caption text-destructive">{errorMsg}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer actions */}
          <View className="mt-4 flex-row items-center justify-between gap-2">
            {step === "disclosure" ? (
              <>
                <Button variant="ghost" disabled={busy} onPress={onClose}>
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  disabled={busy}
                  onPress={() => void handleContinueFromDisclosure()}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={theme.primaryForeground} />
                  ) : (
                    <Ionicons
                      name="arrow-forward"
                      size={16}
                      color={theme.primaryForeground}
                    />
                  )}
                  <Text>{t("apps.disclosure.continue")}</Text>
                </Button>
              </>
            ) : step === "register" ? (
              <>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setStep("disclosure")}
                >
                  <Text>{t("common.back")}</Text>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onPress={() => void startRegisterSession(brand)}
                >
                  <Ionicons
                    name="refresh"
                    size={15}
                    color={theme.foreground}
                  />
                  <Text>{t("apps.lark.refreshLink")}</Text>
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" disabled={busy} onPress={onClose}>
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onPress={() =>
                    void startAuthSession(selectedDomains, requestedScopes)
                  }
                >
                  <Ionicons
                    name="refresh"
                    size={15}
                    color={theme.foreground}
                  />
                  <Text>{t("apps.lark.refreshLink")}</Text>
                </Button>
              </>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function LarkStepIndicator({ step }: { step: "register" | "auth" }) {
  const { t } = useTranslation();
  const creating = step === "register";
  return (
    <View className="flex-row items-center gap-2 rounded-xl bg-muted px-3 py-2">
      <View
        className={cn(
          "h-5 w-5 items-center justify-center rounded-full",
          creating ? "bg-brand" : "bg-emerald-600",
        )}
      >
        <Text className="text-micro font-bold text-white">
          {creating ? "1" : "✓"}
        </Text>
      </View>
      <Text
        className={cn(
          "text-caption",
          creating ? "font-semibold text-foreground" : "text-muted-foreground",
        )}
      >
        {t("apps.lark.stepCreateApp")}
      </Text>
      <View className="h-px flex-1 bg-border" />
      <View
        className={cn(
          "h-5 w-5 items-center justify-center rounded-full",
          creating ? "border border-border bg-background" : "bg-brand",
        )}
      >
        <Text
          className={cn(
            "text-micro font-bold",
            creating ? "text-muted-foreground" : "text-white",
          )}
        >
          2
        </Text>
      </View>
      <Text
        className={cn(
          "text-caption",
          creating ? "text-muted-foreground" : "font-semibold text-foreground",
        )}
      >
        {t("apps.lark.stepAuthorize")}
      </Text>
    </View>
  );
}
