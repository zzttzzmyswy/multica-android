/**
 * Fenced code block. Three pieces stacked:
 *
 *   ┌───────────────────────────────┐
 *   │ TS                       ⎘    │  ← header: lang label + copy button
 *   ├───────────────────────────────┤
 *   │ const x = 1;                  │  ← code, horizontal-scroll, selectable
 *   └───────────────────────────────┘
 *
 * Two render paths:
 *
 *   1. Known language + Shiki ready: token runs from `codeToTokensBase`
 *      rendered as nested `<Text>` children, each carrying its theme color
 *      via inline `style.color`. Explicit newlines keep a single selectable
 *      text host while preserving code line boundaries.
 *
 *   2. Unknown language, engine unavailable, or first frame before init
 *      finishes: plain `<Text>` of the raw source. Visually identical to
 *      pre-Shiki behavior.
 *
 * Theme tracks `useColorScheme()` so the palette flips with system dark
 * mode without a remount.
 *
 * Copy button is PERSISTENTLY visible (no hover on touch). Tap copies the
 * raw code to the system clipboard, plays a light haptic, and flips to a
 * check mark for 2s — iOS does not surface a system notice on clipboard
 * write, so we own the feedback.
 */
import { memo, useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text as RNText,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Svg, { Path, Rect } from "react-native-svg";
import { Text } from "@/components/ui/text";
import { THEME } from "@/lib/theme";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useTranslation } from "@/lib/i18n/react";
import {
  CODE_BLOCK_CONTAINER_CLASS,
  CODE_BLOCK_LANG_LABEL_CLASS,
  CODE_BLOCK_TEXT_CLASS,
} from "./tokens";
import {
  getCachedHighlight,
  highlight,
  resolveLang,
  SHIKI_THEME_DARK,
  SHIKI_THEME_LIGHT,
  type HighlightedLine,
} from "./shiki";

interface Props {
  code: string;
  lang?: string;
  /**
   * When `false`, opts the code lines out of RN `<Text selectable>` so the
   * UIKit long-press selection magnifier doesn't compete with an outer
   * Pressable's onLongPress. Default true preserves the reader-surface
   * behaviour (issue description / chat message code blocks where users
   * expect to be able to copy via selection). See `Markdown.selectable`
   * for the full rationale.
   */
  selectable?: boolean;
}

export const CodeBlock = memo(function CodeBlock({
  code,
  lang,
  selectable = true,
}: Props) {
  const { isDarkColorScheme } = useColorScheme();
  const theme = isDarkColorScheme ? SHIKI_THEME_DARK : SHIKI_THEME_LIGHT;
  const resolvedLang = resolveLang(lang);
  const cachedLines = getCachedHighlight(code, resolvedLang, theme);
  const [asyncResult, setAsyncResult] = useState<{
    key: string;
    lines: HighlightedLine[];
  } | null>(null);
  const requestKey = resolvedLang ? `${theme}\0${resolvedLang}\0${code}` : "";
  const lines =
    cachedLines ??
    (asyncResult && asyncResult.key === requestKey ? asyncResult.lines : null);

  useEffect(() => {
    if (!resolvedLang || cachedLines) return;
    let cancelled = false;
    void highlight(code, resolvedLang, theme).then((result) => {
      if (!cancelled && result) {
        setAsyncResult({ key: requestKey, lines: result });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [code, resolvedLang, theme, cachedLines, requestKey]);

  return (
    <View className={CODE_BLOCK_CONTAINER_CLASS}>
      <CodeBlockHeader
        code={code}
        lang={lang}
        isDarkColorScheme={isDarkColorScheme}
      />
      <ScrollView
        horizontal
        // Without nestedScrollEnabled the enclosing vertical list intercepts
        // every horizontal drag on Android (RN's ReactScrollView only yields
        // to nested horizontal scroll views that opt into nested scrolling),
        // so wide code lines could never be swiped — same defect class as the
        // MYS-277 wide-table scroll bug.
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
      >
        {lines ? (
          <HighlightedCode lines={lines} selectable={selectable} />
        ) : (
          <PlainCode code={code} selectable={selectable} />
        )}
      </ScrollView>
    </View>
  );
});

function PlainCode({
  code,
  selectable,
}: {
  code: string;
  selectable: boolean;
}) {
  return (
    <Text className={CODE_BLOCK_TEXT_CLASS} selectable={selectable}>
      {code}
    </Text>
  );
}

// Intern per-color token style objects so highlighted code blocks allocate
// zero inline `{ color }` objects per token across FlashList recycles.
const TOKEN_COLOR_STYLES = new Map<string, { color: string }>();
function tokenColorStyle(color: string | undefined): { color: string } | undefined {
  if (!color) return undefined;
  let style = TOKEN_COLOR_STYLES.get(color);
  if (!style) {
    style = { color };
    TOKEN_COLOR_STYLES.set(color, style);
  }
  return style;
}

const HighlightedCode = memo(function HighlightedCode({
  lines,
  selectable,
}: {
  lines: HighlightedLine[];
  selectable: boolean;
}) {
  // One native Text host for the entire block lets Android selection handles
  // cross line boundaries. Nested spans preserve Shiki colours without making
  // each line an independent selection island. Explicit newlines also retain
  // blank lines (and copy the actual code, not placeholder spaces). Inline
  // RNText spans inherit code typography, unlike our styled Text defaults.
  return (
    <Text className={CODE_BLOCK_TEXT_CLASS} selectable={selectable}>
      {lines.map((line, i) => (
        <RNText key={i}>
          {i > 0 ? "\n" : ""}
          {line.tokens.map((token, j) => (
            <RNText key={j} style={tokenColorStyle(token.color)}>
              {token.content}
            </RNText>
          ))}
        </RNText>
      ))}
    </Text>
  );
});

const CodeBlockHeader = memo(function CodeBlockHeader({
  code,
  lang,
  isDarkColorScheme,
}: {
  code: string;
  lang?: string;
  isDarkColorScheme: boolean;
}) {
  const theme = isDarkColorScheme ? THEME.dark : THEME.light;
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cancel pending reset on unmount so an in-flight setTimeout doesn't fire
  // setState on a dead component.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const onCopy = async () => {
    try {
      await Clipboard.setStringAsync(code);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write failed (extremely rare on iOS). Silent — no
      // recovery path beats a confusing toast.
    }
  };

  return (
    <View className="flex-row items-center justify-between mb-1">
      {lang ? (
        // flex-1 + mr-2 + numberOfLines guarantees the copy button never gets
        // pushed off-screen by a long language alias (e.g. `typescript-react-native`).
        <Text
          className={`${CODE_BLOCK_LANG_LABEL_CLASS} flex-1 mr-2`}
          numberOfLines={1}
        >
          {lang}
        </Text>
      ) : (
        <View className="flex-1" />
      )}
      <Pressable
        onPress={onCopy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={copied ? t("a11y.codeCopied") : t("a11y.copyCode")}
      >
        {copied ? (
          <CheckIcon color={theme.success} />
        ) : (
          <CopyIcon color={theme.mutedForeground} />
        )}
      </Pressable>
    </View>
  );
});

// Inline SVG icons. react-native-svg primitives don't accept className via
// NativeWind, so colors are passed in as props from the parent — which
// reads them from `THEME[scheme]` so light/dark tracks the app theme.

function CopyIcon({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
      <Rect
        x={5}
        y={5}
        width={9}
        height={9}
        rx={1.5}
        stroke={color}
        strokeWidth={1.4}
      />
      <Path
        d="M11 4.5V3.5A1.5 1.5 0 0 0 9.5 2H3.5A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11h1"
        stroke={color}
        strokeWidth={1.4}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function CheckIcon({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
      <Path
        d="M3.5 8.5L6.5 11.5L12.5 5"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
