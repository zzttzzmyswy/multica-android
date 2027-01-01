import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  __FRAGMENT_NAV_SHIM__,
  buildHtmlPreviewDocument,
  buildHtmlPreviewTheme,
  computeHtmlPreviewKey,
  HTML_PREVIEW_BASE_URL,
  HTML_PREVIEW_DEFAULT_CANVAS,
  isAllowedHtmlPreviewNavigationUrl,
  isCompleteHtmlDocument,
  isPlainEmbedCssValue,
  resolveHtmlPreviewCanvasColor,
  usesHostThemeTokens,
  withFragmentNavShim,
} from "./html-preview-doc";

const APP_ROOT = path.resolve(__dirname, "../..");

function readSource(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const LIGHT_THEME = buildHtmlPreviewTheme(
  {
    background: "hsl(0 0% 100%)",
    foreground: "hsl(0 0% 3.9%)",
    card: "hsl(0 0% 100%)",
    border: "hsl(0 0% 84%)",
    primary: "hsl(0 0% 9%)",
    chart1: "hsl(12 76% 61%)",
  },
  "light",
);

const DARK_THEME = buildHtmlPreviewTheme(
  {
    background: "hsl(0 0% 3.9%)",
    foreground: "hsl(0 0% 98%)",
    card: "hsl(0 0% 3.9%)",
    border: "hsl(0 0% 25%)",
    primary: "hsl(0 0% 98%)",
    chart1: "hsl(220 70% 50%)",
  },
  "dark",
);

const SAMPLE_HTML_REPORT = `<!DOCTYPE html>
<html lang="zh-CN">
<!-- report header comment -->
<head>
<meta charset="UTF-8">
<script type="application/json" id="report-features">
{ "edit": true, "fullscreen": true, "exportPdf": true, "print": true }
</script>
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Quarterly Share</title>
</head>
<body>
<main id="main-content">
  <h1 id="sec-1">Title</h1>
  <div class="mermaid">graph TD; A-->B;</div>
</main>
<template id="theme-source">
  <style>
    :root {
      --primary: #1565c0;
      --accent: #5b7fa5;
      --border: #e0e0e0;
      --surface: #f5f5f5;
      --bg: #ffffff;
    }
    body { color: #333; background: var(--bg); border-color: var(--border); }
    h1 { color: var(--primary); }
  </style>
</template>
<script>
for (const asset of document.getElementById('theme-source').content.children) {
  document.head.appendChild(asset.cloneNode(true));
}
</script>
<script type="text/plain" data-report-library="mermaid">BASE64_PAYLOAD</script>
</body>
</html>`;

describe("isCompleteHtmlDocument", () => {
  it("recognizes doctype and html root documents with optional BOM, whitespace, and comments", () => {
    expect(isCompleteHtmlDocument("<!DOCTYPE html><html><body>hi</body></html>")).toBe(true);
    expect(isCompleteHtmlDocument("<!doctype html>\n<html lang=\"zh-CN\"></html>")).toBe(true);
    expect(isCompleteHtmlDocument("\uFEFF  <!-- lead -->\n<!-- c2 --><html lang=\"en\">")).toBe(true);
    expect(isCompleteHtmlDocument("<HTML><body>x</body></HTML>")).toBe(true);
  });

  it("treats snippets, empty strings, and undefined as fragments", () => {
    expect(isCompleteHtmlDocument("<h1>Hello</h1><p>world</p>")).toBe(false);
    expect(isCompleteHtmlDocument("<style>body{color:red}</style><script>1+1</script>")).toBe(false);
    expect(isCompleteHtmlDocument("")).toBe(false);
    expect(isCompleteHtmlDocument(undefined)).toBe(false);
    expect(isCompleteHtmlDocument("<!-- unclosed comment")).toBe(false);
  });
});

describe("buildHtmlPreviewDocument — complete HTML documents", () => {
  it("keeps complete html-report documents intact with zero script escaping or stage wrapping", () => {
    const doc = buildHtmlPreviewDocument(SAMPLE_HTML_REPORT, { theme: DARK_THEME });

    expect(doc.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc).toContain('<script type="application/json" id="report-features">');
    expect(doc).toContain('<template id="theme-source">');
    expect(doc).toContain('<script type="text/plain" data-report-library="mermaid">BASE64_PAYLOAD</script>');
    expect(doc).toContain("</body>\n</html>");

    // Must never leak escaped script/body/html tokens into visible text.
    expect(doc).not.toContain("&lt;script");
    expect(doc).not.toContain("<\\/script");
    expect(doc).not.toContain("<\\/body");
    expect(doc).not.toContain("<\\/html");
    expect(doc).not.toContain('<div id="stage">');

    // Appends the fragment navigation shim.
    expect(doc.endsWith(__FRAGMENT_NAV_SHIM__)).toBe(true);
  });

  it("does not inject host dark theme into standalone complete HTML documents (including self-themed html-report)", () => {
    expect(usesHostThemeTokens(SAMPLE_HTML_REPORT)).toBe(false);
    expect(resolveHtmlPreviewCanvasColor(SAMPLE_HTML_REPORT, DARK_THEME)).toBe(
      HTML_PREVIEW_DEFAULT_CANVAS,
    );
    expect(resolveHtmlPreviewCanvasColor(SAMPLE_HTML_REPORT, LIGHT_THEME)).toBe(
      HTML_PREVIEW_DEFAULT_CANVAS,
    );

    const doc = buildHtmlPreviewDocument(SAMPLE_HTML_REPORT, { theme: DARK_THEME });
    expect(doc).not.toContain("color-scheme:dark");
    expect(doc).toBe(withFragmentNavShim(SAMPLE_HTML_REPORT));
  });

  it("injects host theme tokens after doctype when a complete HTML document explicitly uses host CSS variables", () => {
    const hostThemedDoc = `<!DOCTYPE html>
<html>
<head><style>body { background: var(--background); color: var(--foreground); }</style></head>
<body><h1>Themed</h1></body>
</html>`;

    expect(usesHostThemeTokens(hostThemedDoc)).toBe(true);
    expect(resolveHtmlPreviewCanvasColor(hostThemedDoc, DARK_THEME)).toBe(
      DARK_THEME.canvasBackground,
    );

    const doc = buildHtmlPreviewDocument(hostThemedDoc, { theme: DARK_THEME });
    expect(doc.startsWith("<!DOCTYPE html><style>:root{")).toBe(true);
    expect(doc).toContain("--foreground:hsl(0 0% 98%)");
    expect(doc).toContain("color-scheme:dark");
    expect(doc.endsWith(__FRAGMENT_NAV_SHIM__)).toBe(true);
  });
});

describe("buildHtmlPreviewDocument — HTML fragments (```html fences)", () => {
  it("wraps fragments in a clean HTML5 shell without escaping legitimate <script> tags", () => {
    const snippet = `<div id="out"></div><script>document.getElementById("out").textContent = "ok";</script>`;
    const doc = buildHtmlPreviewDocument(snippet, { theme: DARK_THEME });

    expect(doc).toContain("<!doctype html>");
    expect(doc).toContain('<meta charset="utf-8">');
    expect(doc).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(doc).toContain(snippet);
    expect(doc).not.toContain("&lt;script");
    expect(doc).not.toContain("<\\/script");
    expect(doc).not.toContain('<div id="stage">');
    expect(doc).toContain(__FRAGMENT_NAV_SHIM__);
  });

  it("defaults unthemed fragments to a white light-scheme canvas even in dark mode", () => {
    const snippet = "<h1>Chart</h1><p style=\"color:#222\">Readable text</p>";
    expect(usesHostThemeTokens(snippet)).toBe(false);
    expect(resolveHtmlPreviewCanvasColor(snippet, DARK_THEME)).toBe("#ffffff");

    const doc = buildHtmlPreviewDocument(snippet, { theme: DARK_THEME });
    expect(doc).toContain("color-scheme:light");
    expect(doc).toContain("background:#ffffff");
    expect(doc).not.toContain("background: transparent");
    expect(doc).not.toContain("color-scheme:dark");
  });

  it("applies host theme tokens and dark canvas when a fragment references host CSS variables", () => {
    const snippet = `<div style="color: var(--foreground); border: 1px solid var(--border); background: var(--card)">Metric <span style="color: var(--chart-1)">42</span></div>`;
    expect(usesHostThemeTokens(snippet)).toBe(true);
    expect(resolveHtmlPreviewCanvasColor(snippet, DARK_THEME)).toBe(
      DARK_THEME.canvasBackground,
    );

    const doc = buildHtmlPreviewDocument(snippet, { theme: DARK_THEME });
    expect(doc).toContain("--foreground:hsl(0 0% 98%)");
    expect(doc).toContain("--chart-1:hsl(220 70% 50%)");
    expect(doc).toContain("color-scheme:dark");
    expect(doc).toContain("background:var(--background)");
  });

  it("handles empty / undefined input cleanly on a white canvas", () => {
    const emptyDoc = buildHtmlPreviewDocument("");
    const undefDoc = buildHtmlPreviewDocument(undefined);
    expect(emptyDoc).toContain("<!doctype html>");
    expect(emptyDoc).toContain("background:#ffffff");
    expect(undefDoc).toBe(emptyDoc);
  });
});

describe("usesHostThemeTokens & CSS value sanitization", () => {
  it("matches exact host token names and ignores self-declared or prefix-colliding tokens", () => {
    expect(usesHostThemeTokens("color: var(--foreground)")).toBe(true);
    expect(usesHostThemeTokens("fill: var( --chart-2 )")).toBe(true);
    expect(usesHostThemeTokens("border-radius: var(--border-radius)")).toBe(false);
    expect(usesHostThemeTokens("--foreground: #111;")).toBe(false);
    expect(
      usesHostThemeTokens(":root { --primary: #1565c0; } h1 { color: var(--primary); }"),
    ).toBe(false);
    expect(
      usesHostThemeTokens(":root { --primary: #1565c0; } p { color: var(--muted-foreground); }"),
    ).toBe(true);
  });

  it("drops unsafe CSS values when building theme declarations", () => {
    expect(isPlainEmbedCssValue("hsl(0 0% 98%)")).toBe(true);
    expect(isPlainEmbedCssValue("red}</style><script>")).toBe(false);
    expect(isPlainEmbedCssValue("url(https://evil.test/x)")).toBe(false);
    expect(isPlainEmbedCssValue("var(--secret)")).toBe(false);
    expect(isPlainEmbedCssValue("@import 'x'")).toBe(false);

    const sanitized = buildHtmlPreviewTheme(
      {
        foreground: "red}</style><script>",
        border: "url(https://evil.test/x)",
        brand: "hsl(225 71% 58%)",
      },
      "dark",
    );
    expect(sanitized.declarations).toContain("--brand:hsl(225 71% 58%)");
    expect(sanitized.declarations).not.toContain("--foreground:");
    expect(sanitized.declarations).not.toContain("--border:");
  });
});

describe("fragment-navigation shim runtime behavior", () => {
  function mountShim(options?: {
    elementsById?: Record<string, { scrollIntoView: ReturnType<typeof vi.fn> }>;
    namedAnchors?: Record<string, { tagName: string; scrollIntoView: ReturnType<typeof vi.fn> }>;
    replaceImpl?: (url: string) => void;
    withCssEscape?: boolean;
  }) {
    const listeners: ((e: unknown) => void)[] = [];
    const locationReplace = vi.fn(options?.replaceImpl ?? (() => {}));
    const elementsById = options?.elementsById ?? {};
    const namedAnchors = options?.namedAnchors ?? {};

    const inner = __FRAGMENT_NAV_SHIM__
      .replace(/^<script>/, "")
      .replace(/<\/script>$/, "");

    runInNewContext(inner, {
      document: {
        addEventListener(type: string, fn: (e: unknown) => void) {
          if (type === "click") listeners.push(fn);
        },
        getElementById(id: string) {
          return elementsById[id] ?? null;
        },
        querySelector(sel: string) {
          const m = /^a\[name="(.+)"\]$/.exec(sel);
          return m ? (namedAnchors[m[1]!] ?? null) : null;
        },
        getElementsByName(name: string) {
          return namedAnchors[name] ? [namedAnchors[name]!] : [];
        },
      },
      window: {
        location: {
          href: "about:blank",
          replace: locationReplace,
        },
      },
      CSS: options?.withCssEscape === false ? undefined : { escape: (s: string) => s },
    });

    function clickLink(href: string | null, defaultPrevented = false) {
      const preventDefault = vi.fn();
      const anchor =
        href === null
          ? null
          : {
              getAttribute: (name: string) => (name === "href" ? href : null),
            };
      const event = {
        defaultPrevented,
        preventDefault,
        target: {
          closest: (sel: string) => (sel === "a[href]" ? anchor : null),
        },
      };
      for (const fn of listeners) fn(event);
      return { event, preventDefault };
    }

    return { clickLink, locationReplace };
  }

  it("scrolls matching id target into view and updates hash via location.replace", () => {
    const scrollIntoView = vi.fn();
    const { clickLink, locationReplace } = mountShim({
      elementsById: { "sec-2": { scrollIntoView } },
    });

    const { preventDefault } = clickLink("#sec-2");
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(locationReplace).toHaveBeenCalledWith("about:blank#sec-2");
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("decodes percent-encoded UTF-8 Chinese anchor ids", () => {
    const scrollIntoView = vi.fn();
    const { clickLink } = mountShim({
      elementsById: { "章节-1": { scrollIntoView } },
    });

    clickLink(`#${encodeURIComponent("章节-1")}`);
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it("falls back to <a name='...'> when no id matches (with and without CSS.escape)", () => {
    for (const withCssEscape of [true, false]) {
      const scrollIntoView = vi.fn();
      const { clickLink } = mountShim({
        namedAnchors: { legacy: { tagName: "A", scrollIntoView } },
        withCssEscape,
      });
      const { preventDefault } = clickLink("#legacy");
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(scrollIntoView).toHaveBeenCalledOnce();
    }
  });

  it("yields to document click handlers that already called preventDefault", () => {
    const scrollIntoView = vi.fn();
    const { clickLink, locationReplace } = mountShim({
      elementsById: { "sec-1": { scrollIntoView } },
    });

    const { preventDefault } = clickLink("#sec-1", true);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(locationReplace).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("ignores external links, bare '#', non-anchor clicks, and missing targets", () => {
    const scrollIntoView = vi.fn();
    const { clickLink, locationReplace } = mountShim({
      elementsById: { existing: { scrollIntoView } },
    });

    for (const href of ["https://example.com#existing", "#", "#missing", null]) {
      const { preventDefault } = clickLink(href);
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(locationReplace).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("still scrolls the target into view if location.replace throws", () => {
    const scrollIntoView = vi.fn();
    const { clickLink } = mountShim({
      elementsById: { intro: { scrollIntoView } },
      replaceImpl: () => {
        throw new Error("opaque origin restriction");
      },
    });

    const { preventDefault } = clickLink("#intro");
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });
});

describe("isAllowedHtmlPreviewNavigationUrl — strict sandbox navigation gate", () => {
  it("allows only opaque initial document URLs and same-document fragment URLs", () => {
    const allowed = [
      "about:blank",
      "ABOUT:BLANK",
      "about:blank#sec-1",
      "about:blank#%E7%AB%A0%E8%8A%82",
      "about:srcdoc",
      "about:srcdoc#top",
      "#chapter-2",
    ];
    for (const url of allowed) {
      expect(isAllowedHtmlPreviewNavigationUrl(url), url).toBe(true);
    }
  });

  it("blocks external, local file, content, intent, script, data, blob, and obfuscated URLs", () => {
    const blocked = [
      "",
      "   ",
      null,
      undefined,
      "https://app.example.com/issues",
      "http://example.com/a#b",
      "file:///etc/hosts",
      "file:///android_asset/mermaid.min.js",
      "content://media/external/images/1",
      "intent://scan/#Intent;scheme=zxing;end",
      "javascript:alert(1)",
      "JAVASCRIPT:void(0)",
      "java\nscript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "blob:null/1234-5678",
      "tel:+8613800138000",
      "mailto:test@example.com",
      "multica://issue/123",
      "//evil.example/path",
      "about:blank?query=1",
      "about:blank/path",
      "about:settings",
    ];
    for (const url of blocked) {
      expect(isAllowedHtmlPreviewNavigationUrl(url), String(url)).toBe(false);
    }
  });
});

describe("computeHtmlPreviewKey", () => {
  it("produces compact keys even for megabyte-sized documents and changes when content or theme changes", () => {
    const huge = "x".repeat(1_200_000);
    const k1 = computeHtmlPreviewKey("att-1", huge, "standalone");
    const k2 = computeHtmlPreviewKey("att-1", `${huge}!`, "standalone");
    const k3 = computeHtmlPreviewKey("att-1", huge, "dark");

    expect(k1.length).toBeLessThan(64);
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
  });
});

describe("HTML preview WebView security wiring", () => {
  const webviewSrc = readSource("components/rich-content/sandboxed-html-webview.tsx");
  const attachmentSrc = readSource("components/rich-content/html-attachment.tsx");
  const blockSrc = readSource("components/rich-content/html-block.tsx");

  it("enforces opaque origin, JS sandbox flags, strict navigation gate, and zero native bridge", () => {
    expect(HTML_PREVIEW_BASE_URL).toBe("about:blank");
    expect(webviewSrc).toContain("baseUrl: HTML_PREVIEW_BASE_URL");
    expect(webviewSrc).toContain("javaScriptEnabled");
    expect(webviewSrc).toContain("javaScriptCanOpenWindowsAutomatically={false}");
    expect(webviewSrc).toContain("domStorageEnabled={false}");
    expect(webviewSrc).toContain("allowFileAccess={false}");
    expect(webviewSrc).toContain("allowFileAccessFromFileURLs={false}");
    expect(webviewSrc).toContain("allowUniversalAccessFromFileURLs={false}");
    expect(webviewSrc).toContain("thirdPartyCookiesEnabled={false}");
    expect(webviewSrc).toContain("sharedCookiesEnabled={false}");
    expect(webviewSrc).toContain("setSupportMultipleWindows={false}");
    expect(webviewSrc).toContain("geolocationEnabled={false}");
    expect(webviewSrc).toContain('mixedContentMode="never"');
    expect(webviewSrc).toContain('originWhitelist={["*"]}');
    expect(webviewSrc).toContain("onShouldStartLoadWithRequest={handleShouldStartLoad}");
    expect(webviewSrc).toContain("isAllowedHtmlPreviewNavigationUrl(request.url)");
    expect(webviewSrc).toContain("nestedScrollEnabled");

    // Must never expose a host message bridge to untrusted HTML.
    expect(webviewSrc).not.toContain("onMessage");
    expect(webviewSrc).not.toContain("injectedJavaScript");
    expect(webviewSrc).not.toMatch(/https?:\/\//);
  });

  it("routes both HTML attachments and ```html blocks through SandboxedHtmlWebView with no dark #1f2937 backdrop", () => {
    for (const [name, src] of [
      ["html-attachment.tsx", attachmentSrc],
      ["html-block.tsx", blockSrc],
    ] as const) {
      expect(src, name).toContain("<SandboxedHtmlWebView");
      expect(src, name).not.toContain("<WebView");
      expect(src, name).not.toContain("#1f2937");
      expect(src, name).toContain("HTML_PREVIEW_DEFAULT_CANVAS");
    }
  });
});
