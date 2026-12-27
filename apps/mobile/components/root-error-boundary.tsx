/**
 * Expo Router root-level ErrorBoundary screen.
 *
 * Aligns with upstream `apps/mobile/components/root-error-boundary.tsx`:
 * Expo Router renders this in place of the root layout, so none of the
 * layout's providers (theme, query client, SafeAreaProvider) are guaranteed to
 * exist. Reads strings directly from the i18n singleton (`translate`) and uses
 * static safe colors so rendering this fallback can never throw.
 *
 * Includes collapsible diagnostic details so a user can copy/screenshot the
 * underlying error when reporting a crash, while keeping `FatalErrorBoundary`
 * intact for global fatal JS exceptions.
 */
import { useState } from "react";
import {
  Appearance,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { ErrorBoundaryProps } from "expo-router";
import { translate } from "@/lib/i18n";
import { formatErrorDiagnostics } from "@/lib/error-diagnostics";

function safeTranslate(key: string, fallback: string): string {
  try {
    const value = translate(key);
    return value && value !== key ? value : fallback;
  } catch {
    return fallback;
  }
}

export function RootErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const isDark = Appearance.getColorScheme() === "dark";
  const colors = isDark ? DARK_COLORS : LIGHT_COLORS;
  const diagnostics = formatErrorDiagnostics(error);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.title, { color: colors.foreground }]}>
          {safeTranslate("errorBoundary.title", "Something went wrong")}
        </Text>
        <Text style={[styles.message, { color: colors.muted }]}>
          {safeTranslate(
            "errorBoundary.message",
            "This screen encountered an unexpected error. Tap Retry to load it again.",
          )}
        </Text>

        <Pressable
          onPress={() => void retry()}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.retryButton,
            { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={[styles.retryText, { color: colors.primaryForeground }]}>
            {safeTranslate("errorBoundary.retry", "Retry")}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setDetailsOpen((open) => !open)}
          accessibilityRole="button"
          style={styles.detailsToggle}
        >
          <Text style={[styles.detailsToggleText, { color: colors.muted }]}>
            {detailsOpen
              ? safeTranslate(
                  "errorBoundary.hideDiagnostics",
                  "Hide diagnostic details",
                )
              : safeTranslate(
                  "errorBoundary.diagnostics",
                  "Show diagnostic details",
                )}
          </Text>
        </Pressable>

        {detailsOpen ? (
          <View
            style={[
              styles.diagnosticsBox,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Text
              selectable
              style={[styles.diagnosticsText, { color: colors.muted }]}
            >
              {diagnostics}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const LIGHT_COLORS = {
  background: "#ffffff",
  surface: "#f4f4f5",
  border: "#e4e4e7",
  foreground: "#18181b",
  muted: "#71717a",
  primary: "#18181b",
  primaryForeground: "#ffffff",
};

const DARK_COLORS = {
  background: "#0b0b0c",
  surface: "#18181b",
  border: "#27272a",
  foreground: "#fafafa",
  muted: "#a1a1aa",
  primary: "#fafafa",
  primaryForeground: "#09090b",
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 56,
  },
  title: {
    fontSize: 20,
    fontWeight: "600",
    textAlign: "center",
  },
  message: {
    marginTop: 10,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  retryButton: {
    marginTop: 24,
    height: 44,
    minWidth: 140,
    paddingHorizontal: 24,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    fontSize: 15,
    fontWeight: "600",
  },
  detailsToggle: {
    marginTop: 16,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  detailsToggleText: {
    fontSize: 13,
    fontWeight: "500",
  },
  diagnosticsBox: {
    marginTop: 10,
    width: "100%",
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
  },
  diagnosticsText: {
    fontSize: 11,
    lineHeight: 16,
  },
});
