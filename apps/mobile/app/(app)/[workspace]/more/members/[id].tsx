/**
 * Member detail screen. Reached from the members list row (keyed by the
 * workspace-membership id, unique within the workspace). Mirrors web's
 * member-detail read surface: header avatar + name + role badge + email,
 * then a profile section (role, joined, user id) and — when the current
 * user may manage this member — a Manage section.
 *
 * Management guards mirror web's members-tab (packages/views/settings/
 * components/members-tab.tsx:100-103):
 *   - canEditRole / canRemove = canManage && !isSelf && (role !== "owner"
 *     || the actor is an owner)
 *   - the workspace's last owner cannot be demoted
 *   - the server remains the authoritative permission gate: PATCH/DELETE
 *     reject unauthorized calls regardless of what the UI shows.
 *
 * No optimistic patching (iteration-24 lesson: patch with the authoritative
 * response object, don't hand-roll it) — both mutations settle with a
 * members-list invalidate, so badge changes and removals re-read truth.
 * Remove navigates back on success.
 */
import { useCallback, useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { MemberRole } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { CatalogStatus } from "@/components/catalog/catalog-status";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { ActorIssuesPanel } from "@/components/issue/actor-issues-panel";
import { memberListOptions } from "@/data/queries/members";
import { issueKeys } from "@/data/queries/issue-keys";
import { useUpdateMemberRole, useRemoveMember } from "@/data/mutations/members";
import { useAuthStore } from "@/data/auth-store";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useTranslation } from "@/lib/i18n/react";
import { formatDateTime } from "@/lib/autopilot-format";
import { ActionSheet } from "@/lib/action-sheet";
import {
  memberManageGuards,
  roleChangeOptions,
  roleNeedsProjects,
  seatChangeHint,
} from "@/lib/member-guards";
import { WORKSPACE_GUESTS_FLAG } from "@multica/core/feature-flags";
import { useFeatureEnabled } from "@/data/queries/config";
import { GuestProjectsSheet } from "@/components/member/guest-projects-sheet";
import { recordRead } from "@/lib/catalog-read";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

// Same four-role map as the members list (iteration 309); the guest entry is
// what used to be a compile error — the detail page had no badge for a role the
// server can send.
const ROLE_BADGE: Record<MemberRole, string> = {
  owner: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  admin: "bg-brand/10 text-brand",
  member: "bg-muted text-muted-foreground",
  guest: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

export default function MemberDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const user = useAuthStore((s) => s.user);
  const { t } = useTranslation();
  const theme = useThemePalette();
  const queryClient = useQueryClient();

  const membersQ = useQuery(memberListOptions(wsId));
  const members = membersQ.data;
  const workspaces = useQuery(workspaceListOptions());
  const updateRole = useUpdateMemberRole();
  const removeMember = useRemoveMember();

  const workspace = workspaces.data?.find((w) => w.id === wsId);
  const member = members?.find((m) => m.id === id) ?? null;
  // The member row comes out of the workspace member list, resolved through
  // `recordRead` (MYS-1908): a failed list read used to render
  // 「还没有成员」 for a member who is right there.
  const read = recordRead(member, [membersQ]);
  const currentMember =
    members?.find((m) => m.user_id === user?.id) ?? null;

  // === Management guards (web members-tab parity) ===
  // Extracted pure function (lib/member-guards.ts) so the self-protection
  // / owner-protection rules are unit-tested — see member-guards.test.ts.
  // ownerCount feeds the last-owner demotion guard, exactly as web counts
  // `members.filter((m) => m.role === "owner")` (members-tab.tsx:255).
  const ownerCount = members?.filter((m) => m.role === "owner").length ?? 0;
  const { canEditRole, canRemove, canManageOwners, wouldDemoteLastOwner } =
    memberManageGuards({
      currentRole: currentMember?.role,
      currentUserId: user?.id,
      target: member,
      ownerCount,
    });

  // Whether this deployment offers guests (iteration 309). Live: true. A flag
  // read rather than a constant so a self-host deployment that turns guests off
  // simply never sees the option — matching web's `guestsEnabled` gate.
  const guestsEnabled = useFeatureEnabled(WORKSPACE_GUESTS_FLAG, false);

  // The picker draft for a pending demotion to guest. `null` means the sheet is
  // closed; the role change only fires once projects are confirmed, because the
  // server rejects a guest with none.
  const [guestDraft, setGuestDraft] = useState<{
    initialProjectIds: string[];
  } | null>(null);

  const onChangeRolePress = useCallback(() => {
    if (!member) return;
    const roles = roleChangeOptions({
      canManageOwners,
      guestsEnabled,
      targetIsGuest: member.role === "guest",
    });
    ActionSheet.showActionSheetWithOptions(
      {
        title: t("members.detail.changeRole"),
        // Web pairs each role with what it costs when crossing the guest line
        // ("Takes 1 seat" / "Frees a seat"). The sheet has one string per
        // option, so the hint rides on the label — the change is silent on the
        // server and billing-relevant, so it must not be invisible.
        options: [
          ...roles.map((r) => {
            const hint = seatChangeHint({ from: member.role, to: r });
            const label =
              member.role === "guest" && r === "member"
                ? t("members.makeMember")
                : t(`members.role.${r}`);
            if (hint === "takes-seat") return `${label} · ${t("members.takesSeat")}`;
            if (hint === "frees-seat") return `${label} · ${t("members.freesSeat")}`;
            return label;
          }),
          t("common.cancel"),
        ],
        cancelButtonIndex: roles.length,
      },
      (index) => {
        const nextRole = roles[index] ?? null;
        if (nextRole == null || nextRole === member.role || !wsId) return;
        // Web disables the demote entry for the last owner with an
        // explanatory hint (members-tab.tsx:133-155). The action sheet has no
        // per-option disabled state, so the tap is intercepted instead —
        // same outcome, and the server would reject the write anyway.
        if (nextRole !== "owner" && wouldDemoteLastOwner) {
          Alert.alert(
            t("members.detail.changeRole"),
            t("members.detail.cannotDemoteLastOwner"),
          );
          return;
        }
        // Becoming a guest needs projects FIRST: the role write carries them,
        // and the API 400s a guest with none. Open the picker and let its
        // confirm run the single write.
        if (roleNeedsProjects(nextRole)) {
          setGuestDraft({ initialProjectIds: [] });
          return;
        }
        updateRole.mutate(
          { memberId: member.id, role: nextRole },
          {
            onSuccess: () => Alert.alert(t("members.detail.roleUpdated")),
            onError: (err) =>
              Alert.alert(
                t("members.detail.roleUpdateFailed"),
                err instanceof Error ? err.message : t("common.unknownError"),
              ),
          },
        );
      },
    );
  }, [
    member,
    updateRole,
    wsId,
    t,
    canManageOwners,
    wouldDemoteLastOwner,
    guestsEnabled,
  ]);

  /**
   * Confirm a demotion to guest: one request carries the new role AND its
   * projects (web's `UpdateMemberRequest.project_ids`). Sending the role alone
   * first would 400, and sending projects after would be a second write that
   * can fail on its own — one request, one outcome.
   */
  const onConfirmGuestDemotion = useCallback(
    (projectIds: string[]) => {
      if (!member) return;
      updateRole.mutate(
        { memberId: member.id, role: "guest", projectIds },
        {
          onSuccess: () => {
            setGuestDraft(null);
            Alert.alert(t("members.detail.roleUpdated"));
          },
          onError: (err) => {
            setGuestDraft(null);
            Alert.alert(
              t("members.detail.roleUpdateFailed"),
              err instanceof Error ? err.message : t("common.unknownError"),
            );
          },
        },
      );
    },
    [member, updateRole, t],
  );

  const onRemovePress = useCallback(() => {
    if (!member || !wsSlug || !workspace) return;
    Alert.alert(
      t("members.detail.removeTitle", { name: member.name }),
      t("members.detail.removeMessage", {
        name: member.name,
        workspace: workspace.name,
      }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("members.detail.removeAction"),
          style: "destructive",
          onPress: () => {
            removeMember.mutate(member.id, {
              onSuccess: () => router.back(),
              onError: (err) =>
                Alert.alert(
                  t("members.detail.removeFailed"),
                  err instanceof Error ? err.message : t("common.unknownError"),
                ),
            });
          },
        },
      ],
    );
  }, [member, wsSlug, workspace, removeMember, t]);

  return (
    <>
      <Stack.Screen options={{ title: t("screen.members") }} />
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="pb-8"
        refreshControl={
          <RefreshControl
            refreshing={membersQ.isRefetching}
            onRefresh={() => {
              void membersQ.refetch();
              // The actor-issues panel queries are actor-scoped — refresh the
              // shared prefix so a pull updates the member's Issues surface.
              queryClient.invalidateQueries({ queryKey: issueKeys.actorAll(wsId) });
            }}
            tintColor={theme.mutedForeground}
          />
        }
      >
        {!read.isResolved ? (
          <View className="flex-1 pt-24">
            <CatalogStatus
              state={read.state}
              onRetry={read.retry}
              layout="centered"
            />
          </View>
        ) : !member ? (
          <View className="flex-1 pt-16">
            <CatalogStatus
              state="empty"
              onRetry={read.retry}
              emptyMessage={t("members.notFound")}
              layout="centered"
            />
          </View>
        ) : (
          <>
            {/* Header */}
            <View className="px-4 pt-4 flex-row items-center gap-3">
              <ActorAvatar type="member" id={member.user_id} size={56} />
              <View className="flex-1 min-w-0 gap-0.5">
                <View className="flex-row items-center gap-2">
                  <Text
                    className="flex-1 text-title-sm font-semibold text-foreground"
                    numberOfLines={1}
                  >
                    {member.name}
                  </Text>
                  <RoleBadge role={member.role} />
                </View>
                <Text className="text-body text-muted-foreground" numberOfLines={1}>
                  {member.email}
                </Text>
              </View>
            </View>

            {/* Profile */}
            <SectionTitle>{t("members.detail.profile")}</SectionTitle>
            <View className="px-4 gap-3">
              <PropertyRow label={t("members.detail.role")} icon="shield-outline">
                <Text className="flex-1 text-body text-foreground">
                  {t(`members.role.${member.role}`)}
                </Text>
              </PropertyRow>
              <PropertyRow label={t("members.detail.joined")} icon="time-outline">
                <Text className="flex-1 text-body text-foreground">
                  {formatDateTime(member.created_at)}
                </Text>
              </PropertyRow>
            </View>

            {/* Issues — this member's assigned/created issues (web
                common/actor-issues-panel.tsx, member-detail page). */}
            <ActorIssuesPanel
              actorType="member"
              actorId={member.user_id}
              sectionTitleKey="members.detail.issues"
            />

            {/* Manage (owner/admin, non-self, non-owner target only) */}
            {canEditRole || canRemove ? (
              <>
                <SectionTitle>{t("members.detail.manage")}</SectionTitle>
                <View className="px-4 gap-2">
                  {canEditRole ? (
                    <ManageRow
                      icon="swap-horizontal-outline"
                      label={t("members.detail.changeRole")}
                      tint={theme.foreground}
                      onPress={onChangeRolePress}
                    />
                  ) : null}
                  {canRemove ? (
                    <ManageRow
                      icon="person-remove-outline"
                      label={t("members.detail.removeAction")}
                      tint={theme.destructive}
                      onPress={onRemovePress}
                    />
                  ) : null}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Demotion to guest: the sheet collects the projects the role write
          carries (iteration 309). Kept outside the ScrollView so it overlays
          the whole page. */}
      <GuestProjectsSheet
        visible={guestDraft !== null}
        wsId={wsId}
        initialProjectIds={guestDraft?.initialProjectIds ?? []}
        confirmLabel={t("members.role.guest")}
        busy={updateRole.isPending}
        onCancel={() => setGuestDraft(null)}
        onConfirm={onConfirmGuestDemotion}
      />
    </>
  );
}

function RoleBadge({ role }: { role: MemberRole }) {
  const { t } = useTranslation();
  return (
    <View
      className={cn(
        "px-2 py-0.5 rounded-full border border-border",
        ROLE_BADGE[role],
      )}
    >
      <Text className="text-micro font-medium">
        {t(`members.role.${role}`)}
      </Text>
    </View>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text className="px-4 pt-5 pb-2 text-caption uppercase tracking-wider text-muted-foreground font-medium">
      {children}
    </Text>
  );
}

function PropertyRow({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  children: React.ReactNode;
}) {
  const palette = useThemePalette();
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons
        name={icon}
        size={15}
        color={palette.mutedForeground}
      />
      <Text className="w-20 text-caption text-muted-foreground">{label}</Text>
      <View className="flex-1 flex-row items-center">{children}</View>
    </View>
  );
}

function ManageRow({
  icon,
  label,
  tint,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  tint: string;
  onPress: () => void;
}) {
  const palette = useThemePalette();
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center gap-2 rounded-lg border border-border bg-background px-3 py-3 active:bg-secondary"
    >
      <Ionicons name={icon} size={17} color={tint} />
      <Text className="flex-1 text-body" style={{ color: tint }}>
        {label}
      </Text>
      <Ionicons
        name="chevron-forward"
        size={14}
        color={palette.mutedForeground}
      />
    </Pressable>
  );
}