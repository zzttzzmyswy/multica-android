/**
 * Feishu / Lark companion `lark-cli` readiness & one-tap install components
 * (iteration 333).
 *
 * Mirrors web `packages/views/apps/components/lark-cli-readiness.tsx`:
 *   - `LarkCliReadinessSection`: mounted on Connected Apps → Feishu detail
 *     (`/more/apps/feishu`), showing every local machine's `lark-cli` status
 *     (ready / installing / not installed / failed / offline), one-tap
 *     Install/Retry via `POST /api/runtimes/:id/cli-tools/lark-cli/ensure`,
 *     automatic 5s polling while installing, and copyable manual install command.
 *   - `MachineLarkCliRow`: compact row rendered inside Runtime/Machine detail
 *     cards beneath `UpdateSection` whenever a local daemon reports ready,
 *     installing, or failed `lark-cli` metadata.
 */
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Agent, AppsOverview } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { useEnsureRuntimeCLITool } from "@/data/mutations/runtimes";
import {
  CLI_TOOL_LARK_CLI,
  LARK_CLI_MANUAL_COMMAND,
  buildLarkCliReadinessRows,
  type LarkMachineReadinessRow,
  type RuntimeCLIToolStatus,
} from "@/lib/runtime-cli-tools";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

function formatProgressLabel(
  tool: RuntimeCLIToolStatus | null,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  if (tool?.status === "verifying") {
    return t("apps.larkCli.verifying");
  }
  if (
    tool?.step === "npmmirror" ||
    tool?.step === "github" ||
    tool?.step === "mirror"
  ) {
    return t("apps.larkCli.downloadingMirror", { mirror: tool.step });
  }
  return t("apps.larkCli.preparing");
}

function useInstallTicker(active: boolean, onPoll?: () => void): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
      onPoll?.();
    }, 5_000);
    return () => clearInterval(id);
  }, [active, onPoll]);
  return nowMs;
}

export function LarkCliReadinessSection({
  workspaceId,
  wsSlug,
  overview,
  agents,
  currentUserId,
  isAdmin,
}: {
  workspaceId: string | null;
  wsSlug: string | null;
  overview: AppsOverview;
  agents: readonly Agent[];
  currentUserId: string | null;
  isAdmin: boolean;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const qc = useQueryClient();
  const ensureTool = useEnsureRuntimeCLITool();

  const { data: runtimes = [] } = useQuery(runtimeListOptions(workspaceId));
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedManualKey, setExpandedManualKey] = useState<string | null>(
    null,
  );

  const initialRows = useMemo(
    () =>
      buildLarkCliReadinessRows({
        runtimes,
        agents,
        overview,
        currentUserId,
        isAdmin,
      }),
    [runtimes, agents, overview, currentUserId, isAdmin],
  );

  const hasInstalling = initialRows.some(
    (row) => row.status === "installing" || !!busyKeys[row.key],
  );

  const nowMs = useInstallTicker(hasInstalling, () => {
    if (workspaceId) {
      void qc.invalidateQueries({
        queryKey: runtimeListOptions(workspaceId).queryKey,
      });
    }
  });

  const rows = useMemo(
    () =>
      buildLarkCliReadinessRows({
        runtimes,
        agents,
        overview,
        currentUserId,
        isAdmin,
        nowMs,
      }),
    [runtimes, agents, overview, currentUserId, isAdmin, nowMs],
  );

  if (rows.length === 0) return null;

  const failedRetryable = rows.filter(
    (r) => r.status === "failed" && r.canInstall,
  );
  const anyBusy = rows.some((r) => !!busyKeys[r.key]);

  const triggerInstall = async (row: LarkMachineReadinessRow) => {
    setBusyKeys((prev) => ({ ...prev, [row.key]: true }));
    try {
      await ensureTool.mutateAsync({
        runtimeId: row.runtime.id,
        tool: CLI_TOOL_LARK_CLI,
      });
      Alert.alert(
        t("apps.larkCli.installSentTitle"),
        t("apps.larkCli.installSent", { machine: row.machineName }),
      );
    } catch {
      Alert.alert(t("common.error"), t("apps.larkCli.installFailed"));
    } finally {
      setBusyKeys((prev) => ({ ...prev, [row.key]: false }));
    }
  };

  const copyCommand = async (key: string) => {
    try {
      await Clipboard.setStringAsync(LARK_CLI_MANUAL_COMMAND);
      setCopiedKey(key);
      setTimeout(
        () => setCopiedKey((cur) => (cur === key ? null : cur)),
        1800,
      );
    } catch {
      setExpandedManualKey(key);
    }
  };

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 min-w-0">
          <Text className="text-body font-semibold text-foreground">
            {t("apps.larkCli.sectionTitle")}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {t("apps.larkCli.sectionSubtitle")}
          </Text>
        </View>
        {failedRetryable.length > 1 ? (
          <Button
            size="sm"
            variant="outline"
            disabled={anyBusy}
            onPress={() => {
              for (const row of failedRetryable) {
                void triggerInstall(row);
              }
            }}
          >
            <Text className="text-caption">{t("apps.larkCli.retryAll")}</Text>
          </Button>
        ) : null}
      </View>

      <View className="rounded-2xl border border-border/70 bg-card overflow-hidden divide-y divide-border/60">
        {rows.map((row) => {
          const busy = !!busyKeys[row.key];
          const copied = copiedKey === row.key;
          const showManual =
            row.status === "failed" || expandedManualKey === row.key;

          return (
            <View key={row.key} className="px-3.5 py-3 gap-2">
              <View className="flex-row items-start justify-between gap-2">
                <Pressable
                  onPress={() => {
                    if (wsSlug) {
                      router.push(
                        `/${wsSlug}/more/runtimes/${row.runtime.id}` as never,
                      );
                    }
                  }}
                  className="flex-1 min-w-0 gap-0.5 active:opacity-70"
                >
                  <View className="flex-row items-center gap-1.5 flex-wrap">
                    <Text
                      className="text-body font-medium text-foreground"
                      numberOfLines={1}
                    >
                      {row.machineName}
                    </Text>
                    <StatusPill
                      status={busy ? "installing" : row.status}
                      tool={row.tool}
                    />
                  </View>
                  {row.agentNames.length > 0 ? (
                    <Text
                      className="text-micro text-muted-foreground"
                      numberOfLines={1}
                    >
                      {row.agentNames.join(", ")}
                    </Text>
                  ) : null}
                  {row.tool?.version && row.status === "ready" ? (
                    <Text className="font-mono text-micro text-muted-foreground">
                      {CLI_TOOL_LARK_CLI} {row.tool.version}
                    </Text>
                  ) : null}
                </Pressable>

                <View className="flex-row items-center gap-1.5">
                  {row.canInstall &&
                  (row.status === "not_installed" || row.status === "failed") ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onPress={() => void triggerInstall(row)}
                    >
                      {busy ? (
                        <ActivityIndicator
                          size={12}
                          color={theme.mutedForeground}
                        />
                      ) : (
                        <Ionicons
                          name={
                            row.status === "failed"
                              ? "refresh-outline"
                              : "download-outline"
                          }
                          size={13}
                          color={theme.foreground}
                        />
                      )}
                      <Text className="text-caption">
                        {row.status === "failed"
                          ? t("apps.larkCli.retry")
                          : t("apps.larkCli.install")}
                      </Text>
                    </Button>
                  ) : null}

                  {row.status === "failed" || row.status === "not_installed" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => void copyCommand(row.key)}
                    >
                      <Ionicons
                        name={copied ? "checkmark" : "copy-outline"}
                        size={13}
                        color={copied ? theme.success : theme.mutedForeground}
                      />
                      <Text className="text-caption">
                        {copied
                          ? t("apps.larkCli.copied")
                          : t("apps.larkCli.manualCommand")}
                      </Text>
                    </Button>
                  ) : null}
                </View>
              </View>

              {row.status === "failed" && row.tool?.error ? (
                <Text className="text-micro text-destructive">
                  {row.tool.error}
                </Text>
              ) : null}

              {showManual ? (
                <View className="rounded-lg border border-border bg-secondary/40 px-2.5 py-2 gap-1">
                  <Text className="text-micro text-muted-foreground">
                    {t("apps.larkCli.mirrorHint")}
                  </Text>
                  <Text
                    selectable
                    className="font-mono text-micro text-foreground"
                  >
                    {LARK_CLI_MANUAL_COMMAND}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function StatusPill({
  status,
  tool,
}: {
  status: LarkMachineReadinessRow["status"];
  tool: RuntimeCLIToolStatus | null;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();

  if (status === "ready") {
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5">
        <View className="size-1.5 rounded-full bg-emerald-500" />
        <Text className="text-micro font-medium text-emerald-700 dark:text-emerald-400">
          {t("apps.larkCli.statusReady")}
        </Text>
      </View>
    );
  }
  if (status === "installing") {
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5">
        <ActivityIndicator size={10} color={theme.brand} />
        <Text className="text-micro font-medium text-brand">
          {formatProgressLabel(tool, t)}
        </Text>
      </View>
    );
  }
  if (status === "failed") {
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5">
        <Ionicons name="alert-circle" size={11} color={theme.destructive} />
        <Text className="text-micro font-medium text-destructive">
          {t("apps.larkCli.statusFailed")}
        </Text>
      </View>
    );
  }
  if (status === "offline") {
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-muted px-2 py-0.5">
        <Text className="text-micro text-muted-foreground">
          {t("apps.larkCli.statusOffline")}
        </Text>
      </View>
    );
  }
  return (
    <View className="flex-row items-center gap-1 rounded-full bg-muted px-2 py-0.5">
      <Text className="text-micro text-muted-foreground">
        {t("apps.larkCli.statusNotInstalled")}
      </Text>
    </View>
  );
}

/**
 * Companion `lark-cli` row rendered inside Runtime/Machine detail cards beneath
 * `UpdateSection` whenever the daemon reports ready/installing/failed status.
 */
export function MachineLarkCliRow({
  runtimeId,
  machineName,
  isOnline,
  tool,
}: {
  runtimeId: string | null;
  machineName: string;
  isOnline: boolean;
  tool: RuntimeCLIToolStatus | null;
}) {
  const { t } = useTranslation();
  const ensureTool = useEnsureRuntimeCLITool();
  const [copied, setCopied] = useState(false);

  if (!tool || tool.status === "not_installed") return null;

  const isInProgress =
    ensureTool.isPending ||
    tool.status === "downloading" ||
    tool.status === "verifying";

  const handleInstall = async () => {
    if (!runtimeId) return;
    try {
      await ensureTool.mutateAsync({ runtimeId, tool: CLI_TOOL_LARK_CLI });
      Alert.alert(
        t("apps.larkCli.installSentTitle"),
        t("apps.larkCli.installSent", { machine: machineName }),
      );
    } catch {
      Alert.alert(t("common.error"), t("apps.larkCli.installFailed"));
    }
  };

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(LARK_CLI_MANUAL_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // command is selectable below
    }
  };

  return (
    <View className="mt-3 border-t border-border pt-3 gap-2">
      <View className="flex-row items-center justify-between gap-2 flex-wrap">
        <View className="flex-row items-center gap-1.5 flex-wrap">
          <Text className="font-mono text-caption font-medium text-foreground">
            {CLI_TOOL_LARK_CLI}
          </Text>
          {tool.version ? (
            <Text className="font-mono text-micro text-muted-foreground">
              {tool.version}
            </Text>
          ) : null}
          <StatusPill
            status={
              isInProgress
                ? "installing"
                : tool.status === "ready"
                  ? "ready"
                  : "failed"
            }
            tool={tool}
          />
        </View>

        {tool.status === "failed" ? (
          <View className="flex-row items-center gap-1.5">
            {runtimeId && isOnline ? (
              <Button
                size="sm"
                variant="outline"
                disabled={ensureTool.isPending}
                onPress={() => void handleInstall()}
              >
                <Text className="text-caption">
                  {t("apps.larkCli.retry")}
                </Text>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onPress={() => void handleCopy()}
            >
              <Text className="text-caption">
                {copied
                  ? t("apps.larkCli.copied")
                  : t("apps.larkCli.manualCommand")}
              </Text>
            </Button>
          </View>
        ) : null}
      </View>

      {tool.status === "failed" ? (
        <View className="rounded-lg border border-border bg-secondary/40 px-2.5 py-2 gap-1">
          {tool.error ? (
            <Text className="text-micro text-destructive">{tool.error}</Text>
          ) : null}
          <Text selectable className="font-mono text-micro text-foreground">
            {LARK_CLI_MANUAL_COMMAND}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
