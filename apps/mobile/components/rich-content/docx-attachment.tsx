/**
 * DOCX Word document inline + fullscreen page preview — mobile counterpart of
 * Web `packages/views/editor/docx-preview.tsx` (v0.17.4).
 *
 * Performance & security guarantees:
 *   - Lazy binary loading: renders a lightweight card on mount and fetches the
 *     `.docx` binary ONLY when the user taps "Preview" (so long timelines such
 *     as MYS-2293 pay zero network/CPU cost on open).
 *   - Preflight ZIP budget guard (`assertZipUnpackBudget`) runs before any
 *     decompression or WebView mount, blocking zip bombs and oversized files.
 *   - Offline bundled `jszip.min.js` + `docx-preview.min.js` loaded from
 *     `file:///android_asset/` (zero CDN fetches), rendering document DOM into
 *     a scriptless sandboxed `<iframe sandbox="allow-same-origin">` under
 *     `DOCX_FRAME_CSP`.
 *   - Fullscreen magnification shares `FullscreenPreview` (no local `<Modal>`),
 *     and Download (`downloadAttachmentAndOpen`) is always reachable in idle,
 *     failed, and ready states.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { Text } from "@/components/ui/text";
import { api, PreviewTooLargeError } from "@/data/api";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { downloadAttachmentAndOpen } from "@/lib/download-attachment";
import type { DownloadSource } from "@/lib/download-store";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useTranslation } from "@/lib/i18n/react";
import { FullscreenPreview } from "@/lib/rich-content/fullscreen-preview";
import {
  assertZipUnpackBudget,
  PreviewBudgetExceededError,
} from "@/lib/rich-content/zip-budget";
import {
  arrayBufferToBase64,
  buildDocxPreviewDocument,
  isSafeDocxExternalHref,
  parseDocxPreviewMessage,
} from "@/lib/rich-content/docx-preview-doc";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const PREVIEW_HEIGHT_PX = 340;
const ERROR_HEIGHT_PX = 84;
const MAX_DOCX_DOWNLOAD_BYTES = 20 * 1024 * 1024;

type DocxLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; base64: string }
  | { status: "failed"; reason: "tooLarge" | "failed" };

interface Props {
  attachmentId: string;
  filename: string;
  downloadUrl: string;
  contentType: string;
  sizeBytes?: number;
  source?: DownloadSource;
}

function formatSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DocxAttachmentPreview = memo(function DocxAttachmentPreview({
  filename,
  downloadUrl,
  contentType,
  sizeBytes,
  source,
}: Props) {
  const { isDarkColorScheme } = useColorScheme();
  const palette = useThemePalette();
  const { t } = useTranslation();

  const [state, setState] = useState<DocxLoadState>({ status: "idle" });
  const [renderReady, setRenderReady] = useState(false);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const abortRef = useRef<AbortController | null>(null);
  const fullscreenWebViewRef = useRef<WebView>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleDownload = useCallback(() => {
    const target = resolveAttachmentUrl(downloadUrl);
    if (!target) return;
    void downloadAttachmentAndOpen(target, filename, contentType, source).catch(
      () => {
        Alert.alert(t("download.failedTitle"), t("download.failedMessage"));
      },
    );
  }, [contentType, downloadUrl, filename, source, t]);

  const loadPreview = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRenderReady(false);
    setPageCount(null);
    setState({ status: "loading" });

    api
      .getAttachmentBinary(downloadUrl, {
        signal: controller.signal,
        maxBytes: MAX_DOCX_DOWNLOAD_BYTES,
      })
      .then((buffer) => {
        if (controller.signal.aborted) return;
        assertZipUnpackBudget(buffer);
        const base64 = arrayBufferToBase64(buffer);
        if (controller.signal.aborted) return;
        setState({ status: "ready", base64 });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const tooLarge =
          err instanceof PreviewTooLargeError ||
          err instanceof PreviewBudgetExceededError;
        setState({ status: "failed", reason: tooLarge ? "tooLarge" : "failed" });
      });
  }, [downloadUrl]);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    const msg = parseDocxPreviewMessage(event.nativeEvent.data);
    if (!msg) return;
    if (msg.type === "ready") {
      setPageCount(msg.pageCount);
      setRenderReady(true);
    } else if (msg.type === "error") {
      setState({ status: "failed", reason: "failed" });
    } else if (msg.type === "link" && isSafeDocxExternalHref(msg.href)) {
      Linking.openURL(msg.href).catch(() => {});
    }
  }, []);

  const applyFullscreenZoom = useCallback((nextZoom: number) => {
    const clamped = Math.max(0.75, Math.min(2.5, Math.round(nextZoom * 100) / 100));
    setZoom(clamped);
    fullscreenWebViewRef.current?.injectJavaScript(
      `window.__setDocxZoom && window.__setDocxZoom(${clamped}); true;`,
    );
  }, []);

  const doc = useMemo(
    () =>
      state.status === "ready"
        ? buildDocxPreviewDocument(state.base64, { dark: isDarkColorScheme })
        : "",
    [state, isDarkColorScheme],
  );

  const sizeLabel = formatSize(sizeBytes);

  if (state.status === "idle") {
    return (
      <View className="bg-card border border-border rounded-lg px-3 py-2.5 gap-2">
        <View className="flex-row items-center gap-2.5">
          <View className="size-8 rounded-md bg-secondary items-center justify-center">
            <Ionicons
              name="document-text-outline"
              size={18}
              color={palette.foreground}
            />
          </View>
          <View className="flex-1 min-w-0">
            <Text
              className="text-body font-medium text-foreground"
              numberOfLines={1}
            >
              {filename}
            </Text>
            <Text className="text-micro text-muted-foreground">
              {sizeLabel ? `DOCX · ${sizeLabel}` : "DOCX"}
            </Text>
          </View>
        </View>
        <View className="flex-row items-center gap-2">
          <ActionButton
            icon="eye-outline"
            label={t("richContent.docx.preview")}
            onPress={loadPreview}
          />
          <ActionButton
            icon="download-outline"
            label={t("richContent.attachment.download")}
            onPress={handleDownload}
          />
        </View>
      </View>
    );
  }

  if (state.status === "loading") {
    return (
      <View
        className="bg-card border border-border rounded-lg px-3 py-2.5 flex-row items-center gap-2"
        style={{ minHeight: ERROR_HEIGHT_PX }}
      >
        <ActivityIndicator size="small" />
        <Text className="flex-1 text-caption text-muted-foreground" numberOfLines={1}>
          {t("richContent.attachment.previewLoading")}
        </Text>
        <ActionButton
          icon="download-outline"
          label={t("richContent.attachment.download")}
          onPress={handleDownload}
        />
      </View>
    );
  }

  if (state.status === "failed") {
    const isRetryable = state.reason === "failed";
    const messageKey =
      state.reason === "tooLarge"
        ? "richContent.docx.tooLarge"
        : "richContent.docx.loadFailed";
    return (
      <View
        className="bg-card border border-border rounded-lg px-3 py-2"
        style={{ minHeight: ERROR_HEIGHT_PX }}
      >
        <View className="flex-row items-center gap-2">
          <Ionicons
            name="document-text-outline"
            size={18}
            color={palette.mutedForeground}
          />
          <Text
            className="flex-1 text-body text-muted-foreground"
            numberOfLines={1}
          >
            {filename}
          </Text>
        </View>
        <Text className="text-caption text-muted-foreground mt-1">
          {t(messageKey)}
        </Text>
        <View className="flex-row gap-2 mt-2">
          {isRetryable ? (
            <ActionButton
              icon="refresh-outline"
              label={t("richContent.attachment.retry")}
              onPress={loadPreview}
            />
          ) : null}
          <ActionButton
            icon="download-outline"
            label={t("richContent.attachment.download")}
            onPress={handleDownload}
          />
        </View>
      </View>
    );
  }

  const renderWebView = (isFullscreenView: boolean) => (
    <WebView
      ref={isFullscreenView ? fullscreenWebViewRef : undefined}
      source={{ html: doc, baseUrl: "file:///android_asset/" }}
      style={{
        flex: 1,
        backgroundColor: isDarkColorScheme ? "#181a20" : "#eef0f4",
      }}
      javaScriptEnabled
      allowFileAccess
      domStorageEnabled={false}
      setSupportMultipleWindows={false}
      mixedContentMode="never"
      originWhitelist={["*"]}
      onMessage={handleMessage}
      onShouldStartLoadWithRequest={(req) => {
        const url = req.url ?? "";
        return (
          url === "about:blank" ||
          url.startsWith("about:srcdoc") ||
          url.startsWith("file:///android_asset/")
        );
      }}
      nestedScrollEnabled={isFullscreenView}
      overScrollMode="never"
    />
  );

  return (
    <>
      <View className="bg-card border border-border rounded-lg overflow-hidden">
        <View className="flex-row items-center justify-between gap-2 px-3 py-2 border-b border-border/60">
          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
            <Ionicons
              name="document-text-outline"
              size={15}
              color={palette.mutedForeground}
            />
            <Text
              className="flex-1 text-caption text-foreground font-medium"
              numberOfLines={1}
            >
              {filename}
            </Text>
            {pageCount ? (
              <View className="rounded bg-secondary px-1.5 py-px shrink-0">
                <Text className="text-micro tabular-nums text-muted-foreground">
                  {t("richContent.docx.pageCount", { count: pageCount })}
                </Text>
              </View>
            ) : null}
          </View>
          <View className="flex-row items-center gap-1.5">
            <Pressable
              onPress={() => {
                setFullscreen(false);
                setState({ status: "idle" });
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t("richContent.docx.collapse")}
              className="rounded p-0.5 active:opacity-70"
            >
              <Ionicons
                name="chevron-up-outline"
                size={15}
                color={palette.mutedForeground}
              />
            </Pressable>
            <Pressable
              onPress={handleDownload}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t("a11y.downloadFile", { filename })}
              className="rounded p-0.5 active:opacity-70"
            >
              <Ionicons
                name="download-outline"
                size={15}
                color={palette.mutedForeground}
              />
            </Pressable>
          </View>
        </View>

        <View style={{ height: PREVIEW_HEIGHT_PX }} className="relative">
          {renderWebView(false)}
          {!renderReady ? (
            <View className="absolute inset-0 items-center justify-center bg-card/85 gap-1.5">
              <ActivityIndicator size="small" />
              <Text className="text-caption text-muted-foreground">
                {t("richContent.attachment.previewLoading")}
              </Text>
            </View>
          ) : null}
        </View>

        <Pressable
          onPress={() => {
            setZoom(1);
            setFullscreen(true);
          }}
          hitSlop={6}
          className="border-t border-border px-3 py-1.5 flex-row items-center justify-between active:bg-secondary/50"
          accessibilityRole="button"
          accessibilityLabel={t("richContent.html.viewFullscreen")}
        >
          <Text className="text-caption text-foreground">
            {t("richContent.html.viewFullscreen")}
          </Text>
          <Ionicons
            name="expand-outline"
            size={14}
            color={palette.mutedForeground}
          />
        </Pressable>
      </View>

      {fullscreen ? (
        <FullscreenPreview
          visible
          onClose={() => setFullscreen(false)}
          title={filename}
        >
          <View className="flex-1">
            <View className="flex-row items-center justify-between border-b border-border bg-card px-3 py-1.5">
              <Text className="text-micro text-muted-foreground tabular-nums">
                {pageCount
                  ? t("richContent.docx.pageCount", { count: pageCount })
                  : "DOCX"}
              </Text>
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => applyFullscreenZoom(zoom - 0.25)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("richContent.docx.zoomOut")}
                  className="rounded border border-border px-2 py-0.5 active:opacity-70"
                >
                  <Text className="text-caption text-foreground">−</Text>
                </Pressable>
                <Text className="text-micro tabular-nums text-muted-foreground w-10 text-center">
                  {Math.round(zoom * 100)}%
                </Text>
                <Pressable
                  onPress={() => applyFullscreenZoom(zoom + 0.25)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("richContent.docx.zoomIn")}
                  className="rounded border border-border px-2 py-0.5 active:opacity-70"
                >
                  <Text className="text-caption text-foreground">+</Text>
                </Pressable>
                <Pressable
                  onPress={handleDownload}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("a11y.downloadFile", { filename })}
                  className="rounded border border-border px-2 py-0.5 active:opacity-70"
                >
                  <Ionicons
                    name="download-outline"
                    size={14}
                    color={palette.foreground}
                  />
                </Pressable>
              </View>
            </View>
            {renderWebView(true)}
          </View>
        </FullscreenPreview>
      ) : null}
    </>
  );
});

function ActionButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="flex-row items-center gap-1 rounded-md border border-border px-2.5 py-1 active:opacity-80"
    >
      <Ionicons name={icon} size={14} color={palette.foreground} />
      <Text className="text-caption text-foreground">{label}</Text>
    </Pressable>
  );
}
