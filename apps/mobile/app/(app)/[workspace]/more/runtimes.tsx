/**
 * Workspace runtimes browse page (push screen reached from the More popover).
 * Mirrors web `packages/views/runtimes/components/runtimes-page.tsx` machine
 * grouping (iteration-83, A2.4): runtimes are consolidated per machine
 * (daemon / device) into local/remote/cloud sections — each machine header
 * carries the machine title, section badge, health dot, online count and the
 * principal CLI version; the rows under it are the per-provider runtimes (web
 * RowCell semantics on a phone). Pull-to-refresh + friendly
 * empty/loading/error states matching the skills/squads pages.
 *
 * Data comes straight from `GET /api/runtimes` (api.listRuntimes) — there is
 * no single-runtime detail endpoint (server router has no GET
 * /api/runtimes/:id), so the detail screen reuses this same list query and
 * picks its row by id.
 */
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, SectionList, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { deriveRuntimeHealth } from "@multica/core/runtimes";
import type { RuntimeHealth } from "@multica/core/runtimes";
import type { AgentRuntime, RuntimeRateLimits } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { HeaderSearchGroup } from "@/components/ui/header-search-button";
import { runtimeListOptions } from "@/data/queries/runtimes";
import { runtimeProfileListOptions } from "@/data/queries/runtime-profiles";
import { workspaceRuntimeRateLimitsOptions } from "@/data/queries/runtime-rate-limits";
import { memberListOptions } from "@/data/queries/members";
import { agentListOptions } from "@/data/queries/agents";
import { chatSessionsOptions } from "@/data/queries/chat";
import { agentTaskSnapshotOptions } from "@/data/queries/agent-task-snapshot";
import {
  buildRuntimeMachines,
  buildWorkloadIndex,
  runtimeRowLabel,
  type RuntimeMachine,
} from "@/lib/runtime-machines";
import {
  INITIAL_RUNTIME_GROUP_COLLAPSED,
  partitionRuntimeMachinesByGroup,
  toggleRuntimeGroupCollapsed,
  type RuntimeTopGroupKey,
} from "@/lib/runtime-groups";
import { RuntimeRateLimitCompactBar } from "@/components/runtimes/runtime-rate-limit-section";
import { RuntimeQuotaSheet } from "@/components/runtimes/runtime-quota-sheet";
import {
  customRuntimeRegistrationFailure,
  isDisabledCustomRuntime,
  isPendingCustomRuntime,
  isPendingCustomRuntimeWarning,
  orphanProfileRuntimes,
  pendingRuntimeCommandName,
} from "@/lib/pending-runtime";
import { daemonRuntimesDocsHref } from "@/lib/runtime-docs";
import { runtimeAccessBadge } from "@/lib/runtime-access";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAuthStore } from "@/data/auth-store";
import { useChatSessionPickerStore } from "@/data/stores/chat-session-picker-store";
import { useBootstrapMika } from "@/data/mutations/mika";
import { memberNeedsMikaSetup } from "@/lib/mika";
import { getMikaOnboarding, pickMikaContentLang } from "@/lib/mika-onboarding";
import { MikaSetupCard } from "@/components/runtimes/mika-setup-card";
import { ConnectRemoteDialog } from "@/components/runtimes/connect-remote-dialog";
import { CloudRuntimeDialog } from "@/components/runtimes/cloud-runtime-dialog";
import { RuntimeProfilesDialog } from "@/components/runtimes/runtime-profiles-dialog";
import { ActionSheet } from "@/lib/action-sheet";
import { useTimeAgo } from "@/lib/time-ago";
import { useTranslation, useAppLocale } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const MODE_ICON: Record<AgentRuntime["runtime_mode"], keyof typeof Ionicons.glyphMap> = {
  local: "hardware-chip",
  cloud: "cloud",
};

const MACHINE_ICON: Record<RuntimeMachine["section"], keyof typeof Ionicons.glyphMap> = {
  local: "hardware-chip",
  remote: "laptop-outline",
  cloud: "cloud-outline",
};

// Mirrors web HealthCell/HealthIcon tint mapping
// (packages/views/runtimes/components/shared.tsx): online → success,
// recently_lost → warning (5-min window), offline → muted, about_to_gc →
// destructive (sweeper is coming).
const HEALTH_DOT: Record<RuntimeHealth, string> = {
  online: "bg-success",
  recently_lost: "bg-warning",
  offline: "bg-muted-foreground/40",
  about_to_gc: "bg-destructive",
};

const HEALTH_TONE: Record<RuntimeHealth, string> = {
  online: "text-success",
  recently_lost: "text-warning",
  offline: "text-muted-foreground",
  about_to_gc: "text-destructive",
};

export default function RuntimesPage() {
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const user = useAuthStore((s) => s.user);
  const { t } = useTranslation();
  const locale = useAppLocale();
  const muted = palette.mutedForeground;
  const requestSelect = useChatSessionPickerStore((s) => s.requestSelect);

  // Runtime-supply entrypoints (iteration-82, A2): connect-remote / cloud
  // runtime / custom profiles — web renders these as page-header actions, a
  // phone fits them behind the "+" header action.
  const [showConnect, setShowConnect] = useState(false);
  const [showCloud, setShowCloud] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);
  const [profilesIntent, setProfilesIntent] = useState<"manage" | "create">("manage");
  const [showQuota, setShowQuota] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState(
    INITIAL_RUNTIME_GROUP_COLLAPSED,
  );

  const toggleGroup = useCallback((groupKey: RuntimeTopGroupKey) => {
    setCollapsedGroups((prev) => toggleRuntimeGroupCollapsed(prev, groupKey));
  }, []);

  const openSupplySheet = useCallback(() => {
    const options = [
      t("runtimes.actions.connect"),
      t("runtimes.actions.cloudRuntime"),
      t("runtimes.actions.profiles"),
      t("common.cancel"),
    ];
    const cancelIndex = options.length - 1;
    ActionSheet.showActionSheetWithOptions(
      { options, cancelButtonIndex: cancelIndex },
      (index) => {
        if (index === cancelIndex || index < 0) return;
        if (index === 0) setShowConnect(true);
        else if (index === 1) setShowCloud(true);
        else {
          setProfilesIntent("manage");
          setShowProfiles(true);
        }
      },
    );
  }, [t]);

  const { data, isLoading, error, refetch, isRefetching } = useQuery(
    runtimeListOptions(wsId),
  );
  const { data: members = [] } = useQuery(memberListOptions(wsId));
  const currentMember = members.find((m) => m.user_id === user?.id);
  const canViewRateLimits = currentMember?.role !== "guest";
  const {
    data: rateLimitsResponse,
    refetch: refetchRateLimits,
  } = useQuery(
    workspaceRuntimeRateLimitsOptions(wsId, { enabled: canViewRateLimits }),
  );
  const rateLimitsByRuntimeId = useMemo<Record<string, RuntimeRateLimits>>(
    () => rateLimitsResponse?.rate_limits ?? {},
    [rateLimitsResponse],
  );
  const hasAnyRateLimits =
    canViewRateLimits && Object.keys(rateLimitsByRuntimeId).length > 0;

  const headerRight = useCallback(() => {
    return (
      <HeaderSearchGroup>
        {hasAnyRateLimits ? (
          <IconButton
            name="speedometer-outline"
            onPress={() => setShowQuota(true)}
            accessibilityLabel={t("runtimes.rateLimits.overviewTitle")}
          />
        ) : null}
        <IconButton
          name="add"
          onPress={openSupplySheet}
          accessibilityLabel={t("runtimes.actions.connect")}
        />
      </HeaderSearchGroup>
    );
  }, [hasAnyRateLimits, openSupplySheet, t]);

  const handleRefresh = useCallback(() => {
    void refetch();
    if (canViewRateLimits) void refetchRateLimits();
  }, [refetch, refetchRateLimits, canViewRateLimits]);
  const { data: agents = [], isLoading: agentsLoading } = useQuery(
    agentListOptions(wsId),
  );
  const { data: taskSnapshot = [] } = useQuery(agentTaskSnapshotOptions(wsId));
  // Custom runtime definitions. They carry the rows for runtimes no machine is
  // currently serving — see orphanProfileRuntimes.
  const { data: profiles = [] } = useQuery(runtimeProfileListOptions(wsId));
  // The Mika entrypoint is per member, not per workspace: the agent alone does
  // not say whether *this* member's conversation was ever opened and kicked
  // off. See memberNeedsMikaSetup.
  const { data: chatSessions = [], isLoading: chatSessionsLoading } = useQuery(
    chatSessionsOptions(wsId),
  );

  const runtimes = useMemo(() => data ?? [], [data]);

  const machines = useMemo(() => {
    if (runtimes.length === 0) return [];
    const workload = buildWorkloadIndex(agents, taskSnapshot);
    return buildRuntimeMachines(runtimes, {
      now: Date.now(),
      currentUserId: user?.id,
      workloadByRuntimeId: workload,
    });
  }, [runtimes, agents, taskSnapshot, user?.id]);

  const orphans = useMemo(
    () => orphanProfileRuntimes({ machines, profiles, runtimes }),
    [machines, profiles, runtimes],
  );

  const groupedMachines = useMemo(
    () => partitionRuntimeMachinesByGroup(machines),
    [machines],
  );

  // Grouped sections for SectionList — two independently collapsible top-level
  // groups ("Machines" and "Cloud services", MUL-11836), each containing one
  // section per machine and its provider runtimes underneath, followed by any
  // orphan profiles nothing is serving.
  const sections = useMemo(() => {
    type RuntimesSection =
      | {
          key: string;
          kind: "group";
          groupKey: RuntimeTopGroupKey;
          count: number;
          onlineCount: number;
          collapsed: boolean;
          data: AgentRuntime[];
        }
      | {
          key: string;
          kind: "machine";
          machine: RuntimeMachine;
          data: AgentRuntime[];
        }
      | {
          key: "unassigned";
          kind: "unassigned";
          data: AgentRuntime[];
        };

    const result: RuntimesSection[] = [];
    const appendGroup = (
      groupKey: RuntimeTopGroupKey,
      groupMachines: RuntimeMachine[],
    ) => {
      if (groupMachines.length === 0) return;
      const collapsed = collapsedGroups[groupKey];
      const onlineCount = groupMachines.filter(
        (m) => m.health === "online",
      ).length;
      result.push({
        key: `group:${groupKey}`,
        kind: "group",
        groupKey,
        count: groupMachines.length,
        onlineCount,
        collapsed,
        data: [],
      });
      if (!collapsed) {
        for (const machine of groupMachines) {
          result.push({
            key: machine.id,
            kind: "machine",
            machine,
            data: machine.runtimes,
          });
        }
      }
    };

    appendGroup("machines", groupedMachines.machines);
    appendGroup("cloud", groupedMachines.cloud);

    if (orphans.length > 0) {
      result.push({ key: "unassigned", kind: "unassigned", data: orphans });
    }
    return result;
  }, [groupedMachines, collapsedGroups, orphans]);

  const showEmpty =
    !isLoading && !error && runtimes.length === 0 && orphans.length === 0;
  const machineCount = machines.length;

  // Web's display condition verbatim (runtimes-page.tsx:182-192): both lists
  // settled, this member still has no kicked-off Mika conversation, and there
  // is at least one runtime to run it on.
  const showMikaCard =
    !agentsLoading &&
    !chatSessionsLoading &&
    memberNeedsMikaSetup(agents, chatSessions) &&
    runtimes.length > 0;

  const bootstrapMika = useBootstrapMika(wsId);
  const startMika = useCallback(
    async ({ runtimeId, model }: { runtimeId: string; model: string }) => {
      if (!wsSlug) throw new Error(t("runtimes.mikaSetup.failed"));
      const { chatSession } = await bootstrapMika.mutateAsync({
        workspaceSlug: wsSlug,
        runtimeId,
        model: model || undefined,
        ...getMikaOnboarding(pickMikaContentLang(locale)),
      });
      // Mobile has no `/chat/[id]` route — the chat tab owns the open session
      // and the picker store is the cross-screen channel that route screens
      // use to hand a selection to it (see chat-session-picker-store.ts).
      // Selecting before navigating means the tab applies it whether it is
      // already mounted or mounts on arrival.
      requestSelect(chatSession.id);
      router.replace(`/${wsSlug}/chat`);
    },
    [wsSlug, bootstrapMika, locale, requestSelect, t],
  );

  return (
    <>
      <Stack.Screen options={{ headerBackTitle: t("common.back"), headerRight }} />
      {showConnect ? (
        <ConnectRemoteDialog onClose={() => setShowConnect(false)} />
      ) : null}
      {showCloud ? (
        <CloudRuntimeDialog onClose={() => setShowCloud(false)} />
      ) : null}
      {showProfiles ? (
        <RuntimeProfilesDialog
          intent={profilesIntent}
          onClose={() => setShowProfiles(false)}
        />
      ) : null}
      <RuntimeQuotaSheet
        visible={showQuota}
        runtimes={runtimes}
        rateLimitsByRuntimeId={rateLimitsByRuntimeId}
        currentUserId={user?.id ?? null}
        onSelectRuntime={(rt) => {
          if (wsSlug) router.push(`/${wsSlug}/more/runtimes/${rt.id}`);
        }}
        onClose={() => setShowQuota(false)}
      />
      <View className="flex-1 bg-background">
        {isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : error ? (
          <View className="px-4 gap-3 pt-4">
            <Text className="text-body text-destructive">
              {t("runtimes.loadError")}
              {error instanceof Error ? error.message : t("common.unknownError")}
            </Text>
            <Button variant="outline" onPress={() => refetch()}>
              <Text>{t("workspace.retry")}</Text>
            </Button>
          </View>
        ) : showEmpty ? (
          <>
            <CollectionHeader count={machineCount} />
            <View className="flex-1 items-center justify-center px-6 gap-1">
              <Ionicons name="server-outline" size={32} color={muted} />
              <Text className="text-body text-muted-foreground text-center mt-2">
                {t("runtimes.emptyTitle")}
              </Text>
              <Text className="text-caption text-muted-foreground/70 text-center">
                {t("runtimes.emptyDescription")}
              </Text>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onPress={() => setShowConnect(true)}
              >
                <Ionicons name="add" size={14} color={muted} />
                <Text>{t("runtimes.actions.connect")}</Text>
              </Button>
            </View>
          </>
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={
              <>
                <CollectionHeader count={machineCount} />
                {/* Web renders this above the machine list, inside the same
                    scroll container (runtimes-page.tsx:184-192). */}
                {showMikaCard ? (
                  <MikaSetupCard
                    runtimes={runtimes}
                    currentUserId={user?.id ?? null}
                    onStart={startMika}
                  />
                ) : null}
              </>
            }
            renderSectionHeader={({ section }) =>
              section.kind === "group" ? (
                <TopGroupHeader
                  groupKey={section.groupKey}
                  count={section.count}
                  onlineCount={section.onlineCount}
                  collapsed={section.collapsed}
                  onToggle={() => toggleGroup(section.groupKey)}
                />
              ) : section.kind === "machine" ? (
                <MachineHeader
                  machine={section.machine}
                  onPress={() => {
                    if (!wsSlug) return;
                    // Machine ids can carry a colon (`local:<daemonId>`,
                    // `cloud:device:<name>`), so encode before it enters the
                    // path segment. Web routes the same id at /runtimes/[id].
                    router.push(
                      `/${wsSlug}/more/runtimes/machine/${encodeURIComponent(section.machine.id)}`,
                    );
                  }}
                />
              ) : (
                <UnassignedHeader />
              )
            }
            renderItem={({ section, item }) => (
              <RuntimeRow
                runtime={item}
                machineTitle={
                  section.kind === "machine" ? section.machine.title : ""
                }
                rateLimits={rateLimitsByRuntimeId[item.id]}
                // A placeholder has no runtime row to open — the profile it
                // stands for is what the user can act on, and on a phone that
                // lives in the custom-runtimes dialog (the "row actions" web
                // offers inline).
                onPress={() => {
                  if (isPendingCustomRuntime(item)) {
                    setProfilesIntent("manage");
                    setShowProfiles(true);
                  } else if (wsSlug) {
                    router.push(`/${wsSlug}/more/runtimes/${item.id}`);
                  }
                }}
              />
            )}
            ItemSeparatorComponent={() => <View className="h-px bg-border ml-4" />}
            contentContainerClassName="pb-6"
            refreshing={isRefetching}
            onRefresh={handleRefresh}
          />
        )}
      </View>
    </>
  );
}

/**
 * Collection header — web's `PageHeaderBar` (runtimes-page.tsx:375-415) minus
 * the parts a phone already carries elsewhere: the native nav bar owns the
 * icon, title and the "add" action, so what is left to surface is the machine
 * count, the tagline that says what a runtime is, and the docs link.
 */
function CollectionHeader({ count }: { count: number }) {
  const { t, locale } = useTranslation();

  const openDocs = useCallback(() => {
    // Handing the URL to the system browser is best-effort: no handler means
    // the tap does nothing, which is not worth an error surface.
    Linking.openURL(daemonRuntimesDocsHref(locale)).catch(() => {});
  }, [locale]);

  return (
    <View className="px-4 pt-3 pb-1 gap-1">
      <View className="flex-row items-baseline gap-1.5">
        <Text className="text-body font-semibold text-foreground">
          {t("runtimes.page.title")}
        </Text>
        <Text className="text-caption tabular-nums text-muted-foreground">
          {count}
        </Text>
      </View>
      <Text className="text-caption text-muted-foreground/80">
        {t("runtimes.page.tagline")}
      </Text>
      <Pressable
        onPress={openDocs}
        hitSlop={6}
        accessibilityRole="link"
        accessibilityLabel={t("runtimes.page.learn_more")}
        className="self-start active:opacity-70"
      >
        <Text className="text-caption font-medium text-info">
          {t("runtimes.page.learn_more")}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Collapsible top-level group header ("Machines" vs "Cloud services", MUL-11836).
 */
function TopGroupHeader({
  groupKey,
  count,
  onlineCount,
  collapsed,
  onToggle,
}: {
  groupKey: RuntimeTopGroupKey;
  count: number;
  onlineCount: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const title =
    groupKey === "machines"
      ? t("runtimes.groups.machines")
      : t("runtimes.groups.cloudServices");

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={title}
      className="mt-3 flex-row items-center gap-2 border-y border-border/60 bg-secondary/40 px-4 py-2 active:bg-secondary/70"
    >
      <Ionicons
        name={collapsed ? "chevron-forward" : "chevron-down"}
        size={14}
        color={palette.mutedForeground}
      />
      <Text className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </Text>
      <Text className="text-micro tabular-nums text-muted-foreground">
        {count}
      </Text>
      {onlineCount > 0 ? (
        <Text className="text-micro text-success tabular-nums">
          · {t("runtimes.groups.onlineCount", { count: onlineCount })}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * Header for the profiles nothing is serving — web's `OrphanRuntimeProfiles`
 * section title + description (runtimes-page.tsx:348-373). The description is
 * the only place that tells the user *why* these rows look offline and what to
 * do about them, so it stays even on a narrow screen.
 */
function UnassignedHeader() {
  const { t } = useTranslation();
  return (
    <View className="px-4 pt-6 pb-1.5 gap-1">
      <Text className="text-body font-semibold text-foreground">
        {t("runtimes.profiles.unassigned_title")}
      </Text>
      <Text className="text-caption text-muted-foreground/80">
        {t("runtimes.profiles.unassigned_description")}
      </Text>
    </View>
  );
}

/**
 * Machine header — the consolidation unit web's machine-grouped list renders.
 * Carries the machine title, section badge (Local / Remote / Cloud), health
 * dot + label, online count, running/queued workload and the principal CLI
 * version of the machine's daemon. Tapping it opens the machine detail page
 * (web's `/runtimes/[machineId]`); the rows underneath stay the per-provider
 * runtime shortcuts.
 */
function MachineHeader({
  machine,
  onPress,
}: {
  machine: RuntimeMachine;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const muted = palette.mutedForeground;
  const timeAgo = useTimeAgo();

  const stats = useMemo(() => {
    const parts: string[] = [];
    if (machine.onlineCount > 0) {
      parts.push(t("runtimes.machine.metrics.runtimes_hint", { count: machine.onlineCount }));
    }
    if (machine.runningCount > 0 || machine.queuedCount > 0) {
      parts.push(
        t("runtimes.machine.metrics.workload_hint", {
          running: machine.runningCount,
          queued: machine.queuedCount,
        }),
      );
    } else if (machine.runtimes.length > 0) {
      parts.push(t("runtimes.machine.metrics.workload_idle"));
    }
    if (machine.health !== "online" && machine.lastSeenAt) {
      parts.push(timeAgo(machine.lastSeenAt));
    }
    return parts.join(" · ");
  }, [machine, t, timeAgo]);

  return (
    <View className="px-4 pt-4 pb-1.5">
      <Pressable
        onPress={onPress}
        className="active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={t("runtimes.machine.open", { name: machine.title })}
      >
        <View className="flex-row items-center gap-3">
          <View className="size-8 rounded-lg bg-secondary items-center justify-center">
            <Ionicons
              name={MACHINE_ICON[machine.section]}
              size={16}
              color={muted}
            />
          </View>
          <View className="flex-1 min-w-0 gap-1">
            <View className="flex-row items-center gap-1.5 flex-wrap">
              <Text className="text-body font-semibold text-foreground" numberOfLines={1}>
                {machine.title}
              </Text>
              <View className="px-1.5 py-px rounded-full bg-secondary">
                <Text className="text-micro text-muted-foreground font-medium">
                  {t(`runtimes.machine.section_${machine.section}`)}
                </Text>
              </View>
              {machine.runtimes.length === 1 &&
              runtimeAccessBadge(machine.runtimes[0]!) === "public" ? (
                <View className="px-1.5 py-px rounded-full bg-info/10">
                  <Text className="text-micro text-info font-medium">
                    {t("runtimes.visibility.public")}
                  </Text>
                </View>
              ) : machine.runtimes.length === 1 &&
                runtimeAccessBadge(machine.runtimes[0]!) === "members" ? (
                <View className="px-1.5 py-px rounded-full bg-info/10">
                  <Text className="text-micro text-info font-medium">
                    {t("runtimes.access.label.members")}
                  </Text>
                </View>
              ) : null}
            </View>
            <View className="flex-row items-center gap-1.5">
              <View className={cn("size-1.5 rounded-full", HEALTH_DOT[machine.health])} />
              <Text className={cn("text-caption", HEALTH_TONE[machine.health])} numberOfLines={1}>
                {t(`runtimes.health.${machine.health}`)}
                {stats ? ` · ${stats}` : ""}
              </Text>
            </View>
          </View>
          {machine.cliVersion ? (
            <View className="px-1.5 py-px rounded bg-secondary shrink-0">
              <Text className="text-micro text-muted-foreground font-mono">
                CLI {machine.cliVersion}
              </Text>
            </View>
          ) : null}
          <Ionicons name="chevron-forward" size={14} color={muted} />
        </View>
      </Pressable>
    </View>
  );
}

function RuntimeRow({
  runtime,
  machineTitle,
  rateLimits,
  onPress,
}: {
  runtime: AgentRuntime;
  machineTitle: string;
  rateLimits?: RuntimeRateLimits;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const muted = palette.mutedForeground;
  const destructive = palette.destructive;
  const timeAgo = useTimeAgo();
  const health = deriveRuntimeHealth(runtime, Date.now());
  const pending = isPendingCustomRuntime(runtime);
  const disabled = isDisabledCustomRuntime(runtime);
  const isCustom = !!runtime.profile_id;
  const displayName = runtimeRowLabel(runtime, machineTitle);
  const command = pending ? pendingRuntimeCommandName(runtime) : null;
  // Web HealthCell's failure branch, checked before the pending one: a daemon
  // that tried and failed to resolve the profile's command reaches us as an
  // ordinary offline row (server writes runtime_profile_registration_error on
  // an upsert with no pending_custom_runtime flag), so `pending` is false for
  // it. Without this branch the row's only signal is the derived health —
  // "recently lost" then "offline" — which reads as a runtime that will come
  // back on its own, while the reason it never will stays hidden.
  const registrationFailure = customRuntimeRegistrationFailure(runtime);
  const accessBadge = runtimeAccessBadge(runtime);

  // Pair the dot colour with a filled badge tone, same split as web's
  // HealthCell (colored dot + caption label underneath).
  return (
    <Pressable onPress={onPress} className="px-4 py-3 active:bg-secondary">
      <View className="flex-row items-center gap-3">
        <View className="size-8 rounded-lg bg-secondary items-center justify-center">
          <Ionicons
            name={MODE_ICON[runtime.runtime_mode] ?? "server"}
            size={16}
            color={muted}
          />
        </View>
        <View className="flex-1 min-w-0 gap-0.5">
          <View className="flex-row items-center gap-1.5 flex-wrap">
            <Text className="text-body font-medium text-foreground" numberOfLines={1}>
              {displayName}
            </Text>
            {pending ? (
              // A placeholder says what it is *doing*, not what it is — web's
              // PendingRuntimeBadge replaces the Built-in/Custom chip.
              <View
                className={cn(
                  "px-1.5 py-px rounded-full",
                  disabled ? "bg-secondary" : "bg-warning/10",
                )}
              >
                <Text
                  className={cn(
                    "text-micro font-medium",
                    disabled ? "text-muted-foreground" : "text-warning",
                  )}
                >
                  {disabled
                    ? t("runtimes.list.badge_disabled")
                    : t("runtimes.list.badge_registering")}
                </Text>
              </View>
            ) : (
              /* Built-in vs Custom profile — profile_id is the discriminator. */
              <View className="px-1.5 py-px rounded-full bg-secondary">
                <Text className="text-micro text-muted-foreground font-medium">
                  {isCustom ? t("runtimes.kind.custom") : t("runtimes.kind.builtin")}
                </Text>
              </View>
            )}
            {/* Public and shared-with-members earn a chip; private-and-
                unshared is the default, so badging it would put a lock on
                nearly every row (web's VisibilityBadge returns null there). */}
            {accessBadge === "public" ? (
              <View className="px-1.5 py-px rounded-full bg-info/10">
                <Text className="text-micro text-info font-medium">
                  {t("runtimes.visibility.public")}
                </Text>
              </View>
            ) : accessBadge === "members" ? (
              /* Private-but-shared reads as its own scope on web too: without
                 this chip the row says nothing, and the granted member cannot
                 tell this machine apart from one they may not touch. */
              <View className="px-1.5 py-px rounded-full bg-info/10">
                <Text className="text-micro text-info font-medium">
                  {t("runtimes.access.label.members")}
                </Text>
              </View>
            ) : null}
          </View>
          <View className="flex-row items-center gap-1.5">
            {/* A placeholder is offline by construction, so the health dot
                would read as "this runtime is down" instead of "nothing has
                picked it up yet" — web drops the dot and states the wait.
                The failure test comes first, as in web's HealthCell: a row can
                carry both flags, and pending-first would leave a spinner on a
                runtime that has already given up. */}
            {registrationFailure ? (
              <Ionicons name="alert-circle" size={12} color={destructive} />
            ) : pending ? null : (
              <View className={cn("size-1.5 rounded-full", HEALTH_DOT[health])} />
            )}
            {/* Web puts the reason behind a `title` tooltip on the health cell
                and repeats it in the CLI column. A phone has no hover, so the
                reason goes inline where the daemon's own words are readable
                without a tap. */}
            <Text
              className={cn(
                "text-caption",
                registrationFailure
                  ? "text-destructive"
                  : pending && !disabled
                    ? "text-warning"
                    : "text-muted-foreground",
              )}
              numberOfLines={1}
              accessibilityLabel={
                registrationFailure
                  ? `${t("runtimes.list.pending_health_error")} · ${registrationFailure}`
                  : undefined
              }
            >
              {registrationFailure ? (
                t("runtimes.list.pending_health_error")
              ) : pending ? (
                disabled ? (
                  t("runtimes.list.pending_health_disabled")
                ) : isPendingCustomRuntimeWarning(runtime, Date.now()) ? (
                  t("runtimes.list.pending_health_warning")
                ) : (
                  t("runtimes.list.pending_health")
                )
              ) : (
                t(`runtimes.health.${health}`)
              )}
              {registrationFailure
                ? ` · ${registrationFailure}`
                : pending
                  ? command
                    ? ` · ${command}`
                    : ""
                  : `${runtime.provider ? ` · ${runtime.provider}` : ""}${
                      health !== "online" && runtime.last_seen_at
                        ? ` · ${timeAgo(runtime.last_seen_at)}`
                        : ""
                    }`}
            </Text>
          </View>
        </View>
        <RuntimeRateLimitCompactBar rateLimits={rateLimits} />
        <Ionicons name="chevron-forward" size={14} color={muted} />
      </View>
    </Pressable>
  );
}