/**
 * Expo Router workspace-level ErrorBoundary screen.
 *
 * Aligns with upstream `apps/mobile/components/workspace-error-boundary.tsx`:
 * sits on `app/(app)/[workspace]/_layout.tsx` where root providers (theme,
 * i18n, SafeAreaProvider, QueryClientProvider) remain mounted. Offers both
 * Retry (`retry()`) and Back to Inbox (`router.replace("/${workspace}/inbox")`)
 * so one broken screen never strands the user.
 */
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams, type ErrorBoundaryProps } from "expo-router";
import { Text } from "@/components/ui/text";
import { formatErrorDiagnostics } from "@/lib/error-diagnostics";
import { useTranslation } from "@/lib/i18n/react";

export function WorkspaceErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { t } = useTranslation();
  const { workspace } = useLocalSearchParams<{ workspace?: string }>();
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        contentContainerClassName="flex-grow items-center justify-center gap-3 px-8 py-12"
        showsVerticalScrollIndicator={false}
      >
        <Text className="text-title-lg font-semibold text-foreground text-center">
          {t("errorBoundary.title")}
        </Text>
        <Text className="text-center text-body-sm text-muted-foreground">
          {t("errorBoundary.message")}
        </Text>

        <Pressable
          onPress={() => void retry()}
          accessibilityRole="button"
          className="mt-3 min-h-11 min-w-[140px] items-center justify-center rounded-lg bg-primary px-6 py-2.5 active:opacity-80"
        >
          <Text className="text-body font-medium text-primary-foreground">
            {t("errorBoundary.retry")}
          </Text>
        </Pressable>

        {workspace ? (
          <Pressable
            onPress={() => router.replace(`/${workspace}/inbox`)}
            accessibilityRole="button"
            className="min-h-11 items-center justify-center rounded-lg px-6 py-2.5 active:opacity-60"
          >
            <Text className="text-body text-foreground">
              {t("errorBoundary.backToInbox")}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => setDetailsOpen((open) => !open)}
          accessibilityRole="button"
          className="mt-2 px-3 py-1.5 active:opacity-60"
        >
          <Text className="text-caption font-medium text-muted-foreground">
            {detailsOpen
              ? t("errorBoundary.hideDiagnostics")
              : t("errorBoundary.diagnostics")}
          </Text>
        </Pressable>

        {detailsOpen ? (
          <View className="mt-1 w-full rounded-lg border border-border bg-secondary/50 p-3">
            <Text selectable className="text-caption text-muted-foreground">
              {formatErrorDiagnostics(error)}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
