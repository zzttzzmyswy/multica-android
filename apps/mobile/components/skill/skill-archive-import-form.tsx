/**
 * Local `.skill` / `.zip` archive import form — mobile mirror of web
 * `create-skill-dialog.tsx`'s archive upload path (`POST /api/skills/import`
 * multipart with `file` + optional `on_conflict`).
 *
 * Uses `expo-document-picker` to pick a `.skill` or `.zip` file, validates
 * extension and size (≤ 16 MiB), lets the user choose a conflict strategy
 * (`fail` default, with one-tap `overwrite` / `rename` / `skip` recovery when
 * a name collision occurs), and hands the created/updated `Skill` back.
 */
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Skill } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ApiError, SkillImportSkippedError } from "@/data/api";
import { useImportSkillArchive } from "@/data/mutations/skills";
import {
  SKILL_IMPORT_CONFLICT_STRATEGIES,
  formatArchiveFileSize,
  isNameConflictError,
  validateSkillArchiveFile,
  type SkillArchiveValidationError,
  type SkillImportConflictStrategy,
} from "@/lib/skill-import";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

interface PickedArchive {
  uri: string;
  name: string;
  type: string;
  sizeBytes: number | null;
  inferredName: string;
}

const CONFLICT_LABEL_KEY: Record<SkillImportConflictStrategy, string> = {
  fail: "skills.archiveImport.conflictFail",
  overwrite: "skills.archiveImport.conflictOverwrite",
  rename: "skills.archiveImport.conflictRename",
  skip: "skills.archiveImport.conflictSkip",
};

const CONFLICT_DESC_KEY: Record<SkillImportConflictStrategy, string> = {
  fail: "skills.archiveImport.conflictFailDesc",
  overwrite: "skills.archiveImport.conflictOverwriteDesc",
  rename: "skills.archiveImport.conflictRenameDesc",
  skip: "skills.archiveImport.conflictSkipDesc",
};

export function SkillArchiveImportForm({
  onImported,
  onDone,
}: {
  onImported: (skill: Skill) => void;
  onDone?: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const importArchive = useImportSkillArchive();

  const [picked, setPicked] = useState<PickedArchive | null>(null);
  const [onConflict, setOnConflict] =
    useState<SkillImportConflictStrategy>("fail");
  const [error, setError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [skippedMessage, setSkippedMessage] = useState<string | null>(null);

  const validationErrorText = useCallback(
    (code: SkillArchiveValidationError) => {
      switch (code) {
        case "invalid_extension":
          return t("skills.archiveImport.errorInvalidExtension");
        case "empty":
          return t("skills.archiveImport.errorEmpty");
        case "too_large":
          return t("skills.archiveImport.errorTooLarge");
      }
    },
    [t],
  );

  const handlePickFile = useCallback(async () => {
    if (importArchive.isPending) return;
    setError(null);
    setHasConflict(false);
    setSkippedMessage(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/zip", "application/octet-stream", "*/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const checked = validateSkillArchiveFile({
        name: asset.name,
        size: asset.size ?? null,
      });
      if (!checked.ok) {
        setPicked(null);
        setError(validationErrorText(checked.error));
        return;
      }
      setPicked({
        uri: asset.uri,
        name: checked.filename,
        type: asset.mimeType || "application/zip",
        sizeBytes: checked.sizeBytes,
        inferredName: checked.inferredName,
      });
    } catch {
      setError(t("skills.archiveImport.errorUnreadable"));
    }
  }, [importArchive.isPending, t, validationErrorText]);

  const runImport = useCallback(
    async (strategy: SkillImportConflictStrategy) => {
      if (!picked || importArchive.isPending) return;
      setOnConflict(strategy);
      setError(null);
      setHasConflict(false);
      setSkippedMessage(null);
      try {
        const skill = await importArchive.mutateAsync({
          file: { uri: picked.uri, name: picked.name, type: picked.type },
          onConflict: strategy,
        });
        onImported(skill);
      } catch (err) {
        if (err instanceof SkillImportSkippedError) {
          setSkippedMessage(
            err.existingSkill?.name
              ? t("skills.archiveImport.skippedNamed", {
                  name: err.existingSkill.name,
                })
              : t("skills.archiveImport.skipped"),
          );
          return;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : t("skills.archiveImport.failed");
        const conflict =
          (err instanceof ApiError && err.status === 409) ||
          isNameConflictError(message);
        setHasConflict(conflict);
        setError(message);
      }
    },
    [picked, importArchive, onImported, t],
  );

  const sizeText = formatArchiveFileSize(picked?.sizeBytes);

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="px-4 pt-4 pb-8 gap-5"
      keyboardShouldPersistTaps="handled"
    >
      {/* File picker */}
      <View className="gap-2">
        <Text className="text-caption font-medium text-muted-foreground uppercase tracking-wide">
          {t("skills.archiveImport.fileLabel")}
        </Text>
        {picked ? (
          <View className="rounded-xl border border-border bg-card p-3.5 gap-3">
            <View className="flex-row items-center gap-3">
              <View className="size-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                <Ionicons
                  name="archive-outline"
                  size={18}
                  color={palette.foreground}
                />
              </View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text
                  numberOfLines={1}
                  className="text-body font-medium text-foreground"
                >
                  {picked.name}
                </Text>
                <Text className="text-caption text-muted-foreground">
                  {sizeText
                    ? `${picked.inferredName} · ${sizeText}`
                    : picked.inferredName}
                </Text>
              </View>
            </View>
            <Button
              variant="outline"
              size="sm"
              disabled={importArchive.isPending}
              onPress={() => void handlePickFile()}
            >
              <Text>{t("skills.archiveImport.changeFile")}</Text>
            </Button>
          </View>
        ) : (
          <Pressable
            onPress={() => void handlePickFile()}
            disabled={importArchive.isPending}
            accessibilityRole="button"
            className="items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 px-4 py-8 active:bg-secondary/60"
          >
            <Ionicons
              name="cloud-upload-outline"
              size={28}
              color={palette.mutedForeground}
            />
            <Text className="text-body font-medium text-foreground">
              {t("skills.archiveImport.chooseFile")}
            </Text>
            <Text className="text-caption text-muted-foreground text-center">
              {t("skills.archiveImport.fileHint")}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Conflict strategy */}
      <View className="gap-2">
        <Text className="text-caption font-medium text-muted-foreground uppercase tracking-wide">
          {t("skills.archiveImport.conflictLabel")}
        </Text>
        <View className="rounded-xl border border-border bg-card overflow-hidden">
          {SKILL_IMPORT_CONFLICT_STRATEGIES.map((strategy, index) => {
            const selected = onConflict === strategy;
            return (
              <View key={strategy}>
                {index > 0 ? <View className="h-px bg-border" /> : null}
                <Pressable
                  onPress={() => setOnConflict(strategy)}
                  disabled={importArchive.isPending}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={cn(
                    "flex-row items-start gap-3 px-3.5 py-2.5",
                    selected ? "bg-secondary/50" : "active:bg-secondary/40",
                  )}
                >
                  <Ionicons
                    name={selected ? "radio-button-on" : "radio-button-off"}
                    size={18}
                    color={
                      selected ? palette.primary : palette.mutedForeground
                    }
                    style={{ marginTop: 1 }}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-body font-medium text-foreground">
                      {t(CONFLICT_LABEL_KEY[strategy])}
                    </Text>
                    <Text className="text-caption text-muted-foreground leading-4">
                      {t(CONFLICT_DESC_KEY[strategy])}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>

      {/* Error & conflict recovery actions */}
      {error ? (
        <View className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 gap-2.5">
          <View className="flex-row items-start gap-2">
            <Ionicons
              name="alert-circle-outline"
              size={15}
              color={palette.destructive}
              style={{ marginTop: 1 }}
            />
            <Text className="min-w-0 flex-1 text-caption text-destructive leading-4">
              {error}
            </Text>
          </View>
          {hasConflict && picked ? (
            <View className="gap-2">
              <Text className="text-caption text-muted-foreground">
                {t("skills.archiveImport.conflictRetryHint")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={importArchive.isPending}
                  onPress={() => void runImport("overwrite")}
                >
                  <Text>{t("skills.archiveImport.retryOverwrite")}</Text>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={importArchive.isPending}
                  onPress={() => void runImport("rename")}
                >
                  <Text>{t("skills.archiveImport.retryRename")}</Text>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={importArchive.isPending}
                  onPress={() => void runImport("skip")}
                >
                  <Text>{t("skills.archiveImport.retrySkip")}</Text>
                </Button>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Skipped notice */}
      {skippedMessage ? (
        <View className="rounded-xl border border-border bg-secondary/60 p-3.5 gap-2.5">
          <View className="flex-row items-start gap-2">
            <Ionicons
              name="information-circle-outline"
              size={16}
              color={palette.foreground}
              style={{ marginTop: 1 }}
            />
            <Text className="min-w-0 flex-1 text-caption text-foreground leading-4">
              {skippedMessage}
            </Text>
          </View>
          {onDone ? (
            <Button variant="outline" size="sm" onPress={onDone}>
              <Text>{t("common.done")}</Text>
            </Button>
          ) : null}
        </View>
      ) : null}

      {/* Primary action */}
      <Button
        onPress={() => void runImport(onConflict)}
        disabled={!picked || importArchive.isPending}
      >
        {importArchive.isPending ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : null}
        <Text>
          {importArchive.isPending
            ? t("skills.archiveImport.importing")
            : t("skills.archiveImport.import")}
        </Text>
      </Button>
    </ScrollView>
  );
}
