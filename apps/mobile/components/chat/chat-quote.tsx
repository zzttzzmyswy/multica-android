/**
 * Chat specific-message quote UI primitives (MUL-12061):
 *   - `ChatQuoteBar`      — preview bar above the composer with × clear
 *   - `QuotedMessageLine` — compact clickable single-line summary above sent
 *                           user messages and queued tasks
 */
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ChatQuotedMessage } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { extractQuoteExcerpt } from "@/lib/chat-quote";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

function useQuoteSummary(
  quoted: ChatQuotedMessage,
  agentName?: string,
): { author: string | null; excerpt: string; unavailable: boolean } {
  const { t } = useTranslation();
  if (quoted.unavailable) {
    return {
      author: null,
      excerpt: t("chat.quote.unavailable"),
      unavailable: true,
    };
  }
  const author =
    quoted.role === "user"
      ? t("chat.quote.you")
      : agentName?.trim() || null;
  const excerpt = extractQuoteExcerpt(quoted);
  return { author, excerpt, unavailable: false };
}

/**
 * Single-line clickable summary rendered above a sent message or queued task.
 * Always renders when `quoted` is present so web-authored quote replies keep
 * their context on mobile regardless of composer write permissions.
 */
export function QuotedMessageLine({
  quoted,
  agentName,
  onJump,
  align = "end",
  className,
}: {
  quoted: ChatQuotedMessage | undefined;
  agentName?: string;
  onJump?: (messageId: string) => void;
  align?: "start" | "end";
  className?: string;
}) {
  const summary = useQuoteSummary(
    quoted ?? { id: "" },
    agentName,
  );
  if (!quoted) return null;

  const line = (
    <View
      className={cn(
        "max-w-full flex-row items-center gap-1.5 border-l-2 pl-2 py-0.5",
        summary.unavailable ? "border-border" : "border-brand/60",
        align === "end" ? "self-end" : "self-start",
        className,
      )}
    >
      <Text
        numberOfLines={1}
        className={cn(
          "shrink text-caption",
          summary.unavailable
            ? "italic text-muted-foreground"
            : "text-muted-foreground",
        )}
      >
        {summary.author ? (
          <Text className="text-caption font-medium text-foreground/80">
            {summary.author}
          </Text>
        ) : null}
        {summary.author && summary.excerpt ? " · " : ""}
        {summary.excerpt}
      </Text>
    </View>
  );

  if (summary.unavailable || !onJump) return line;

  return (
    <Pressable
      onPress={() => onJump(quoted.id)}
      accessibilityRole="button"
      accessibilityLabel={
        summary.author
          ? `${summary.author}: ${summary.excerpt}`
          : summary.excerpt
      }
      className={cn(
        "max-w-full active:opacity-70",
        align === "end" ? "self-end" : "self-start",
      )}
    >
      {line}
    </Pressable>
  );
}

/**
 * Dismissible preview bar mounted above the Chat composer while replying to
 * a specific earlier message. Clearing the quote preserves any typed draft.
 */
export function ChatQuoteBar({
  quoted,
  agentName,
  onClear,
  onPressPreview,
}: {
  quoted: ChatQuotedMessage;
  agentName?: string;
  onClear: () => void;
  onPressPreview?: (messageId: string) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const summary = useQuoteSummary(quoted, agentName);

  const previewContent = (
    <View className="min-w-0 flex-1 flex-row items-center gap-1.5 border-l-2 border-brand pl-2">
      <Ionicons
        name="return-up-back-outline"
        size={14}
        color={palette.brand}
      />
      <Text numberOfLines={1} className="min-w-0 flex-1 text-caption text-muted-foreground">
        {summary.author ? (
          <Text className="text-caption font-medium text-foreground">
            {summary.author}
          </Text>
        ) : null}
        {summary.author && summary.excerpt ? " · " : ""}
        {summary.excerpt}
      </Text>
    </View>
  );

  return (
    <View className="mx-3 mb-1.5 flex-row items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5">
      {onPressPreview && !summary.unavailable ? (
        <Pressable
          onPress={() => onPressPreview(quoted.id)}
          accessibilityRole="button"
          className="min-w-0 flex-1 active:opacity-70"
        >
          {previewContent}
        </Pressable>
      ) : (
        previewContent
      )}
      <Pressable
        onPress={onClear}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("chat.quote.clear")}
        className="size-8 shrink-0 items-center justify-center rounded-lg active:bg-secondary"
      >
        <Ionicons name="close" size={16} color={palette.mutedForeground} />
      </Pressable>
    </View>
  );
}
