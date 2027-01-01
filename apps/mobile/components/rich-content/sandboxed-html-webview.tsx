/**
 * Shared sandboxed `<WebView>` for untrusted HTML attachments and fenced
 * ```html code blocks.
 *
 * Security model (mobile counterpart to web's `<iframe sandbox="allow-scripts">`):
 *   - Opaque origin: `source={{ html, baseUrl: "about:blank" }}` — never bound
 *     to the API host or `file://`.
 *   - Scripts are enabled so self-contained HTML reports (style injection from
 *     `<template>`, TOC/numbering, offline Mermaid/WaveDrom decoders, charts)
 *     render faithfully.
 *   - Storage, local file access, cross-origin file access, cookies, popups,
 *     and geolocation are all explicitly disabled.
 *   - `originWhitelist={["*"]}` is REQUIRED on `react-native-webview` because
 *     a narrower whitelist bypasses `onShouldStartLoadWithRequest` and invokes
 *     `Linking.openURL()` directly. Keeping `["*"]` guarantees every top-level
 *     navigation reaches `onShouldStartLoadWithRequest`, which strictly allows
 *     only `about:blank` and same-document `#fragment` navigations.
 *   - Zero native message bridge (`onMessage` / `injectedJavaScript` are
 *     intentionally omitted) so untrusted HTML cannot call into host code.
 */
import { memo, useCallback } from "react";
import { WebView } from "react-native-webview";
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes";
import {
  HTML_PREVIEW_BASE_URL,
  isAllowedHtmlPreviewNavigationUrl,
} from "@/lib/rich-content/html-preview-doc";

interface Props {
  /** Built HTML document from `buildHtmlPreviewDocument`. */
  html: string;
  /** Backdrop color (`#ffffff` by default, or host surface for themed HTML). */
  canvasColor: string;
}

export const SandboxedHtmlWebView = memo(function SandboxedHtmlWebView({
  html,
  canvasColor,
}: Props) {
  const handleShouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest) =>
      isAllowedHtmlPreviewNavigationUrl(request.url),
    [],
  );

  return (
    <WebView
      source={{ html, baseUrl: HTML_PREVIEW_BASE_URL }}
      style={{ flex: 1, backgroundColor: canvasColor }}
      javaScriptEnabled
      javaScriptCanOpenWindowsAutomatically={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      setSupportMultipleWindows={false}
      geolocationEnabled={false}
      mixedContentMode="never"
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={handleShouldStartLoad}
      nestedScrollEnabled
      overScrollMode="never"
    />
  );
});
