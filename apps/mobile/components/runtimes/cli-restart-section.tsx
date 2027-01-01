/**
 * Local CLI daemon remote restart controls + manual command guide modal
 * (iteration 333).
 *
 * Mirrors web `packages/views/runtimes/components/cli-restart-section.tsx` and
 * `restart-guide.tsx`:
 *   - Rendered only for an owned local CLI runtime (`cliRestartRuntime`)
 *   - Polls `GET /api/runtimes/:id/restart` (2s while queued/restarting, 20s idle)
 *   - Confirmation modal with profile, PID, and active-runs wait notice
 *   - Cancel queued restart (`POST .../restart/:restartId/cancel`)
 *   - Uncertain / timeout status check + manual terminal commands guide
 *   - Completed registration summary modal (registered/failed/fallback/incomplete)
 */
import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AgentRuntime,
  RuntimeRestartInstance,
  RuntimeRestartOperation,
} from "@multica/core/types";
import { api } from "@/data/api";
import { ApiError } from "@/data/api-error";
import { runtimeRestartKey } from "@/data/queries/runtimes";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import {
  buildManualRestartCommands,
  deriveCliRestartDisplayState,
  isValidRestartProfileName,
  restartPollIntervalMs,
} from "@/lib/runtime-cli-restart";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

type DialogState =
  | { kind: "confirm"; instance: RuntimeRestartInstance; previous: string }
  | { kind: "guide"; profile?: string }
  | { kind: "result"; operation: RuntimeRestartOperation };

export function CliRestartSection({
  runtime,
  machineName,
}: {
  runtime: AgentRuntime;
  machineName: string;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const qc = useQueryClient();

  const queryKey = runtimeRestartKey(
    runtime.workspace_id,
    runtime.owner_id ?? "",
    runtime.daemon_id ?? runtime.id,
  );

  const [dialog, setDialog] = useState<DialogState | null>(null);

  const query = useQuery({
    queryKey,
    queryFn: () => api.runtimeRestart(runtime.id),
    enabled: !!runtime.daemon_id,
    retry: false,
    refetchInterval: ({ state }) =>
      restartPollIntervalMs(state.data ?? undefined, !!state.error),
  });

  const action = useMutation({
    mutationFn: (
      input: NonNullable<Parameters<typeof api.runtimeRestart>[1]>,
    ) => api.runtimeRestart(runtime.id, input),
    retry: false,
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: (next) => {
      if (next) qc.setQueryData(queryKey, next);
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });

  const op = query.data?.operation ?? null;
  const online = runtime.status === "online";
  const instance =
    !query.isError && !query.data?.ambiguous && online
      ? (query.data?.instance ?? null)
      : null;
  const pending = action.isPending || query.isLoading;
  const activeCount = instance?.active_tasks ?? op?.source.active_tasks ?? 0;

  const display = deriveCliRestartDisplayState({
    online,
    data: query.data,
    queryError: query.isError,
    actionErrorStatus:
      action.error instanceof ApiError ? action.error.status : null,
    actionErrored: action.isError,
    actionSucceededWithoutData: action.isSuccess && !action.data,
  });

  const openGuide = () =>
    setDialog({ kind: "guide", profile: instance?.profile });

  const handleCheck = async () => {
    const result = await query.refetch();
    if (result.isSuccess && result.data) action.reset();
  };

  const formatProfile = (value: string) =>
    value || t("runtimes.restart.default");

  let statusIcon: React.ReactNode = null;
  let statusText: string | null = null;
  let statusLink: { label: string; onPress: () => void } | null = null;

  switch (display) {
    case "conflict":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.conflict");
      break;
    case "uncertain":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.unknown");
      statusLink = {
        label: t("runtimes.restart.commands"),
        onPress: openGuide,
      };
      break;
    case "waiting":
      statusIcon = (
        <Ionicons name="time-outline" size={14} color={theme.mutedForeground} />
      );
      statusText = activeCount
        ? t("runtimes.restart.wait", { total: activeCount })
        : t("runtimes.restart.checking");
      break;
    case "restarting":
      statusIcon = (
        <ActivityIndicator size={12} color={theme.mutedForeground} />
      );
      statusText = t("runtimes.restart.reconnecting");
      break;
    case "completed":
      statusIcon = (
        <Ionicons name="checkmark-circle" size={14} color={theme.success} />
      );
      statusText = t("runtimes.restart.done", {
        total: op?.registration?.registered ?? 0,
      });
      if (op) {
        statusLink = {
          label: t("runtimes.restart.result"),
          onPress: () => setDialog({ kind: "result", operation: op }),
        };
      }
      break;
    case "completed_warning":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.partial");
      if (op) {
        statusLink = {
          label: t("runtimes.restart.result"),
          onPress: () => setDialog({ kind: "result", operation: op }),
        };
      }
      break;
    case "preflight_failed":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.preflight");
      statusLink = {
        label: t("runtimes.restart.commands"),
        onPress: openGuide,
      };
      break;
    case "unavailable":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.unavailable");
      statusLink = {
        label: t("runtimes.restart.commands"),
        onPress: openGuide,
      };
      break;
    case "expired":
      statusIcon = (
        <Ionicons name="time-outline" size={14} color={theme.mutedForeground} />
      );
      statusText = t("runtimes.restart.expired");
      break;
    case "cancelled":
      statusIcon = (
        <Ionicons name="time-outline" size={14} color={theme.mutedForeground} />
      );
      statusText = t("runtimes.restart.cancelled");
      break;
    case "ambiguous":
      statusIcon = (
        <Ionicons name="alert-circle" size={14} color={theme.warning} />
      );
      statusText = t("runtimes.restart.multiple");
      break;
    default:
      break;
  }

  return (
    <View className="mt-3 border-t border-border pt-3 gap-2">
      <View className="flex-row items-center justify-between gap-2 flex-wrap">
        <Text className="text-caption font-medium text-foreground">
          {t("runtimes.restart.sectionTitle")}
        </Text>

        {display === "uncertain" || display === "conflict" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onPress={() => void handleCheck()}
          >
            <Text className="text-caption">{t("runtimes.restart.check")}</Text>
          </Button>
        ) : display === "waiting" && op ? (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onPress={() => action.mutate({ cancel: op.id })}
          >
            <Text className="text-caption text-destructive">
              {t("runtimes.restart.cancel")}
            </Text>
          </Button>
        ) : display === "restarting" || pending ? (
          <Button size="sm" variant="outline" disabled>
            <ActivityIndicator size={12} color={theme.mutedForeground} />
            <Text className="text-caption">{t("runtimes.restart.action")}</Text>
          </Button>
        ) : instance ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() =>
              setDialog({
                kind: "confirm",
                instance,
                previous: op?.id ?? "",
              })
            }
          >
            <Ionicons
              name="refresh-outline"
              size={14}
              color={theme.foreground}
            />
            <Text className="text-caption">{t("runtimes.restart.action")}</Text>
          </Button>
        ) : (
          <Button size="sm" variant="outline" onPress={openGuide}>
            <Ionicons
              name="terminal-outline"
              size={14}
              color={theme.foreground}
            />
            <Text className="text-caption">
              {t("runtimes.restart.terminal")}
            </Text>
          </Button>
        )}
      </View>

      {statusText ? (
        <View className="flex-row items-start gap-2 rounded-lg bg-secondary/50 px-2.5 py-2">
          <View className="mt-0.5">{statusIcon}</View>
          <View className="flex-1 min-w-0 gap-1">
            <Text className="text-caption text-foreground">{statusText}</Text>
            {statusLink ? (
              <Pressable
                onPress={statusLink.onPress}
                hitSlop={6}
                accessibilityRole="button"
                className="self-start active:opacity-70"
              >
                <Text className="text-caption font-medium text-brand">
                  {statusLink.label}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <Modal
        visible={dialog !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDialog(null)}
      >
        <Pressable
          className="flex-1 bg-black/40 justify-center px-5"
          onPress={() => setDialog(null)}
        >
          <Pressable
            onPress={() => {}}
            className="rounded-2xl border border-border bg-popover overflow-hidden max-h-[82%]"
          >
            <ScrollView
              className="p-4"
              contentContainerClassName="gap-3"
              keyboardShouldPersistTaps="handled"
            >
              {dialog?.kind === "confirm" ? (
                <>
                  <Text className="text-title-sm font-semibold text-foreground">
                    {t("runtimes.restart.title")}
                  </Text>
                  <Text className="text-caption text-muted-foreground leading-5">
                    {t("runtimes.restart.impact", {
                      name: machineName,
                      profile: formatProfile(dialog.instance.profile),
                      pid: dialog.instance.pid,
                    })}
                  </Text>
                  {dialog.instance.active_tasks > 0 ? (
                    <Text className="text-caption text-warning leading-5">
                      {t("runtimes.restart.busy", {
                        total: dialog.instance.active_tasks,
                      })}
                    </Text>
                  ) : null}
                  <Text className="text-caption text-muted-foreground leading-5">
                    {t("runtimes.restart.env")}
                  </Text>
                  <Pressable
                    onPress={openGuide}
                    hitSlop={6}
                    accessibilityRole="button"
                    className="self-start active:opacity-70"
                  >
                    <Text className="text-caption font-medium text-brand">
                      {t("runtimes.restart.commands")}
                    </Text>
                  </Pressable>
                  <View className="flex-row justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => setDialog(null)}
                    >
                      <Text>{t("common.cancel")}</Text>
                    </Button>
                    <Button
                      size="sm"
                      onPress={() => {
                        const target = dialog;
                        setDialog(null);
                        action.mutate({
                          instance_id: target.instance.id,
                          previous_id: target.previous,
                        });
                      }}
                    >
                      <Text>
                        {dialog.instance.active_tasks > 0
                          ? t("runtimes.restart.idle")
                          : t("runtimes.restart.confirm")}
                      </Text>
                    </Button>
                  </View>
                </>
              ) : dialog?.kind === "guide" ? (
                <RestartGuideBody
                  machineName={machineName}
                  initialProfile={dialog.profile}
                  onClose={() => setDialog(null)}
                />
              ) : dialog?.kind === "result" ? (
                <RestartResultBody
                  operation={dialog.operation}
                  onClose={() => setDialog(null)}
                />
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function RestartGuideBody({
  machineName,
  initialProfile,
  onClose,
}: {
  machineName: string;
  initialProfile?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<"default" | "named" | "">(
    initialProfile === undefined ? "" : initialProfile ? "named" : "default",
  );
  const [input, setInput] = useState(initialProfile ?? "");
  const [showCommands, setShowCommands] = useState(false);

  const named = kind === "named";
  const valid =
    kind === "default" || (named && isValidRestartProfileName(input));
  const commands =
    showCommands && kind && valid
      ? buildManualRestartCommands(kind, input)
      : null;

  return (
    <>
      <Text className="text-title-sm font-semibold text-foreground">
        {t("runtimes.restart.guide", { name: machineName })}
      </Text>
      <Text className="text-caption text-muted-foreground leading-5">
        {t("runtimes.restart.original")}
      </Text>

      {commands ? (
        <View className="gap-2.5">
          <CopyableCommand value={commands.statusCmd} />
          <Text className="text-caption text-muted-foreground leading-5">
            {t("runtimes.restart.before", { profile: commands.profileLabel })}
          </Text>
          <CopyableCommand value={commands.restartCmd} />
          <Text className="text-caption text-muted-foreground leading-5">
            {t("runtimes.restart.after")}
          </Text>
        </View>
      ) : (
        <View className="gap-2.5">
          <View className="flex-row gap-2">
            {(["default", "named"] as const).map((option) => {
              const selected = kind === option;
              return (
                <Pressable
                  key={option}
                  onPress={() => setKind(option)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={cn(
                    "flex-1 items-center rounded-lg border px-3 py-2",
                    selected
                      ? "border-brand bg-brand/10"
                      : "border-border bg-secondary/40",
                  )}
                >
                  <Text
                    className={cn(
                      "text-caption font-medium",
                      selected ? "text-brand" : "text-foreground",
                    )}
                  >
                    {option === "default"
                      ? t("runtimes.restart.default")
                      : t("runtimes.restart.named")}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {named ? (
            <View className="gap-1">
              <TextField
                value={input}
                onChangeText={setInput}
                placeholder={t("runtimes.restart.named")}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {input && !valid ? (
                <Text className="text-caption text-destructive">
                  {t("runtimes.restart.invalid")}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      )}

      <View className="flex-row justify-end gap-2 pt-1">
        {commands ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() => setShowCommands(false)}
          >
            <Text>{t("runtimes.restart.back")}</Text>
          </Button>
        ) : null}
        <Button
          size="sm"
          disabled={!valid}
          onPress={() => (commands ? onClose() : setShowCommands(true))}
        >
          <Text>
            {commands
              ? t("runtimes.restart.close")
              : t("runtimes.restart.commands")}
          </Text>
        </Button>
      </View>
    </>
  );
}

function CopyableCommand({ value }: { value: string }) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // keep command selectable below
    }
  };

  return (
    <View className="flex-row items-center gap-2 rounded-lg border border-border bg-secondary/50 px-2.5 py-2">
      <Text
        selectable
        className="flex-1 font-mono text-micro text-foreground"
      >
        {value}
      </Text>
      <Pressable
        onPress={() => void handleCopy()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("runtimes.restart.copy", { command: value })}
      >
        <Ionicons
          name={copied ? "checkmark" : "copy-outline"}
          size={16}
          color={copied ? theme.success : theme.mutedForeground}
        />
      </Pressable>
    </View>
  );
}

function RestartResultBody({
  operation,
  onClose,
}: {
  operation: RuntimeRestartOperation;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const result = operation.registration;
  const profileLabel =
    operation.source.profile || t("runtimes.restart.default");

  return (
    <>
      <Text className="text-title-sm font-semibold text-foreground">
        {t("runtimes.restart.result")}
      </Text>
      <Text className="text-caption text-muted-foreground">
        {`${profileLabel} · PID ${operation.source.pid} → ${operation.successor?.pid ?? "?"}`}
      </Text>
      {result ? (
        <View className="gap-1.5">
          <Text className="text-caption text-foreground">
            {t("runtimes.restart.done", { total: result.registered })}
          </Text>
          {result.incomplete ? (
            <Text className="text-caption text-warning">
              {t("runtimes.restart.incomplete")}
            </Text>
          ) : null}
          {result.failed.length > 0 ? (
            <Text className="text-caption text-destructive">
              {t("runtimes.restart.failed", { names: result.failed.join(", ") })}
            </Text>
          ) : null}
          {result.fallback.length > 0 ? (
            <Text className="text-caption text-warning">
              {t("runtimes.restart.fallback", {
                names: result.fallback.join(", "),
              })}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text className="text-caption text-muted-foreground">
        {t("runtimes.restart.verify")}
      </Text>
      <View className="flex-row justify-end pt-1">
        <Button size="sm" onPress={onClose}>
          <Text>{t("runtimes.restart.close")}</Text>
        </Button>
      </View>
    </>
  );
}
