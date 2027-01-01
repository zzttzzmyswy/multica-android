/**
 * Sandboxed HTML document builder and security policy for HTML attachments and
 * fenced ```html blocks.
 *
 * Parity with web's preview architecture (`packages/views/editor/code-block-iframe.tsx`,
 * `html-preview-body.tsx`, `utils/html-block-document.ts`, `utils/iframe-fragment-nav.ts`):
 *
 *   1. Complete HTML documents (`<!doctype html>` / `<html>`) are rendered as
 *      complete documents without rewriting `<script>` / `</body>` / `</html>`
 *      into visible text and without wrapping them in an extra stage container.
 *   2. HTML fragments (such as ```html code blocks) are wrapped cleanly in an
 *      HTML5 shell with UTF-8 + mobile viewport meta, keeping legitimate
 *      `<script>` tags executable inside the sandboxed WebView.
 *   3. Standalone HTML defaults to a crisp white canvas (`#ffffff`) in both
 *      light and dark modes so documents authored for a white page never render
 *      dark text over a dark WebView backdrop. Host theme CSS custom properties
 *      and `color-scheme` are applied ONLY when the HTML references an
 *      un-overridden host theme variable (`var(--foreground)`, etc.).
 *   4. An in-document fragment-navigation shim handles `<a href="#section">`
 *      scrolling in the opaque `about:blank` origin without hijacking custom
 *      in-document click handlers (`defaultPrevented`) or pushing extra history.
 *   5. Top-level navigation is gated to `about:blank` and same-document
 *      `#fragment` targets only; all other schemes (`http(s):`, `file:`,
 *      `content:`, `intent:`, `javascript:`, `data:`, etc.) are blocked.
 */

/** Opaque base URL used for every untrusted HTML preview WebView. */
export const HTML_PREVIEW_BASE_URL = "about:blank";

/** Default canvas color for standalone HTML documents (matches web iframes). */
export const HTML_PREVIEW_DEFAULT_CANVAS = "#ffffff";

/**
 * Subset of Multica's embed token contract resolved from the mobile theme
 * palette. Kept aligned with web's `EMBED_TOKENS` names so documents written
 * against `var(--foreground)` / `var(--card)` / `var(--chart-1)` work on both
 * platforms.
 */
export const HTML_PREVIEW_EMBED_TOKEN_NAMES = [
  "--background",
  "--foreground",
  "--muted-foreground",
  "--surface",
  "--surface-raised",
  "--surface-border",
  "--page-canvas",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--muted",
  "--border",
  "--input",
  "--ring",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--accent",
  "--accent-foreground",
  "--brand",
  "--destructive",
  "--success",
  "--warning",
  "--info",
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--code-block-background",
  "--code-block-color",
  "--radius",
  "--color-scheme",
] as const;

const HOST_THEME_TOKEN_SET: ReadonlySet<string> = new Set(
  HTML_PREVIEW_EMBED_TOKEN_NAMES,
);

/** Structural subset of mobile's `THEME[scheme]` palette (no RN runtime import). */
export interface HtmlPreviewPalette {
  background?: string;
  foreground?: string;
  mutedForeground?: string;
  card?: string;
  cardForeground?: string;
  popover?: string;
  popoverForeground?: string;
  muted?: string;
  border?: string;
  input?: string;
  ring?: string;
  primary?: string;
  primaryForeground?: string;
  secondary?: string;
  secondaryForeground?: string;
  accent?: string;
  accentForeground?: string;
  brand?: string;
  destructive?: string;
  success?: string;
  warning?: string;
  info?: string;
  chart1?: string;
  chart2?: string;
  chart3?: string;
  chart4?: string;
  chart5?: string;
  codeSurface?: string;
  surface1?: string;
  radius?: string;
}

export interface HtmlPreviewTheme {
  /** Sanitized `:root` CSS custom-property declarations. */
  declarations: string;
  colorScheme: "light" | "dark";
  /** WebView backdrop color when the HTML opts into host theme tokens. */
  canvasBackground: string;
}

export interface BuildHtmlPreviewOptions {
  theme?: HtmlPreviewTheme;
}

const MAX_CSS_VALUE_LENGTH = 512;
const UNSAFE_CSS_VALUE =
  /[<>{};\\]|url\s*\(|image(?:-set)?\s*\(|src\s*\(|var\s*\(|@|\/\*/i;

/** Whether a resolved token value is safe to emit inside a `:root{...}` rule. */
export function isPlainEmbedCssValue(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_CSS_VALUE_LENGTH &&
    !UNSAFE_CSS_VALUE.test(trimmed)
  );
}

/** Build the host embed theme contract from mobile's active theme palette. */
export function buildHtmlPreviewTheme(
  palette: HtmlPreviewPalette,
  colorScheme: "light" | "dark",
): HtmlPreviewTheme {
  const surface = palette.card ?? palette.background;
  const resolved: Record<(typeof HTML_PREVIEW_EMBED_TOKEN_NAMES)[number], string | undefined> = {
    "--background": surface,
    "--foreground": palette.foreground,
    "--muted-foreground": palette.mutedForeground,
    "--surface": surface,
    "--surface-raised": palette.popover ?? palette.surface1 ?? surface,
    "--surface-border": palette.border,
    "--page-canvas": palette.background,
    "--card": palette.card,
    "--card-foreground": palette.cardForeground,
    "--popover": palette.popover,
    "--popover-foreground": palette.popoverForeground,
    "--muted": palette.muted,
    "--border": palette.border,
    "--input": palette.input,
    "--ring": palette.ring,
    "--primary": palette.primary,
    "--primary-foreground": palette.primaryForeground,
    "--secondary": palette.secondary,
    "--secondary-foreground": palette.secondaryForeground,
    "--accent": palette.accent,
    "--accent-foreground": palette.accentForeground,
    "--brand": palette.brand,
    "--destructive": palette.destructive,
    "--success": palette.success,
    "--warning": palette.warning,
    "--info": palette.info,
    "--chart-1": palette.chart1,
    "--chart-2": palette.chart2,
    "--chart-3": palette.chart3,
    "--chart-4": palette.chart4,
    "--chart-5": palette.chart5,
    "--code-block-background": palette.codeSurface,
    "--code-block-color": palette.foreground,
    "--radius": palette.radius,
    "--color-scheme": colorScheme,
  };

  const declarations = HTML_PREVIEW_EMBED_TOKEN_NAMES.flatMap((name) => {
    const raw = resolved[name];
    if (!raw) return [];
    const trimmed = raw.trim();
    return isPlainEmbedCssValue(trimmed) ? [`${name}:${trimmed}`] : [];
  }).join(";");

  const fallbackBg = colorScheme === "dark" ? "#0a0a0a" : HTML_PREVIEW_DEFAULT_CANVAS;
  const canvasBackground =
    surface && isPlainEmbedCssValue(surface) ? surface.trim() : fallbackBg;

  return {
    declarations,
    colorScheme,
    canvasBackground,
  };
}

/**
 * Skip leading UTF-8 BOM, ASCII whitespace, and leading HTML comments in linear
 * time so malformed or huge inputs cannot trigger regex backtracking.
 */
function skipLeadingHtmlPreamble(html: string): number {
  let i = html.charCodeAt(0) === 0xfeff ? 1 : 0;
  const len = html.length;
  while (i < len) {
    // Skip ASCII whitespace
    while (i < len) {
      const ch = html.charCodeAt(i);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12) {
        i++;
      } else {
        break;
      }
    }
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      if (end === -1) return len;
      i = end + 3;
      continue;
    }
    break;
  }
  return i;
}

/**
 * Detect whether `htmlSrc` is a standalone HTML document (`<!doctype html>` or
 * `<html ...>`) rather than an HTML fragment snippet.
 */
export function isCompleteHtmlDocument(htmlSrc: string | undefined): boolean {
  if (!htmlSrc) return false;
  const start = skipLeadingHtmlPreamble(htmlSrc);
  if (start >= htmlSrc.length) return false;
  const head = htmlSrc.slice(start, start + 32);
  if (/^<!doctype\s+html(?:\s|>)/i.test(head)) return true;
  if (/^<html(?:\s|>|\/)/i.test(head)) return true;
  return false;
}

function isCssPropertyBoundary(ch: number): boolean {
  // start-of-string is checked by caller; valid CSS declaration boundaries are
  // whitespace, ';', '{', or end of comment '/'.
  return (
    ch === 32 ||
    ch === 9 ||
    ch === 10 ||
    ch === 13 ||
    ch === 12 ||
    ch === 59 || // ';'
    ch === 123 || // '{'
    ch === 47 // '/' (after '*/')
  );
}

/**
 * Check whether the HTML itself declares `--token: ...` in its own CSS.
 * CSS custom property names are case-sensitive per the CSS spec, so scanning
 * `html` directly with `indexOf` avoids allocating a 1 MB lowercased copy.
 */
function isCustomPropertyDeclared(html: string, token: string): boolean {
  let idx = html.indexOf(token);
  const tokenLen = token.length;
  const len = html.length;
  while (idx !== -1) {
    const beforeOk = idx === 0 || isCssPropertyBoundary(html.charCodeAt(idx - 1));
    if (beforeOk) {
      let after = idx + tokenLen;
      while (after < len) {
        const ch = html.charCodeAt(after);
        if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12) {
          after++;
        } else {
          break;
        }
      }
      if (after < len && html.charCodeAt(after) === 58) {
        return true;
      }
    }
    idx = html.indexOf(token, idx + tokenLen);
  }
  return false;
}

function isCssIdentChar(ch: number): boolean {
  return (
    (ch >= 97 && ch <= 122) || // a-z
    (ch >= 65 && ch <= 90) || // A-Z
    (ch >= 48 && ch <= 57) || // 0-9
    ch === 45 || // '-'
    ch === 95 // '_'
  );
}

/**
 * Whether `htmlSrc` explicitly reads at least one host theme CSS custom
 * property that the document does not define itself.
 *
 * Uses direct `indexOf("var(")` jumping with zero full-document copies so
 * megabyte-sized standalone HTML reports settle in sub-millisecond time.
 */
export function usesHostThemeTokens(htmlSrc: string | undefined): boolean {
  if (!htmlSrc) return false;
  let pos = htmlSrc.indexOf("var(");
  if (pos === -1) {
    // Rare uppercase `VAR(` fallback; check cheaply before bailing.
    const upper = /var\(/i.exec(htmlSrc);
    if (!upper) return false;
    pos = upper.index;
  }

  const len = htmlSrc.length;
  const referenced = new Set<string>();
  while (pos !== -1) {
    let i = pos + 4;
    while (i < len) {
      const ch = htmlSrc.charCodeAt(i);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12) {
        i++;
      } else {
        break;
      }
    }
    if (i + 2 < len && htmlSrc.charCodeAt(i) === 45 && htmlSrc.charCodeAt(i + 1) === 45) {
      let end = i + 2;
      while (end < len && isCssIdentChar(htmlSrc.charCodeAt(end))) {
        end++;
      }
      const name = htmlSrc.slice(i, end);
      if (HOST_THEME_TOKEN_SET.has(name)) {
        referenced.add(name);
      }
    }
    pos = htmlSrc.indexOf("var(", pos + 4);
  }
  if (referenced.size === 0) return false;

  for (const token of referenced) {
    if (!isCustomPropertyDeclared(htmlSrc, token)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolve the WebView backdrop color. Standalone HTML always renders on an
 * opaque white canvas (`#ffffff`); only HTML opting into host theme variables
 * follows the host surface color.
 */
export function resolveHtmlPreviewCanvasColor(
  htmlSrc: string | undefined,
  theme?: HtmlPreviewTheme,
): string {
  if (theme && usesHostThemeTokens(htmlSrc)) {
    return theme.canvasBackground;
  }
  return HTML_PREVIEW_DEFAULT_CANVAS;
}

/**
 * Fragment-navigation shim for sandboxed `about:blank` HTML previews.
 *
 * In an opaque origin (`about:blank`), clicking `<a href="#section">` can fail
 * silently or trigger a broken navigation. This tiny in-document listener
 * intercepts only unhandled `#anchor` clicks targeting an element in the
 * document, updates `:target` without adding history entries, and scrolls the
 * target into view. It yields whenever the document's own click handler called
 * `preventDefault()`, and never touches external links or any native bridge.
 */
const FRAGMENT_NAV_SHIM = `<script>
(function(){
  document.addEventListener('click', function(e) {
    if (e.defaultPrevented) return;
    var t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    var a = t.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) !== '#' || href === '#') return;
    var id;
    try { id = decodeURIComponent(href.slice(1)); } catch (_) { return; }
    if (!id) return;
    var dest = document.getElementById(id);
    if (!dest && typeof CSS !== 'undefined' && CSS.escape) {
      dest = document.querySelector('a[name="' + CSS.escape(id) + '"]');
    }
    if (!dest && typeof document.getElementsByName === 'function') {
      var named = document.getElementsByName(id);
      for (var i = 0; i < named.length; i++) {
        if (named[i] && named[i].tagName === 'A') { dest = named[i]; break; }
      }
    }
    if (!dest) return;
    e.preventDefault();
    try {
      var base = window.location.href.split('#')[0];
      if (base) window.location.replace(base + href);
    } catch (_) {}
    if (typeof dest.scrollIntoView === 'function') {
      dest.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
})();
</script>`;

/** Exposed for unit tests so they can execute and assert the shim verbatim. */
export const __FRAGMENT_NAV_SHIM__ = FRAGMENT_NAV_SHIM;

export function withFragmentNavShim(html: string | undefined): string {
  return (html ?? "") + FRAGMENT_NAV_SHIM;
}

function injectHostThemeIntoCompleteDocument(
  html: string,
  theme: HtmlPreviewTheme,
): string {
  const rootDecl = theme.declarations
    ? `${theme.declarations};color-scheme:${theme.colorScheme}`
    : `color-scheme:${theme.colorScheme}`;
  const styleTag = `<style>:root{${rootDecl}}</style>`;
  const start = skipLeadingHtmlPreamble(html);
  const doctypeMatch = /^<!doctype[^>]*>/i.exec(html.slice(start));
  if (doctypeMatch) {
    const insertAt = start + doctypeMatch[0].length;
    return html.slice(0, insertAt) + styleTag + html.slice(insertAt);
  }
  return html.slice(0, start) + styleTag + html.slice(start);
}

/**
 * Assemble the HTML document fed to the sandboxed `<WebView>`.
 *
 * - Complete HTML documents keep their full structure and scripts intact (no
 *   token escaping, no `#stage` wrapper) and receive the fragment-nav shim.
 * - HTML fragments are wrapped in a clean HTML5 shell with UTF-8 + mobile
 *   viewport meta, keeping legitimate `<script>` tags executable.
 */
export function buildHtmlPreviewDocument(
  htmlSrc: string | undefined,
  options?: BuildHtmlPreviewOptions,
): string {
  const raw = htmlSrc ?? "";
  const theme = options?.theme;
  const themed = Boolean(theme && usesHostThemeTokens(raw));

  if (isCompleteHtmlDocument(raw)) {
    const doc =
      themed && theme ? injectHostThemeIntoCompleteDocument(raw, theme) : raw;
    return withFragmentNavShim(doc);
  }

  const baseStyle =
    themed && theme
      ? `:root{${theme.declarations};color-scheme:${theme.colorScheme}}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground);-webkit-text-size-adjust:100%;}`
      : `:root{color-scheme:light}html,body{margin:0;padding:0;background:${HTML_PREVIEW_DEFAULT_CANVAS};-webkit-text-size-adjust:100%;}`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${baseStyle}</style>
</head>
<body>
${raw}${FRAGMENT_NAV_SHIM}
</body>
</html>
`;
}

/**
 * Strict top-level navigation allowlist for sandboxed HTML preview WebViews.
 *
 * Allows ONLY the opaque initial document (`about:blank` / `about:srcdoc`) and
 * same-document `#fragment` navigations. Blocks all external, local-file,
 * intent, script, and data top-level navigations (`http(s):`, `file:`,
 * `content:`, `intent:`, `javascript:`, `data:`, `blob:`, `tel:`, `mailto:`,
 * custom app schemes, etc.).
 */
export function isAllowedHtmlPreviewNavigationUrl(
  rawUrl: string | undefined | null,
): boolean {
  if (typeof rawUrl !== "string") return false;
  // Reject ASCII control characters used to smuggle disallowed schemes.
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) return false;
  const url = rawUrl.trim();
  if (url.length === 0) return false;

  const lower = url.toLowerCase();
  if (
    lower === "about:blank" ||
    lower.startsWith("about:blank#") ||
    lower === "about:srcdoc" ||
    lower.startsWith("about:srcdoc#")
  ) {
    return true;
  }
  if (url.startsWith("#")) {
    return true;
  }
  return false;
}

/**
 * Compact, deterministic React key for a preview WebView so multi-megabyte HTML
 * documents are never stored as raw React reconciliation keys.
 */
export function computeHtmlPreviewKey(
  id: string,
  html: string,
  themeKey: string,
): string {
  // Fast sampled FNV-1a (length + head/mid/tail slices) — O(1) even for 2 MB HTML.
  const len = html.length;
  let hash = 2166136261 ^ len;
  const sample = (start: number, count: number) => {
    const end = Math.min(len, start + count);
    for (let i = start; i < end; i++) {
      hash ^= html.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  };
  if (len <= 1024) {
    sample(0, len);
  } else {
    sample(0, 256);
    sample(Math.floor(len / 2) - 128, 256);
    sample(len - 256, 256);
  }
  return `${id}:${themeKey}:${len}:${(hash >>> 0).toString(36)}`;
}
