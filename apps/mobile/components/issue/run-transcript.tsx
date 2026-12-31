/**
 * Full-screen execution transcript renderer backed by FlashList.
 *
 * Aligns with v0.17.4-myswy.1 `apps/mobile/components/issue/run-transcript.tsx`:
 *   - Pairs `tool_use` and `tool_result` strictly by `(task_id, call_id)`
 *   - Coalesces streaming `text` / `thinking` fragments before secret redaction
 *   - Renders failure/cancellation diagnostics above the timeline
 *   - Clips oversized tool outputs (> 8,000 chars) behind an expand toggle to
 *     protect the Android main thread
 */
import { memo, useMemo, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { AgentTask, TaskMessagePayload } from "@multica/core/types";
import { redactSecrets } from "@multica/core/task-transcript";
import { Text } from "@/components/ui/text";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Markdown } from "@/lib/markdown";
import { useTranslation } from "@/lib/i18n/react";
import {
  buildRunTranscriptEntries,
  clipTranscriptOutput,
  getRunDiagnostics,
  runToolContext,
  type RunTranscriptEntry,
} from "@/lib/run-transcript";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const LIST_CONTENT_STYLE = { paddingHorizontal: 16, paddingVertical: 16 } as const;

export function RunTranscript({
  items,
  task,
  header,
  purgedBanner,
}: {
  items: readonly TaskMessagePayload[];
  task: AgentTask;
  header: ReactElement;
  purgedBanner?: ReactNode;
}) {
  const { t } = useTranslation();
  const timeline = useMemo(
    () => buildRunTranscriptEntries(purgedBanner ? [] : items),
    [items, purgedBanner],
  );
  const diagnostics = useMemo(() => getRunDiagnostics(task, t), [task, t]);

  return (
    <FlashList
      data={timeline}
      keyExtractor={(item, index) => `${item.task_id}-${item.seq}-${index}`}
      renderItem={({ item }) => <TranscriptEntry item={item} />}
      ItemSeparatorComponent={EntrySeparator}
      contentContainerStyle={LIST_CONTENT_STYLE}
      ListHeaderComponent={
        <View className="mb-4 gap-3">
          {header}
          {diagnostics ? (
            <View
              className={`gap-2 rounded-lg border px-3 py-3 ${
                task.status === "failed"
                  ? "border-destructive/30 bg-destructive/5"
                  : "border-border bg-card"
              }`}
            >
              {diagnostics.reasonLabel ? (
                <Text
                  className={`text-body font-medium ${
                    task.status === "failed"
                      ? "text-destructive"
                      : "text-foreground"
                  }`}
                >
                  {diagnostics.reasonLabel}
                </Text>
              ) : null}
              {diagnostics.error ? (
                <View className="gap-1">
                  <Text className="text-caption font-medium text-muted-foreground">
                    {t("runs.transcript.diagnostics")}
                  </Text>
                  <Text selectable className="font-mono text-caption text-foreground">
                    {diagnostics.error}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        purgedBanner ? (
          <View>{purgedBanner}</View>
        ) : diagnostics ? null : (
          <View className="items-center rounded-lg border border-dashed border-border px-4 py-8">
            <Text className="text-body text-muted-foreground">
              {t("runs.transcript.empty")}
            </Text>
          </View>
        )
      }
    />
  );
}

function EntrySeparator() {
  return <View className="h-2" />;
}

const TranscriptEntry = memo(function TranscriptEntry({
  item: entry,
}: {
  item: RunTranscriptEntry;
}) {
  if (entry.kind === "tool") {
    return <ToolEntry call={entry.call} result={entry.result} />;
  }
  const item = entry.message;
  switch (item.type) {
    case "thinking":
      return (
        <EntryCard icon="bulb-outline" labelKey="runs.transcript.thinking" collapsible>
          <Text selectable className="text-body italic text-muted-foreground">
            {item.content || "—"}
          </Text>
        </EntryCard>
      );
    case "error":
      return (
        <EntryCard icon="alert-circle-outline" labelKey="runs.transcript.error" destructive>
          <Text selectable className="text-body text-destructive">
            {item.content || "—"}
          </Text>
        </EntryCard>
      );
    case "text":
    default:
      return (
        <EntryCard icon="chatbubble-ellipses-outline" labelKey="runs.transcript.output">
          {item.content ? (
            <Markdown content={item.content} />
          ) : (
            <Text className="text-body text-muted-foreground">—</Text>
          )}
        </EntryCard>
      );
  }
});

function ToolEntry({
  call,
  result,
}: {
  call?: TaskMessagePayload;
  result?: TaskMessagePayload;
}) {
  const { t } = useTranslation();
  const input = useMemo(
    () =>
      call?.input && Object.keys(call.input).length > 0
        ? redactSecrets(JSON.stringify(call.input, null, 2))
        : "—",
    [call?.input],
  );
  const detail = [
    call?.tool || result?.tool || t("runs.transcript.unknownTool"),
    runToolContext(call),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <EntryCard
      icon={call ? "construct-outline" : "terminal-outline"}
      labelKey={call ? "runs.transcript.toolCall" : "runs.transcript.toolOutput"}
      detail={detail}
      collapsible
    >
      <View className="gap-2">
        {call ? (
          <View className="rounded-md bg-muted px-3 py-2">
            <Text selectable className="font-mono text-caption text-muted-foreground">
              {input}
            </Text>
          </View>
        ) : null}
        {result ? <ToolResultContent item={result} /> : null}
      </View>
    </EntryCard>
  );
}

function ToolResultContent({ item }: { item: TaskMessagePayload }) {
  const { t } = useTranslation();
  const [showFullOutput, setShowFullOutput] = useState(false);
  const { text: shown, clipped } = clipTranscriptOutput(
    item.output,
    showFullOutput,
  );

  return (
    <View className="gap-2">
      <Text className="text-caption font-medium text-muted-foreground">
        {t("runs.transcript.toolOutput")}
      </Text>
      <View className="rounded-md bg-muted px-3 py-2">
        <Text selectable className="font-mono text-caption text-muted-foreground">
          {shown || "—"}
        </Text>
      </View>
      {clipped ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowFullOutput((prev) => !prev)}
          className="py-1 active:opacity-70"
        >
          <Text className="text-body font-medium text-brand">
            {t(
              showFullOutput
                ? "runs.transcript.showLess"
                : "runs.transcript.showFullOutput",
            )}
          </Text>
        </Pressable>
      ) : null}
      {item.output_truncated === true ? (
        <Text className="text-caption text-muted-foreground">
          {t("runs.transcript.truncated")}
        </Text>
      ) : null}
    </View>
  );
}

function EntryCard({
  icon,
  labelKey,
  detail,
  destructive = false,
  collapsible = false,
  children,
}: {
  icon: ComponentProps<typeof Ionicons>["name"];
  labelKey:
    | "runs.transcript.thinking"
    | "runs.transcript.error"
    | "runs.transcript.output"
    | "runs.transcript.toolCall"
    | "runs.transcript.toolOutput";
  detail?: string;
  destructive?: boolean;
  collapsible?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const palette = useThemePalette();
  const className = `rounded-lg border px-3 py-3 ${
    destructive
      ? "border-destructive/30 bg-destructive/5"
      : "border-border bg-card"
  }`;

  const heading = (
    <>
      <Ionicons
        name={icon}
        size={14}
        color={destructive ? palette.destructive : palette.mutedForeground}
      />
      <Text
        numberOfLines={2}
        className={`flex-1 text-caption font-medium ${
          destructive ? "text-destructive" : "text-muted-foreground"
        }`}
      >
        {t(labelKey)}
        {detail ? ` · ${detail}` : ""}
      </Text>
    </>
  );

  if (collapsible) {
    return (
      <Collapsible open={open} onOpenChange={setOpen} className={className}>
        <CollapsibleTrigger className="flex-row items-center gap-2">
          {heading}
          <Ionicons
            name={open ? "chevron-down" : "chevron-forward"}
            size={14}
            color={palette.mutedForeground}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2">{children}</CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <View className={className}>
      <View className="mb-2 flex-row items-center gap-2">{heading}</View>
      {children}
    </View>
  );
}
