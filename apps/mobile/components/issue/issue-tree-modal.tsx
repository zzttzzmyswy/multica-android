/**
 * Full-screen interactive Task Tree modal (`GET /api/issues/{id}/tree`).
 *
 * Aligns with v0.17.4-myswy.1 `packages/views/issues/components/issue-tree-dialog.tsx`
 * while adapting ergonomics and performance for Android:
 *   - Lazy fetch: query runs ONLY while `visible === true` (zero cost on
 *     issue-detail initial paint)
 *   - Two seamlessly switchable modes:
 *       1. Visual Tree Canvas (`react-native-svg` Bezier edges + Reanimated/RNGH
 *          60fps UI-thread pan & pinch zoom + zoom `- / + / fit` toolbar +
 *          per-branch collapse/expand chips + current node & ancestor path glow)
 *       2. Compact Outline List (`FlashList` with depth guides for comfortable
 *          one-handed browsing of very wide/deep trees)
 *   - Clear truncation banner when the server hits max depth (20) or max nodes
 *     (1,000), loading skeleton, 404 graceful unsupported notice, and error retry
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { G, Path } from "react-native-svg";
import { FlashList } from "@shopify/flash-list";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { IssueStatusCategory } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { StatusIcon } from "@/components/ui/status-icon";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ApiError } from "@/data/api";
import { issueTreeOptions } from "@/data/queries/issues";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useActorLookup } from "@/data/use-actor-name";
import { useStatusLabel } from "@/lib/status-options";
import {
  buildIssueTreeModel,
  clampTreeZoom,
  computeDefaultCollapsedIds,
  computeFitZoom,
  flattenIssueTreeOutline,
  getTreeLayoutMetrics,
  INITIAL_FIT_MIN_ZOOM,
  layoutIssueTree,
  MAX_TREE_ZOOM,
  MIN_TREE_ZOOM,
  TREE_ZOOM_STEP,
  type LayoutTreeNode,
  type OutlineTreeItem,
  type TreeLayoutMetrics,
} from "@/lib/issue-tree-layout";
import { useTranslation } from "@/lib/i18n/react";
import {
  motionDuration,
  useReducedMotion,
  useThemePalette,
} from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

type TreeViewMode = "canvas" | "outline";

export interface IssueTreeModalProps {
  visible: boolean;
  wsId: string | null;
  wsSlug: string | undefined;
  issueId: string;
  rootIdentifierHint?: string | null;
  onClose: () => void;
}

export function IssueTreeModal(props: IssueTreeModalProps) {
  if (!props.visible) return null;
  return <IssueTreeModalContent {...props} />;
}

function IssueTreeModalContent({
  visible,
  wsId,
  wsSlug,
  issueId,
  rootIdentifierHint,
  onClose,
}: IssueTreeModalProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const palette = useThemePalette();
  const reducedMotion = useReducedMotion();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const statusCatalog = useIssueStatuses(wsId);
  const statusLabelOf = useStatusLabel(wsId);
  const { getName } = useActorLookup();

  const [viewMode, setViewMode] = useState<TreeViewMode>("canvas");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [zoomPct, setZoomPct] = useState(100);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });

  const metrics = useMemo(
    () => getTreeLayoutMetrics(winWidth, winHeight),
    [winWidth, winHeight],
  );

  const { data, isLoading, isError, isFetching, error, refetch } = useQuery({
    ...issueTreeOptions(wsId, issueId),
    enabled: visible && Boolean(wsId && issueId),
  });

  const isUnsupported404 =
    isError && error instanceof ApiError && error.status === 404;

  const model = useMemo(
    () => (data ? buildIssueTreeModel(data) : null),
    [data],
  );

  const layout = useMemo(
    () => (model ? layoutIssueTree(model.root, collapsedIds, metrics) : null),
    [model, collapsedIds, metrics],
  );

  const outlineItems = useMemo(
    () => (model ? flattenIssueTreeOutline(model.root, collapsedIds) : []),
    [model, collapsedIds],
  );

  // Reanimated pan/zoom transform state for silky UI-thread gestures on Android.
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  const pinchStartScale = useSharedValue(1);

  const initializedRef = useRef<string | null>(null);

  const centerOnNode = useCallback(
    (
      targetX: number,
      targetY: number,
      targetScale: number,
      cw: number,
      ch: number,
      animate: boolean,
    ) => {
      const nextTx = cw / 2 - (targetX + metrics.nodeWidth / 2) * targetScale;
      const nextTy = ch / 2 - (targetY + metrics.nodeHeight / 2) * targetScale;
      if (animate) {
        const dur = motionDuration(180, reducedMotion);
        scale.value = withTiming(targetScale, { duration: dur });
        tx.value = withTiming(nextTx, { duration: dur });
        ty.value = withTiming(nextTy, { duration: dur });
      } else {
        scale.value = targetScale;
        tx.value = nextTx;
        ty.value = nextTy;
      }
      setZoomPct(Math.round(targetScale * 100));
    },
    [metrics.nodeWidth, metrics.nodeHeight, reducedMotion, scale, tx, ty],
  );

  const fitCanvasToTree = useCallback(
    (
      treeWidth: number,
      treeHeight: number,
      cw: number,
      ch: number,
      minZoom: number,
      animate: boolean,
    ) => {
      const fit = computeFitZoom(cw, ch, treeWidth, treeHeight, minZoom, 1);
      const nextTx = (cw - treeWidth * fit) / 2;
      const nextTy = (ch - treeHeight * fit) / 2;
      if (animate) {
        const dur = motionDuration(180, reducedMotion);
        scale.value = withTiming(fit, { duration: dur });
        tx.value = withTiming(nextTx, { duration: dur });
        ty.value = withTiming(nextTy, { duration: dur });
      } else {
        scale.value = fit;
        tx.value = nextTx;
        ty.value = nextTy;
      }
      setZoomPct(Math.round(fit * 100));
    },
    [reducedMotion, scale, tx, ty],
  );

  // Reset state when modal closes so re-opening starts fresh.
  useEffect(() => {
    if (!visible) {
      initializedRef.current = null;
      setDismissedNotice(false);
    }
  }, [visible]);

  // Initialize collapse set and center on the current node once tree data + canvas size settle.
  useEffect(() => {
    if (!visible || !model) return;
    const cw = canvasSize.width || winWidth;
    const ch = canvasSize.height || Math.max(320, winHeight - 180);
    const key = `${issueId}:${data?.nodes.length ?? 0}:${cw}x${ch}`;
    if (initializedRef.current === key) return;
    initializedRef.current = key;

    const defaults = computeDefaultCollapsedIds(model);
    setCollapsedIds(defaults);
    const initialLayout = layoutIssueTree(model.root, defaults, metrics);
    const initialZoom = computeFitZoom(
      cw,
      ch,
      initialLayout.width,
      initialLayout.height,
      INITIAL_FIT_MIN_ZOOM,
      1,
    );
    if (initialLayout.currentNode) {
      centerOnNode(
        initialLayout.currentNode.x,
        initialLayout.currentNode.y,
        initialZoom,
        cw,
        ch,
        false,
      );
    } else {
      fitCanvasToTree(
        initialLayout.width,
        initialLayout.height,
        cw,
        ch,
        INITIAL_FIT_MIN_ZOOM,
        false,
      );
    }
  }, [
    visible,
    issueId,
    data,
    model,
    metrics,
    canvasSize.width,
    canvasSize.height,
    winWidth,
    winHeight,
    centerOnNode,
    fitCanvasToTree,
  ]);

  const handleToggleCollapse = useCallback((nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      onClose();
      if (nodeId !== issueId && wsSlug) {
        router.push(`/${wsSlug}/issue/${nodeId}`);
      }
    },
    [issueId, wsSlug, onClose],
  );

  const applyZoomDelta = useCallback(
    (delta: number) => {
      const cw = canvasSize.width || winWidth;
      const ch = canvasSize.height || Math.max(320, winHeight - 180);
      const cur = scale.value;
      const next = clampTreeZoom(cur + delta, MIN_TREE_ZOOM, MAX_TREE_ZOOM);
      if (next === cur) return;
      const worldX = (cw / 2 - tx.value) / cur;
      const worldY = (ch / 2 - ty.value) / cur;
      const dur = motionDuration(140, reducedMotion);
      scale.value = withTiming(next, { duration: dur });
      tx.value = withTiming(cw / 2 - worldX * next, { duration: dur });
      ty.value = withTiming(ch / 2 - worldY * next, { duration: dur });
      setZoomPct(Math.round(next * 100));
    },
    [
      canvasSize.width,
      canvasSize.height,
      winWidth,
      winHeight,
      reducedMotion,
      scale,
      tx,
      ty,
    ],
  );

  const handleFitView = useCallback(() => {
    if (!layout) return;
    const cw = canvasSize.width || winWidth;
    const ch = canvasSize.height || Math.max(320, winHeight - 180);
    fitCanvasToTree(layout.width, layout.height, cw, ch, MIN_TREE_ZOOM, true);
  }, [layout, canvasSize.width, canvasSize.height, winWidth, winHeight, fitCanvasToTree]);

  const handleFocusCurrent = useCallback(() => {
    if (!layout?.currentNode) return;
    const cw = canvasSize.width || winWidth;
    const ch = canvasSize.height || Math.max(320, winHeight - 180);
    centerOnNode(
      layout.currentNode.x,
      layout.currentNode.y,
      Math.max(scale.value, 0.85),
      cw,
      ch,
      true,
    );
  }, [layout, canvasSize.width, canvasSize.height, winWidth, winHeight, scale, centerOnNode]);

  const onCanvasLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCanvasSize((prev) =>
      Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
        ? prev
        : { width, height },
    );
  }, []);

  const updateZoomPct = useCallback((nextScale: number) => {
    setZoomPct(Math.round(nextScale * 100));
  }, []);

  const canvasGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(4)
      .onStart(() => {
        panStartX.value = tx.value;
        panStartY.value = ty.value;
      })
      .onUpdate((e) => {
        tx.value = panStartX.value + e.translationX;
        ty.value = panStartY.value + e.translationY;
      });

    const pinch = Gesture.Pinch()
      .onStart(() => {
        pinchStartScale.value = scale.value;
      })
      .onUpdate((e) => {
        const clamped = Math.min(
          MAX_TREE_ZOOM,
          Math.max(MIN_TREE_ZOOM, pinchStartScale.value * e.scale),
        );
        scale.value = clamped;
      })
      .onEnd(() => {
        runOnJS(updateZoomPct)(scale.value);
      });

    return Gesture.Simultaneous(pan, pinch);
  }, [panStartX, panStartY, pinchStartScale, scale, tx, ty, updateZoomPct]);

  const stageAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  const rootIdentifier = model?.root.data.identifier ?? rootIdentifierHint ?? "";
  const showLoading = isLoading || (isFetching && !model && !isError);
  const showError = isError && !isFetching;

  const summaryText = showLoading
    ? t("issueTree.loadingShort")
    : showError
      ? t("issueTree.failedShort")
      : layout
        ? t("issueTree.summary", {
            nodes: layout.visibleCount,
            levels: layout.maxDepth + 1,
          })
        : "";

  const truncationText = data?.truncated
    ? data.truncated_reason === "depth"
      ? t("issueTree.truncatedDepth", { depth: data.max_depth ?? 20 })
      : t("issueTree.truncatedNodes", { count: data.nodes.length })
    : null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View
          className="flex-1 bg-background"
          style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
        >
          {/* Header */}
          <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
            <View className="size-8 rounded-lg bg-secondary items-center justify-center">
              <Ionicons
                name="git-network-outline"
                size={16}
                color={palette.foreground}
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text
                numberOfLines={1}
                className="text-title-sm font-semibold text-foreground"
              >
                {rootIdentifier
                  ? t("issueTree.titleWithRoot", { identifier: rootIdentifier })
                  : t("issueTree.title")}
              </Text>
              {summaryText ? (
                <Text
                  numberOfLines={1}
                  className="text-caption text-muted-foreground"
                >
                  {summaryText}
                </Text>
              ) : null}
            </View>
            {/* Mode switch: Canvas vs Compact Outline */}
            {model && !showLoading && !showError ? (
              <View className="flex-row items-center rounded-lg border border-border bg-secondary/60 p-0.5">
                <Pressable
                  onPress={() => setViewMode("canvas")}
                  accessibilityRole="button"
                  accessibilityState={{ selected: viewMode === "canvas" }}
                  accessibilityLabel={t("issueTree.modeCanvas")}
                  className={cn(
                    "rounded-md px-2 py-1",
                    viewMode === "canvas" && "bg-background",
                  )}
                >
                  <Ionicons
                    name="git-network-outline"
                    size={15}
                    color={
                      viewMode === "canvas"
                        ? palette.foreground
                        : palette.mutedForeground
                    }
                  />
                </Pressable>
                <Pressable
                  onPress={() => setViewMode("outline")}
                  accessibilityRole="button"
                  accessibilityState={{ selected: viewMode === "outline" }}
                  accessibilityLabel={t("issueTree.modeOutline")}
                  className={cn(
                    "rounded-md px-2 py-1",
                    viewMode === "outline" && "bg-background",
                  )}
                >
                  <Ionicons
                    name="list-outline"
                    size={15}
                    color={
                      viewMode === "outline"
                        ? palette.foreground
                        : palette.mutedForeground
                    }
                  />
                </Pressable>
              </View>
            ) : null}
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("a11y.close")}
              className="rounded-md p-1 active:opacity-70"
            >
              <Ionicons name="close" size={22} color={palette.mutedForeground} />
            </Pressable>
          </View>

          {/* Truncation warning */}
          {truncationText && !dismissedNotice ? (
            <View className="mx-4 mt-2.5 flex-row items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2">
              <Ionicons
                name="alert-circle-outline"
                size={16}
                color={palette.warning}
              />
              <Text className="flex-1 text-caption text-foreground">
                {truncationText}
              </Text>
              <Pressable
                onPress={() => setDismissedNotice(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t("a11y.close")}
              >
                <Ionicons
                  name="close"
                  size={15}
                  color={palette.mutedForeground}
                />
              </Pressable>
            </View>
          ) : null}

          {/* Body */}
          {showLoading ? (
            <TreeSkeleton />
          ) : showError ? (
            <View className="flex-1 items-center justify-center gap-3 px-8">
              <Ionicons
                name="alert-circle-outline"
                size={28}
                color={
                  isUnsupported404 ? palette.mutedForeground : palette.destructive
                }
              />
              <Text className="text-center text-body text-muted-foreground">
                {isUnsupported404
                  ? t("issueTree.unsupported")
                  : t("issueTree.loadError")}
              </Text>
              {!isUnsupported404 ? (
                <Button variant="outline" size="sm" onPress={() => void refetch()}>
                  <Text>{t("issue.retry")}</Text>
                </Button>
              ) : null}
            </View>
          ) : !model || !layout ? (
            <View className="flex-1 items-center justify-center px-8">
              <Text className="text-center text-body text-muted-foreground">
                {t("issueTree.empty")}
              </Text>
            </View>
          ) : viewMode === "outline" ? (
            <FlashList
              data={outlineItems}
              keyExtractor={(item) => item.model.data.id}
              contentContainerStyle={{ paddingVertical: 8 }}
              renderItem={({ item }) => (
                <OutlineNodeRow
                  item={item}
                  statusCatalog={statusCatalog}
                  statusLabelOf={statusLabelOf}
                  onSelect={handleSelectNode}
                  onToggleCollapse={handleToggleCollapse}
                />
              )}
            />
          ) : (
            <View
              className="flex-1 overflow-hidden bg-muted/20"
              onLayout={onCanvasLayout}
            >
              <GestureDetector gesture={canvasGesture}>
                <View className="flex-1">
                  <Animated.View
                    style={[
                      {
                        width: layout.width,
                        height: layout.height,
                        transformOrigin: "left top",
                      },
                      stageAnimatedStyle,
                    ]}
                  >
                    <Svg
                      width={layout.width}
                      height={layout.height}
                      style={{ position: "absolute", left: 0, top: 0 }}
                    >
                      <G
                        opacity={0.22}
                        fill="none"
                        stroke={palette.foreground}
                        strokeWidth={1.5}
                        strokeLinecap="round"
                      >
                        {layout.edges
                          .filter((e) => !e.onCurrentPath)
                          .map((edge) => (
                            <Path key={edge.id} d={edge.pathD} />
                          ))}
                      </G>
                      <G
                        opacity={0.75}
                        fill="none"
                        stroke={palette.primary}
                        strokeWidth={2}
                        strokeLinecap="round"
                      >
                        {layout.edges
                          .filter((e) => e.onCurrentPath)
                          .map((edge) => (
                            <Path key={edge.id} d={edge.pathD} />
                          ))}
                      </G>
                    </Svg>

                    {layout.nodes.map((layoutNode) => {
                      const node = layoutNode.model.data;
                      const entry = statusCatalog.entryOf(node.status);
                      const category =
                        (node.status_category as IssueStatusCategory | undefined) ??
                        statusCatalog.categoryOf(node.status);
                      const assigneeName =
                        node.assignee_type && node.assignee_id
                          ? getName(node.assignee_type, node.assignee_id)
                          : null;
                      return (
                        <CanvasTreeNodeCard
                          key={node.id}
                          layoutNode={layoutNode}
                          metrics={metrics}
                          statusCategory={category}
                          statusColor={
                            entry?.is_system
                              ? undefined
                              : (entry?.color ?? undefined)
                          }
                          statusLabel={statusLabelOf(node.status)}
                          assigneeName={assigneeName}
                          currentBadgeLabel={t("issueTree.currentBadge")}
                          onSelect={handleSelectNode}
                          onToggleCollapse={handleToggleCollapse}
                        />
                      );
                    })}
                  </Animated.View>
                </View>
              </GestureDetector>

              {/* Floating zoom / fit / focus toolbar */}
              <View className="absolute bottom-4 self-center flex-row items-center gap-1 rounded-full border border-border bg-card px-2 py-1.5 shadow-sm">
                <Pressable
                  onPress={() => applyZoomDelta(-TREE_ZOOM_STEP)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("issueTree.zoomOut")}
                  className="rounded-full p-1.5 active:bg-secondary"
                >
                  <Ionicons name="remove" size={16} color={palette.foreground} />
                </Pressable>
                <Text className="min-w-11 text-center font-mono text-caption text-foreground tabular-nums">
                  {zoomPct}%
                </Text>
                <Pressable
                  onPress={() => applyZoomDelta(TREE_ZOOM_STEP)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("issueTree.zoomIn")}
                  className="rounded-full p-1.5 active:bg-secondary"
                >
                  <Ionicons name="add" size={16} color={palette.foreground} />
                </Pressable>
                <View className="mx-1 h-4 w-px bg-border" />
                <Pressable
                  onPress={handleFitView}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={t("issueTree.fitView")}
                  className="flex-row items-center gap-1 rounded-full px-2 py-1 active:bg-secondary"
                >
                  <Ionicons
                    name="scan-outline"
                    size={14}
                    color={palette.foreground}
                  />
                  <Text className="text-caption font-medium text-foreground">
                    {t("issueTree.fitView")}
                  </Text>
                </Pressable>
                {layout.currentNode ? (
                  <Pressable
                    onPress={handleFocusCurrent}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t("issueTree.focusCurrent")}
                    className="rounded-full p-1.5 active:bg-secondary"
                  >
                    <Ionicons
                      name="locate-outline"
                      size={16}
                      color={palette.primary}
                    />
                  </Pressable>
                ) : null}
              </View>
            </View>
          )}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const CanvasTreeNodeCard = memo(function CanvasTreeNodeCard({
  layoutNode,
  metrics,
  statusCategory,
  statusColor,
  statusLabel,
  assigneeName,
  currentBadgeLabel,
  onSelect,
  onToggleCollapse,
}: {
  layoutNode: LayoutTreeNode;
  metrics: TreeLayoutMetrics;
  statusCategory: IssueStatusCategory;
  statusColor: string | undefined;
  statusLabel: string;
  assigneeName: string | null;
  currentBadgeLabel: string;
  onSelect: (id: string) => void;
  onToggleCollapse: (id: string) => void;
}) {
  const { model, x, y, collapsed } = layoutNode;
  const node = model.data;
  const hasChildren = model.children.length > 0;

  return (
    <View
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: metrics.nodeWidth,
        height: metrics.nodeHeight,
      }}
    >
      <Pressable
        onPress={() => onSelect(node.id)}
        accessibilityRole="button"
        accessibilityLabel={`${node.identifier} ${node.title}, ${statusLabel}${assigneeName ? `, ${assigneeName}` : ""}`}
        className={cn(
          "h-full w-full rounded-xl bg-card px-2.5 py-2 justify-between active:opacity-80",
          model.isCurrent
            ? "border-2 border-primary bg-primary/5"
            : model.onCurrentPath
              ? "border border-primary/50"
              : "border border-border",
        )}
      >
        <View className="flex-row items-center gap-1.5 min-w-0">
          <StatusIcon
            status={node.status}
            category={statusCategory}
            color={statusColor}
            size={12}
          />
          <Text
            numberOfLines={1}
            className="font-mono text-micro text-muted-foreground shrink"
          >
            {node.identifier}
          </Text>
          <View className="flex-1" />
          {model.isCurrent ? (
            <View className="rounded bg-primary px-1 py-0.5">
              <Text className="font-mono text-micro font-medium text-primary-foreground leading-none">
                {currentBadgeLabel}
              </Text>
            </View>
          ) : null}
          {hasChildren ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                onToggleCollapse(node.id);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityState={{ expanded: !collapsed }}
              className="rounded border border-border bg-secondary px-1.5 py-0.5 active:opacity-70"
            >
              <Text className="font-mono text-micro text-foreground leading-none">
                {collapsed ? `+${model.descendantCount}` : "−"}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <View className="flex-row items-end gap-1.5 min-w-0">
          <Text
            numberOfLines={2}
            className={cn(
              "flex-1 text-caption text-foreground",
              model.isCurrent && "font-semibold",
            )}
          >
            {node.title}
          </Text>
          {node.assignee_type && node.assignee_id ? (
            <ActorAvatar
              type={node.assignee_type}
              id={node.assignee_id}
              size={16}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
});

const OutlineNodeRow = memo(function OutlineNodeRow({
  item,
  statusCatalog,
  statusLabelOf,
  onSelect,
  onToggleCollapse,
}: {
  item: OutlineTreeItem;
  statusCatalog: ReturnType<typeof useIssueStatuses>;
  statusLabelOf: (statusKey: string) => string;
  onSelect: (id: string) => void;
  onToggleCollapse: (id: string) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const { model, depth, collapsed } = item;
  const node = model.data;
  const hasChildren = model.children.length > 0;
  const entry = statusCatalog.entryOf(node.status);
  const category =
    (node.status_category as IssueStatusCategory | undefined) ??
    statusCatalog.categoryOf(node.status);
  // Clamp indent so deep 20-level trees remain readable on narrow phones.
  const indentPx = Math.min(depth, 8) * 16;

  return (
    <View
      className={cn(
        "flex-row items-center gap-2 border-b border-border/50 px-4 py-2.5",
        model.isCurrent && "bg-primary/5",
      )}
      style={{ paddingLeft: 16 + indentPx }}
    >
      {hasChildren ? (
        <Pressable
          onPress={() => onToggleCollapse(node.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded: !collapsed }}
          className="size-6 items-center justify-center rounded active:bg-secondary"
        >
          <Ionicons
            name={collapsed ? "chevron-forward" : "chevron-down"}
            size={14}
            color={palette.mutedForeground}
          />
        </Pressable>
      ) : (
        <View className="size-6 items-center justify-center">
          <View className="size-1.5 rounded-full bg-border" />
        </View>
      )}
      <Pressable
        onPress={() => onSelect(node.id)}
        accessibilityRole="button"
        accessibilityLabel={`${node.identifier} ${node.title}, ${statusLabelOf(node.status)}`}
        className="flex-1 flex-row items-center gap-2 min-w-0 active:opacity-70"
      >
        <StatusIcon
          status={node.status}
          category={category}
          color={entry?.is_system ? undefined : (entry?.color ?? undefined)}
          size={14}
        />
        <Text className="font-mono text-caption text-muted-foreground shrink-0">
          {node.identifier}
        </Text>
        <Text
          numberOfLines={1}
          className={cn(
            "flex-1 text-body text-foreground",
            model.isCurrent && "font-semibold",
          )}
        >
          {node.title}
        </Text>
        {model.isCurrent ? (
          <View className="rounded bg-primary px-1.5 py-0.5 shrink-0">
            <Text className="text-micro font-medium text-primary-foreground">
              {t("issueTree.currentBadge")}
            </Text>
          </View>
        ) : null}
        {collapsed && model.descendantCount > 0 ? (
          <Text className="font-mono text-micro text-muted-foreground shrink-0">
            +{model.descendantCount}
          </Text>
        ) : null}
        {node.assignee_type && node.assignee_id ? (
          <ActorAvatar
            type={node.assignee_type}
            id={node.assignee_id}
            size={18}
          />
        ) : null}
      </Pressable>
    </View>
  );
});

function TreeSkeleton() {
  return (
    <View className="flex-1 items-center justify-center gap-4 px-6">
      <ActivityIndicator />
      <View className="w-48 rounded-xl border border-border bg-card p-3 gap-2">
        <View className="h-2.5 w-16 rounded bg-muted" />
        <View className="h-3 w-36 rounded bg-muted" />
      </View>
      <View className="flex-row gap-3">
        <View className="w-36 rounded-xl border border-border bg-card p-3 gap-2">
          <View className="h-2.5 w-14 rounded bg-muted" />
          <View className="h-3 w-24 rounded bg-muted" />
        </View>
        <View className="w-36 rounded-xl border border-border bg-card p-3 gap-2">
          <View className="h-2.5 w-14 rounded bg-muted" />
          <View className="h-3 w-24 rounded bg-muted" />
        </View>
      </View>
    </View>
  );
}
