/**
 * Settings -> Multica MCP screen (v0.17.4-myswy.2).
 *
 * Mirrors web `multica-mcp-tab.tsx` + `multica-mcp-logs.tsx`:
 *   - Connect view: Remote MCP endpoint URL with one-tap copy, quick setup
 *     snippets (Generic JSON / Claude Code / Codex / Cursor / CLI), collapsible
 *     static Bearer token generator (rw / ro), and connected OAuth 2.1 grants +
 *     MCP-only static tokens with confirmation revoke.
 *   - Logs view: Scope toggle (Mine / Workspace when server sets
 *     `can_view_workspace`), filter chips (All / Writes / Failed), client filter,
 *     cursor-paginated "Load more", expandable detail cards, and deep-linked
 *     `comment` highlight focus from `CommentMcpBadge`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { McpCallLog } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { getDisplayBaseUrl } from "@/data/server-config";
import { useWorkspaceStore } from "@/data/workspace-store";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { tokenListOptions } from "@/data/queries/tokens";
import {
  mcpCallLogsInfiniteOptions,
  mcpOAuthGrantsOptions,
} from "@/data/queries/multica-mcp";
import {
  useCreateMcpStaticToken,
  useRevokeMcpOAuthGrant,
  useRevokeMcpStaticToken,
} from "@/data/mutations/multica-mcp";
import {
  accessFromMcpScopes,
  buildMcpEndpointUrl,
  buildMcpOAuthSnippet,
  buildMcpStaticTokenSnippet,
  MCP_ACCESS_OPTIONS,
  MCP_CLIENT_TABS,
  MCP_LOG_ALL_CLIENTS,
  MCP_LOG_FILTERS,
  MCP_LOG_SCOPES,
  mcpClientInitials,
  resolveMcpLogTarget,
  scopesForMcpAccess,
  toUnifiedMcpConnections,
  type McpAccess,
  type McpClientTab,
  type McpLogFilter,
  type McpLogScope,
  type McpSettingsView,
  type UnifiedMcpConnection,
} from "@/lib/multica-mcp";
import { formatDateOnlyShort, formatDateTime } from "@/lib/autopilot-format";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

interface ProvisionedStaticToken {
  id: string;
  token: string;
  access: McpAccess;
  workspaceId: string | null;
}

function normalizeParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

function clientTabLabel(
  client: McpClientTab,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (client) {
    case "json":
      return t("multicaMcp.clients.json");
    case "claude":
      return t("multicaMcp.clients.claude");
    case "codex":
      return t("multicaMcp.clients.codex");
    case "cursor":
      return t("multicaMcp.clients.cursor");
    case "cli":
      return t("multicaMcp.clients.cli");
  }
}

function clientHintLabel(
  client: McpClientTab,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (client) {
    case "json":
      return t("multicaMcp.oauthHint.json");
    case "claude":
      return t("multicaMcp.oauthHint.claude");
    case "codex":
      return t("multicaMcp.oauthHint.codex");
    case "cursor":
      return t("multicaMcp.oauthHint.cursor");
    case "cli":
      return t("multicaMcp.cliNote");
  }
}

function accessLabel(
  access: McpAccess,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  return access === "ro"
    ? t("multicaMcp.access.ro")
    : t("multicaMcp.access.rw");
}

function logFilterLabel(
  filter: McpLogFilter,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (filter) {
    case "all":
      return t("multicaMcp.logs.filters.all");
    case "write":
      return t("multicaMcp.logs.filters.write");
    case "failed":
      return t("multicaMcp.logs.filters.failed");
  }
}

function logStatusLabel(
  status: McpCallLog["status"],
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (status) {
    case "ok":
      return t("multicaMcp.logs.status.ok");
    case "denied":
      return t("multicaMcp.logs.status.denied");
    default:
      return t("multicaMcp.logs.status.error");
  }
}

function toolDisplayName(
  toolName: string,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (toolName) {
    case "list_workspaces":
      return t("multicaMcp.logs.tools.list_workspaces");
    case "search":
      return t("multicaMcp.logs.tools.search");
    case "get_project_context":
      return t("multicaMcp.logs.tools.get_project_context");
    case "list_issues":
      return t("multicaMcp.logs.tools.list_issues");
    case "get_issue":
      return t("multicaMcp.logs.tools.get_issue");
    case "list_docs":
      return t("multicaMcp.logs.tools.list_docs");
    case "get_doc":
      return t("multicaMcp.logs.tools.get_doc");
    case "list_agents_and_squads":
      return t("multicaMcp.logs.tools.list_agents_and_squads");
    case "list_members":
      return t("multicaMcp.logs.tools.list_members");
    case "create_issue":
      return t("multicaMcp.logs.tools.create_issue");
    case "update_issue":
      return t("multicaMcp.logs.tools.update_issue");
    case "add_comment":
      return t("multicaMcp.logs.tools.add_comment");
    case "create_doc":
      return t("multicaMcp.logs.tools.create_doc");
    case "edit_doc":
      return t("multicaMcp.logs.tools.edit_doc");
    case "resources/read":
      return t("multicaMcp.logs.tools.resources_read");
    case "resources/list":
      return t("multicaMcp.logs.tools.resources_list");
    default:
      return toolName;
  }
}

export default function MulticaMcpSettingsScreen() {
  const params = useLocalSearchParams<{
    view?: string | string[];
    comment?: string | string[];
  }>();
  const initialView: McpSettingsView =
    normalizeParam(params.view) === "logs" ? "logs" : "connect";
  const paramComment = normalizeParam(params.comment) || null;

  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const workspace = useMemo(
    () => workspaces.find((w) => w.id === wsId) ?? null,
    [workspaces, wsId],
  );

  const [activeView, setActiveView] = useState<McpSettingsView>(initialView);
  const [focusedCommentId, setFocusedCommentId] = useState<string | null>(
    paramComment,
  );

  // Follow fresh route params when a deep-link / comment badge navigates here.
  useEffect(() => {
    const nextView = normalizeParam(params.view);
    const nextComment = normalizeParam(params.comment) || null;
    if (nextView === "logs") setActiveView("logs");
    else if (nextView === "connect") setActiveView("connect");
    if (nextComment !== null) {
      setFocusedCommentId(nextComment);
      setActiveView("logs");
    }
  }, [params.view, params.comment]);

  const grantsQ = useQuery(mcpOAuthGrantsOptions());
  const tokensQ = useQuery(tokenListOptions());

  const connections = useMemo(
    () => toUnifiedMcpConnections(grantsQ.data ?? [], tokensQ.data ?? []),
    [grantsQ.data, tokensQ.data],
  );

  const handleSelectView = (next: McpSettingsView) => {
    setActiveView(next);
    if (next !== "logs") setFocusedCommentId(null);
  };

  return (
    <View className="flex-1 bg-background">
      {/* Sub-view switcher (Connections / Logs) */}
      <View className="border-b border-border/70 px-4 py-3">
        <Text className="text-caption text-muted-foreground mb-2.5">
          {t("multicaMcp.description")}
        </Text>
        <View className="flex-row rounded-xl bg-secondary p-1">
          {(["connect", "logs"] as const).map((tab) => {
            const active = activeView === tab;
            const label =
              tab === "connect"
                ? t("multicaMcp.views.connect")
                : t("multicaMcp.views.logs");
            const count =
              tab === "connect" && !grantsQ.isLoading
                ? connections.length
                : null;
            return (
              <Pressable
                key={tab}
                onPress={() => handleSelectView(tab)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={cn(
                  "flex-1 min-h-10 flex-row items-center justify-center gap-1.5 rounded-lg px-3 py-2",
                  active && "bg-card border border-border/60",
                )}
              >
                <Ionicons
                  name={tab === "connect" ? "link-outline" : "list-outline"}
                  size={15}
                  color={active ? palette.foreground : palette.mutedForeground}
                />
                <Text
                  className={cn(
                    "text-body font-medium",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {label}
                </Text>
                {count !== null ? (
                  <View className="rounded-full bg-muted px-1.5 py-0.5">
                    <Text className="text-micro font-medium text-muted-foreground tabular-nums">
                      {count}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      {activeView === "logs" ? (
        <MulticaMcpLogsPanel
          wsId={wsId}
          wsSlug={wsSlug}
          focusedCommentId={focusedCommentId}
          onClearFocusedComment={() => setFocusedCommentId(null)}
        />
      ) : (
        <MulticaMcpConnectPanel
          workspaceId={workspace?.id ?? wsId}
          workspaceName={workspace?.name ?? null}
          workspaceSlug={workspace?.slug ?? wsSlug}
          workspaces={workspaces}
          connections={connections}
          loading={grantsQ.isLoading && tokensQ.isLoading}
          loadFailed={grantsQ.isError && tokensQ.isError}
          refetching={grantsQ.isRefetching || tokensQ.isRefetching}
          onRefresh={() => {
            void grantsQ.refetch();
            void tokensQ.refetch();
          }}
        />
      )}
    </View>
  );
}

function MulticaMcpConnectPanel({
  workspaceId,
  workspaceName,
  workspaceSlug,
  workspaces,
  connections,
  loading,
  loadFailed,
  refetching,
  onRefresh,
}: {
  workspaceId: string | null;
  workspaceName: string | null;
  workspaceSlug: string | null;
  workspaces: { id: string; name: string }[];
  connections: UnifiedMcpConnection[];
  loading: boolean;
  loadFailed: boolean;
  refetching: boolean;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const revokeGrant = useRevokeMcpOAuthGrant();
  const createStaticToken = useCreateMcpStaticToken();
  const revokeStaticToken = useRevokeMcpStaticToken();

  const [client, setClient] = useState<McpClientTab>("json");
  const [showStaticFallback, setShowStaticFallback] = useState(false);
  const [access, setAccess] = useState<McpAccess>("rw");
  const [provisioned, setProvisioned] = useState<
    Partial<Record<McpClientTab, ProvisionedStaticToken>>
  >({});
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const markCopied = useCallback(async (key: string, value: string) => {
    if (!(await Clipboard.setStringAsync(value))) return;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedKey(key);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedKey(null);
    }, 2000);
  }, []);

  const workspaceNameById = useMemo(
    () => new Map(workspaces.map((ws) => [ws.id, ws.name])),
    [workspaces],
  );

  const mcpUrl = buildMcpEndpointUrl(getDisplayBaseUrl(), workspaceSlug);
  const oauthSnippet = buildMcpOAuthSnippet(client, mcpUrl, workspaceSlug);

  const currentProvisioned = provisioned[client];
  const hasMatchingProvisioned =
    currentProvisioned !== undefined &&
    currentProvisioned.access === access &&
    currentProvisioned.workspaceId === workspaceId;
  const staticSnippet = hasMatchingProvisioned
    ? buildMcpStaticTokenSnippet(
        client,
        mcpUrl,
        currentProvisioned.token,
        workspaceSlug,
      )
    : null;

  const handleGenerateStaticToken = async () => {
    if (createStaticToken.isPending || client === "cli") return;
    try {
      const label = clientTabLabel(client, t);
      const name = workspaceName ? `${label} · ${workspaceName}` : label;
      const result = await createStaticToken.mutateAsync({
        name,
        scopes: scopesForMcpAccess(access),
        workspace_id: workspaceId ?? undefined,
      });
      if (!result.token) {
        Alert.alert(t("multicaMcp.connectFailed"));
        return;
      }
      setProvisioned((prev) => ({
        ...prev,
        [client]: {
          id: result.id,
          token: result.token,
          access,
          workspaceId,
        },
      }));
    } catch (err) {
      Alert.alert(
        t("multicaMcp.connectFailed"),
        err instanceof Error ? err.message : t("common.unknownError"),
      );
    }
  };

  const handleConfirmDisconnect = (conn: UnifiedMcpConnection) => {
    Alert.alert(
      t("multicaMcp.disconnectDialog.title"),
      t("multicaMcp.disconnectDialog.description", { name: conn.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("multicaMcp.disconnectDialog.confirm"),
          style: "destructive",
          onPress: () => {
            setDisconnectingId(conn.id);
            const run =
              conn.kind === "oauth"
                ? revokeGrant.mutateAsync(conn.id)
                : revokeStaticToken.mutateAsync(conn.id);
            void run
              .then(() => {
                if (conn.kind === "pat") {
                  setProvisioned((prev) => {
                    const next = { ...prev };
                    for (const key of MCP_CLIENT_TABS) {
                      if (next[key]?.id === conn.id) delete next[key];
                    }
                    return next;
                  });
                }
              })
              .catch((err: unknown) => {
                Alert.alert(
                  t("multicaMcp.disconnectFailed"),
                  err instanceof Error ? err.message : t("common.unknownError"),
                );
              })
              .finally(() => setDisconnectingId(null));
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-5 px-4 py-4 pb-8"
      refreshControl={
        <RefreshControl refreshing={refetching} onRefresh={onRefresh} />
      }
    >
      {/* Endpoint + Quick Setup */}
      <View className="gap-2">
        <View className="px-1">
          <Text className="text-label font-semibold text-muted-foreground">
            {t("multicaMcp.endpointTitle")}
          </Text>
          <Text className="text-caption text-muted-foreground mt-0.5">
            {t("multicaMcp.connectDescription")}
          </Text>
        </View>
        <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
          <View className="p-4 gap-2.5">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-label font-medium text-foreground">
                {t("multicaMcp.endpointLabel")}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <View className="size-2 rounded-full bg-emerald-500" />
                <Text className="text-micro text-muted-foreground">
                  {t("multicaMcp.endpointBadge")}
                </Text>
              </View>
            </View>
            <View className="rounded-lg border border-border bg-secondary/60 px-3 py-2.5">
              <Text
                selectable
                className="font-mono text-caption text-foreground"
              >
                {mcpUrl}
              </Text>
            </View>
            <Button
              variant="outline"
              size="sm"
              onPress={() => void markCopied("endpoint-url", mcpUrl)}
            >
              <Ionicons
                name={
                  copiedKey === "endpoint-url"
                    ? "checkmark-outline"
                    : "copy-outline"
                }
                size={14}
                color={palette.foreground}
              />
              <Text>
                {copiedKey === "endpoint-url"
                  ? t("multicaMcp.copied")
                  : t("multicaMcp.copyUrl")}
              </Text>
            </Button>
          </View>

          <Separator />

          <View className="p-4 gap-3">
            <Text className="text-label font-medium text-foreground">
              {t("multicaMcp.quickSetupTitle")}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-1.5"
            >
              {MCP_CLIENT_TABS.map((tabKey) => {
                const selected = client === tabKey;
                return (
                  <Pressable
                    key={tabKey}
                    onPress={() => setClient(tabKey)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    className={cn(
                      "rounded-lg border px-3 py-1.5",
                      selected
                        ? "border-primary bg-primary"
                        : "border-border bg-secondary",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-caption font-medium",
                        selected
                          ? "text-primary-foreground"
                          : "text-foreground",
                      )}
                    >
                      {clientTabLabel(tabKey, t)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View className="rounded-lg border border-border bg-secondary/60 p-3">
              <Text
                selectable
                className="font-mono text-caption leading-5 text-foreground"
              >
                {oauthSnippet}
              </Text>
            </View>
            <Text className="text-caption text-muted-foreground">
              {clientHintLabel(client, t)}
            </Text>
            <Button
              variant="outline"
              size="sm"
              onPress={() => void markCopied(`oauth:${client}`, oauthSnippet)}
            >
              <Ionicons
                name={
                  copiedKey === `oauth:${client}`
                    ? "checkmark-outline"
                    : "copy-outline"
                }
                size={14}
                color={palette.foreground}
              />
              <Text>
                {copiedKey === `oauth:${client}`
                  ? t("multicaMcp.copied")
                  : t("multicaMcp.copy")}
              </Text>
            </Button>

            {client !== "cli" ? (
              <View className="border-t border-border/70 pt-3 gap-3">
                <Pressable
                  onPress={() => setShowStaticFallback((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showStaticFallback }}
                  className="flex-row items-center gap-1.5 py-1 active:opacity-70"
                >
                  <Ionicons
                    name={showStaticFallback ? "chevron-down" : "chevron-forward"}
                    size={14}
                    color={palette.mutedForeground}
                  />
                  <Text className="text-caption font-medium text-muted-foreground">
                    {t("multicaMcp.staticFallbackToggle")}
                  </Text>
                </Pressable>

                {showStaticFallback ? (
                  <View className="rounded-xl border border-border bg-secondary/35 p-3 gap-3">
                    <Text className="text-caption text-muted-foreground">
                      {t("multicaMcp.staticFallbackNote")}
                    </Text>
                    <View className="flex-row gap-2">
                      {MCP_ACCESS_OPTIONS.map((opt) => {
                        const selected = access === opt;
                        return (
                          <Pressable
                            key={opt}
                            onPress={() => setAccess(opt)}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            className={cn(
                              "flex-1 items-center rounded-lg border py-2 px-2.5",
                              selected
                                ? "border-primary bg-primary"
                                : "border-border bg-card",
                            )}
                          >
                            <Text
                              className={cn(
                                "text-caption font-medium",
                                selected
                                  ? "text-primary-foreground"
                                  : "text-foreground",
                              )}
                            >
                              {accessLabel(opt, t)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Button
                      size="sm"
                      disabled={createStaticToken.isPending}
                      onPress={() => void handleGenerateStaticToken()}
                    >
                      {createStaticToken.isPending ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : null}
                      <Text>{t("multicaMcp.connectAction")}</Text>
                    </Button>

                    {staticSnippet ? (
                      <View className="gap-2">
                        <View className="rounded-lg border border-border bg-card p-3">
                          <Text
                            selectable
                            className="font-mono text-caption leading-5 text-foreground"
                          >
                            {staticSnippet}
                          </Text>
                        </View>
                        <Text className="text-micro text-muted-foreground">
                          {t("multicaMcp.shownOnceNote")}
                        </Text>
                        <Button
                          size="sm"
                          variant="outline"
                          onPress={() =>
                            void markCopied(`static:${client}`, staticSnippet)
                          }
                        >
                          <Ionicons
                            name={
                              copiedKey === `static:${client}`
                                ? "checkmark-outline"
                                : "copy-outline"
                            }
                            size={14}
                            color={palette.foreground}
                          />
                          <Text>
                            {copiedKey === `static:${client}`
                              ? t("multicaMcp.copied")
                              : t("multicaMcp.copy")}
                          </Text>
                        </Button>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </View>

      {/* Connected clients (OAuth grants + MCP-only static PATs) */}
      <View className="gap-2">
        <Text className="px-1 text-label font-semibold text-muted-foreground">
          {t("multicaMcp.connectedTitle")}
        </Text>
        <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
          {loading ? (
            <View className="p-4 gap-3">
              <Skeleton className="h-12 rounded-lg" />
              <Skeleton className="h-12 rounded-lg" />
            </View>
          ) : loadFailed ? (
            <View className="p-5 items-center gap-3">
              <Text className="text-body text-muted-foreground text-center">
                {t("multicaMcp.loadFailed")}
              </Text>
              <Button variant="outline" size="sm" onPress={onRefresh}>
                <Text>{t("common.retry")}</Text>
              </Button>
            </View>
          ) : connections.length === 0 ? (
            <View className="p-5 items-center">
              <Text className="text-body text-muted-foreground text-center">
                {t("multicaMcp.empty")}
              </Text>
            </View>
          ) : (
            connections.map((item, idx) => {
              const perm = accessLabel(accessFromMcpScopes(item.scopes), t);
              const wsLabel = item.workspaceId
                ? (workspaceNameById.get(item.workspaceId) ?? item.workspaceName)
                : t("multicaMcp.allWorkspaces");
              const lastUsed = item.lastUsedAt
                ? t("multicaMcp.lastUsedWithDate", {
                    date: formatDateOnlyShort(item.lastUsedAt),
                  })
                : t("multicaMcp.lastUsedNever");
              const meta = [perm, wsLabel, lastUsed].filter(Boolean).join(" · ");
              const authBadge =
                item.kind === "oauth"
                  ? t("multicaMcp.authType.oauth")
                  : t("multicaMcp.authType.pat");
              const busy = disconnectingId === item.id;

              return (
                <View key={`${item.kind}:${item.id}`}>
                  {idx > 0 ? <Separator /> : null}
                  <View className="flex-row items-center gap-3 px-4 py-3.5">
                    <View className="size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary">
                      <Text className="text-caption font-semibold text-foreground">
                        {mcpClientInitials(item.name)}
                      </Text>
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <View className="flex-row items-center gap-1.5">
                        <Text
                          numberOfLines={1}
                          className="shrink text-body font-medium text-foreground"
                        >
                          {item.name}
                        </Text>
                        <View className="shrink-0 rounded bg-secondary px-1.5 py-0.5">
                          <Text className="text-micro font-medium text-muted-foreground">
                            {authBadge}
                          </Text>
                        </View>
                      </View>
                      <Text
                        numberOfLines={2}
                        className="text-caption text-muted-foreground"
                      >
                        {meta}
                      </Text>
                    </View>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onPress={() => handleConfirmDisconnect(item)}
                    >
                      <Text className="text-destructive">
                        {busy
                          ? t("common.saving")
                          : t("multicaMcp.disconnect")}
                      </Text>
                    </Button>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </View>
    </ScrollView>
  );
}

function MulticaMcpLogsPanel({
  wsId,
  wsSlug,
  focusedCommentId,
  onClearFocusedComment,
}: {
  wsId: string | null;
  wsSlug: string | null;
  focusedCommentId: string | null;
  onClearFocusedComment: () => void;
}) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const palette = useThemePalette();

  const [scope, setScope] = useState<McpLogScope>("me");
  const [filter, setFilter] = useState<McpLogFilter>("all");
  const [clientFilter, setClientFilter] = useState<string>(MCP_LOG_ALL_CLIENTS);
  const [clientSheetOpen, setClientSheetOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const autoExpandedFocusRef = useRef<string | null>(null);

  const logsQ = useInfiniteQuery(
    mcpCallLogsInfiniteOptions(wsId, {
      scope,
      filter,
      client: clientFilter,
      focusedCommentId,
    }),
  );

  const firstPage = logsQ.data?.pages[0];
  const canViewWorkspace = Boolean(firstPage?.can_view_workspace);
  const clients = useMemo(
    () => firstPage?.clients ?? [],
    [firstPage?.clients],
  );
  const logs = useMemo(
    () => (logsQ.data?.pages ?? []).flatMap((p) => p.logs),
    [logsQ.data?.pages],
  );

  // Auto-expand the first matching log row when navigated from a comment MCP badge.
  useEffect(() => {
    if (!focusedCommentId) {
      autoExpandedFocusRef.current = null;
      return;
    }
    if (autoExpandedFocusRef.current === focusedCommentId) return;
    if (logs.length > 0) {
      autoExpandedFocusRef.current = focusedCommentId;
      setExpandedIds(new Set([logs[0].id]));
    }
  }, [focusedCommentId, logs]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 py-4 pb-8"
        refreshControl={
          <RefreshControl
            refreshing={logsQ.isRefetching && !logsQ.isFetchingNextPage}
            onRefresh={() => void logsQ.refetch()}
          />
        }
      >
        {focusedCommentId ? (
          <View className="flex-row items-center justify-between gap-2 rounded-xl border border-brand/40 bg-brand/10 px-3.5 py-2.5">
            <Text
              numberOfLines={2}
              className="flex-1 text-caption font-medium text-foreground"
            >
              {t("multicaMcp.logs.focusedCommentNotice", {
                id: focusedCommentId.slice(0, 8),
              })}
            </Text>
            <Button
              variant="outline"
              size="sm"
              onPress={onClearFocusedComment}
            >
              <Text>{t("multicaMcp.logs.showAll")}</Text>
            </Button>
          </View>
        ) : (
          <View className="gap-2.5">
            {canViewWorkspace ? (
              <View className="flex-row rounded-lg border border-border bg-card overflow-hidden">
                {MCP_LOG_SCOPES.map((opt, idx) => {
                  const active = scope === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        if (opt !== scope) {
                          setScope(opt);
                          setClientFilter(MCP_LOG_ALL_CLIENTS);
                        }
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      className={cn(
                        "flex-1 py-2 items-center",
                        idx > 0 && "border-l border-border",
                        active ? "bg-secondary" : "bg-card",
                      )}
                    >
                      <Text
                        className={cn(
                          "text-caption font-medium",
                          active ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {opt === "me"
                          ? t("multicaMcp.logs.scopeMe")
                          : t("multicaMcp.logs.scopeWorkspace")}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <View className="flex-row flex-wrap items-center gap-2">
              {MCP_LOG_FILTERS.map((opt) => {
                const active = filter === opt;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => setFilter(opt)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    className={cn(
                      "rounded-full border px-3 py-1.5",
                      active
                        ? "border-primary bg-primary"
                        : "border-border bg-card",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-caption font-medium",
                        active ? "text-primary-foreground" : "text-foreground",
                      )}
                    >
                      {logFilterLabel(opt, t)}
                    </Text>
                  </Pressable>
                );
              })}

              {clients.length > 0 ? (
                <Pressable
                  onPress={() => setClientSheetOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel={t("multicaMcp.logs.clientFilterLabel")}
                  className="flex-row items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 active:bg-secondary"
                >
                  <Ionicons
                    name="funnel-outline"
                    size={13}
                    color={palette.mutedForeground}
                  />
                  <Text
                    numberOfLines={1}
                    className="max-w-36 text-caption font-medium text-foreground"
                  >
                    {clientFilter === MCP_LOG_ALL_CLIENTS
                      ? t("multicaMcp.logs.allClients")
                      : clientFilter}
                  </Text>
                  <Ionicons
                    name="chevron-down"
                    size={13}
                    color={palette.mutedForeground}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>
        )}

        <View className="rounded-2xl border border-border/70 bg-card overflow-hidden">
          {logsQ.isLoading ? (
            <View className="p-4 gap-3">
              <Skeleton className="h-14 rounded-lg" />
              <Skeleton className="h-14 rounded-lg" />
              <Skeleton className="h-14 rounded-lg" />
            </View>
          ) : logsQ.isError ? (
            <View className="p-6 items-center gap-3">
              <Text className="text-body text-muted-foreground text-center">
                {t("multicaMcp.logs.loadFailed")}
              </Text>
              <Button
                variant="outline"
                size="sm"
                onPress={() => void logsQ.refetch()}
              >
                <Text>{t("common.retry")}</Text>
              </Button>
            </View>
          ) : logs.length === 0 ? (
            <View className="p-6 items-center">
              <Text className="text-body text-muted-foreground text-center">
                {t("multicaMcp.logs.empty")}
              </Text>
            </View>
          ) : (
            logs.map((log, idx) => {
              const expanded = expandedIds.has(log.id);
              const isFocused =
                Boolean(focusedCommentId) &&
                log.target_type === "comment" &&
                log.target_id === focusedCommentId;
              const target = resolveMcpLogTarget(log, wsSlug);
              const clientDisplay =
                log.token_name ||
                log.client_name ||
                t("multicaMcp.logs.unknownClient");
              const isError = log.status === "error" || log.status === "denied";

              const statusIcon: React.ComponentProps<typeof Ionicons>["name"] =
                log.status === "ok"
                  ? "checkmark-circle"
                  : log.status === "denied"
                    ? "ban-outline"
                    : "close-circle";
              const statusColor =
                log.status === "ok"
                  ? palette.success
                  : log.status === "denied"
                    ? palette.warning
                    : palette.destructive;

              return (
                <View
                  key={log.id}
                  className={cn(
                    isFocused && "bg-brand/10",
                    !isFocused && expanded && "bg-secondary/40",
                  )}
                >
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => toggleExpanded(log.id)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    className="px-4 py-3 active:bg-secondary/50 gap-1.5"
                  >
                    <View className="flex-row items-center gap-2">
                      <Ionicons
                        name={statusIcon}
                        size={15}
                        color={statusColor}
                      />
                      <Text
                        numberOfLines={1}
                        className="shrink text-body font-medium text-foreground"
                      >
                        {toolDisplayName(log.tool_name, t)}
                      </Text>
                      <View
                        className={cn(
                          "shrink-0 rounded border px-1.5 py-0.5",
                          log.action_kind === "write"
                            ? "border-brand/30 bg-brand/10"
                            : "border-border bg-secondary",
                        )}
                      >
                        <Text
                          className={cn(
                            "text-micro font-medium",
                            log.action_kind === "write"
                              ? "text-brand"
                              : "text-muted-foreground",
                          )}
                        >
                          {log.action_kind === "write"
                            ? t("multicaMcp.logs.kind.write")
                            : t("multicaMcp.logs.kind.read")}
                        </Text>
                      </View>
                      <View className="flex-1" />
                      <Text className="text-micro text-muted-foreground tabular-nums">
                        {t("multicaMcp.logs.durationMs", {
                          ms: log.duration_ms,
                        })}
                      </Text>
                      <Ionicons
                        name={expanded ? "chevron-down" : "chevron-forward"}
                        size={14}
                        color={palette.mutedForeground}
                      />
                    </View>

                    <View className="flex-row flex-wrap items-center gap-1.5 pl-5">
                      {scope === "workspace" && log.user_name ? (
                        <Text className="text-caption font-medium text-foreground">
                          {log.user_name} ·
                        </Text>
                      ) : null}
                      <Text
                        numberOfLines={1}
                        className="shrink text-caption text-muted-foreground"
                      >
                        {clientDisplay} · {timeAgo(log.created_at)}
                      </Text>
                    </View>

                    {!expanded && (log.error_message || log.summary) ? (
                      <Text
                        numberOfLines={2}
                        className={cn(
                          "pl-5 text-caption",
                          isError && log.error_message
                            ? "text-destructive"
                            : "text-muted-foreground",
                        )}
                      >
                        {isError && log.error_message
                          ? log.error_message
                          : log.summary}
                      </Text>
                    ) : null}
                  </Pressable>

                  {expanded ? (
                    <View className="px-4 pb-3.5 pl-9">
                      <View className="rounded-xl border border-border bg-background p-3 gap-2.5">
                        <DetailField
                          label={t("multicaMcp.logs.detail.tool")}
                          value={log.tool_name}
                          mono
                        />
                        <DetailField
                          label={t("multicaMcp.logs.detail.client")}
                          value={
                            log.token_prefix
                              ? `${clientDisplay} (${log.token_prefix}…)`
                              : clientDisplay
                          }
                        />
                        <DetailField
                          label={t("multicaMcp.logs.detail.status")}
                          value={[
                            logStatusLabel(log.status, t),
                            t("multicaMcp.logs.durationMs", {
                              ms: log.duration_ms,
                            }),
                            formatDateTime(log.created_at),
                          ].join(" · ")}
                        />
                        {log.user_name ? (
                          <DetailField
                            label={t("multicaMcp.logs.detail.caller")}
                            value={log.user_name}
                          />
                        ) : null}
                        {target ? (
                          <View className="gap-0.5">
                            <Text className="text-micro text-muted-foreground">
                              {t("multicaMcp.logs.detail.target")}
                            </Text>
                            {target.route ? (
                              <Pressable
                                onPress={() => router.push(target.route!)}
                                className="flex-row items-center gap-1 self-start active:opacity-70"
                              >
                                <Text className="text-caption font-medium text-brand">
                                  {target.label ||
                                    t("multicaMcp.logs.targetComment")}
                                  {target.isComment && target.label
                                    ? ` ${t("multicaMcp.logs.targetCommentSuffix")}`
                                    : ""}
                                  {target.isComment && target.commentId
                                    ? ` #${target.commentId.slice(0, 8)}`
                                    : ""}
                                </Text>
                                <Ionicons
                                  name="open-outline"
                                  size={12}
                                  color={palette.brand}
                                />
                              </Pressable>
                            ) : (
                              <Text className="text-caption font-medium text-foreground">
                                {target.label ||
                                  t("multicaMcp.logs.targetComment")}
                              </Text>
                            )}
                          </View>
                        ) : null}
                        {log.idempotency_key ? (
                          <DetailField
                            label={t("multicaMcp.logs.detail.idempotencyKey")}
                            value={log.idempotency_key}
                            mono
                          />
                        ) : null}
                        {log.error_message ? (
                          <View className="gap-1">
                            <Text className="text-micro text-muted-foreground">
                              {t("multicaMcp.logs.detail.error")}
                            </Text>
                            <View className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2">
                              <Text
                                selectable
                                className="text-caption text-destructive"
                              >
                                {log.error_message}
                              </Text>
                            </View>
                          </View>
                        ) : null}
                        {log.summary ? (
                          <View className="gap-1">
                            <Text className="text-micro text-muted-foreground">
                              {log.target_type === "comment"
                                ? t("multicaMcp.logs.detail.commentSummary")
                                : t("multicaMcp.logs.detail.summary")}
                            </Text>
                            <View className="rounded-lg bg-secondary/70 px-2.5 py-2">
                              <Text
                                selectable
                                className="text-caption leading-5 text-foreground"
                              >
                                {log.summary}
                              </Text>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>

        {logsQ.hasNextPage ? (
          <Button
            variant="outline"
            disabled={logsQ.isFetchingNextPage}
            onPress={() => void logsQ.fetchNextPage()}
          >
            {logsQ.isFetchingNextPage ? (
              <ActivityIndicator size="small" />
            ) : null}
            <Text>{t("multicaMcp.logs.loadMore")}</Text>
          </Button>
        ) : null}
      </ScrollView>

      <PickerSheet
        visible={clientSheetOpen}
        onClose={() => setClientSheetOpen(false)}
        title={t("multicaMcp.logs.clientFilterLabel")}
      >
        <ScrollView className="max-h-96 px-4 pb-4">
          {[MCP_LOG_ALL_CLIENTS, ...clients].map((value) => {
            const selected = clientFilter === value;
            return (
              <Pressable
                key={value}
                onPress={() => {
                  setClientFilter(value);
                  setClientSheetOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                className="flex-row items-center justify-between py-3 px-2 rounded-lg active:bg-secondary"
              >
                <Text className="text-body text-foreground flex-1" numberOfLines={1}>
                  {value === MCP_LOG_ALL_CLIENTS
                    ? t("multicaMcp.logs.allClients")
                    : value}
                </Text>
                {selected ? (
                  <Ionicons name="checkmark" size={18} color={palette.primary} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </PickerSheet>
    </>
  );
}

function DetailField({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <View className="gap-0.5">
      <Text className="text-micro text-muted-foreground">{label}</Text>
      <Text
        selectable
        className={cn(
          "text-caption font-medium text-foreground",
          mono && "font-mono",
        )}
      >
        {value}
      </Text>
    </View>
  );
}
