/**
 * Admin attachment storage cleanup sheet (iteration 330).
 *
 * Mirrors `web/main:packages/views/billing/storage-cleanup-dialog.tsx`:
 *   - Opens and immediately fetches a fresh server preview covering
 *     7 / 30 / 90 / 180 day thresholds (default 90 days), pinning `previewId`.
 *   - Displays exact attachment count, affected done/closed issue count, and
 *     reclaimable space with a shield note confirming open-issue attachments
 *     remain untouched.
 *   - Requires a non-empty `previewId` and `attachmentCount > 0` before
 *     enabling destructive cleanup; iterates batches via `useRunStorageCleanup`
 *     until `hasMore === false`.
 */
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { StorageCleanupResult, StorageUsage } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { storageCleanupPreviewOptions } from "@/data/queries/storage";
import { useRunStorageCleanup } from "@/data/mutations/storage";
import {
  formatStorageBytes,
  STORAGE_CLEANUP_AGE_OPTIONS,
  type StorageCleanupAge,
} from "@/lib/storage-usage";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

const DEFAULT_AGE: StorageCleanupAge = 90;

export function StorageCleanupSheet({
  visible,
  wsId,
  usage,
  onClose,
  onCleaned,
}: {
  visible: boolean;
  wsId: string | null;
  usage: StorageUsage | undefined;
  onClose: () => void;
  onCleaned?: (result: StorageCleanupResult) => void;
}) {
  const { t, locale } = useTranslation();
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const [age, setAge] = useState<StorageCleanupAge>(DEFAULT_AGE);
  const [error, setError] = useState<string | null>(null);

  const preview = useQuery({
    ...storageCleanupPreviewOptions(wsId),
    enabled: visible && !!wsId,
  });
  const cleanup = useRunStorageCleanup(wsId);
  const busy = cleanup.isPending;

  useEffect(() => {
    if (visible) {
      setAge(DEFAULT_AGE);
      setError(null);
    }
  }, [visible]);

  const selected =
    preview.data?.options.find((o) => o.olderThanDays === age) ?? null;
  const previewId = preview.data?.previewId ?? "";
  const canRun =
    !!previewId &&
    selected !== null &&
    selected.attachmentCount > 0 &&
    !preview.isPending;

  const submit = async () => {
    if (!canRun || !selected || busy) return;
    setError(null);
    try {
      const result = await cleanup.mutateAsync({
        previewId,
        olderThanDays: selected.olderThanDays,
      });
      onCleaned?.(result);
      onClose();
    } catch {
      setError(t("billing.storageCleanup.error"));
    }
  };

  const description =
    usage && usage.usedBytes !== null && usage.limitBytes !== null
      ? t("billing.storageCleanup.descriptionUsage", {
          used: formatStorageBytes(usage.usedBytes, locale),
          limit: formatStorageBytes(usage.limitBytes, locale),
        })
      : t("billing.storageCleanup.description");

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <View
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
          <View className="size-8 items-center justify-center rounded-lg bg-secondary">
            <Ionicons
              name="trash-outline"
              size={16}
              color={theme.mutedForeground}
            />
          </View>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("billing.storageCleanup.title")}
          </Text>
          <Pressable
            onPress={() => {
              if (!busy) onClose();
            }}
            disabled={busy}
            hitSlop={8}
            accessibilityLabel={t("billing.storageCleanup.cancel")}
          >
            <Ionicons name="close" size={20} color={theme.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 py-5 gap-4"
        >
          <Text className="text-caption leading-5 text-muted-foreground">
            {description}
          </Text>

          <View className="gap-2">
            <Text className="text-body font-medium text-foreground">
              {t("billing.storageCleanup.optionsLabel")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {STORAGE_CLEANUP_AGE_OPTIONS.map((days) => {
                const isSelected = days === age;
                return (
                  <Pressable
                    key={days}
                    disabled={busy}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                    onPress={() => setAge(days)}
                    className={cn(
                      "min-w-[22%] flex-1 items-center rounded-lg border px-2 py-2.5",
                      isSelected
                        ? "border-foreground bg-foreground"
                        : "border-border bg-card",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-caption font-medium",
                        isSelected ? "text-background" : "text-foreground",
                      )}
                    >
                      {t("billing.storageCleanup.optionDays", { days })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="gap-2 rounded-xl border border-border bg-card p-4">
            <View className="flex-row items-center justify-between gap-3">
              <Text className="text-body text-muted-foreground">
                {t("billing.storageCleanup.estimateLabel")}
              </Text>
              {preview.isPending ? (
                <ActivityIndicator size="small" />
              ) : (
                <Text className="text-title font-semibold tabular-nums text-foreground">
                  {selected
                    ? formatStorageBytes(selected.totalBytes, locale)
                    : "—"}
                </Text>
              )}
            </View>

            <Text className="text-caption tabular-nums text-muted-foreground">
              {preview.isPending
                ? " "
                : !selected
                  ? t("billing.storageCleanup.unavailable")
                  : selected.attachmentCount === 0
                    ? t("billing.storageCleanup.empty")
                    : `${t("billing.storageCleanup.attachmentsCount", {
                        count: selected.attachmentCount,
                      })} · ${t("billing.storageCleanup.issuesCount", {
                        count: selected.issueCount,
                      })}`}
            </Text>

            <View className="flex-row items-start gap-2 pt-1">
              <Ionicons
                name="shield-checkmark-outline"
                size={15}
                color={theme.mutedForeground}
              />
              <Text className="flex-1 text-micro leading-4 text-muted-foreground">
                {t("billing.storageCleanup.kept")}
              </Text>
            </View>
          </View>

          {preview.isError ? (
            <View className="gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3">
              <Text className="text-caption text-destructive">
                {t("billing.storageCleanup.unavailable")}
              </Text>
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onPress={() => void preview.refetch()}
              >
                <Text>{t("billing.actionRetry")}</Text>
              </Button>
            </View>
          ) : null}

          {error ? (
            <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3">
              <Text className="text-caption text-destructive">{error}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View className="flex-row gap-2 border-t border-border px-4 py-3">
          <Button
            variant="outline"
            className="flex-1"
            disabled={busy}
            onPress={onClose}
          >
            <Text>{t("billing.storageCleanup.cancel")}</Text>
          </Button>
          <Button
            variant="destructive"
            className="flex-1"
            disabled={busy || !canRun}
            onPress={() => void submit()}
          >
            {busy ? (
              <ActivityIndicator size="small" color={theme.destructiveForeground} />
            ) : (
              <Ionicons
                name="trash-outline"
                size={15}
                color={theme.destructiveForeground}
              />
            )}
            <Text>
              {canRun && selected
                ? t("billing.storageCleanup.confirm", {
                    size: formatStorageBytes(selected.totalBytes, locale),
                  })
                : t("billing.storageCleanup.confirmFallback")}
            </Text>
          </Button>
        </View>
      </View>
    </Modal>
  );
}
