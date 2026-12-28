/**
 * In-session history search bar for Direct Chat & Project Chat.
 *
 * Reuses the floating find-bar layout from `components/issue/find-bar.tsx`
 * (input + `i / N` counter + prev/next + close) and adds chat-specific
 * controls:
 *   - One-tap "Search earlier messages" button when `hasOlderMessages` is true
 *     (pulls one cursor page at a time so long histories stay memory-safe).
 *   - Optional "Exclude check-ins" filter pill for Project Chat.
 *   - Compact highlighted snippet of the active match so the reader sees hit
 *     context immediately.
 */
import { ActivityIndicator, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import type { ChatFindCounter, ChatFindSnippet } from "@/lib/chat-session-find";
import { cn } from "@/lib/utils";

export interface ChatFindBarProps {
  value: string;
  onChange: (value: string) => void;
  counter: ChatFindCounter;
  canStep: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  /** Active match excerpt (optional). */
  activeSnippet?: ChatFindSnippet | null;
  /** Older cursor pages exist on the server. */
  hasOlderMessages?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
  /** Show the Project Chat "Exclude check-ins" filter chip. */
  showExcludeCheckins?: boolean;
  excludeCheckins?: boolean;
  onToggleExcludeCheckins?: () => void;
}

export function ChatFindBar({
  value,
  onChange,
  counter,
  canStep,
  onPrevious,
  onNext,
  onClose,
  activeSnippet = null,
  hasOlderMessages = false,
  loadingOlder = false,
  onLoadOlder,
  showExcludeCheckins = false,
  excludeCheckins = false,
  onToggleExcludeCheckins,
}: ChatFindBarProps) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const showUtilityRow =
    hasOlderMessages || showExcludeCheckins || Boolean(activeSnippet?.text);

  return (
    <View
      className="border-b border-border bg-popover px-3 py-2 gap-1.5"
      style={{
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 3,
        elevation: 3,
      }}
    >
      <View className="flex-row items-center gap-1">
        <Ionicons name="search" size={16} color={theme.mutedForeground} />
        <TextField
          value={value}
          onChangeText={onChange}
          placeholder={t("chat.find.placeholder")}
          accessibilityLabel={t("chat.find.placeholder")}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={onNext}
          className="min-h-9 flex-1 border-0 bg-transparent px-1"
        />
        {value.length > 0 ? (
          <Pressable
            onPress={() => onChange("")}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t("common.clear")}
            className="size-7 items-center justify-center rounded-full active:bg-secondary"
          >
            <Ionicons
              name="close-circle"
              size={16}
              color={theme.mutedForeground}
            />
          </Pressable>
        ) : null}
        <Text className="min-w-[3.25rem] shrink-0 text-right text-caption tabular-nums text-muted-foreground">
          {counter.kind === "count"
            ? t("detail.find.count", {
                current: counter.current,
                total: counter.total,
              })
            : counter.kind === "no_matches"
              ? t("detail.find.no_matches")
              : ""}
        </Text>
        <FindIconButton
          name="chevron-up"
          label={t("detail.find.previous")}
          disabled={!canStep}
          onPress={onPrevious}
          color={theme.foreground}
        />
        <FindIconButton
          name="chevron-down"
          label={t("detail.find.next")}
          disabled={!canStep}
          onPress={onNext}
          color={theme.foreground}
        />
        <FindIconButton
          name="close"
          label={t("detail.find.close")}
          disabled={false}
          onPress={onClose}
          color={theme.foreground}
        />
      </View>

      {showUtilityRow ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {showExcludeCheckins && onToggleExcludeCheckins ? (
            <Pressable
              onPress={onToggleExcludeCheckins}
              accessibilityRole="switch"
              accessibilityState={{ checked: excludeCheckins }}
              className={cn(
                "flex-row items-center gap-1 rounded-full border px-2.5 py-1 active:opacity-70",
                excludeCheckins
                  ? "border-brand/40 bg-brand/10"
                  : "border-border bg-secondary/40",
              )}
            >
              <Ionicons
                name={excludeCheckins ? "checkmark-circle" : "filter-outline"}
                size={12}
                color={
                  excludeCheckins ? theme.brand : theme.mutedForeground
                }
              />
              <Text
                className={cn(
                  "text-micro font-medium",
                  excludeCheckins ? "text-brand" : "text-muted-foreground",
                )}
              >
                {t("chat.find.excludeCheckins")}
              </Text>
            </Pressable>
          ) : null}

          {hasOlderMessages && onLoadOlder ? (
            <Pressable
              onPress={onLoadOlder}
              disabled={loadingOlder}
              accessibilityRole="button"
              accessibilityLabel={t("chat.find.searchEarlier")}
              className={cn(
                "flex-row items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-2.5 py-1 active:bg-secondary",
                loadingOlder && "opacity-60",
              )}
            >
              {loadingOlder ? (
                <ActivityIndicator size="small" color={theme.mutedForeground} />
              ) : (
                <Ionicons
                  name="time-outline"
                  size={12}
                  color={theme.mutedForeground}
                />
              )}
              <Text className="text-micro font-medium text-foreground">
                {loadingOlder
                  ? t("chat.loadingOlder")
                  : t("chat.find.searchEarlier")}
              </Text>
            </Pressable>
          ) : null}

          {activeSnippet?.text ? (
            <View className="flex-1 min-w-[140px]">
              <HighlightedSnippet snippet={activeSnippet} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function HighlightedSnippet({ snippet }: { snippet: ChatFindSnippet }) {
  if (snippet.matchStart < 0 || snippet.matchLength <= 0) {
    return (
      <Text className="text-micro text-muted-foreground" numberOfLines={1}>
        {snippet.text}
      </Text>
    );
  }
  const before = snippet.text.slice(0, snippet.matchStart);
  const hit = snippet.text.slice(
    snippet.matchStart,
    snippet.matchStart + snippet.matchLength,
  );
  const after = snippet.text.slice(snippet.matchStart + snippet.matchLength);
  return (
    <Text className="text-micro text-muted-foreground" numberOfLines={1}>
      {before}
      <Text className="text-micro font-semibold text-brand">{hit}</Text>
      {after}
    </Text>
  );
}

function FindIconButton({
  name,
  label,
  disabled,
  onPress,
  color,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  disabled: boolean;
  onPress: () => void;
  color: string;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={6}
      className="size-8 items-center justify-center rounded-md active:bg-secondary"
    >
      <Ionicons
        name={name}
        size={17}
        color={color}
        style={{ opacity: disabled ? 0.35 : 1 }}
      />
    </Pressable>
  );
}
