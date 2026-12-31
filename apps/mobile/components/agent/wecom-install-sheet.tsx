/**
 * WeCom install sheet supporting BOTH QR scan-code installation and manual BYO
 * credentials (iteration 330).
 *
 * Mirrors `web/main:packages/views/settings/components/wecom-channel-authorization.tsx`
 * alongside the existing BYO flow:
 *   - When `scanSupported` is true, opens on the "Scan QR" tab with a segmented
 *     switch to "Manual credentials" (when `scanSupported` is false, renders
 *     the manual credentials form directly).
 *   - QR Scan flow:
 *       1. POST `/wecom/install/begin` with a per-gesture `Idempotency-Key`.
 *       2. Shows `creating` preparing state while the worker fetches a QR.
 *       3. Polls GET `/wecom/install/:sessionId` until `pending` (shows SVG QR
 *          + countdown + Open/Copy link), `success` (invalidates `wecomKeys`
 *          and closes), or `error` (maps all 10 terminal error codes to
 *          localized copy + Retry button).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { QrCodeView } from "@/components/ui/qr-code-view";
import { api, ApiError } from "@/data/api";
import { wecomKeys } from "@/data/queries/integrations";
import { useRegisterWecomBYO } from "@/data/mutations/channels";
import {
  byoFieldErrors,
  byoRequestBody,
  isByoSubmittable,
  type ByoFormValues,
} from "@/lib/integration-bind";
import {
  wecomPollIntervalMs,
  wecomScanBeginHttpErrorReason,
  wecomScanErrorKey,
  wecomScanPollHttpErrorReason,
} from "@/lib/im-channel-flows";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

type TabMode = "scan" | "byo";
type ScanStatus = "creating" | "pending" | "success" | "error";

function createWecomIdempotencyKey(wsId: string, agentId: string): string {
  const suffix =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `wecom-scan-${wsId}-${agentId}-${suffix}`.slice(0, 255);
}

export function WecomInstallSheet({
  wsId,
  agentId,
  scanSupported,
  onClose,
}: {
  wsId: string;
  agentId: string;
  scanSupported: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [tab, setTab] = useState<TabMode>(scanSupported ? "scan" : "byo");

  // ── Scan state ────────────────────────────────────────────────────────
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<ScanStatus>("creating");
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [expiresInSeconds, setExpiresInSeconds] = useState<number | null>(null);
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState<number>(1);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [beginning, setBeginning] = useState(false);
  const [copied, setCopied] = useState(false);
  const closedRef = useRef(false);

  // ── BYO state ─────────────────────────────────────────────────────────
  const registerWecom = useRegisterWecomBYO();
  const [byoValues, setByoValues] = useState<ByoFormValues>({});
  const [showByoErrors, setShowByoErrors] = useState(false);
  const [byoSubmitError, setByoSubmitError] = useState<string | null>(null);

  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
    };
  }, []);

  const beginScan = useCallback(async () => {
    setBeginning(true);
    setScanStatus("creating");
    setSessionId(null);
    setQrCodeUrl(null);
    setExpiresInSeconds(null);
    setErrorReason(null);
    setCopied(false);

    const key = createWecomIdempotencyKey(wsId, agentId);
    try {
      const res = await api.beginWecomInstall(wsId, agentId, key);
      if (closedRef.current) return;
      if (!res.session_id || res.status === "error") {
        setScanStatus("error");
        setErrorReason("internal_error");
        return;
      }
      setSessionId(res.session_id);
      setPollIntervalSeconds(res.poll_interval_seconds ?? 1);
      setScanStatus(res.status === "pending" ? "pending" : "creating");
    } catch (e) {
      if (closedRef.current) return;
      const httpStatus = e instanceof ApiError ? e.status : 0;
      setScanStatus("error");
      setErrorReason(wecomScanBeginHttpErrorReason(httpStatus));
    } finally {
      if (!closedRef.current) setBeginning(false);
    }
  }, [agentId, wsId]);

  // Kick off QR session when on scan tab and not yet started.
  const scanStartedRef = useRef(false);
  useEffect(() => {
    if (tab !== "scan" || !scanSupported) return;
    if (scanStartedRef.current) return;
    scanStartedRef.current = true;
    void beginScan();
  }, [tab, scanSupported, beginScan]);

  // Poll loop for scan session while creating/pending.
  useEffect(() => {
    if (
      tab !== "scan" ||
      !sessionId ||
      (scanStatus !== "creating" && scanStatus !== "pending")
    ) {
      return;
    }
    const intervalMs = wecomPollIntervalMs(pollIntervalSeconds);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await api.getWecomInstallStatus(wsId, sessionId);
        if (cancelled) return;
        if (res.poll_interval_seconds) {
          setPollIntervalSeconds(res.poll_interval_seconds);
        }
        if (res.qr_code_url) {
          setQrCodeUrl(res.qr_code_url);
        }
        if (typeof res.expires_in_seconds === "number") {
          setExpiresInSeconds(res.expires_in_seconds);
        }
        if (res.status === "success") {
          setScanStatus("success");
          await qc.invalidateQueries({ queryKey: wecomKeys.all(wsId) });
          return;
        }
        if (res.status === "error") {
          setScanStatus("error");
          setErrorReason(res.error_reason ?? "internal_error");
          return;
        }
        if (res.status === "pending") {
          setScanStatus("pending");
        }
        timer = setTimeout(poll, wecomPollIntervalMs(res.poll_interval_seconds));
      } catch (e) {
        if (cancelled) return;
        const httpStatus = e instanceof ApiError ? e.status : 0;
        const terminal = wecomScanPollHttpErrorReason(httpStatus);
        if (terminal) {
          setScanStatus("error");
          setErrorReason(terminal);
          return;
        }
        timer = setTimeout(poll, intervalMs);
      }
    };

    timer = setTimeout(poll, intervalMs);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [tab, sessionId, scanStatus, pollIntervalSeconds, wsId, qc]);

  // Close shortly after scan success so the user sees confirmation.
  useEffect(() => {
    if (scanStatus !== "success") return;
    const timer = setTimeout(() => {
      if (!closedRef.current) onClose();
    }, 800);
    return () => clearTimeout(timer);
  }, [scanStatus, onClose]);

  const byoErrors = byoFieldErrors("wecom", byoValues);
  const submitByo = async () => {
    setShowByoErrors(true);
    if (!isByoSubmittable("wecom", byoValues) || registerWecom.isPending) return;
    setByoSubmitError(null);
    try {
      await registerWecom.mutateAsync({
        agentId,
        body: byoRequestBody("wecom", byoValues),
      });
      onClose();
    } catch (e) {
      setByoSubmitError(
        e instanceof ApiError || e instanceof Error ? e.message : String(e),
      );
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior={keyboardBehavior}
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
          <View className="size-8 items-center justify-center rounded-lg bg-secondary">
            <Ionicons
              name="business-outline"
              size={16}
              color={theme.mutedForeground}
            />
          </View>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("agents.integrations.byoWecomTitle")}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityLabel={t("agents.integrations.byoCancel")}
            hitSlop={8}
          >
            <Ionicons name="close" size={20} color={theme.mutedForeground} />
          </Pressable>
        </View>

        {scanSupported ? (
          <View className="border-b border-border px-4 py-2.5">
            <View className="flex-row gap-1 rounded-lg border border-border bg-card p-1">
              {(["scan", "byo"] as const).map((mode) => (
                <Pressable
                  key={mode}
                  onPress={() => setTab(mode)}
                  className={cn(
                    "flex-1 items-center rounded-md py-1.5",
                    tab === mode ? "bg-foreground" : "bg-transparent",
                  )}
                >
                  <Text
                    className={cn(
                      "text-caption font-medium",
                      tab === mode
                        ? "text-background"
                        : "text-muted-foreground",
                    )}
                  >
                    {mode === "scan"
                      ? t("agents.integrations.wecomTabScan")
                      : t("agents.integrations.wecomTabByo")}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 py-5 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          {tab === "scan" ? (
            <>
              <Text className="text-caption leading-5 text-muted-foreground">
                {t("agents.integrations.wecomScanDescription")}
              </Text>

              {(beginning || scanStatus === "creating") &&
              !qrCodeUrl &&
              scanStatus !== "error" ? (
                <View className="items-center gap-2 py-6">
                  <ActivityIndicator size="small" />
                  <Text className="text-caption text-muted-foreground">
                    {t("agents.integrations.wecomScanStarting")}
                  </Text>
                </View>
              ) : null}

              {scanStatus === "pending" && qrCodeUrl ? (
                <View className="items-center gap-4">
                  <QrCodeView value={qrCodeUrl} size={204} />
                  <Text className="text-center text-caption text-muted-foreground">
                    {t("agents.integrations.wecomScanHint")}
                  </Text>
                  {expiresInSeconds !== null && expiresInSeconds > 0 ? (
                    <Text className="text-micro tabular-nums text-muted-foreground">
                      {t("agents.integrations.wecomScanExpiresIn", {
                        seconds: expiresInSeconds,
                      })}
                    </Text>
                  ) : null}
                  <View className="w-full gap-2">
                    <Button
                      variant="outline"
                      onPress={() => {
                        void Linking.openURL(qrCodeUrl).catch(() => undefined);
                      }}
                    >
                      <Ionicons
                        name="open-outline"
                        size={14}
                        color={theme.primary}
                      />
                      <Text>{t("agents.integrations.wecomScanOpenLink")}</Text>
                    </Button>
                    <Button
                      variant="outline"
                      onPress={() => {
                        void Clipboard.setStringAsync(qrCodeUrl).then(() =>
                          setCopied(true),
                        );
                      }}
                    >
                      <Ionicons
                        name="copy-outline"
                        size={14}
                        color={theme.primary}
                      />
                      <Text>
                        {copied
                          ? t("agents.integrations.larkLinkCopied")
                          : t("agents.integrations.wecomScanCopyLink")}
                      </Text>
                    </Button>
                  </View>
                </View>
              ) : null}

              {scanStatus === "success" ? (
                <View className="flex-row items-center gap-2 rounded-xl border border-border bg-card p-4">
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={theme.success}
                  />
                  <Text className="text-body font-medium text-foreground">
                    {t("agents.integrations.wecomScanSuccess")}
                  </Text>
                </View>
              ) : null}

              {scanStatus === "error" ? (
                <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3">
                  <Text className="text-caption leading-4 text-destructive">
                    {t(wecomScanErrorKey(errorReason))}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <>
              <Text className="text-caption leading-5 text-muted-foreground">
                {t("agents.integrations.byoWecomDescription")}
              </Text>
              {(
                [
                  {
                    name: "bot_id",
                    labelKey: "agents.integrations.byoWecomBotIdLabel",
                    placeholderKey:
                      "agents.integrations.byoWecomBotIdPlaceholder",
                  },
                  {
                    name: "secret",
                    labelKey: "agents.integrations.byoWecomSecretLabel",
                    placeholderKey:
                      "agents.integrations.byoWecomSecretPlaceholder",
                    secure: true,
                  },
                  {
                    name: "bot_name",
                    labelKey: "agents.integrations.byoWecomBotNameLabel",
                    placeholderKey:
                      "agents.integrations.byoWecomBotNamePlaceholder",
                    hintKey: "agents.integrations.byoWecomBotNameHint",
                  },
                ] as const
              ).map((field) => {
                const errKey = showByoErrors
                  ? byoErrors[field.name]
                  : undefined;
                return (
                  <View key={field.name} className="gap-1.5">
                    <Text className="text-caption font-medium text-foreground">
                      {t(field.labelKey)}
                    </Text>
                    <TextField
                      value={byoValues[field.name] ?? ""}
                      onChangeText={(next) =>
                        setByoValues((prev) => ({
                          ...prev,
                          [field.name]: next,
                        }))
                      }
                      placeholder={t(field.placeholderKey)}
                      secureTextEntry={"secure" in field && field.secure}
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!registerWecom.isPending}
                      invalid={!!errKey}
                    />
                    {errKey ? (
                      <Text className="text-caption text-destructive">
                        {t(errKey)}
                      </Text>
                    ) : "hintKey" in field ? (
                      <Text className="text-micro leading-4 text-muted-foreground">
                        {t(field.hintKey)}
                      </Text>
                    ) : null}
                  </View>
                );
              })}

              {byoSubmitError ? (
                <Text className="text-caption leading-4 text-destructive">
                  {byoSubmitError}
                </Text>
              ) : null}
            </>
          )}
        </ScrollView>

        <View className="flex-row gap-2 border-t border-border px-4 py-3">
          {tab === "scan" ? (
            <>
              <Button variant="outline" className="flex-1" onPress={onClose}>
                <Text>{t("agents.integrations.larkClose")}</Text>
              </Button>
              {scanStatus === "error" ? (
                <Button
                  className="flex-1"
                  disabled={beginning}
                  onPress={() => void beginScan()}
                >
                  <Ionicons
                    name="refresh"
                    size={14}
                    color={theme.primaryForeground}
                  />
                  <Text>{t("agents.integrations.wecomScanAgain")}</Text>
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button
                variant="outline"
                className="flex-1"
                onPress={onClose}
                disabled={registerWecom.isPending}
              >
                <Text>{t("agents.integrations.byoCancel")}</Text>
              </Button>
              <Button
                className="flex-1"
                onPress={() => void submitByo()}
                disabled={registerWecom.isPending}
              >
                {registerWecom.isPending ? (
                  <ActivityIndicator
                    size="small"
                    color={theme.primaryForeground}
                  />
                ) : null}
                <Text>{t("agents.integrations.byoWecomSubmit")}</Text>
              </Button>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
