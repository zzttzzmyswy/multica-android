/**
 * Connected Apps approval & account-connect request cards:
 *   - `IssueAppRequests` — mounted above the Issue detail composer
 *   - `ChatAppRequests` — mounted above the Chat composer (pending only)
 *   - `InboxAppRequest` & `TeamAccountRequests` — mounted on Inbox item detail
 *
 * Security & UX invariants (v0.17.4-myswy.1 parity):
 *   - `redacted: true` NEVER reveals arguments or results; displays approver-only note.
 *   - `adds_app: true` explicitly labels that approving adds the app to the agent.
 *   - `can_decide` gates approve/reject/connect controls (falls back to `isApprover`).
 *   - Supports optional rejection reason, JSON argument editing, and incremental
 *     Feishu/Lark scope authorization when `arguments.scopes` is present.
 */
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { COMPOSIO_MCP_APPS_FLAG } from "@multica/core/feature-flags";
import type { AppRequest } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ConnectAppSheet } from "@/components/apps/connect-app-sheet";
import {
  appRequestStatusLabel,
  appScopeLabel,
} from "@/components/apps/app-labels";
import { api, ApiError } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useFeatureEnabled } from "@/data/queries/config";
import {
  appCatalogOptions,
  appsOverviewOptions,
  chatAppRequestsOptions,
  issueAppRequestsOptions,
} from "@/data/queries/connected-apps";
import {
  useDecideAppRequest,
  useDismissTeamAppRequests,
} from "@/data/mutations/connected-apps";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useActorLookup } from "@/data/use-actor-name";
import { actorNameText } from "@/lib/actor-name-state";
import { appAccountStatus, isLarkCliApp } from "@/lib/connected-apps";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

function isTeamConnect(request: AppRequest): boolean {
  return request.kind === "connect" && request.account_scope === "team";
}

function prettyArgs(args: Record<string, unknown> | undefined): string {
  try {
    return JSON.stringify(args ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

function formatExpiry(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function approveErrorMessage(
  err: unknown,
  t: (key: string) => string,
): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return t("apps.request.rateLimited");
    if (err.status === 403) return t("apps.request.withdrawn");
  }
  if (err instanceof Error && /connect the account/i.test(err.message)) {
    return t("apps.request.notConnected");
  }
  return t("apps.request.toastFailed");
}

export function IssueAppRequests({
  issueId,
  highlightId,
}: {
  issueId: string;
  highlightId?: string;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const enabled = useFeatureEnabled(COMPOSIO_MCP_APPS_FLAG, false) && !!wsId;
  const { data } = useQuery({
    ...issueAppRequestsOptions(wsId, issueId),
    enabled,
  });
  const pending = useMemo(
    () => (data ?? []).filter((r) => r.status === "pending"),
    [data],
  );
  if (pending.length === 0) return null;
  return (
    <View className="border-t border-border/60 bg-background px-3 py-2">
      <ScrollView
        style={{ maxHeight: 280 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <AppRequestList requests={pending} highlightId={highlightId} />
      </ScrollView>
    </View>
  );
}

export function ChatAppRequests({
  sessionId,
}: {
  sessionId: string | null | undefined;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const enabled =
    useFeatureEnabled(COMPOSIO_MCP_APPS_FLAG, false) && !!wsId && !!sessionId;
  const { data } = useQuery({
    ...chatAppRequestsOptions(wsId, sessionId ?? ""),
    enabled,
  });
  const pending = useMemo(
    () => (data ?? []).filter((r) => r.status === "pending"),
    [data],
  );
  if (pending.length === 0) return null;
  return (
    <View className="px-3 pb-2">
      <ScrollView
        style={{ maxHeight: 260 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <AppRequestList requests={pending} />
      </ScrollView>
    </View>
  );
}

export function InboxAppRequest({
  requestId,
  chatSessionId,
}: {
  requestId: string;
  chatSessionId?: string | null;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const enabled = useFeatureEnabled(COMPOSIO_MCP_APPS_FLAG, false) && !!wsId;
  const { data } = useQuery({
    queryKey: [
      ...chatAppRequestsOptions(wsId, chatSessionId ?? "").queryKey,
      "inbox",
      requestId,
    ],
    queryFn: ({ signal }) =>
      api
        .listAppRequests(
          chatSessionId ? { chatSessionId } : {},
          { signal },
        )
        .then((r) => r.requests),
    enabled,
  });

  const request = data?.find((r) => r.id === requestId);
  if (!request) return null;

  if (
    isTeamConnect(request) &&
    request.can_decide &&
    request.status === "pending"
  ) {
    const waiting = (data ?? []).filter(
      (r) =>
        isTeamConnect(r) &&
        r.status === "pending" &&
        r.toolkit_slug === request.toolkit_slug,
    );
    return (
      <View className="mt-4">
        <TeamAccountRequests slug={request.toolkit_slug} requests={waiting} />
      </View>
    );
  }

  return (
    <View className="mt-4">
      <AppRequestList requests={[request]} showDecided />
    </View>
  );
}

export function TeamAccountRequests({
  slug,
  requests,
}: {
  slug: string;
  requests: AppRequest[];
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const { resolveActorName } = useActorLookup();
  const catalog = useQuery(appCatalogOptions(wsId));
  const decline = useDismissTeamAppRequests();
  const [connectOpen, setConnectOpen] = useState(false);

  const entry = catalog.data?.apps.find((a) => a.slug === slug);
  const app = entry?.name || slug;

  const handleDeclineAll = () => {
    decline
      .mutateAsync(slug)
      .catch(() => Alert.alert(t("common.error"), t("apps.request.toastFailed")));
  };

  return (
    <View className="rounded-xl border border-brand/40 bg-brand/5 p-3.5 gap-3">
      <View className="flex-row items-start gap-2.5">
        <Ionicons
          name="shield-checkmark-outline"
          size={18}
          color={theme.brand}
          style={{ marginTop: 1 }}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-body font-semibold text-foreground">
            {t("apps.teamRequests.title", { app })}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {t("apps.owner.team")}
          </Text>
        </View>
      </View>

      <View className="rounded-lg border border-border bg-background overflow-hidden">
        {requests.map((r, idx) => {
          const isRun = Boolean(r.agent_id && (r.issue_id || r.chat_session_id));
          const actor = isRun
            ? actorNameText(resolveActorName("agent", r.agent_id))
            : actorNameText(resolveActorName("member", r.approver_user_id));
          return (
            <View
              key={r.id}
              className={cn(
                "flex-row items-center justify-between gap-2 px-3 py-2",
                idx > 0 && "border-t border-border/60",
              )}
            >
              <View className="min-w-0 flex-1">
                <Text className="text-caption text-foreground" numberOfLines={2}>
                  <Text className="font-medium text-foreground">{actor}</Text>
                  {r.summary ? ` · ${r.summary}` : ""}
                </Text>
              </View>
              <View className="rounded-full border border-border px-2 py-0.5">
                <Text className="text-micro text-muted-foreground">
                  {isRun
                    ? t("apps.teamRequests.runWaiting")
                    : t("apps.teamRequests.asked")}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {requests.some((r) => Boolean(r.agent_id && (r.issue_id || r.chat_session_id))) ? (
        <Text className="text-caption text-muted-foreground">
          {t("apps.teamRequests.resumes")}
        </Text>
      ) : null}

      <View className="flex-row flex-wrap items-center justify-end gap-2">
        {wsSlug ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={() =>
              router.push(
                `/${wsSlug}/more/apps/${encodeURIComponent(slug)}` as never,
              )
            }
          >
            <Text>{t("apps.teamRequests.openApp")}</Text>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          disabled={decline.isPending}
          onPress={handleDeclineAll}
        >
          <Text>{t("apps.teamRequests.declineAll")}</Text>
        </Button>
        <Button size="sm" onPress={() => setConnectOpen(true)}>
          <Ionicons name="link-outline" size={14} color={theme.primaryForeground} />
          <Text>{t("apps.request.connectTeam")}</Text>
        </Button>
      </View>

      <ConnectAppSheet
        visible={connectOpen}
        onClose={() => setConnectOpen(false)}
        scope="team"
        slug={slug}
        name={app}
        logo={entry?.logo}
      />
    </View>
  );
}

function AppRequestList({
  requests,
  showDecided = false,
  highlightId,
}: {
  requests: AppRequest[];
  showDecided?: boolean;
  highlightId?: string;
}) {
  const { t } = useTranslation();
  const viewerId = useAuthStore((s) => s.user?.id ?? null);
  const decide = useDecideAppRequest();
  const visible = showDecided
    ? requests
    : requests.filter((r) => r.status === "pending");

  const batch = visible.filter(
    (r) =>
      r.status === "pending" &&
      r.kind === "action" &&
      r.approver_user_id === viewerId,
  );

  const handleApproveAll = async () => {
    let failed = 0;
    let limited = 0;
    for (const r of batch) {
      try {
        await decide.mutateAsync({ id: r.id, decision: "approve" });
      } catch (e) {
        if (e instanceof ApiError && e.status === 429) limited++;
        else failed++;
      }
    }
    if (limited > 0) {
      Alert.alert(
        t("common.error"),
        t("apps.request.rateLimitedSome", { count: limited }),
      );
    } else if (failed > 0) {
      Alert.alert(t("common.error"), t("apps.request.toastFailed"));
    }
  };

  if (visible.length === 0) return null;

  return (
    <View className="gap-2.5">
      {batch.length > 1 ? (
        <View className="flex-row items-center justify-between gap-2 px-0.5">
          <Text className="text-caption text-muted-foreground">
            {t("apps.request.pendingCount", { count: batch.length })}
          </Text>
          <Button
            size="sm"
            variant="outline"
            disabled={decide.isPending}
            onPress={() => void handleApproveAll()}
          >
            <Text>{t("apps.request.approveAll")}</Text>
          </Button>
        </View>
      ) : null}

      {visible.map((request) => (
        <AppRequestCard
          key={request.id}
          request={request}
          isApprover={request.approver_user_id === viewerId}
          highlighted={request.id === highlightId}
        />
      ))}
    </View>
  );
}

function AppRequestCard({
  request,
  isApprover,
  highlighted,
}: {
  request: AppRequest;
  isApprover: boolean;
  highlighted: boolean;
}) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const theme = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { resolveActorName } = useActorLookup();
  const decide = useDecideAppRequest();

  const [showHighlight, setShowHighlight] = useState(highlighted);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => prettyArgs(request.arguments));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [connectOpen, setConnectOpen] = useState(false);

  useEffect(() => {
    if (!highlighted) return;
    setShowHighlight(true);
    const timer = setTimeout(() => setShowHighlight(false), 2400);
    return () => clearTimeout(timer);
  }, [highlighted]);

  const agent = actorNameText(resolveActorName("agent", request.agent_id));
  const approver = actorNameText(
    resolveActorName("member", request.approver_user_id),
  );
  const pending = request.status === "pending";
  const isConnect = request.kind === "connect";
  const team = isTeamConnect(request);
  const canDecide = request.can_decide ?? isApprover;
  const memberAsk = team && !request.agent_id;
  const addsApp = isConnect && request.adds_app === true;

  const catalog = useQuery({
    ...appCatalogOptions(wsId),
    enabled: isConnect && !!wsId,
  });
  const overview = useQuery({
    ...appsOverviewOptions(wsId),
    enabled: addsApp && pending && isApprover && !!wsId,
  });
  const entry = catalog.data?.apps.find(
    (a) => a.slug === request.toolkit_slug,
  );
  const app = entry?.name || request.toolkit_slug;
  const hasPersonalAccount =
    appAccountStatus(overview.data, "personal", request.toolkit_slug) ===
    "connected";

  const requestedScopes =
    isConnect && Array.isArray(request.arguments?.scopes)
      ? request.arguments.scopes.filter(
          (s): s is string => typeof s === "string" && s.trim().length > 0,
        )
      : [];
  const isIncrementalScopes =
    requestedScopes.length > 0 && isLarkCliApp(request.toolkit_slug);

  const handleApprove = () => {
    let parsedArgs: Record<string, unknown> | undefined;
    if (editing) {
      try {
        const parsed: unknown = JSON.parse(draft);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("not-object");
        }
        parsedArgs = parsed as Record<string, unknown>;
      } catch {
        Alert.alert(t("common.error"), t("apps.request.invalidJson"));
        return;
      }
    }
    decide.mutate(
      { id: request.id, decision: "approve", arguments: parsedArgs },
      {
        onError: (err) =>
          Alert.alert(t("common.error"), approveErrorMessage(err, t)),
      },
    );
  };

  const handleReject = () => {
    decide.mutate(
      {
        id: request.id,
        decision: "reject",
        reason: reason.trim() || undefined,
      },
      {
        onError: () =>
          Alert.alert(t("common.error"), t("apps.request.toastFailed")),
      },
    );
  };

  const handleWithdraw = () => {
    decide.mutate(
      { id: request.id, decision: "reject" },
      {
        onError: () =>
          Alert.alert(t("common.error"), t("apps.request.toastFailed")),
      },
    );
  };

  const title = addsApp
    ? t("apps.request.titleAddsApp", { agent, app })
    : memberAsk
      ? t("apps.request.titleMemberAsk", { name: approver, app })
      : team
        ? t("apps.request.titleConnectTeam", { agent, app })
        : isConnect
          ? t("apps.request.titleConnect", { agent, app })
          : t("apps.request.titleAction", { agent, tool: request.tool_slug });

  const scopeBadge = addsApp
    ? t("apps.request.newApp")
    : request.account_scope === "personal" && isApprover
      ? t("apps.owner.personal")
      : appScopeLabel(request.account_scope, t);

  return (
    <View
      className={cn(
        "rounded-xl border border-brand/40 bg-brand/5 p-3 gap-2.5",
        showHighlight && "border-2 border-brand",
      )}
    >
      <View className="flex-row items-start gap-2">
        <Ionicons
          name="shield-checkmark-outline"
          size={17}
          color={theme.brand}
          style={{ marginTop: 1 }}
        />
        <View className="min-w-0 flex-1 gap-1.5">
          <Text className="text-body font-medium text-foreground">{title}</Text>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <View className="rounded-md border border-border bg-background px-1.5 py-0.5">
              <Text className="text-micro font-medium text-muted-foreground">
                {scopeBadge}
              </Text>
            </View>
            {request.kind === "action" ? (
              <View className="rounded-md border border-border bg-background px-1.5 py-0.5">
                <Text className="text-micro font-medium text-muted-foreground">
                  {request.action_class}
                </Text>
              </View>
            ) : null}
            <Text className="text-micro text-muted-foreground">
              {pending
                ? `${team ? t("apps.request.waitingForAdmin") : t("apps.request.waitingFor", { name: approver })} · ${t("apps.request.expires", { when: formatExpiry(request.expires_at, locale) })}`
                : appRequestStatusLabel(request.status, t)}
            </Text>
          </View>

          {request.summary ? (
            <Text className="text-caption leading-5 text-foreground">
              {request.summary}
            </Text>
          ) : null}

          {request.kind === "action" ? (
            request.redacted ? (
              <Text className="text-caption text-muted-foreground">
                {t("apps.request.redacted", { name: approver })}
              </Text>
            ) : editing ? (
              <TextInput
                value={draft}
                onChangeText={setDraft}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-[96px] rounded-lg border border-border bg-background p-2.5 font-mono text-caption text-foreground"
              />
            ) : (
              <View className="rounded-lg bg-muted p-2.5">
                <Text className="font-mono text-micro text-foreground">
                  {prettyArgs(request.approved_arguments ?? request.arguments)}
                </Text>
              </View>
            )
          ) : null}

          {request.error ? (
            <Text className="text-caption text-destructive">{request.error}</Text>
          ) : null}
        </View>
      </View>

      {/* Team connect actions */}
      {pending && team ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="flex-1 text-micro text-muted-foreground">
            {canDecide
              ? t("apps.request.teamNote")
              : t("apps.request.adminsNotified")}
          </Text>
          <View className="flex-row items-center gap-1.5">
            {canDecide ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={decide.isPending}
                  onPress={handleReject}
                >
                  <Text>{t("apps.request.reject")}</Text>
                </Button>
                <Button size="sm" onPress={() => setConnectOpen(true)}>
                  <Text>{t("apps.request.connectTeam")}</Text>
                </Button>
              </>
            ) : isApprover ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={decide.isPending}
                onPress={handleWithdraw}
              >
                <Text>{t("apps.accountRow.withdraw")}</Text>
              </Button>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Personal connect / Action approval actions */}
      {pending && !team && canDecide ? (
        <View className="gap-2">
          {rejecting ? (
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder={t("apps.request.rejectReason")}
              placeholderTextColor={theme.mutedForeground}
              className="rounded-lg border border-border bg-background px-3 py-2 text-caption text-foreground"
            />
          ) : null}
          {addsApp ? (
            <Text className="text-micro text-muted-foreground">
              {t("apps.request.addsAppNote", { app, agent })}
            </Text>
          ) : null}
          <View className="flex-row flex-wrap items-center justify-end gap-2">
            {request.kind === "action" &&
            !request.redacted &&
            !editing &&
            !rejecting ? (
              <Pressable
                onPress={() => setEditing(true)}
                className="flex-row items-center gap-1 px-2 py-1"
              >
                <Ionicons
                  name="create-outline"
                  size={14}
                  color={theme.mutedForeground}
                />
                <Text className="text-caption text-muted-foreground">
                  {t("apps.request.edit")}
                </Text>
              </Pressable>
            ) : null}

            <Button
              size="sm"
              variant={addsApp ? "ghost" : "outline"}
              disabled={decide.isPending}
              onPress={() => (rejecting ? handleReject() : setRejecting(true))}
            >
              <Text>{t("apps.request.reject")}</Text>
            </Button>

            {addsApp ? (
              hasPersonalAccount ? (
                <Button
                  size="sm"
                  disabled={decide.isPending}
                  onPress={handleApprove}
                >
                  {decide.isPending ? (
                    <ActivityIndicator
                      size="small"
                      color={theme.primaryForeground}
                    />
                  ) : null}
                  <Text>{t("apps.request.addToAgent", { app, agent })}</Text>
                </Button>
              ) : (
                <Button size="sm" onPress={() => setConnectOpen(true)}>
                  <Text>{t("apps.request.connect", { app })}</Text>
                </Button>
              )
            ) : isConnect ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => setConnectOpen(true)}
                >
                  <Text>
                    {isIncrementalScopes
                      ? t("apps.lark.grantScopesCta")
                      : t("apps.request.connect", { app })}
                  </Text>
                </Button>
                <Button
                  size="sm"
                  disabled={decide.isPending}
                  onPress={handleApprove}
                >
                  <Text>{t("apps.request.connectedContinue")}</Text>
                </Button>
              </>
            ) : !rejecting ? (
              <Button
                size="sm"
                disabled={decide.isPending}
                onPress={handleApprove}
              >
                {decide.isPending ? (
                  <ActivityIndicator
                    size="small"
                    color={theme.primaryForeground}
                  />
                ) : null}
                <Text>{t("apps.request.approve")}</Text>
              </Button>
            ) : null}
          </View>
        </View>
      ) : null}

      {isConnect ? (
        <ConnectAppSheet
          visible={connectOpen}
          onClose={() => setConnectOpen(false)}
          scope={team ? "team" : "personal"}
          slug={request.toolkit_slug}
          name={app}
          logo={entry?.logo}
          initialStep={isIncrementalScopes ? "auth" : "disclosure"}
          requestedScopes={isIncrementalScopes ? requestedScopes : undefined}
        />
      ) : null}
    </View>
  );
}
