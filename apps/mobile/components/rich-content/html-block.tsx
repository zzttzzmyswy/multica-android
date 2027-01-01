/**
 * HTML block preview for ```html fences — the mobile twin of web's
 * `HtmlFenceBlock` / `HtmlBlockPreview` (packages/views/rich-content/
 * rich-code-block.tsx, packages/views/editor/html-block-preview.tsx).
 *
 * Default view is "preview": the HTML renders inside `SandboxedHtmlWebView`
 * (opaque `about:blank` origin, JS enabled, storage / file / cookie / popup /
 * geolocation disabled, strict top-level navigation gate, zero native message
 * bridge — matching web's `sandbox="allow-scripts"` security model). The
 * "source" tab shows the raw snippet as a code block. Fullscreen re-mounts the
 * active view through the shared `FullscreenPreview` shell while unmounting
 * the inline WebView so only one renderer runs at a time.
 */
import { memo, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTranslation } from "@/lib/i18n/react";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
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

const PREVIEW_HEIGHT_PX = 260;

interface Props {
  html: string;
  selectable?: boolean;
}

export const HtmlBlockPreview = memo(function HtmlBlockPreview({
  html,
  selectable = true,
}: Props) {
  const { colorScheme } = useColorScheme();
  const palette = useThemePalette();
  const { t } = useTranslation();
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [fullscreen, setFullscreen] = useState(false);

  const previewTheme = useMemo(
    () => buildHtmlPreviewTheme(palette, colorScheme),
    [palette, colorScheme],
  );
  const usesHostTheme = useMemo(() => usesHostThemeTokens(html), [html]);
  const activeTheme = usesHostTheme ? previewTheme : undefined;
  const doc = useMemo(
    () => buildHtmlPreviewDocument(html, { theme: activeTheme }),
    [html, activeTheme],
  );
  const canvasColor = activeTheme
    ? activeTheme.canvasBackground
    : HTML_PREVIEW_DEFAULT_CANVAS;
  const webViewKey = useMemo(
    () =>
      computeHtmlPreviewKey(
        "html-block",
        html,
        activeTheme ? activeTheme.colorScheme : "standalone",
      ),
    [html, activeTheme],
  );

  return (
    <>
      <View className="bg-card border border-border rounded-lg overflow-hidden">
        <View className="flex-row items-center justify-between px-3 py-2">
          <Text className="text-caption text-muted-foreground">
            {t("richContent.html.title")}
          </Text>
          <View className="flex-row gap-1">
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
          </View>
        </View>
        {mode === "preview" ? (
          <View
            style={{
              height: PREVIEW_HEIGHT_PX,
              backgroundColor: canvasColor,
            }}
          >
            {!fullscreen ? (
              <SandboxedHtmlWebView
                key={`inline:${webViewKey}`}
                html={doc}
                canvasColor={canvasColor}
              />
            ) : null}
          </View>
        ) : (
          <ScrollView
            style={{ maxHeight: PREVIEW_HEIGHT_PX }}
            contentContainerClassName="px-3 pb-2"
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            <CodeBlock code={html} lang="html" selectable={selectable} />
          </ScrollView>
        )}
        <Pressable
          onPress={() => setFullscreen(true)}
          hitSlop={6}
          className="px-3 py-1.5 border-t border-border"
          accessibilityRole="button"
          accessibilityLabel={t("richContent.html.viewFullscreen")}
        >
          <Text className="text-caption text-foreground">
            {t("richContent.html.viewFullscreen")}
          </Text>
        </Pressable>
      </View>
      <FullscreenPreview
        visible={fullscreen}
        onClose={() => setFullscreen(false)}
        title={t("richContent.html.title")}
      >
        {/* Preview fills the shell and lets the WebView own scrolling; source
            gets a vertical scroll so a long fence is not clipped behind
            `CodeBlock`'s horizontal-only scroll view. */}
        {mode === "preview" ? (
          <SandboxedHtmlWebView
            key={`fullscreen:${webViewKey}`}
            html={doc}
            canvasColor={canvasColor}
          />
        ) : (
          <ScrollView contentContainerClassName="px-3 py-2 pb-6">
            <CodeBlock code={html} lang="html" selectable={false} />
          </ScrollView>
        )}
      </FullscreenPreview>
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
