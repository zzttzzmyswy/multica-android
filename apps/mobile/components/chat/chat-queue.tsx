/**
 * Chat 任务队列卡 —— 贴 composer 上沿，展示排队中的任务（对齐 web
 * `chat-inline-queue.tsx` / MUL-11734）：
 *   - 单并发 ref 锁，防快速连点触发重叠的编辑 / 调序 / Steer / 移除 / 清空
 *   - 支持就地展开行内输入框直接编辑保存（`PATCH .../queued-tasks/:taskId`，
 *     不覆盖主 Composer 草稿），且任务在编辑期间被认领或移除时自动清理失效态
 *   - 保留「退回输入框编辑 / 立即发送（Steer）/ 移除 / 全部清空」
 *   - 多于 1 条持久化队列项时支持「上移 / 下移」调用服务端调序
 *   - 队列项顶部渲染 `quoted_message` 单行引用摘要（可点击跳转原消息）
 *   - 队列超过 3 条时默认折叠并显示「展开其余 N 条 / 收起」
 */
import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  ChatPendingTask,
  ChatQueuedTask,
  ChatWakeup,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { IconButton } from "@/components/ui/icon-button";
import { QuotedMessageLine } from "@/components/chat/chat-quote";
import { useTranslation } from "@/lib/i18n/react";
import {
  canReorderQueuedTasks,
  canSteer,
  isOptimisticQueuedTask,
  queueEditDraftText,
  queueRows,
  sliceVisibleQueuedTasks,
} from "@/lib/chat-queue";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

interface Props {
  pendingTask: ChatPendingTask | null | undefined;
  wakeups?: readonly ChatWakeup[];
  agentName?: string;
  onSendNow: (task: ChatQueuedTask) => Promise<void>;
  /** Pull queued task back into the main composer (legacy edit flow). */
  onEdit: (task: ChatQueuedTask) => Promise<void>;
  /** Server-authoritative in-place content update without touching composer draft. */
  onUpdate?: (task: ChatQueuedTask, content: string) => Promise<boolean>;
  /** Server-authoritative adjacent reorder (move up / move down). */
  onMove?: (task: ChatQueuedTask, direction: "up" | "down") => Promise<void>;
  onRemove: (task: ChatQueuedTask) => Promise<void>;
  onClear: () => Promise<void>;
  onJumpToQuotedMessage?: (messageId: string) => void;
}

export function ChatQueue({
  pendingTask,
  wakeups,
  agentName,
  onSendNow,
  onEdit,
  onUpdate,
  onMove,
  onRemove,
  onClear,
  onJumpToQuotedMessage,
}: Props) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const palette = useThemePalette();
  const mutedColor = palette.mutedForeground;
  const tasks = queueRows(pendingTask);
  const steerable = canSteer(pendingTask);
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [inlineEditing, setInlineEditing] = useState<{
    taskId: string;
    draft: string;
  } | null>(null);
  const inFlight = useRef(false);

  // Drop stale inline editing cleanly if the edited task was claimed or removed.
  const activeInlineEdit =
    inlineEditing && tasks.some((task) => task.task_id === inlineEditing.taskId)
      ? inlineEditing
      : null;

  const collapseSlice = useMemo(
    () =>
      sliceVisibleQueuedTasks(
        tasks,
        expanded,
        activeInlineEdit?.taskId ?? null,
      ),
    [tasks, expanded, activeInlineEdit?.taskId],
  );

  if (tasks.length === 0) return null;

  const showReorder = Boolean(onMove && canReorderQueuedTasks(tasks));

  const run = async (key: string, action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    try {
      await action();
    } catch {
      Alert.alert(t("chat.queue.actionFailed"));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const commitInlineEdit = async (task: ChatQueuedTask) => {
    if (
      !onUpdate ||
      !activeInlineEdit ||
      activeInlineEdit.taskId !== task.task_id
    ) {
      return;
    }
    const nextContent = activeInlineEdit.draft;
    if (!nextContent.trim()) return;
    if (nextContent === (task.content ?? "")) {
      setInlineEditing(null);
      return;
    }
    await run(`save:${task.task_id}`, async () => {
      const ok = await onUpdate(task, nextContent);
      if (ok) setInlineEditing(null);
    });
  };

  const rowLabel = (task: ChatQueuedTask) => {
    if (task.wakeup_id) {
      const title = wakeups?.find((w) => w.id === task.wakeup_id)?.title;
      return title
        ? t("chat.wakeup.queueLabel", { title })
        : t("chat.wakeup.queueFallback");
    }
    return queueEditDraftText(task) ?? t("chat.queue.fallback");
  };

  return (
    // Rounded top corners only — the bottom edge tucks behind the next card
    // (the composer), so a full radius looks detached.
    <View className="mx-3 mb-[-6] rounded-t-xl border border-b-0 border-border bg-card px-3 pb-2">
      <View className="flex-row items-center gap-2">
        <Ionicons name="albums-outline" size={16} color={mutedColor} />
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: busy !== null }}
          className="min-w-0 flex-1 text-caption font-semibold text-foreground"
        >
          {t("chat.queue.title", { count: tasks.length })}
        </Text>
        {busy !== null ? (
          <ActivityIndicator
            size="small"
            color={palette.primary}
            accessibilityLabel={t("chat.queue.working")}
          />
        ) : null}
        <IconButton
          name="close"
          iconSize={17}
          className="size-10 shrink-0 rounded-xl"
          disabled={busy !== null || Boolean(activeInlineEdit)}
          accessibilityLabel={t("chat.queue.clear")}
          onPress={() => void run("clear", onClear)}
        />
      </View>

      <ScrollView
        style={{
          maxHeight: Math.max(112, Math.min(264, Math.floor(height * 0.34))),
        }}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        {collapseSlice.visibleTasks.map((task, idx) => {
          const isOptimistic = isOptimisticQueuedTask(task);
          const isEditingThis = activeInlineEdit?.taskId === task.task_id;
          const otherEditing = Boolean(activeInlineEdit && !isEditingThis);
          const actionsDisabled =
            busy !== null || isOptimistic || otherEditing;
          const prevTask = idx > 0 ? tasks[idx - 1] : undefined;
          const nextTask = idx < tasks.length - 1 ? tasks[idx + 1] : undefined;
          const canMoveUp =
            !actionsDisabled &&
            Boolean(prevTask && !isOptimisticQueuedTask(prevTask));
          const canMoveDown =
            !actionsDisabled &&
            Boolean(nextTask && !isOptimisticQueuedTask(nextTask));
          const rowText = rowLabel(task);

          return (
            <View
              key={task.task_id}
              className={cn(
                "gap-1.5 border-t border-border px-1 py-2",
                isEditingThis && "rounded-lg bg-brand/5",
              )}
            >
              {task.quoted_message ? (
                <QuotedMessageLine
                  quoted={task.quoted_message}
                  agentName={agentName}
                  onJump={onJumpToQuotedMessage}
                  align="start"
                />
              ) : null}

              {isEditingThis ? (
                <View className="gap-2">
                  <TextInput
                    value={activeInlineEdit.draft}
                    onChangeText={(next) =>
                      setInlineEditing({ taskId: task.task_id, draft: next })
                    }
                    editable={busy === null}
                    multiline
                    autoFocus
                    placeholder={t("chat.queue.editPlaceholder")}
                    placeholderTextColor={mutedColor}
                    accessibilityLabel={t("chat.queue.edit")}
                    className="min-h-11 rounded-xl border border-brand/50 bg-background px-3 py-2 text-body text-foreground"
                  />
                  <View className="flex-row items-center justify-end gap-1.5">
                    <Pressable
                      onPress={() => setInlineEditing(null)}
                      disabled={busy !== null}
                      accessibilityRole="button"
                      className="min-h-8 items-center justify-center rounded-lg px-2.5 py-1 active:bg-secondary"
                    >
                      <Text className="text-caption font-medium text-muted-foreground">
                        {t("chat.queue.cancelEdit")}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void commitInlineEdit(task)}
                      disabled={
                        busy !== null ||
                        activeInlineEdit.draft.trim().length === 0
                      }
                      accessibilityRole="button"
                      className={cn(
                        "min-h-8 flex-row items-center gap-1 rounded-lg bg-primary px-3 py-1 active:opacity-80",
                        (busy !== null ||
                          activeInlineEdit.draft.trim().length === 0) &&
                          "opacity-45",
                      )}
                    >
                      <Ionicons
                        name="checkmark"
                        size={14}
                        color={palette.primaryForeground}
                      />
                      <Text className="text-caption font-semibold text-primary-foreground">
                        {t("chat.queue.saveEdit")}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <>
                  <Text
                    numberOfLines={2}
                    accessibilityLabel={rowText}
                    className="text-body text-foreground"
                  >
                    {rowText}
                  </Text>
                  <View className="flex-row flex-wrap items-center justify-between gap-1">
                    <Text className="text-micro text-muted-foreground tabular-nums">
                      {tasks.length > 1
                        ? `${t("chat.queue.queuedBadge")} · #${idx + 1}`
                        : t("chat.queue.queuedBadge")}
                    </Text>
                    {!isOptimistic ? (
                      <View className="flex-row flex-wrap items-center">
                        {showReorder ? (
                          <>
                            <IconButton
                              name="arrow-up"
                              iconSize={15}
                              className="size-9 rounded-lg"
                              disabled={!canMoveUp}
                              accessibilityLabel={t("chat.queue.moveUp")}
                              onPress={() =>
                                void run(`up:${task.task_id}`, () =>
                                  onMove!(task, "up"),
                                )
                              }
                            />
                            <IconButton
                              name="arrow-down"
                              iconSize={15}
                              className="size-9 rounded-lg"
                              disabled={!canMoveDown}
                              accessibilityLabel={t("chat.queue.moveDown")}
                              onPress={() =>
                                void run(`down:${task.task_id}`, () =>
                                  onMove!(task, "down"),
                                )
                              }
                            />
                          </>
                        ) : null}
                        <IconButton
                          name="play"
                          iconSize={15}
                          className="size-9 rounded-lg"
                          disabled={actionsDisabled || !steerable}
                          accessibilityLabel={t("chat.queue.steer")}
                          accessibilityHint={
                            !steerable
                              ? t("chat.queue.steerUnavailable")
                              : undefined
                          }
                          onPress={() =>
                            void run(`send:${task.task_id}`, () =>
                              onSendNow(task),
                            )
                          }
                        />
                        {!task.wakeup_id ? (
                          <IconButton
                            name="create-outline"
                            iconSize={16}
                            className="size-9 rounded-lg"
                            disabled={actionsDisabled}
                            accessibilityLabel={t("chat.queue.edit")}
                            onPress={() => {
                              if (onUpdate) {
                                setInlineEditing({
                                  taskId: task.task_id,
                                  draft: task.content ?? "",
                                });
                              } else {
                                void run(`edit:${task.task_id}`, () =>
                                  onEdit(task),
                                );
                              }
                            }}
                          />
                        ) : null}
                        {!task.wakeup_id && onUpdate ? (
                          <IconButton
                            name="return-down-back-outline"
                            iconSize={16}
                            className="size-9 rounded-lg"
                            disabled={actionsDisabled}
                            accessibilityLabel={t("chat.queue.returnToComposer")}
                            onPress={() =>
                              void run(`edit:${task.task_id}`, () =>
                                onEdit(task),
                              )
                            }
                          />
                        ) : null}
                        <IconButton
                          name="trash-bin-outline"
                          iconSize={16}
                          className="size-9 rounded-lg"
                          disabled={actionsDisabled}
                          accessibilityLabel={t("chat.queue.remove")}
                          onPress={() =>
                            void run(`remove:${task.task_id}`, () =>
                              onRemove(task),
                            )
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                </>
              )}
            </View>
          );
        })}
      </ScrollView>

      {collapseSlice.hasOverflow ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          className="mt-1 items-center justify-center rounded-lg border-t border-border py-1.5 active:bg-secondary"
        >
          <Text className="text-caption font-medium text-muted-foreground">
            {collapseSlice.isCollapsed
              ? t("chat.queue.showMore", { count: collapseSlice.hiddenCount })
              : t("chat.queue.showLess")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
