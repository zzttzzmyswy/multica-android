/**
 * Workspace Doc version history and read-only version preview + restore screen.
 *
 * Mirrors `packages/views/docs/components/doc-history-page.tsx` from web
 * (`v0.17.4-myswy.1`):
 *   - FlashList of versions (`vN`, Current badge, action create/edit/restore,
 *     contributors, message, originating discussion quote, timestamp)
 *   - Tapping any version opens a full read-only Markdown preview modal
 *   - "Restore this version" asks for confirmation and calls `PATCH /api/docs/{id}`
 *     with `{ baseRevision: doc.revision, action: "restore", actionRef: number }`
 */
import { memo, useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { DocVersion } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { useUpdateDoc } from "@/data/mutations/docs";
import {
  docDetailOptions,
  docVersionOptions,
  docVersionsOptions,
} from "@/data/queries/docs";
import { useActorLookup } from "@/data/use-actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useReducedMotion, useThemePalette } from "@/lib/appearance-a11y-runtime";
import { isDocRevisionConflict } from "@/lib/docs/errors";
import { getIntlLocale } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n/react";
import { Markdown } from "@/lib/markdown/markdown";

const VersionRow = memo(function VersionRow({
  version,
  isCurrent,
  authorSummary,
  formattedDate,
  onSelect,
}: {
  version: DocVersion;
  isCurrent: boolean;
  authorSummary: string;
  formattedDate: string;
  onSelect: (version: DocVersion) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();

  const actionLabel =
    version.action === "create"
      ? t("docs.history.actionCreate")
      : version.action === "restore"
        ? version.actionRef !== null
          ? t("docs.history.actionRestoreRef", { number: version.actionRef })
          : t("docs.history.actionRestore")
        : t("docs.history.actionEdit");

  return (
    <Pressable
      onPress={() => onSelect(version)}
      accessibilityRole="button"
      className="mx-3 my-1.5 rounded-xl border border-border/70 bg-surface-1 px-3.5 py-3 gap-1.5 active:bg-secondary"
    >
      <View className="flex-row items-center gap-2">
        <Text className="text-body-lg font-semibold text-foreground">
          {t("docs.versionNumber", { number: version.number })}
        </Text>
        <View className="rounded-md bg-secondary px-2 py-0.5">
          <Text className="text-micro font-medium text-muted-foreground">
            {actionLabel}
          </Text>
        </View>
        {isCurrent ? (
          <View className="rounded-md bg-brand/15 px-2 py-0.5">
            <Text className="text-micro font-semibold text-brand">
              {t("docs.history.current")}
            </Text>
          </View>
        ) : null}
        <View className="ml-auto">
          <Ionicons
            name="chevron-forward"
            size={15}
            color={palette.mutedForeground}
          />
        </View>
      </View>

      <Text className="text-caption text-foreground" numberOfLines={1}>
        {authorSummary}
      </Text>

      {version.message ? (
        <Text
          className="text-caption text-muted-foreground"
          numberOfLines={2}
        >
          {version.message}
        </Text>
      ) : null}

      {version.docThreadId ? (
        <Text
          className="text-micro text-muted-foreground"
          numberOfLines={2}
        >
          {version.docThreadQuote?.trim()
            ? t("docs.history.fromDiscussion", {
                quote: version.docThreadQuote.trim(),
              })
            : t("docs.history.fromDocDiscussion")}
        </Text>
      ) : null}

      <Text className="text-micro text-muted-foreground/80">
        {formattedDate}
      </Text>
    </Pressable>
  );
});

export default function DocHistoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const palette = useThemePalette();
  const reduceMotion = useReducedMotion();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { getName } = useActorLookup();

  const doc = useQuery(docDetailOptions(wsId, id ?? ""));
  const versions = useQuery(docVersionsOptions(wsId, id ?? ""));
  const [previewVersion, setPreviewVersion] = useState<DocVersion | null>(null);

  const selectedDetail = useQuery({
    ...docVersionOptions(wsId, id ?? "", previewVersion?.number ?? 0),
    enabled: !!wsId && !!id && previewVersion !== null,
  });

  const update = useUpdateDoc({ handledByCaller: true });

  const handleRestore = useCallback(() => {
    if (!doc.data || !previewVersion || !id) return;
    const versionNumber = previewVersion.number;
    Alert.alert(
      t("docs.history.restoreConfirmTitle", { number: versionNumber }),
      t("docs.history.restoreConfirmMessage", { number: versionNumber }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("docs.history.restore"),
          onPress: () => {
            update.mutate(
              {
                id,
                baseRevision: doc.data!.revision,
                action: "restore",
                actionRef: versionNumber,
              },
              {
                onSuccess: () => {
                  setPreviewVersion(null);
                  router.back();
                },
                onError: (err) => {
                  void doc.refetch();
                  const msg = isDocRevisionConflict(err)
                    ? t("docs.editor.conflictBanner")
                    : err instanceof Error && err.message
                      ? err.message
                      : t("docs.errors.save");
                  Alert.alert(t("docs.errors.save"), msg);
                },
              },
            );
          },
        },
      ],
    );
  }, [doc, id, previewVersion, t, update]);

  const intlLocale = getIntlLocale();

  const renderItem = useCallback(
    ({ item }: { item: DocVersion }) => {
      const actors =
        item.contributors.length > 0
          ? item.contributors
          : [{ type: item.authorType, id: item.authorId }];
      const authorSummary = actors
        .map((c) => getName(c.type, c.id))
        .join(", ");
      const formattedDate = new Date(item.updatedAt).toLocaleString(intlLocale);
      return (
        <VersionRow
          version={item}
          isCurrent={item.number === doc.data?.versionCount}
          authorSummary={authorSummary}
          formattedDate={formattedDate}
          onSelect={setPreviewVersion}
        />
      );
    },
    [doc.data?.versionCount, getName, intlLocale],
  );

  const isPreviewCurrent =
    previewVersion !== null &&
    doc.data !== undefined &&
    previewVersion.number === doc.data.versionCount;

  return (
    <View className="flex-1 bg-background">
      {versions.isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={palette.mutedForeground} />
        </View>
      ) : versions.error ? (
        <View className="px-4 pt-6 gap-3">
          <Text className="text-body text-destructive">
            {versions.error instanceof Error
              ? versions.error.message
              : t("docs.page.loadErrorFallback")}
          </Text>
          <Button variant="outline" onPress={() => void versions.refetch()}>
            <Text>{t("docs.editor.retry")}</Text>
          </Button>
        </View>
      ) : (
        <FlashList
          data={versions.data ?? []}
          keyExtractor={(item) => String(item.number)}
          renderItem={renderItem}
          contentContainerStyle={{ paddingVertical: 8 }}
          refreshing={versions.isRefetching}
          onRefresh={() => {
            void versions.refetch();
            void doc.refetch();
          }}
          ListEmptyComponent={
            <EmptyState
              icon="time-outline"
              title={t("docs.history.title")}
              description={t("docs.history.empty")}
            />
          }
        />
      )}

      {/* Full read-only version preview modal */}
      <Modal
        visible={previewVersion !== null}
        animationType={reduceMotion ? "none" : "slide"}
        onRequestClose={() => setPreviewVersion(null)}
      >
        <View className="flex-1 bg-background">
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3 gap-2">
            <Pressable
              onPress={() => setPreviewVersion(null)}
              hitSlop={8}
              accessibilityLabel={t("common.close")}
            >
              <Text className="text-body font-medium text-brand">
                {t("common.close")}
              </Text>
            </Pressable>
            <Text className="text-title-sm font-semibold text-foreground">
              {previewVersion
                ? t("docs.versionNumber", { number: previewVersion.number })
                : ""}
            </Text>
            <Button
              size="sm"
              variant="outline"
              disabled={
                update.isPending ||
                !doc.data ||
                isPreviewCurrent ||
                selectedDetail.data?.content === undefined
              }
              onPress={handleRestore}
            >
              <Text>{t("docs.history.restore")}</Text>
            </Button>
          </View>

          {selectedDetail.isLoading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={palette.mutedForeground} />
            </View>
          ) : selectedDetail.error || !selectedDetail.data ? (
            <View className="px-4 pt-6 gap-3">
              <Text className="text-body text-destructive">
                {t("docs.page.loadErrorFallback")}
              </Text>
              <Button
                variant="outline"
                onPress={() => void selectedDetail.refetch()}
              >
                <Text>{t("docs.editor.retry")}</Text>
              </Button>
            </View>
          ) : (
            <ScrollView
              className="flex-1"
              contentContainerClassName="px-4 pt-4 pb-12 gap-4"
            >
              <Text className="text-display-sm font-semibold text-foreground">
                {selectedDetail.data.title || t("docs.untitled")}
              </Text>
              {selectedDetail.data.message ? (
                <Text className="text-caption text-muted-foreground">
                  {selectedDetail.data.message}
                </Text>
              ) : null}
              {selectedDetail.data.content ? (
                <Markdown content={selectedDetail.data.content} selectable />
              ) : (
                <Text className="text-body text-muted-foreground">
                  {t("docs.reader.emptyBody")}
                </Text>
              )}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}
