/**
 * Modal Markdown editor for a Workspace Doc.
 *
 * Concurrency safety contract:
 *   - Captures `openedRevision` ONCE when the form seeds from the loaded doc.
 *   - Always submits `baseRevision: openedRevision` via `PATCH /api/docs/{id}`.
 *   - On HTTP 409 (`isDocRevisionConflict`), NEVER overwrites silently: displays
 *     a clear conflict banner keeping the user's draft intact with explicit
 *     "Copy draft" and "Reload latest" actions.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui/button";
import { MOBILE_PLACEHOLDER_COLOR } from "@/components/ui/input-tokens";
import { Text } from "@/components/ui/text";
import { useUpdateDoc } from "@/data/mutations/docs";
import { docDetailOptions } from "@/data/queries/docs";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { docContentTooLong, isDocRevisionConflict } from "@/lib/docs/errors";
import { useTranslation } from "@/lib/i18n/react";
import { keyboardBehavior } from "@/lib/keyboard";
import { Markdown } from "@/lib/markdown/markdown";

export default function EditDocScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  const detail = useQuery(docDetailOptions(wsId, id ?? ""));
  const update = useUpdateDoc({ handledByCaller: true });

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [message, setMessage] = useState("");
  const [openedRevision, setOpenedRevision] = useState<number | null>(null);
  const [seeded, setSeeded] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [conflictBanner, setConflictBanner] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!detail.data || seeded) return;
    setTitle(detail.data.title);
    setContent(detail.data.content);
    setOpenedRevision(detail.data.revision);
    setSeeded(true);
  }, [detail.data, seeded]);

  const dirty = useMemo(() => {
    if (!detail.data || !seeded) return false;
    return (
      title.trim() !== detail.data.title || content !== detail.data.content
    );
  }, [content, detail.data, seeded, title]);

  const canSave =
    seeded &&
    openedRevision !== null &&
    dirty &&
    !update.isPending &&
    !conflictBanner;

  const onCancel = useCallback(() => {
    if (!dirty) {
      router.back();
      return;
    }
    Alert.alert(
      t("docs.edit.discardTitle"),
      t("docs.edit.discardMessage"),
      [
        { text: t("docs.edit.keepEditing"), style: "cancel" },
        {
          text: t("docs.edit.discard"),
          style: "destructive",
          onPress: () => router.back(),
        },
      ],
    );
  }, [dirty, t]);

  const onReloadLatest = useCallback(async () => {
    const res = await detail.refetch();
    if (res.data) {
      setTitle(res.data.title);
      setContent(res.data.content);
      setOpenedRevision(res.data.revision);
      setConflictBanner(false);
      setErrorBanner(null);
    }
  }, [detail]);

  const onCopyDraft = useCallback(() => {
    void Clipboard.setStringAsync(content).then((ok) => {
      if (ok) Alert.alert(t("docs.edit.draftCopied"));
    });
  }, [content, t]);

  const onSave = useCallback(() => {
    if (!canSave || !id || openedRevision === null) return;
    setErrorBanner(null);
    const trimmedMessage = message.trim();
    update.mutate(
      {
        id,
        baseRevision: openedRevision,
        title: title.trim(),
        content,
        ...(trimmedMessage ? { message: trimmedMessage } : {}),
      },
      {
        onSuccess: () => router.back(),
        onError: (err) => {
          if (isDocRevisionConflict(err)) {
            setConflictBanner(true);
            void detail.refetch();
            return;
          }
          const tooLong = docContentTooLong(err);
          if (tooLong) {
            setErrorBanner(
              tooLong.actual !== undefined
                ? t("docs.editor.tooLong", {
                    max: tooLong.max,
                    actual: tooLong.actual,
                  })
                : t("docs.editor.tooLongUncounted", { max: tooLong.max }),
            );
            return;
          }
          const msg =
            err instanceof Error && err.message
              ? err.message
              : t("docs.errors.save");
          setErrorBanner(msg);
          Alert.alert(t("docs.errors.save"), msg);
        },
      },
    );
  }, [canSave, content, detail, id, message, openedRevision, t, title, update]);

  const headerLeft = useCallback(
    () => (
      <Pressable onPress={onCancel} className="px-1 py-1">
        <Text className="text-title-sm text-brand">{t("common.cancel")}</Text>
      </Pressable>
    ),
    [onCancel, t],
  );

  const headerRight = useCallback(
    () => (
      <Pressable
        onPress={onSave}
        disabled={!canSave}
        className={canSave ? "px-1 py-1" : "px-1 py-1 opacity-40"}
      >
        <Text className="text-title-sm font-semibold text-brand">
          {update.isPending ? t("docs.editor.saving") : t("common.save")}
        </Text>
      </Pressable>
    ),
    [canSave, onSave, t, update.isPending],
  );

  return (
    <>
      <Stack.Screen options={{ headerLeft, headerRight }} />
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior={keyboardBehavior}
      >
        {!seeded ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color={palette.mutedForeground} />
          </View>
        ) : (
          <ScrollView
            className="flex-1"
            contentContainerClassName="px-4 pt-3 pb-10 gap-3"
            keyboardShouldPersistTaps="handled"
          >
            {conflictBanner ? (
              <View className="rounded-xl border border-warning bg-warning/10 p-3 gap-2.5">
                <View className="flex-row items-start gap-2">
                  <Ionicons
                    name="warning-outline"
                    size={18}
                    color={palette.warning}
                  />
                  <Text className="min-w-0 flex-1 text-body text-foreground">
                    {t("docs.editor.conflictBanner")}
                  </Text>
                </View>
                <View className="flex-row gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={onCopyDraft}
                    className="flex-1"
                  >
                    <Text>{t("docs.edit.copyDraft")}</Text>
                  </Button>
                  <Button
                    size="sm"
                    onPress={() => {
                      Alert.alert(
                        t("docs.editor.reload"),
                        t("docs.editor.reloadConfirmMessage"),
                        [
                          { text: t("common.cancel"), style: "cancel" },
                          {
                            text: t("docs.editor.reload"),
                            style: "destructive",
                            onPress: () => void onReloadLatest(),
                          },
                        ],
                      );
                    }}
                    className="flex-1"
                  >
                    <Text>{t("docs.editor.reload")}</Text>
                  </Button>
                </View>
              </View>
            ) : null}

            {errorBanner ? (
              <View className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5">
                <Text className="text-caption text-destructive">
                  {errorBanner}
                </Text>
              </View>
            ) : null}

            {/* Edit / Preview switcher */}
            <View className="flex-row rounded-xl bg-surface-1 p-1 gap-1">
              {(["edit", "preview"] as const).map((tab) => {
                const active = mode === tab;
                return (
                  <Pressable
                    key={tab}
                    onPress={() => setMode(tab)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    className={
                      active
                        ? "flex-1 rounded-lg bg-background py-1.5 items-center"
                        : "flex-1 rounded-lg py-1.5 items-center"
                    }
                  >
                    <Text
                      className={
                        active
                          ? "text-label font-semibold text-foreground"
                          : "text-label text-muted-foreground"
                      }
                    >
                      {tab === "edit"
                        ? t("docs.edit.tabEdit")
                        : t("docs.edit.tabPreview")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {mode === "edit" ? (
              <>
                <View className="gap-1.5">
                  <Text className="text-caption uppercase tracking-wide text-muted-foreground">
                    {t("docs.editor.titleLabel")}
                  </Text>
                  <TextInput
                    value={title}
                    onChangeText={setTitle}
                    placeholder={t("docs.editor.titlePlaceholder")}
                    placeholderTextColor={MOBILE_PLACEHOLDER_COLOR}
                    maxLength={300}
                    editable={!update.isPending}
                    className="rounded-xl border border-input bg-surface-1 px-3 py-2.5 text-title-sm font-medium text-foreground"
                  />
                </View>

                <View className="gap-1.5">
                  <Text className="text-caption uppercase tracking-wide text-muted-foreground">
                    {t("docs.edit.contentLabel")}
                  </Text>
                  <TextInput
                    value={content}
                    onChangeText={setContent}
                    placeholder={t("docs.editor.bodyPlaceholder")}
                    placeholderTextColor={MOBILE_PLACEHOLDER_COLOR}
                    multiline
                    textAlignVertical="top"
                    editable={!update.isPending}
                    className="min-h-[300px] rounded-xl border border-input bg-surface-1 px-3 py-3 text-body text-foreground"
                  />
                </View>

                <View className="gap-1.5">
                  <Text className="text-caption uppercase tracking-wide text-muted-foreground">
                    {t("docs.edit.messageLabel")}
                  </Text>
                  <TextInput
                    value={message}
                    onChangeText={setMessage}
                    placeholder={t("docs.edit.messagePlaceholder")}
                    placeholderTextColor={MOBILE_PLACEHOLDER_COLOR}
                    maxLength={200}
                    editable={!update.isPending}
                    className="rounded-xl border border-input bg-surface-1 px-3 py-2.5 text-body text-foreground"
                  />
                </View>
              </>
            ) : (
              <View className="gap-3 pt-1">
                <Text className="text-display-sm font-semibold text-foreground">
                  {title.trim() || t("docs.untitled")}
                </Text>
                {content.trim() ? (
                  <Markdown content={content} selectable />
                ) : (
                  <Text className="text-body text-muted-foreground">
                    {t("docs.reader.emptyBody")}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </>
  );
}
