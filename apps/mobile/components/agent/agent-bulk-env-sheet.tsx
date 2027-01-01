/**
 * Bulk agent environment-variable sheet (iteration 333, MUL-7653 parity).
 *
 * Mirrors web `packages/views/agents/components/agent-bulk-env-dialog.tsx`:
 *   - Dual mode: Set / Remove (`set` / `unset`), each preserving its own rows
 *   - Multi-agent target list (from selection mode, with optional toggle)
 *   - `.env` paste support (automatic detection on paste into key input +
 *     explicit "Paste .env" clipboard button for mobile keyboards)
 *   - Debounced (300ms) `dry_run: true` preview sending key names only
 *   - Per-agent outcome chips (added / overwritten / removed / unchanged /
 *     skipped with exact permission/runtime reason) + running-task notice
 *   - Submit (`POST /api/agents/env/batch`) with per-agent result receipt;
 *     partial failure keeps input intact and refreshes preview for retry.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  Agent,
  BatchAgentEnvResult,
  BatchUpdateAgentEnvRequest,
  BatchUpdateAgentEnvResponse,
} from "@multica/core/types";
import { api } from "@/data/api";
import {
  agentEnvBatchPreviewOptions,
  agentKeys,
} from "@/data/queries/agents";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import {
  buildBulkEnvApplyRequest,
  classifyBulkEnvOutcome,
  isEnvFilePaste,
  parseEnvFile,
  summarizeBulkEnvResults,
  validateBulkEnvKeys,
  type BulkEnvMode,
} from "@/lib/agent-bulk-env";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

interface EnvRow {
  id: number;
  key: string;
  value: string;
  visible: boolean;
}

let nextRowId = 1;
const blankRow = (): EnvRow => ({
  id: nextRowId++,
  key: "",
  value: "",
  visible: false,
});

const PREVIEW_DEBOUNCE_MS = 300;

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function AgentBulkEnvSheet({
  visible,
  workspaceId,
  agents,
  runningAgentIds,
  onApplied,
  onClose,
}: {
  visible: boolean;
  workspaceId: string | null;
  agents: readonly Agent[];
  runningAgentIds?: ReadonlySet<string>;
  onApplied: (message: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const qc = useQueryClient();

  const [mode, setMode] = useState<BulkEnvMode>("set");
  const [setRows, setSetRows] = useState<EnvRow[]>(() => [blankRow()]);
  const [unsetRows, setUnsetRows] = useState<EnvRow[]>(() => [blankRow()]);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [applyFeedback, setApplyFeedback] = useState<{
    tone: "error" | "success";
    message: string;
  } | null>(null);

  // Reset form each time the sheet opens so prior secrets never linger.
  useEffect(() => {
    if (visible) {
      setMode("set");
      setSetRows([blankRow()]);
      setUnsetRows([blankRow()]);
      setPasteNotice(null);
      setApplyFeedback(null);
    }
  }, [visible]);

  const editing = mode === "set" ? setRows : unsetRows;
  const setEditing = mode === "set" ? setSetRows : setUnsetRows;

  const agentIds = useMemo(() => agents.map((a) => a.id), [agents]);
  const agentNames = useMemo(
    () => agents.map((a) => a.name).join(", "),
    [agents],
  );

  const validation = useMemo(
    () => validateBulkEnvKeys(editing.map((row) => row.key)),
    [editing],
  );

  const requestKey = useMemo(
    () => ({
      mode,
      keys: validation.ready ? validation.keys : ([] as string[]),
    }),
    [mode, validation.ready, validation.keys],
  );
  const settled = useDebounced(requestKey, PREVIEW_DEBOUNCE_MS);
  const settledMatches =
    settled.mode === requestKey.mode &&
    settled.keys.join("\n") === requestKey.keys.join("\n");

  const preview = useQuery({
    ...agentEnvBatchPreviewOptions(
      workspaceId,
      agentIds,
      settled.mode === "set" ? settled.keys : [],
      settled.mode === "unset" ? settled.keys : [],
    ),
    enabled: visible && !!workspaceId && agentIds.length > 0 && settled.keys.length > 0,
    placeholderData: keepPreviousData,
  });

  const previewCurrent =
    validation.ready &&
    settledMatches &&
    !preview.isError &&
    !preview.isPlaceholderData &&
    !!preview.data &&
    !preview.data.unconfirmed;

  const previewError =
    validation.ready && settledMatches
      ? preview.isError
        ? preview.error instanceof Error && preview.error.message
          ? preview.error.message
          : t("agents.bulkEnv.previewFailed")
        : preview.data?.unconfirmed
          ? t("agents.bulkEnv.previewFailed")
          : null
      : null;

  const resultsById = useMemo(() => {
    const map = new Map<string, BatchAgentEnvResult>();
    if (validation.ready && preview.data) {
      for (const res of preview.data.results) {
        map.set(res.agent_id, res);
      }
    }
    return map;
  }, [validation.ready, preview.data]);

  const totals = useMemo(
    () => summarizeBulkEnvResults(Array.from(resultsById.values())),
    [resultsById],
  );

  const apply = useMutation({
    mutationFn: (req: BatchUpdateAgentEnvRequest) => api.batchUpdateAgentEnv(req),
  });

  const handleApplyResponse = (response: BatchUpdateAgentEnvResponse) => {
    void qc.invalidateQueries({ queryKey: agentKeys.list(workspaceId) });
    void qc.invalidateQueries({ queryKey: agentKeys.listAll(workspaceId) });
    const outcome = classifyBulkEnvOutcome(response);
    if (outcome.kind === "unconfirmed") {
      setApplyFeedback({
        tone: "error",
        message: t("agents.bulkEnv.unconfirmedToast"),
      });
      return;
    }
    if (outcome.kind === "partial") {
      setApplyFeedback({
        tone: "error",
        message: t("agents.bulkEnv.partialToast", {
          updated: outcome.updated,
          failed: outcome.failed,
        }),
      });
      void preview.refetch();
      return;
    }
    onApplied(
      t(
        outcome.updated === 1
          ? "agents.bulkEnv.appliedToast_one"
          : "agents.bulkEnv.appliedToast_other",
        { count: outcome.updated },
      ),
    );
  };

  const handleApply = () => {
    setApplyFeedback(null);
    const req = buildBulkEnvApplyRequest(agentIds, mode, editing);
    apply.mutate(req, {
      onSuccess: handleApplyResponse,
      onError: (err) => {
        setApplyFeedback({
          tone: "error",
          message:
            err instanceof Error && err.message
              ? err.message
              : t("agents.bulkEnv.applyFailedToast"),
        });
      },
    });
  };

  const updateRow = (index: number, patch: Partial<EnvRow>) => {
    setPasteNotice(null);
    setApplyFeedback(null);
    setEditing((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const removeRow = (index: number) => {
    setPasteNotice(null);
    setEditing((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : [blankRow()];
    });
  };

  const addRow = () => setEditing((prev) => [...prev, blankRow()]);

  const applyEnvPaste = (text: string, replaceIndex?: number) => {
    const assignments = parseEnvFile(text);
    if (!assignments) {
      if (isEnvFilePaste(text)) {
        setPasteNotice(t("agents.bulkEnv.pasteInvalid"));
        return true;
      }
      return false;
    }
    setPasteNotice(null);
    setApplyFeedback(null);
    const mapped: EnvRow[] = assignments.map(({ key, value }) => ({
      id: nextRowId++,
      key,
      value: mode === "set" ? value : "",
      visible: false,
    }));
    setEditing((prev) => {
      if (replaceIndex !== undefined) {
        return [
          ...prev.slice(0, replaceIndex),
          ...mapped,
          ...prev.slice(replaceIndex + 1),
        ];
      }
      const existing = prev.filter((r) => r.key.trim() !== "" || r.value !== "");
      return [...existing, ...mapped];
    });
    return true;
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (!text || !text.trim()) {
        Alert.alert(t("agents.bulkEnv.pasteEmptyTitle"), t("agents.bulkEnv.pasteEmpty"));
        return;
      }
      const handled = applyEnvPaste(text);
      if (!handled) {
        setPasteNotice(t("agents.bulkEnv.pasteInvalid"));
      }
    } catch {
      setPasteNotice(t("agents.bulkEnv.pasteInvalid"));
    }
  };

  const handleKeyChange = (index: number, nextText: string) => {
    if ((nextText.includes("\n") || nextText.includes("=")) && isEnvFilePaste(nextText)) {
      if (applyEnvPaste(nextText, index)) return;
    }
    updateRow(index, { key: nextText });
  };

  const keyError = validation.invalidKey
    ? t("agents.bulkEnv.invalidKey", { key: validation.invalidKey })
    : validation.duplicateKey
      ? t("agents.bulkEnv.duplicateKey", { key: validation.duplicateKey })
      : null;

  const summaryParts = [
    totals.added > 0
      ? t("agents.bulkEnv.summaryAdded", { count: totals.added })
      : null,
    totals.overwritten > 0
      ? t("agents.bulkEnv.summaryOverwritten", { count: totals.overwritten })
      : null,
    totals.removed > 0
      ? t("agents.bulkEnv.summaryRemoved", { count: totals.removed })
      : null,
    totals.skipped > 0
      ? t("agents.bulkEnv.summarySkipped", { count: totals.skipped })
      : null,
  ].filter((part): part is string => part !== null);

  const canApply = previewCurrent && totals.agents > 0 && !apply.isPending;

  const titleKey =
    mode === "set"
      ? agents.length === 1
        ? "agents.bulkEnv.titleSet_one"
        : "agents.bulkEnv.titleSet_other"
      : agents.length === 1
        ? "agents.bulkEnv.titleUnset_one"
        : "agents.bulkEnv.titleUnset_other";

  const applyLabelKey =
    mode === "set"
      ? totals.agents === 1
        ? "agents.bulkEnv.applySet_one"
        : "agents.bulkEnv.applySet_other"
      : totals.agents === 1
        ? "agents.bulkEnv.applyUnset_one"
        : "agents.bulkEnv.applyUnset_other";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!apply.isPending) onClose();
      }}
    >
      <KeyboardAvoidingView
        className="flex-1 justify-end bg-black/40"
        behavior={keyboardBehavior}
      >
        <Pressable
          className="flex-1"
          onPress={() => {
            if (!apply.isPending) onClose();
          }}
        />
        <View className="max-h-[88%] rounded-t-2xl bg-popover overflow-hidden border-t border-border">
          {/* Header */}
          <View className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3.5">
            <View className="flex-1 min-w-0 gap-0.5">
              <Text className="text-title-sm font-semibold text-foreground">
                {t(titleKey, { count: agents.length })}
              </Text>
              <Text
                className="text-caption text-muted-foreground"
                numberOfLines={1}
              >
                {agentNames}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              disabled={apply.isPending}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
            >
              <Ionicons name="close" size={20} color={theme.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView
            className="px-4 py-3"
            contentContainerClassName="gap-4 pb-6"
            keyboardShouldPersistTaps="handled"
          >
            {/* Mode segmented toggle */}
            <View className="flex-row rounded-lg bg-secondary p-1 gap-1">
              {(["set", "unset"] as const).map((m) => {
                const active = mode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => {
                      setMode(m);
                      setPasteNotice(null);
                      setApplyFeedback(null);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    className={cn(
                      "flex-1 items-center rounded-md py-1.5",
                      active ? "bg-background shadow-xs" : "",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-caption font-medium",
                        active ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {m === "set"
                        ? t("agents.bulkEnv.modeSet")
                        : t("agents.bulkEnv.modeUnset")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Env rows */}
            <View className="gap-2">
              {editing.map((row, index) => {
                const trimmed = row.key.trim();
                const isInvalid =
                  trimmed !== "" &&
                  (trimmed === validation.invalidKey ||
                    trimmed === validation.duplicateKey);
                return (
                  <View key={row.id} className="gap-1.5">
                    <View className="flex-row items-center gap-2">
                      <TextInput
                        value={row.key}
                        onChangeText={(text) => handleKeyChange(index, text)}
                        placeholder={t("agents.env.keyPlaceholder")}
                        placeholderTextColor={theme.mutedForeground}
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!apply.isPending}
                        className={cn(
                          "h-10 rounded-md border bg-background px-2.5 font-mono text-caption text-foreground",
                          isInvalid ? "border-destructive" : "border-border",
                          mode === "set" ? "flex-[4]" : "flex-1",
                        )}
                      />
                      {mode === "set" ? (
                        <View className="flex-[5] flex-row items-center rounded-md border border-border bg-background pr-2">
                          <TextInput
                            value={row.value}
                            onChangeText={(text) =>
                              updateRow(index, { value: text })
                            }
                            placeholder={t("agents.env.valuePlaceholder")}
                            placeholderTextColor={theme.mutedForeground}
                            secureTextEntry={!row.visible}
                            autoCapitalize="none"
                            autoCorrect={false}
                            editable={!apply.isPending}
                            className="h-10 flex-1 px-2.5 font-mono text-caption text-foreground"
                          />
                          <Pressable
                            onPress={() =>
                              updateRow(index, { visible: !row.visible })
                            }
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={
                              row.visible
                                ? t("agents.env.hideValueAria")
                                : t("agents.env.showValueAria")
                            }
                          >
                            <Ionicons
                              name={row.visible ? "eye-off-outline" : "eye-outline"}
                              size={16}
                              color={theme.mutedForeground}
                            />
                          </Pressable>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => removeRow(index)}
                        disabled={apply.isPending}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={t("agents.env.removeAria")}
                        className="h-10 w-8 items-center justify-center"
                      >
                        <Ionicons
                          name="trash-outline"
                          size={16}
                          color={theme.mutedForeground}
                        />
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              {keyError ? (
                <Text className="text-caption text-destructive">{keyError}</Text>
              ) : pasteNotice ? (
                <Text className="text-caption text-destructive">
                  {pasteNotice}
                </Text>
              ) : mode === "set" ? (
                <Text className="text-caption text-muted-foreground">
                  {t("agents.bulkEnv.setHint")}
                </Text>
              ) : null}

              <View className="flex-row items-center justify-between gap-2 pt-0.5">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => void handlePasteFromClipboard()}
                  disabled={apply.isPending}
                >
                  <Ionicons
                    name="clipboard-outline"
                    size={14}
                    color={theme.foreground}
                  />
                  <Text className="text-caption">
                    {t("agents.bulkEnv.pasteEnv")}
                  </Text>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={addRow}
                  disabled={apply.isPending}
                >
                  <Ionicons name="add" size={15} color={theme.foreground} />
                  <Text className="text-caption">
                    {t("agents.bulkEnv.addRow")}
                  </Text>
                </Button>
              </View>
            </View>

            {/* Dry-run preview section */}
            <View className="gap-2">
              <View className="flex-row items-center gap-2">
                <Text className="text-caption font-semibold text-foreground">
                  {t("agents.bulkEnv.previewHeading")}
                </Text>
                {validation.ready && preview.isFetching ? (
                  <ActivityIndicator size="small" color={theme.mutedForeground} />
                ) : null}
              </View>

              <View className="rounded-xl border border-border overflow-hidden divide-y divide-border">
                {agents.map((agent) => (
                  <BulkEnvPreviewRow
                    key={agent.id}
                    agent={agent}
                    mode={mode}
                    result={resultsById.get(agent.id)}
                    running={runningAgentIds?.has(agent.id) ?? false}
                    stale={!previewCurrent}
                  />
                ))}
              </View>

              {previewError ? (
                <View className="flex-row items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2">
                  <Text className="flex-1 text-caption text-destructive">
                    {previewError}
                  </Text>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={preview.isFetching}
                    onPress={() => void preview.refetch()}
                  >
                    <Text className="text-caption">
                      {t("agents.bulkEnv.previewRetry")}
                    </Text>
                  </Button>
                </View>
              ) : null}
            </View>

            {applyFeedback ? (
              <View
                className={cn(
                  "rounded-lg border px-3 py-2",
                  applyFeedback.tone === "error"
                    ? "border-destructive/30 bg-destructive/10"
                    : "border-success/30 bg-success/10",
                )}
              >
                <Text
                  className={cn(
                    "text-caption",
                    applyFeedback.tone === "error"
                      ? "text-destructive"
                      : "text-success",
                  )}
                >
                  {applyFeedback.message}
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer */}
          <View className="border-t border-border px-4 py-3 gap-2">
            {previewCurrent && summaryParts.length > 0 ? (
              <Text
                className="text-caption text-muted-foreground"
                numberOfLines={1}
              >
                {summaryParts.join(" · ")}
              </Text>
            ) : null}
            <View className="flex-row items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={apply.isPending}
                onPress={onClose}
              >
                <Text>{t("common.cancel")}</Text>
              </Button>
              <Button
                size="sm"
                variant={mode === "unset" ? "destructive" : "default"}
                disabled={!canApply}
                onPress={handleApply}
              >
                {apply.isPending ? (
                  <ActivityIndicator size="small" color={theme.primaryForeground} />
                ) : null}
                <Text>
                  {t(applyLabelKey, { count: totals.agents })}
                </Text>
              </Button>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function BulkEnvPreviewRow({
  agent,
  mode,
  result,
  running,
  stale,
}: {
  agent: Agent;
  mode: BulkEnvMode;
  result: BatchAgentEnvResult | undefined;
  running: boolean;
  stale: boolean;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();

  let reasonText: string | null = null;
  if (result?.status === "unchanged") {
    reasonText =
      mode === "unset"
        ? t("agents.bulkEnv.unchangedUnset")
        : t("agents.bulkEnv.unchanged");
  } else if (result?.status === "skipped" || result?.status === "failed") {
    reasonText =
      result.reason === "forbidden"
        ? t("agents.bulkEnv.skippedForbidden")
        : result.reason === "unsupported_runtime"
          ? t("agents.bulkEnv.skippedRuntime")
          : result.reason === "not_found"
            ? t("agents.bulkEnv.skippedNotFound")
            : t("agents.bulkEnv.skippedError");
  }

  return (
    <View className="px-3 py-2.5 gap-1.5">
      <View className="flex-row items-center gap-2">
        <ActorAvatar type="agent" id={agent.id} size={22} />
        <Text
          className="flex-1 text-caption font-medium text-foreground"
          numberOfLines={1}
        >
          {agent.name}
        </Text>
        {running && result?.status === "updated" ? (
          <View className="flex-row items-center gap-1">
            <Ionicons
              name="time-outline"
              size={12}
              color={theme.mutedForeground}
            />
            <Text className="text-micro text-muted-foreground">
              {t("agents.bulkEnv.runningNote")}
            </Text>
          </View>
        ) : null}
      </View>

      <View className={cn("flex-row flex-wrap gap-1.5 pl-7", stale && "opacity-50")}>
        {result?.status === "updated" ? (
          <>
            {result.added.map((key) => (
              <KeyChip
                key={`a:${key}`}
                name={key}
                tone="added"
                label={t("agents.bulkEnv.chipAdded")}
              />
            ))}
            {result.overwritten.map((key) => (
              <KeyChip
                key={`o:${key}`}
                name={key}
                tone="overwritten"
                label={t("agents.bulkEnv.chipOverwritten")}
              />
            ))}
            {result.removed.map((key) => (
              <KeyChip
                key={`r:${key}`}
                name={key}
                tone="removed"
                label={t("agents.bulkEnv.chipRemoved")}
              />
            ))}
          </>
        ) : reasonText ? (
          <Text className="text-micro text-muted-foreground">{reasonText}</Text>
        ) : null}
      </View>
    </View>
  );
}

const CHIP_CLASS = {
  added: "bg-emerald-500/15",
  overwritten: "bg-amber-500/15",
  removed: "bg-destructive/15",
} as const;

const CHIP_TEXT_CLASS = {
  added: "text-emerald-700 dark:text-emerald-400",
  overwritten: "text-amber-700 dark:text-amber-400",
  removed: "text-destructive",
} as const;

function KeyChip({
  name,
  tone,
  label,
}: {
  name: string;
  tone: keyof typeof CHIP_CLASS;
  label: string;
}) {
  return (
    <View
      className={cn(
        "flex-row items-center gap-1 rounded-full px-2 py-0.5",
        CHIP_CLASS[tone],
      )}
    >
      <Text
        className={cn("font-mono text-micro font-medium", CHIP_TEXT_CLASS[tone])}
        numberOfLines={1}
      >
        {name}
      </Text>
      <Text className={cn("text-micro", CHIP_TEXT_CLASS[tone])}>{label}</Text>
    </View>
  );
}
