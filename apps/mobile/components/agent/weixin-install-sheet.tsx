/**
 * WeChat (Weixin iLink) QR login install sheet (iteration 330).
 *
 * Mirrors `web/main:packages/views/settings/components/weixin-channel-authorization.tsx`:
 *   - Starts a QR login session immediately on open (`POST /weixin/logins`).
 *   - Renders scannable SVG QR code via `<QrCodeView>` plus Open/Copy link
 *     fallback for single-device handoff.
 *   - Polls `POST /weixin/logins/:id/poll` every 2s across `wait`, `scaned`,
 *     `scaned_but_redirect`; pauses on `need_verifycode` to show a verification
 *     code input; schedules an immediate refresh at `expires_at`.
 *   - Cancels any still-pending login automatically on close/unmount
 *     (`DELETE /weixin/logins/:id`), including a begin response that settles
 *     after unmount.
 *   - Surfaces structured 409 `weixin_already_connected` conflicts clearly.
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
import type { WeixinLogin } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { QrCodeView } from "@/components/ui/qr-code-view";
import { api } from "@/data/api";
import { weixinKeys } from "@/data/queries/integrations";
import { isWeixinLoginPending } from "@/data/schemas";
import {
  classifyWeixinLoginStatus,
  weixinConflictFromError,
  weixinShouldPoll,
  type WeixinConflictInfo,
} from "@/lib/im-channel-flows";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const WEIXIN_POLL_MS = 2000;

export function WeixinInstallSheet({
  wsId,
  agentId,
  onClose,
}: {
  wsId: string;
  agentId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [login, setLogin] = useState<WeixinLogin | null>(null);
  const [beginning, setBeginning] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [conflict, setConflict] = useState<WeixinConflictInfo | null>(null);
  const [copied, setCopied] = useState(false);

  const mountedRef = useRef(true);
  const pendingLoginIdRef = useRef("");

  const cancelPending = useCallback(() => {
    const id = pendingLoginIdRef.current;
    pendingLoginIdRef.current = "";
    if (id) {
      void api.cancelWeixinLogin(wsId, id).catch(() => undefined);
    }
  }, [wsId]);

  const startLogin = useCallback(async () => {
    cancelPending();
    setBeginning(true);
    setErrorText(null);
    setConflict(null);
    setVerifyCode("");
    setCopied(false);
    setLogin(null);

    try {
      const next = await api.beginWeixinLogin(wsId, agentId);
      if (!next.id || next.status === "error") {
        throw new Error(t("agents.integrations.weixinError"));
      }
      if (!mountedRef.current) {
        void api.cancelWeixinLogin(wsId, next.id).catch(() => undefined);
        return;
      }
      pendingLoginIdRef.current = next.id;
      setLogin(next);
    } catch (e) {
      if (!mountedRef.current) return;
      const c = weixinConflictFromError(e);
      if (c) {
        setConflict(c);
      } else {
        setErrorText(
          e instanceof Error && e.message
            ? e.message
            : t("agents.integrations.weixinError"),
        );
      }
    } finally {
      if (mountedRef.current) setBeginning(false);
    }
  }, [agentId, cancelPending, t, wsId]);

  useEffect(() => {
    mountedRef.current = true;
    void startLogin();
    return () => {
      mountedRef.current = false;
      cancelPending();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uiState = login ? classifyWeixinLoginStatus(login.status) : null;

  // Handle terminal confirmation: clear pending id, refresh listing, close.
  useEffect(() => {
    if (!login || uiState !== "confirmed") return;
    pendingLoginIdRef.current = "";
    void qc.invalidateQueries({ queryKey: weixinKeys.all(wsId) });
    const timer = setTimeout(() => {
      if (mountedRef.current) onClose();
    }, 800);
    return () => clearTimeout(timer);
  }, [login, uiState, qc, wsId, onClose]);

  // Clear pending id once login leaves pending states.
  useEffect(() => {
    if (login && !isWeixinLoginPending(login.status)) {
      pendingLoginIdRef.current = "";
    }
  }, [login]);

  // Poll loop while in wait / scaned / scaned_but_redirect.
  useEffect(() => {
    if (!login?.id || !weixinShouldPoll(login.status) || conflict) return;
    let cancelled = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      try {
        const next = await api.pollWeixinLogin(
          wsId,
          login.id,
          "",
          controller.signal,
        );
        if (cancelled) return;
        setLogin(next);
        if (weixinShouldPoll(next.status)) {
          timer = setTimeout(tick, WEIXIN_POLL_MS);
        }
      } catch (e) {
        if (cancelled) return;
        const c = weixinConflictFromError(e);
        if (c) {
          pendingLoginIdRef.current = "";
          setConflict(c);
          return;
        }
        setErrorText(
          e instanceof Error && e.message
            ? e.message
            : t("agents.integrations.weixinError"),
        );
      }
    };

    timer = setTimeout(tick, WEIXIN_POLL_MS);
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [login?.id, login?.status, conflict, wsId, t]);

  // Expiry wake-up so an expired QR flips promptly when expires_at passes.
  useEffect(() => {
    if (!login?.id || !isWeixinLoginPending(login.status)) return;
    const delay = Date.parse(login.expires_at) - Date.now();
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(() => {
      if (!mountedRef.current) return;
      void api
        .pollWeixinLogin(wsId, login.id, "")
        .then((next) => {
          if (mountedRef.current) setLogin(next);
        })
        .catch(() => undefined);
    }, Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [login, wsId]);

  const submitVerifyCode = async () => {
    if (!login?.id || verifying || !verifyCode.trim()) return;
    setVerifying(true);
    setErrorText(null);
    setConflict(null);
    try {
      const next = await api.pollWeixinLogin(wsId, login.id, verifyCode.trim());
      if (!mountedRef.current) return;
      setVerifyCode("");
      setLogin(next);
    } catch (e) {
      if (!mountedRef.current) return;
      const c = weixinConflictFromError(e);
      if (c) {
        pendingLoginIdRef.current = "";
        setConflict(c);
      } else {
        setErrorText(
          e instanceof Error && e.message
            ? e.message
            : t("agents.integrations.weixinError"),
        );
      }
    } finally {
      if (mountedRef.current) setVerifying(false);
    }
  };

  const qrUrl = login?.qr_code_url ?? "";
  const isTerminalFailure =
    !!conflict ||
    !!errorText ||
    uiState === "expired" ||
    uiState === "verify_code_blocked" ||
    uiState === "binded_redirect" ||
    uiState === "cancelled" ||
    uiState === "error";

  const statusErrorMessage = conflict
    ? conflict.agentName
      ? t("agents.integrations.weixinConflictNamed", {
          name: conflict.agentName,
        })
      : t("agents.integrations.weixinConflict")
    : errorText
      ? errorText
      : uiState === "expired"
        ? t("agents.integrations.weixinExpired")
        : uiState === "verify_code_blocked"
          ? t("agents.integrations.weixinVerifyBlocked")
          : uiState === "binded_redirect"
            ? t("agents.integrations.weixinBindedRedirect")
            : uiState === "cancelled"
              ? t("agents.integrations.weixinCancelled")
              : uiState === "error"
                ? t("agents.integrations.weixinError")
                : null;

  const handleClose = () => {
    cancelPending();
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior={keyboardBehavior}
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
          <View className="size-8 items-center justify-center rounded-lg bg-secondary">
            <Ionicons
              name="chatbubble-ellipses-outline"
              size={16}
              color={theme.mutedForeground}
            />
          </View>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("agents.integrations.weixinDialogTitle")}
          </Text>
          <Pressable
            onPress={handleClose}
            accessibilityLabel={t("agents.integrations.larkClose")}
            hitSlop={8}
          >
            <Ionicons name="close" size={20} color={theme.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 py-5 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          <Text className="text-caption leading-5 text-muted-foreground">
            {t("agents.integrations.weixinDialogDescription")}
          </Text>

          {beginning ? (
            <View className="items-center gap-2 py-6">
              <ActivityIndicator size="small" />
              <Text className="text-caption text-muted-foreground">
                {t("agents.integrations.weixinStarting")}
              </Text>
            </View>
          ) : null}

          {!beginning &&
          qrUrl &&
          (uiState === "wait" || uiState === "scanned") &&
          !conflict &&
          !errorText ? (
            <View className="items-center gap-4">
              <QrCodeView value={qrUrl} size={204} />
              <View className="flex-row items-center gap-2">
                <ActivityIndicator size="small" />
                <Text className="text-caption text-muted-foreground">
                  {uiState === "scanned"
                    ? t("agents.integrations.weixinScanned")
                    : t("agents.integrations.weixinWaiting")}
                </Text>
              </View>
              <View className="w-full gap-2">
                <Button
                  variant="outline"
                  onPress={() => {
                    void Linking.openURL(qrUrl).catch(() => undefined);
                  }}
                >
                  <Ionicons name="open-outline" size={14} color={theme.primary} />
                  <Text>{t("agents.integrations.weixinOpenLink")}</Text>
                </Button>
                <Button
                  variant="outline"
                  onPress={() => {
                    void Clipboard.setStringAsync(qrUrl).then(() =>
                      setCopied(true),
                    );
                  }}
                >
                  <Ionicons name="copy-outline" size={14} color={theme.primary} />
                  <Text>
                    {copied
                      ? t("agents.integrations.weixinLinkCopied")
                      : t("agents.integrations.weixinCopyLink")}
                  </Text>
                </Button>
              </View>
            </View>
          ) : null}

          {!beginning && uiState === "verify_code" && !conflict ? (
            <View className="gap-3 rounded-xl border border-border bg-card p-4">
              <Text className="text-caption font-medium text-foreground">
                {t("agents.integrations.weixinVerifyLabel")}
              </Text>
              <TextField
                value={verifyCode}
                onChangeText={setVerifyCode}
                placeholder={t("agents.integrations.weixinVerifyPlaceholder")}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!verifying}
              />
              <Button
                disabled={verifying || !verifyCode.trim()}
                onPress={() => void submitVerifyCode()}
              >
                {verifying ? (
                  <ActivityIndicator
                    size="small"
                    color={theme.primaryForeground}
                  />
                ) : null}
                <Text>{t("agents.integrations.weixinVerifySubmit")}</Text>
              </Button>
            </View>
          ) : null}

          {uiState === "confirmed" ? (
            <View className="flex-row items-center gap-2 rounded-xl border border-border bg-card p-4">
              <Ionicons
                name="checkmark-circle"
                size={18}
                color={theme.success}
              />
              <Text className="text-body font-medium text-foreground">
                {t("agents.integrations.weixinConfirmed")}
              </Text>
            </View>
          ) : null}

          {statusErrorMessage ? (
            <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3">
              <Text className="text-caption leading-4 text-destructive">
                {statusErrorMessage}
              </Text>
            </View>
          ) : null}
        </ScrollView>

        <View className="flex-row gap-2 border-t border-border px-4 py-3">
          <Button variant="outline" className="flex-1" onPress={handleClose}>
            <Text>{t("agents.integrations.larkClose")}</Text>
          </Button>
          {isTerminalFailure ? (
            <Button
              className="flex-1"
              disabled={beginning}
              onPress={() => void startLogin()}
            >
              <Ionicons
                name="refresh"
                size={14}
                color={theme.primaryForeground}
              />
              <Text>{t("agents.integrations.weixinRetry")}</Text>
            </Button>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
