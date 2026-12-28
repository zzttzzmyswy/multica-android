/**
 * Public Markdown component for the mobile app. Hybrid renderer:
 *
 *   - Prose (paragraphs, headings, lists, quotes, tables, inline code,
 *     links, mentions) → `EnrichedMarkdownText` (react-native-enriched-
 *     markdown, native md4c → NSAttributedString / Spannable). One
 *     instance per prose island.
 *   - Fenced code blocks → in-house `CodeBlock` with Shiki syntax
 *     highlighting, copy button, and horizontal scroll. Shares the
 *     `github-light` / `github-dark` themes with web for byte-identical
 *     palettes.
 *   - Images → in-house `MarkdownImage` with expo-image + auto aspect
 *     ratio + tap-to-lightbox dispatch.
 *
 * Why hybrid instead of pure enriched: enriched does not let us inject
 * React for any leaf node (issues #54, #232 — maintainer: "no custom
 * renderers, by design"), which would permanently lock out syntax
 * highlighting and tap-to-lightbox. The maintainer themselves
 * recommends this split in #246: "split them out and render with
 * another instance of enriched-markdown".
 *
 * Pipeline:
 *
 *   content
 *     ↓ preprocessMobileMarkdown    legacy mention shortcodes + file
 *                                   cards + task-list strikethrough
 *     ↓ splitMarkdown               marked.lexer → segments[]
 *     ↓ render per-segment          prose (stripHtml → enriched) /
 *                                   code (rich fence dispatch) / image
 *
 * Mention chip note: mobile renders `mention://` links via enriched's
 * default link styling (brand-colored, underlined), matching web's
 * fallback behavior when no `renderMention` is provided
 * (`packages/ui/markdown/Markdown.tsx:173-178`). The avatar pill
 * variant only ever existed on web in specific contexts that supplied
 * a custom renderer — mobile doesn't lose anything that exists by
 * default elsewhere.
 */
import { memo, useCallback, useMemo } from "react";
import { Alert, Linking, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { router } from "expo-router";
import { EnrichedMarkdownText } from "react-native-enriched-markdown";
import type { Attachment } from "@multica/core/types";
import { matchAttachmentByURL } from "@multica/core/attachments/image-sequence";
import { useWorkspaceStore } from "@/data/workspace-store";
import { getDisplayBaseUrl, getWebBaseUrl } from "@/data/server-config";
import { useTranslation } from "@/lib/i18n/react";
import { downloadAttachmentAndOpen } from "@/lib/download-attachment";
import type { DownloadSource } from "@/lib/download-store";
import {
  isAttachmentDownloadUrl,
  filenameFromDownloadUrl,
  rebaseDownloadUrl,
} from "@/lib/attachment-download";
import { preprocessMobileMarkdown, stripHtml } from "./preprocess";
import { entityRoutePath, parseWorkspaceEntityLink } from "@/lib/entity-link";
import {
  useResolvedIssueIdentifiers,
  type ResolvedIssueIdentifiers,
} from "@/lib/use-issue-identifier-mentions";
import { collectIssueIdentifiers } from "./issue-identifiers";
import { useMarkdownStyle } from "./markdown-style";
import { splitMarkdown, type MarkdownSegment } from "./split-markdown";
import { LruCache } from "@/lib/lru-cache";
import { richFenceKind } from "@/lib/rich-content/blocks";
import { MermaidBlock } from "@/components/rich-content/mermaid-block";
import { HtmlBlockPreview } from "@/components/rich-content/html-block";
import { MathBlock } from "@/components/rich-content/math-block";
import { CodeBlock } from "./code-block";
import { MarkdownImage } from "./markdown-image";

interface Props {
  content: string;
  /**
   * Attachments scoped to the same record this content belongs to (issue,
   * comment's parent issue, chat message). Used to resolve `mc://file/<id>`
   * image URIs to a real HTTPS `download_url` — without it, iOS image loader
   * doesn't understand the mc: scheme and the image fails to load.
   */
  attachments?: Attachment[];
  /**
   * When `false`, kills the UIKit-native long-press selection (the magnifier
   * + selection handles) inside both the enriched prose and the in-house
   * `<CodeBlock>` content. Required for surfaces that own a competing
   * `onLongPress` gesture — most notably the comment card, whose long-press
   * opens the comment action sheet. Without `selectable={false}` the OS
   * gesture and the Pressable both fire and the selection magnifier
   * appears on top of the action sheet (Element X PR #1584 documents the
   * identical bug in a Matrix client).
   *
   * Default is `true` for reader surfaces (issue description, chat message
   * bodies) where users expect to be able to select and copy text natively.
   */
  selectable?: boolean;
  /**
   * Strip the trailing paragraph `marginBottom` AND tighten paragraph
   * `lineHeight` so the markdown sits flush AND visually centered inside
   * a bounded container (chat user bubble, badge, tooltip — anything that
   * already supplies its own vertical padding).
   *
   * Two adjustments because two separate offsets break vertical centering
   * in a small box:
   *
   *   1. `marginBottom: 0` — mirrors web's `[&>*:last-child]:mb-0`
   *      neutralisation pattern in
   *      `packages/views/chat/components/chat-message-list.tsx`.
   *
   *   2. `lineHeight: 20` (down from 24) — paragraph default is calibrated
   *      for prose readability (`lineHeight/fontSize ≈ 1.71` for CJK
   *      leading), which makes the line-box 10pt taller than the glyph.
   *      Combined with PingFang SC's baseline at ~75-80% of the line-box
   *      (see `markdown-style.ts:54-67` and the inline-code note at 184-200),
   *      the empty space inside the line-box is asymmetric — visible as
   *      the glyph sitting off-centre in a small `py-2` bubble. Tightening
   *      to ~1.43 collapses the line-box close to the glyph and the
   *      residual asymmetry becomes too small to read as misalignment.
   *      Multi-line content in compact mode loses some inter-line breathing
   *      room — acceptable for the common single-paragraph bubble case.
   *
   * enriched-markdown applies one paragraph style to every paragraph
   * (can't single out the last), so multi-paragraph content in compact mode
   * also loses the 12px inter-paragraph gap — a fair trade for the bubble
   * case.
   */
  compact?: boolean;
  /** Where this markdown lives (issue / chat), recorded into the download
   *  manager's history for attachment links tapped inside the body. */
  downloadSource?: DownloadSource;
  /**
   * Reports each rendered segment's rectangle inside this component, so a
   * caller can scroll to a position INSIDE the content rather than only to its
   * top. Only the issue description passes it (MYS-2112): a find hit deep in a
   * long description has to land on the segment that holds it, and the native
   * renderer exposes no per-block geometry to JS — `onLayout` on each segment
   * child is the one measured quantity available.
   *
   * Kept optional and side-effect-free so every other `<Markdown>` surface
   * (comment bodies, chat bubbles, run logs) is byte-for-byte unchanged: with
   * no callback there is no wrapper and no extra render.
   *
   * Reports `segmentTop` RELATIVE TO THIS COMPONENT, not to the caller's parent
   * — the caller adds where the `<Markdown>` itself sits (see
   * `IssueDescription`). Keeping them separate means this component needs no
   * knowledge of the header's layout, which is what makes it reusable.
   */
  onSegmentLayout?: (report: MarkdownSegmentLayout) => void;
}

/** One segment's measured rectangle, as reported by `onSegmentLayout`. */
export interface MarkdownSegmentLayout {
  /** Index into the segment list `splitMarkdown` produced. */
  index: number;
  /** The segment's top, in px, relative to the `<Markdown>` component. */
  top: number;
  /** The segment's height, in px. `0` before it has laid out. */
  height: number;
}

// Bounded cache for the full read-only pipeline (preprocess + splitMarkdown +
// stripHtml on prose segments) so FlashList cell recycles and issue switches
// reuse parsed segments in O(1) without re-running regexes or marked.lexer.
const RENDER_SEGMENTS_CACHE = new LruCache<string, readonly MarkdownSegment[]>(512);
const RENDER_SEGMENTS_MAX_LEN = 65_536;

function resolvedIdsCacheTag(
  resolved: ReturnType<typeof useResolvedIssueIdentifiers>,
): string {
  if (resolved.size === 0) return "";
  let tag = "";
  for (const [k, v] of resolved) {
    tag += `${k}=${v};`;
  }
  return tag;
}

const EMPTY_RESOLVED_IDENTIFIERS: ResolvedIssueIdentifiers = new Map();

export const Markdown = memo(function Markdown(props: Props) {
  // Fast-path plain comments/descriptions without any bare issue identifier:
  // avoids mounting `useQuery` + `useQueries` observers inside every plain
  // Markdown block during FlashList scrolling (~48% of all comments).
  const hasCandidates = useMemo(
    () => collectIssueIdentifiers(props.content).length > 0,
    [props.content],
  );
  if (!hasCandidates) {
    return (
      <MarkdownRenderer
        {...props}
        resolvedIdentifiers={EMPTY_RESOLVED_IDENTIFIERS}
      />
    );
  }
  return <MarkdownWithIdentifierMentions {...props} />;
});

function MarkdownWithIdentifierMentions(props: Props) {
  const { content } = props;
  // Bare issue identifiers the author typed (`MYS-2109`) become tappable links
  // to the issue they name, aligned with web's `autolinkIssueIdentifiers`.
  // Resolved here, in the READ-ONLY renderer, and never in an editable field:
  // a rewrite in the write path would put an identifier-shaped id into the
  // stored markdown.
  const resolvedIdentifiers = useResolvedIssueIdentifiers(content);
  return (
    <MarkdownRenderer {...props} resolvedIdentifiers={resolvedIdentifiers} />
  );
}

function MarkdownRenderer({
  content,
  attachments,
  selectable = true,
  compact = false,
  downloadSource,
  onSegmentLayout,
  resolvedIdentifiers,
}: Props & { resolvedIdentifiers: ResolvedIssueIdentifiers }) {
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { t } = useTranslation();
  const markdownStyle = useMarkdownStyle(compact);

  const segments = useMemo(() => {
    const appOrigin = getWebBaseUrl() || getDisplayBaseUrl();
    const canCache = content.length <= RENDER_SEGMENTS_MAX_LEN;
    const cacheKey = canCache
      ? `${wsSlug ?? ""}\0${appOrigin ?? ""}\0${resolvedIdsCacheTag(resolvedIdentifiers)}\0${content}`
      : "";
    if (canCache) {
      const hit = RENDER_SEGMENTS_CACHE.get(cacheKey);
      if (hit !== undefined) return hit;
    }

    // `appOrigin` turns a bare link to an issue/project on THIS deployment into
    // the mention transport, so it navigates in-app instead of opening a
    // browser tab that has no session. The origin is read here rather than
    // inside the preprocessor because it is runtime config (a self-hosted
    // server can be switched mid-session) — the memo re-runs when it changes.
    const processed = preprocessMobileMarkdown(content, {
      appOrigin,
      currentSlug: wsSlug,
      resolvedIdentifiers,
    });
    const rawSegments = splitMarkdown(processed);
    // Strip inline HTML once per cached segment list rather than on every render.
    const stripped: MarkdownSegment[] = rawSegments.map((seg) =>
      seg.type === "prose"
        ? { type: "prose", content: stripHtml(seg.content) }
        : seg,
    );
    if (canCache) {
      RENDER_SEGMENTS_CACHE.set(cacheKey, stripped);
    }
    return stripped;
  }, [content, wsSlug, resolvedIdentifiers]);

  const onLinkPress = useCallback(
    ({ url }: { url: string }) => {
      // `mention://` is an internal scheme — never hand it to the system.
      // No app is registered for it, so `Linking.openURL("mention://...")`
      // would surface iOS's "Cannot open URL" prompt or silently fail
      // (depending on iOS version). Handle every shape inline and ALWAYS
      // return without falling through to Linking.
      //
      //   mention://issue/<uuid>   → navigate to that issue detail
      //   mention://project/<uuid> → navigate to that project detail
      //   mention://doc/<uuid>     → navigate to that doc reader
      //   mention://member/<uuid>  → no-op (no member profile screen yet)
      //   mention://agent/<uuid>   → no-op (no agent profile screen yet)
      //   mention://squad/<uuid>   → no-op (no squad profile screen yet)
      //   mention://all/all        → no-op (semantic only — "everyone")
      //   anything malformed       → no-op
      if (url.startsWith("slash://skill/")) {
        const skillId = url.slice("slash://skill/".length).trim();
        if (skillId && wsSlug) {
          router.push(`/${wsSlug}/more/skills/${encodeURIComponent(skillId)}`);
        }
        return;
      }
      if (url.startsWith("mention://")) {
        const rest = url.slice("mention://".length);
        const slash = rest.indexOf("/");
        if (slash < 0) return;
        const type = rest.slice(0, slash);
        const id = rest.slice(slash + 1);
        if (id && wsSlug) {
          // Route segments are singular for issue/project (`/issue/`,
          // `/project/`) and plural for docs (`/docs/`) — keep the mapping
          // explicit so a new type can't silently no-op.
          if (type === "issue") router.push(`/${wsSlug}/issue/${id}`);
          else if (type === "project") router.push(`/${wsSlug}/project/${id}`);
          else if (type === "doc") router.push(`/${wsSlug}/docs/${id}`);
        }
        return;
      }
      // Same-deployment workspace entity link with a custom prose label
      // (e.g. `[Runbook](https://mu.zztweb.top/{slug}/docs/{id})` or
      // `[Runbook](/{slug}/docs/{id})`): bare links were unfurled into
      // `mention://` during preprocess, while authored-label links arrive
      // here as raw URLs. Route them in-app instead of dropping the user onto
      // a signed-out browser tab.
      const appOrigin = getWebBaseUrl() || getDisplayBaseUrl();
      const entity = parseWorkspaceEntityLink(url, appOrigin);
      if (
        entity &&
        wsSlug &&
        (entity.slug === null || entity.slug === wsSlug)
      ) {
        const route = entityRoutePath(entity, wsSlug);
        if (route) {
          router.push(route);
          return;
        }
      }
      // Attachment / upload download URLs must NEVER go to the external
      // browser: the browser tab carries no `Authorization` header, so the
      // backend rejects them with `missing authorization` (MYS-327, same
      // root cause as the MYS-270 chip fix). Download in-app with the
      // session auth, then open the saved file via the system handler
      // sheet.
      const matched = matchAttachmentByURL(url, attachments);
      if (matched) {
        // Known attachment → mirror the standalone file-card path: use the
        // attachment's download_url (server-relative or presigned), which
        // resolves against the current API base, and its real filename /
        // content-type.
        void downloadAttachmentAndOpen(
          matched.download_url ?? url,
          matched.filename,
          matched.content_type,
          downloadSource,
        ).catch(() => {
          Alert.alert(t("download.failedTitle"), t("download.failedMessage"));
        });
        return;
      }
      if (isAttachmentDownloadUrl(url, getDisplayBaseUrl(), getWebBaseUrl())) {
        // Unmatched bare link (e.g. a hand-written download URL in a message
        // with no attachment row). `isAttachmentDownloadUrl`'s host gate
        // keeps the bearer token off foreign origins; rebase the request
        // onto the configured API base so a sibling-ingress markdown_url
        // never receives it either.
        const target = rebaseDownloadUrl(url, getDisplayBaseUrl()) ?? url;
        void downloadAttachmentAndOpen(
          target,
          filenameFromDownloadUrl(url),
          undefined,
          downloadSource,
        ).catch(() => {
          Alert.alert(
            t("download.failedTitle"),
            t("download.failedMessage"),
          );
        });
        return;
      }
      // Everything else — http(s), mailto, tel, app-scheme deep links —
      // hand off to the system. Linking.openURL throws if no app handles
      // the URL; the catch keeps a stray tap from crashing the screen.
      Linking.openURL(url).catch(() => {
        // Silent: failing loudly is worse than a no-op tap.
      });
    },
    [attachments, t, wsSlug, downloadSource],
  );

  if (segments.length === 0) return null;

  // Measures a segment and hands its rectangle up. Only wired when a caller
  // asked for it: with no `onSegmentLayout` the wrapper below is not rendered at
  // all, so every other <Markdown> surface keeps exactly the tree it had.
  //
  // `onLayout` on a wrapper rather than on the segment itself because the
  // segment is a third-party native component (`EnrichedMarkdownText`) whose
  // props we do not own; a plain layout-transparent `View` costs one Yoga node
  // and changes nothing about how the segment draws.
  //
  // The reported `top` is relative to this component's content box, which is
  // what the outer `gap-3` View establishes. That is deliberate: the caller
  // knows where <Markdown> sits, this component does not need to.
  const measure = (index: number) =>
    onSegmentLayout
      ? (e: LayoutChangeEvent) =>
          onSegmentLayout({
            index,
            top: e.nativeEvent.layout.y,
            height: e.nativeEvent.layout.height,
          })
      : undefined;

  const wrap = (index: number, node: React.ReactNode) =>
    onSegmentLayout ? (
      <View key={index} onLayout={measure(index)}>
        {node}
      </View>
    ) : (
      node
    );

  return (
    // `gap-3` enforces 12px between every segment sibling (prose ↔ code,
    // code ↔ code, image ↔ anything). Going through gap instead of
    // per-child marginVertical avoids a NativeWind 4 / Yoga quirk where
    // adjacent `marginVertical` siblings collapse closer than the sum
    // would suggest — `gap` is layout-level spacing that doesn't depend
    // on margin behaviour.
    <View className="gap-3">
      {segments.map((seg, i) => {
        switch (seg.type) {
          case "prose":
            return wrap(
              i,
              <EnrichedMarkdownText
                key={i}
                flavor="github"
                markdown={seg.content}
                markdownStyle={markdownStyle}
                onLinkPress={onLinkPress}
                selectable={selectable}
              />,
            );
          case "code": {
            const kind = richFenceKind(seg.lang);
            if (kind === "mermaid") {
              return wrap(i, <MermaidBlock key={i} source={seg.code} />);
            }
            if (kind === "html") {
              return wrap(
                i,
                <HtmlBlockPreview
                  key={i}
                  html={seg.code}
                  selectable={selectable}
                />,
              );
            }
            return wrap(
              i,
              <CodeBlock
                key={i}
                code={seg.code}
                lang={seg.lang}
                selectable={selectable}
              />,
            );
          }
          case "math":
            return wrap(
              i,
              <MathBlock key={i} expression={seg.code} displayMode />,
            );
          case "image":
            return wrap(
              i,
              <MarkdownImage
                key={i}
                uri={seg.uri}
                alt={seg.alt}
                attachments={attachments}
              />,
            );
        }
      })}
    </View>
  );
}
