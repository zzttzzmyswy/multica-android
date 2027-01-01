/**
 * HTML attachment inline preview (comment cards / issue attachment lists) —
 * the mobile twin of web's `HtmlAttachmentPreview`
 * (packages/views/editor/html-attachment-preview.tsx).
 *
 * The body loads through `GET /api/attachments/{id}/content` (server-side
 * text/HTML proxy, 2 MB cap + content-type whitelist — 413/415 are hard
 * failures, never retried). Rendering uses `buildHtmlPreviewDocument` inside
 * `SandboxedHtmlWebView` (opaque `about:blank` origin, JS enabled, storage /
 * file / cookie / popup / geolocation disabled, strict top-level navigation
 * gate, zero native message bridge) — matching web's `sandbox="allow-scripts"`
 * security boundary so interactive self-contained HTML reports render properly.
 *
 * Actions (web parity): web's toolbar carries Download next to Preview, and
 * pins itself open on failure because "Preview / Download are the only
 * user-reachable escape hatches when inline render fails"
 * (html-attachment-preview.tsx:100-103). Mobile has no hover, so the
 * equivalent is to put the actions in the card itself — in the header when the
 * preview rendered, and inside the placeholder when it did not. Either way an
 * HTML attachment always has a way out: download never depends on the preview
 * having loaded.
 *
 * The load state machine lives in `lib/rich-content/use-attachment-text` and
 * is shared with the markdown/text renderer: the three states (loading /
 * ready / failed-with-reason) and the retryable-vs-terminal split are subtle
 * enough that two copies would drift.
 *
 * Performance guards:
 *   - Only ONE `<SandboxedHtmlWebView>` mounts at a time: opening fullscreen
 *     unmounts the inline instance (preserving its 300px footprint) so heavy
 *     multi-hundred-KB reports never run two WebView renderers concurrently.
 *   - Heavy inline attachments (>64 KB) wait for active scroll interactions
 *     plus a short settle delay before mounting the inline WebView, preventing
 *     fast FlashList flings from spinning up WebViews for off-screen cells
 *     while still displaying immediately when the user stops on a card.
 *   - Source tab truncates very large inline bodies (matching text-attachment)
 *     so switching to Source on a 1 MB report never stalls layout.
 */
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { useAttachmentText } from "@/lib/rich-content/use-attachment-text";
import { downloadAttachmentAndOpen } from "@/lib/download-attachment";
import type { DownloadSource } from "@/lib/download-store";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useTranslation } from "@/lib/i18n/react";
import { CodeBlock } from "@/lib/markdown/code-block";
import { FullscreenPreview } from "@/lib/rich-content/fullscreen-preview";
import {
  buildHtmlPreviewDocument,
  buildHtmlPreviewTheme,
  computeHtmlPreviewKey,
  HTML_PREVIEW_DEFAULT_CANVAS,
  usesHostThemeTokens,
} from "@/lib/rich-content/html-preview-doc";
import { SandboxedHtmlWebView } from "@/components/rich-content/sandboxed-html-webview";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const PREVIEW_HEIGHT_PX = 300;
const ERROR_HEIGHT_PX = 80;
/** Heavy HTML docs defer inline WebView mount briefly so fast list flings stay smooth. */
const HEAVY_INLINE_HTML_CHARS = 64 * 1024;
const HEAVY_INLINE_MOUNT_DELAY_MS = 80;
/** Caps inline source view (same budget as TextAttachmentPreview) so 1 MB HTML stays responsive. */
const INLINE_SOURCE_MAX_CHARS = 12_000;
const FULLSCREEN_SOURCE_MAX_CHARS = 120_000;

function truncateSource(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.lastIndexOf("\n", maxChars);
  const end = cut > maxChars * 0.6 ? cut : maxChars;
  return `${text.slice(0, end)}\n…`;
}

interface Props {
  attachmentId: string;
  filename: string;
  /** The attachment's `download_url`, resolved against the API base here.
   *  Download must stay independent of the inline preview: it is the escape
   *  hatch when rendering fails, so it cannot be gated on a successful load. */
  downloadUrl: string;
  /** Server-reported content type — the MIME hint handed to the system share
   *  sheet once the file is on disk. */
  contentType: string;
  /** Where this attachment lives, recorded into the download manager. */
  source?: DownloadSource;
}

export const HtmlAttachmentPreview = memo(function HtmlAttachmentPreview({
  attachmentId,
  filename,
  downloadUrl,
  contentType,
  source,
}: Props) {
  const { colorScheme } = useColorScheme();
  // Inline colours must go through the palette, not `THEME[scheme]`: the
  // high-contrast switch only reaches `className` through the stylesheet, so an
  // inline read here would leave this icon dim while the text beside it
  // darkened.
  const palette = useThemePalette();
  const { t } = useTranslation();
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [fullscreen, setFullscreen] = useState(false);
  const { state, retry } = useAttachmentText(attachmentId);

  const handleDownload = useCallback(() => {
    // Same authenticated in-app path as the file card: the raw `download_url`
    // may be server-relative or a short-lived signed URL, and the request must
    // carry the session Bearer header.
    const target = resolveAttachmentUrl(downloadUrl);
    if (!target) return;
    void downloadAttachmentAndOpen(target, filename, contentType, source).catch(
      () => {
        Alert.alert(t("download.failedTitle"), t("download.failedMessage"));
      },
    );
  }, [contentType, downloadUrl, filename, source, t]);

  const readyText = state.status === "ready" ? state.text : "";
  const isHeavy = readyText.length > HEAVY_INLINE_HTML_CHARS;
  const [inlineWebViewReady, setInlineWebViewReady] = useState(!isHeavy);

  useEffect(() => {
    if (state.status !== "ready" || mode !== "preview" || fullscreen) return;
    if (!isHeavy) {
      setInlineWebViewReady(true);
      return;
    }
    setInlineWebViewReady(false);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const interaction = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (!cancelled) setInlineWebViewReady(true);
      }, HEAVY_INLINE_MOUNT_DELAY_MS);
    });
    return () => {
      cancelled = true;
      interaction.cancel();
      if (timer) clearTimeout(timer);
    };
  }, [state.status, attachmentId, isHeavy, mode, fullscreen]);

  const previewTheme = useMemo(
    () => buildHtmlPreviewTheme(palette, colorScheme),
    [palette, colorScheme],
  );
  const usesHostTheme = useMemo(
    () => usesHostThemeTokens(readyText),
    [readyText],
  );
  // Only rebuild the preview document on host theme changes when the HTML
  // actually references host theme CSS variables; standalone reports stay
  // mounted without unnecessary reloads across theme toggles.
  const activeTheme = usesHostTheme ? previewTheme : undefined;
  const doc = useMemo(
    () =>
      state.status === "ready"
        ? buildHtmlPreviewDocument(state.text, { theme: activeTheme })
        : "",
    [state, activeTheme],
  );
  const canvasColor = activeTheme
    ? activeTheme.canvasBackground
    : HTML_PREVIEW_DEFAULT_CANVAS;
  const webViewKey = useMemo(
    () =>
      computeHtmlPreviewKey(
        attachmentId,
        readyText,
        activeTheme ? activeTheme.colorScheme : "standalone",
      ),
    [attachmentId, readyText, activeTheme],
  );

  const inlineSourceText = useMemo(
    () => truncateSource(readyText, INLINE_SOURCE_MAX_CHARS),
    [readyText],
  );
  const fullscreenSourceText = useMemo(
    () => truncateSource(readyText, FULLSCREEN_SOURCE_MAX_CHARS),
    [readyText],
  );

  if (state.status === "failed") {
    // Error placeholder — the collapsed card keeps the surface stable and the
    // filename visible, and carries the two escape hatches itself (retry when
    // the failure is retryable, download always).
    const isRetryable = state.reason === "failed";
    const messageKey =
      state.reason === "tooLarge"
        ? "richContent.html.tooLarge"
        : state.reason === "unsupported"
          ? "richContent.html.unsupported"
          : "richContent.html.loadFailed";
    return (
      <View
        className="bg-card border border-border rounded-lg px-3 py-2"
        style={{ minHeight: ERROR_HEIGHT_PX }}
      >
        <View className="flex-row items-center gap-2">
          <Ionicons
            name="document-outline"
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
              label={t("richContent.html.retry")}
              onPress={retry}
            />
          ) : null}
          <ActionButton
            icon="download-outline"
            label={t("richContent.html.download")}
            onPress={handleDownload}
          />
        </View>
      </View>
    );
  }

  if (state.status === "loading") {
    // First response has not settled. Deliberately NOT the failure copy — an
    // in-flight read is not an unavailable preview.
    return (
      <View
        className="bg-card border border-border rounded-lg justify-center px-3"
        style={{ height: ERROR_HEIGHT_PX }}
      >
        <Text className="text-caption text-muted-foreground">
          {t("richContent.html.previewLoading")}
        </Text>
      </View>
    );
  }

  return (
    <>
      <View className="bg-card border border-border rounded-lg overflow-hidden">
        <View className="flex-row items-center justify-between px-3 py-2">
          <Text
            className="flex-1 text-caption text-muted-foreground"
            numberOfLines={1}
          >
            {filename}
          </Text>
          <View className="flex-row items-center gap-1">
            <TabButton
              label={t("richContent.html.preview")}
              active={mode === "preview"}
              onPress={() => setMode("preview")}
            />
            <TabButton
              label={t("richContent.html.source")}
              active={mode === "source"}
              onPress={() => setMode("source")}
            />
            <IconButton
              icon="download-outline"
              accessibilityLabel={t("a11y.downloadFile", { filename })}
              onPress={handleDownload}
            />
          </View>
        </View>
        {mode === "preview" ? (
          <View
            style={{
              height: PREVIEW_HEIGHT_PX,
              backgroundColor: canvasColor,
            }}
          >
            {!fullscreen && inlineWebViewReady ? (
              <SandboxedHtmlWebView
                key={`inline:${webViewKey}`}
                html={doc}
                canvasColor={canvasColor}
              />
            ) : !fullscreen ? (
              <View className="flex-1 items-center justify-center">
                <ActivityIndicator size="small" />
              </View>
            ) : null}
          </View>
        ) : (
          <ScrollView
            style={{ maxHeight: PREVIEW_HEIGHT_PX }}
            contentContainerClassName="px-3 pb-2"
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            <CodeBlock code={inlineSourceText} lang="html" />
          </ScrollView>
        )}
        <Pressable
          onPress={() => setFullscreen(true)}
          hitSlop={6}
          className="border-t border-border px-3 py-1.5"
          accessibilityRole="button"
          accessibilityLabel={t("richContent.html.viewFullscreen")}
        >
          <Text className="text-caption text-foreground">
            {t("richContent.html.viewFullscreen")}
          </Text>
        </Pressable>
      </View>
      {fullscreen ? (
        <FullscreenPreview
          visible
          onClose={() => setFullscreen(false)}
          title={filename}
        >
          {/* Preview mode fills the shell (the WebView owns its own scrolling).
              Source mode gets a vertical ScrollView because `CodeBlock` scrolls
              horizontally only. */}
          {mode === "preview" ? (
            <SandboxedHtmlWebView
              key={`fullscreen:${webViewKey}`}
              html={doc}
              canvasColor={canvasColor}
            />
          ) : (
            <ScrollView contentContainerClassName="px-3 py-2 pb-6">
              <CodeBlock code={fullscreenSourceText} lang="html" />
            </ScrollView>
          )}
        </FullscreenPreview>
      ) : null}
    </>
  );
});

function TabButton({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      className={`rounded px-2 py-0.5 ${active ? "bg-muted" : ""}`}
      accessibilityRole="button"
    >
      <Text
        className={`text-caption ${active ? "text-foreground" : "text-muted-foreground"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function IconButton({
  icon,
  accessibilityLabel,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      className="rounded p-0.5 active:opacity-70"
    >
      <Ionicons name={icon} size={15} color={palette.mutedForeground} />
    </Pressable>
  );
}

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
      className="flex-row items-center gap-1 rounded-md border border-border px-2 py-1 active:opacity-80"
    >
      <Ionicons name={icon} size={14} color={palette.foreground} />
      <Text className="text-caption text-foreground">{label}</Text>
    </Pressable>
  );
}
