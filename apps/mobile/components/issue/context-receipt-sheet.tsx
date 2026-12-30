/**
 * Context receipt trigger button & detail sheet for the run transcript screen
 * (`/[workspace]/issue/[id]/run/[taskId]`).
 *
 * Mirrors `packages/views/common/task-transcript/context-receipt.tsx`:
 *   - Hidden completely when the run has no receipt (older daemon or unlaunched);
 *   - Highlights with a warning indicator when any top-level source has
 *     `load === "not_delivered"`;
 *   - Displays runtime, model, session mode, MCP servers, direct/file byte
 *     breakdowns, and each source row with path, delivery channel, size, hash,
 *     and load evidence status.
 */
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { providerDisplayName } from "@multica/core/runtimes";
import type { ContextReceipt, ContextReceiptSource } from "@multica/core/types";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { Text } from "@/components/ui/text";
import { taskContextReceiptOptions } from "@/data/queries/agents";
import {
  formatReceiptSourcePath,
  loadTone,
  receiptDeliveryBytes,
  receiptWarnings,
  topLevelSources,
} from "@/lib/context-receipt";
import { formatBytes } from "@/lib/format-bytes";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useColorScheme } from "@/lib/use-color-scheme";

type Translate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

export function ContextReceiptButton({
  wsId,
  taskId,
}: {
  wsId: string | null;
  taskId: string;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { isDarkColorScheme } = useColorScheme();
  const [open, setOpen] = useState(false);

  const { data } = useQuery(taskContextReceiptOptions(wsId, taskId));
  const receipt = data?.receipt ?? null;
  if (!receipt) return null;

  const warnings = receiptWarnings(receipt);
  const hasWarnings = warnings.length > 0;
  const warnColor = isDarkColorScheme ? "#fbbf24" : "#d97706";

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t("contextReceipt.title")}
        className={`flex-row items-center gap-1 rounded-md border px-2 py-1.5 active:opacity-70 ${
          hasWarnings
            ? "border-amber-500/40 bg-amber-500/10"
            : "border-border bg-secondary/60"
        }`}
      >
        <Ionicons
          name={hasWarnings ? "warning-outline" : "layers-outline"}
          size={14}
          color={hasWarnings ? warnColor : palette.mutedForeground}
        />
        <Text
          className="text-micro font-medium"
          style={{ color: hasWarnings ? warnColor : palette.foreground }}
        >
          {t("contextReceipt.title")}
        </Text>
      </Pressable>

      <PickerSheet
        title={t("contextReceipt.title")}
        visible={open}
        onClose={() => setOpen(false)}
        fill
      >
        <ContextReceiptContent receipt={receipt} />
      </PickerSheet>
    </>
  );
}

function ContextReceiptContent({ receipt }: { receipt: ContextReceipt }) {
  const { t } = useTranslation();
  const { isDarkColorScheme } = useColorScheme();
  const topLevel = topLevelSources(receipt);
  const bytes = receiptDeliveryBytes(receipt);
  const warnings = receiptWarnings(receipt);

  const okColor = isDarkColorScheme ? "#34d399" : "#059669";
  const warnColor = isDarkColorScheme ? "#fbbf24" : "#d97706";

  const runtimeLabel = [
    receipt.runtime ? providerDisplayName(receipt.runtime) : "",
    receipt.runtime_version,
  ]
    .filter(Boolean)
    .join(" ");

  const sessionText = receipt.resumed_session
    ? t("contextReceipt.sessionResumed")
    : receipt.fresh_retry
      ? t("contextReceipt.sessionFreshRetry")
      : t("contextReceipt.sessionNew");

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="px-4 py-3 gap-4 pb-8"
    >
      <View className="gap-1">
        <Text className="text-caption font-medium text-foreground">
          {t(
            topLevel.length === 1
              ? "contextReceipt.summaryOne"
              : "contextReceipt.summaryOther",
            { count: topLevel.length },
          )}
        </Text>
        <Text className="text-caption text-muted-foreground leading-4">
          {t("contextReceipt.scope")}
        </Text>
      </View>

      {warnings.length > 0 ? (
        <View className="gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
          {warnings.map((s, idx) => (
            <View
              key={`${s.kind}-${s.name ?? ""}-${idx}`}
              className="flex-row items-start gap-2"
            >
              <Ionicons
                name="warning-outline"
                size={14}
                color={warnColor}
                style={{ marginTop: 1 }}
              />
              <Text className="flex-1 text-caption text-foreground">
                {t("contextReceipt.warning", { source: sourceLabel(s, t) })}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="rounded-md border border-border bg-card px-3 py-2.5 gap-2">
        <MetaRow label={t("contextReceipt.runtime")} value={runtimeLabel || "—"} />
        {receipt.model ? (
          <MetaRow label={t("contextReceipt.model")} value={receipt.model} mono />
        ) : null}
        <MetaRow label={t("contextReceipt.session")} value={sessionText} />
        <MetaRow
          label={t("contextReceipt.mcp")}
          value={
            receipt.mcp_servers.length > 0
              ? receipt.mcp_servers.join(", ")
              : t("contextReceipt.mcpNone")
          }
        />
        <MetaRow
          label={t("contextReceipt.direct")}
          value={formatBytes(bytes.direct)}
        />
        <View className="flex-row items-start gap-3">
          <Text className="w-24 text-caption text-muted-foreground shrink-0">
            {t("contextReceipt.files")}
          </Text>
          <View className="flex-1 min-w-0 gap-0.5">
            <Text className="text-caption font-medium text-foreground tabular-nums">
              {formatBytes(bytes.files)}
            </Text>
            <Text className="text-micro text-muted-foreground tabular-nums">
              {t("contextReceipt.instructionFileBytes", {
                size: formatBytes(bytes.instructionFiles),
              })}{" "}
              ·{" "}
              {t("contextReceipt.skillPackageBytes", {
                size: formatBytes(bytes.skillPackages),
              })}
              {bytes.otherFiles > 0
                ? ` · ${t("contextReceipt.otherFileBytes", {
                    size: formatBytes(bytes.otherFiles),
                  })}`
                : ""}
            </Text>
          </View>
        </View>
      </View>

      <View className="rounded-md border border-border bg-card overflow-hidden">
        {receipt.sources.map((s, idx) => {
          const tone = loadTone(s.load);
          const deliveryText = deliveryLabel(s, t);
          const statusInfo = loadStatusLines(s, t);
          return (
            <View
              key={`${s.kind}-${s.name ?? ""}-${idx}`}
              className={`px-3 py-2.5 gap-1 ${
                idx > 0 ? "border-t border-border/60" : ""
              } ${s.parent ? "pl-6 bg-secondary/20" : ""}`}
            >
              <View className="flex-row items-start justify-between gap-2">
                <View className="min-w-0 flex-1">
                  <Text
                    className={`text-caption font-medium ${
                      s.parent ? "text-muted-foreground" : "text-foreground"
                    }`}
                  >
                    {s.parent ? "└ " : ""}
                    {sourceLabel(s, t)}
                  </Text>
                  {s.sha256 ? (
                    <Text className="font-mono text-micro text-muted-foreground">
                      {s.sha256}
                    </Text>
                  ) : null}
                </View>
                <View className="items-end shrink-0">
                  <Text className="text-caption text-foreground tabular-nums">
                    {formatBytes(s.bytes)}
                  </Text>
                  {s.kind === "skill" && s.delivery === "file" ? (
                    <Text className="text-micro text-muted-foreground">
                      {t("contextReceipt.package")}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View className="flex-row items-start justify-between gap-2 pt-0.5">
                <Text
                  className={`flex-1 min-w-0 text-micro ${
                    s.delivery === "file"
                      ? "font-mono text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  {deliveryText}
                </Text>
                <View className="shrink-0 items-end">
                  {s.parent ? (
                    <Text className="text-micro text-muted-foreground">
                      {t("contextReceipt.sameAsBrief")}
                    </Text>
                  ) : (
                    <View className="flex-row items-center gap-1.5">
                      {tone !== "muted" ? (
                        <View
                          className="size-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              tone === "ok" ? okColor : warnColor,
                          }}
                        />
                      ) : null}
                      <View className="items-end">
                        <Text
                          className={`text-micro ${
                            tone === "muted"
                              ? "text-muted-foreground"
                              : "text-foreground font-medium"
                          }`}
                        >
                          {statusInfo.primary}
                        </Text>
                        {statusInfo.secondary ? (
                          <Text className="text-micro text-muted-foreground">
                            {statusInfo.secondary}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  )}
                </View>
              </View>
            </View>
          );
        })}
      </View>

      <Text className="text-micro text-muted-foreground leading-4">
        {t("contextReceipt.footnote")}
      </Text>
    </ScrollView>
  );
}

function MetaRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <View className="flex-row items-start gap-3">
      <Text className="w-24 text-caption text-muted-foreground shrink-0">
        {label}
      </Text>
      <Text
        className={`flex-1 min-w-0 text-caption text-foreground ${
          mono ? "font-mono" : ""
        }`}
      >
        {value}
      </Text>
    </View>
  );
}

function sourceLabel(source: ContextReceiptSource, t: Translate): string {
  switch (source.kind) {
    case "runtime_brief":
      return t("contextReceipt.source.runtimeBrief");
    case "agent_instructions":
      return t("contextReceipt.source.agentInstructions");
    case "project_description":
      return t("contextReceipt.source.projectDescription");
    case "existing_instructions":
      return t("contextReceipt.source.existingInstructions");
    case "task_prompt":
      return t("contextReceipt.source.taskPrompt");
    case "skill":
      return t("contextReceipt.source.skill", { name: source.name ?? "" });
    default:
      return source.name ? `${source.kind}: ${source.name}` : source.kind;
  }
}

function deliveryLabel(source: ContextReceiptSource, t: Translate): string {
  switch (source.delivery) {
    case "file":
      return formatReceiptSourcePath(source) ?? t("contextReceipt.delivery.file");
    case "inline":
      return t("contextReceipt.delivery.inline");
    case "prompt":
      return t("contextReceipt.delivery.prompt");
    case "embedded":
      return t("contextReceipt.delivery.embedded");
    case "none":
      return source.kind === "skill" ? "—" : t("contextReceipt.delivery.none");
    default:
      return source.delivery;
  }
}

function loadStatusLines(
  source: ContextReceiptSource,
  t: Translate,
): { primary: string; secondary?: string } {
  switch (source.load) {
    case "delivered":
      return { primary: t("contextReceipt.load.delivered") };
    case "verified":
      return { primary: t("contextReceipt.load.verified") };
    case "verified_other_version":
    case "unverified": {
      if (
        source.kind === "skill" &&
        source.delivery === "file" &&
        source.load === "unverified"
      ) {
        return { primary: t("contextReceipt.load.written") };
      }
      const evidence =
        source.load === "verified_other_version" && source.verified_version
          ? t("contextReceipt.load.verifiedOtherVersion", {
              version: source.verified_version,
            })
          : t("contextReceipt.load.unverified");
      if (source.delivery !== "file" || source.kind !== "runtime_brief") {
        return { primary: evidence };
      }
      return {
        primary: t("contextReceipt.load.written"),
        secondary: evidence,
      };
    }
    case "not_delivered":
      return { primary: t("contextReceipt.load.notDelivered") };
    default:
      return { primary: source.load };
  }
}
