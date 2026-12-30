/**
 * Linked pull-requests section on the issue detail page.
 *
 * Mirrors web's `pull-requests-section.tsx` + `pull-request-list.tsx`
 * (v0.17.4-myswy.1):
 *   - Header actions (gated on `data?.auto_complete` so older backends stay
 *     clean): "Link PR" modal sheet (`POST /api/issues/:id/pull-requests`) and
 *     section overflow menu (per-issue PR auto-complete toggle + PR merge
 *     settings shortcut).
 *   - Per-PR row: tap opens `pr.html_url` in browser; overflow menu shows link
 *     source (`manual` / `title` / `branch` / `auto`) and unlinks the PR with
 *     undo support (or announces status transition when unlinking moves the
 *     issue).
 *   - `AutoCompleteLine` below the PR list covering `waiting` (with target
 *     status icon & label), `not_merged` (with inline 1-tap remove when 1 PR),
 *     `all_merged`, and `issue_disabled` (with inline 1-tap re-enable).
 */
import { useState } from "react";
import { Alert, Linking, Pressable, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import type {
  GitHubPullRequest,
  GitHubPullRequestState,
  PRAutoComplete,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { StatusIcon } from "@/components/ui/status-icon";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { ApiError } from "@/data/api";
import { issuePullRequestsOptions } from "@/data/queries/github";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import {
  useLinkIssuePullRequest,
  useSetIssuePRAutoComplete,
  useUnlinkIssuePullRequest,
} from "@/data/mutations/github";
import { useWorkspaceStore } from "@/data/workspace-store";
import { ActionSheet } from "@/lib/action-sheet";
import { deriveGitHubSettings } from "@/lib/github-settings";
import { useTranslation } from "@/lib/i18n/react";
import { useStatusLabel } from "@/lib/status-options";
import { useTimeAgo } from "@/lib/time-ago";
import { useColorScheme } from "@/lib/use-color-scheme";
import {
  deriveChecksStatus,
  deriveMergeStatus,
  shouldShowPullRequestStats,
  type PullRequestChecksStatus,
  type PullRequestMergeStatus,
} from "@/lib/pull-request-status";

// Keep the same collapse threshold as web's PR_LIMIT_BEFORE_COLLAPSE
// (packages/views/issues/components/pull-request-list.tsx): show the
// first (LIMIT - 1) rows inline, fold the rest behind the toggle.
const PR_LIMIT_BEFORE_COLLAPSE = 4;

/** States in which PR merge automation has nothing left to do for this issue. */
const SETTLED_AUTO_COMPLETE_STATES = new Set(["terminal", "at_target"]);

type IoniconName = ComponentProps<typeof Ionicons>["name"];

const STATE_ICON: Record<GitHubPullRequestState, IoniconName> = {
  open: "git-pull-request",
  draft: "git-pull-request-outline",
  merged: "git-merge",
  closed: "git-pull-request",
};

function prLabel(pr: Pick<GitHubPullRequest, "number">): string {
  return `#${pr.number}`;
}

function mergeTargetStatus(autoComplete: PRAutoComplete): string {
  return autoComplete.target_status || "done";
}

function linkSourceLabel(
  pr: GitHubPullRequest,
  identifier: string,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (pr.link_source) {
    case "manual":
      return t("pullRequest.automation.sourceManual");
    case "title":
      return t("pullRequest.automation.sourceTitle", { identifier });
    case "branch":
      return t("pullRequest.automation.sourceBranch");
    default:
      return t("pullRequest.automation.sourceAuto");
  }
}

/** Web's lucide hues for each element, mapped to light/dark tokens:
 *  emerald-600/400, rose-600/400, violet-600/400, amber-600/400 and
 *  zinc-500/400 for muted. */
function usePrColors() {
  const { isDarkColorScheme } = useColorScheme();
  return {
    success: isDarkColorScheme ? "#34d399" : "#059669",
    danger: isDarkColorScheme ? "#fb7185" : "#e11d48",
    violet: isDarkColorScheme ? "#a78bfa" : "#7c3aed",
    warning: isDarkColorScheme ? "#fbbf24" : "#d97706",
    muted: isDarkColorScheme ? "#a1a1aa" : "#71717a",
  };
}

export function PullRequestList({
  issueId,
  identifier = "",
}: {
  issueId: string;
  identifier?: string;
}) {
  const { t } = useTranslation();
  const c = usePrColors();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const statusLabel = useStatusLabel(wsId);
  const [expanded, setExpanded] = useState(false);
  const [linkSheetOpen, setLinkSheetOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");

  const { data, isLoading } = useQuery(issuePullRequestsOptions(issueId));
  const { data: workspaces } = useQuery(workspaceListOptions());
  const workspace = workspaces?.find((w) => w.id === wsId);
  const { autoLinkPRs } = deriveGitHubSettings(workspace);

  const linkMutation = useLinkIssuePullRequest(issueId);
  const unlinkMutation = useUnlinkIssuePullRequest(issueId);
  const setAutoComplete = useSetIssuePRAutoComplete(issueId);

  const prs = data?.pull_requests ?? [];
  const autoComplete = data?.auto_complete ?? null;
  // Older backends send no auto_complete block and have no link/unlink/toggle
  // endpoints; keep the management affordances gated on its presence.
  const supported = autoComplete !== null;

  const useCollapse = prs.length >= PR_LIMIT_BEFORE_COLLAPSE;
  const expandedHead = useCollapse
    ? prs.slice(0, PR_LIMIT_BEFORE_COLLAPSE - 1)
    : prs;
  const collapsedTail = useCollapse
    ? prs.slice(PR_LIMIT_BEFORE_COLLAPSE - 1)
    : [];

  const handleUnlink = (pr: GitHubPullRequest) => {
    if (!autoComplete) return;
    const beforeState = autoComplete.state;
    unlinkMutation.mutate(pr.id, {
      onSuccess: (after) => {
        const moved =
          !SETTLED_AUTO_COMPLETE_STATES.has(beforeState) &&
          !!after.auto_complete &&
          SETTLED_AUTO_COMPLETE_STATES.has(after.auto_complete.state);
        if (moved && after.auto_complete) {
          Alert.alert(
            t("pullRequest.automation.unlinkedMoved", {
              pr: prLabel(pr),
              status: statusLabel(mergeTargetStatus(after.auto_complete)),
            }),
          );
          return;
        }
        Alert.alert(
          t("pullRequest.automation.unlinked", { pr: prLabel(pr) }),
          undefined,
          [
            { text: t("common.ok"), style: "cancel" },
            {
              text: t("pullRequest.automation.undo"),
              onPress: () => {
                linkMutation.mutate(
                  { pull_request_id: pr.id },
                  {
                    onError: () =>
                      Alert.alert(t("pullRequest.automation.linkFailed")),
                  },
                );
              },
            },
          ],
        );
      },
      onError: () => {
        Alert.alert(t("pullRequest.automation.unlinkFailed"));
      },
    });
  };

  const openSectionMenu = () => {
    if (!autoComplete) return;
    const disabled = autoComplete.issue_disabled;
    const workspaceEnabled = autoComplete.workspace_enabled;
    type Entry = { kind: string; label: string };
    const entries: Entry[] = [{ kind: "cancel", label: t("common.cancel") }];
    if (workspaceEnabled) {
      entries.push({
        kind: "toggle",
        label: disabled
          ? t("pullRequest.automation.enable")
          : t("pullRequest.automation.disable"),
      });
    }
    if (wsSlug) {
      entries.push({
        kind: "settings",
        label: t("pullRequest.automation.settings"),
      });
    }
    ActionSheet.showActionSheetWithOptions(
      {
        title: t("pullRequest.automation.sectionMenu"),
        options: entries.map((e) => e.label),
        cancelButtonIndex: 0,
      },
      (idx) => {
        const chosen = entries[idx]?.kind;
        if (chosen === "toggle") {
          setAutoComplete.mutate(!disabled, {
            onError: () =>
              Alert.alert(t("pullRequest.automation.updateFailed")),
          });
        } else if (chosen === "settings" && wsSlug) {
          router.push(`/${wsSlug}/more/settings/integrations`);
        }
      },
    );
  };

  const openRowMenu = (pr: GitHubPullRequest) => {
    const sourceText = linkSourceLabel(pr, identifier, t);
    ActionSheet.showActionSheetWithOptions(
      {
        title: `${prLabel(pr)} · ${sourceText}`,
        options: [t("common.cancel"), t("pullRequest.automation.unlink")],
        cancelButtonIndex: 0,
        destructiveButtonIndex: 1,
      },
      (idx) => {
        if (idx === 1) handleUnlink(pr);
      },
    );
  };

  const closeLinkSheet = () => {
    setLinkSheetOpen(false);
    setLinkUrl("");
    linkMutation.reset();
  };

  const submitLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed || linkMutation.isPending) return;
    linkMutation.mutate(
      { url: trimmed },
      {
        onSuccess: () => {
          closeLinkSheet();
        },
      },
    );
  };

  const linkError = linkMutation.error
    ? linkMutation.error instanceof ApiError && linkMutation.error.status === 404
      ? t("pullRequest.automation.linkNotFound")
      : linkMutation.error instanceof Error && linkMutation.error.message
        ? linkMutation.error.message
        : t("pullRequest.automation.linkFailed")
    : null;

  return (
    <View className="border-t border-border">
      <View className="flex-row items-center justify-between px-4 pt-2 pb-1">
        <Text className="text-caption uppercase tracking-wider text-muted-foreground font-medium">
          {t("pullRequest.sectionTitle")}
        </Text>
        {supported ? (
          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => setLinkSheetOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("pullRequest.automation.linkAction")}
              className="flex-row items-center gap-1 rounded-md px-2 py-1 active:bg-secondary"
            >
              <Ionicons name="add" size={14} color={c.muted} />
              <Text className="text-micro font-medium text-muted-foreground">
                {t("pullRequest.automation.linkAction")}
              </Text>
            </Pressable>
            <Pressable
              onPress={openSectionMenu}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("pullRequest.automation.sectionMenu")}
              className="rounded-md p-1 active:bg-secondary"
            >
              <Ionicons name="ellipsis-horizontal" size={15} color={c.muted} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {isLoading ? (
        <Text className="px-4 pb-2 text-micro text-muted-foreground">
          {t("pullRequest.loading")}
        </Text>
      ) : prs.length === 0 ? (
        <Text className="px-4 pb-2 text-micro leading-4 text-muted-foreground">
          {t("pullRequest.empty")}
        </Text>
      ) : (
        <View className="pb-2">
          {expandedHead.map((pr) => (
            <PullRequestRow
              key={pr.id}
              pr={pr}
              onPressMenu={supported ? () => openRowMenu(pr) : undefined}
            />
          ))}
          {useCollapse ? (
            <View>
              {expanded
                ? collapsedTail.map((pr) => (
                    <PullRequestRow
                      key={pr.id}
                      pr={pr}
                      onPressMenu={
                        supported ? () => openRowMenu(pr) : undefined
                      }
                    />
                  ))
                : null}
              <Pressable
                onPress={() => setExpanded((v) => !v)}
                hitSlop={6}
                className="px-4 py-1.5"
                accessibilityRole="button"
              >
                <Text className="text-micro text-muted-foreground">
                  {expanded
                    ? t("pullRequest.showLess")
                    : t("pullRequest.showMore", {
                        count: collapsedTail.length,
                      })}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {autoComplete ? (
            <AutoCompleteLine
              prs={prs}
              autoComplete={autoComplete}
              onUnlink={handleUnlink}
              onEnableAutoComplete={() =>
                setAutoComplete.mutate(false, {
                  onError: () =>
                    Alert.alert(t("pullRequest.automation.updateFailed")),
                })
              }
              busy={unlinkMutation.isPending || setAutoComplete.isPending}
            />
          ) : null}
        </View>
      )}

      <PickerSheet
        title={t("pullRequest.automation.linkAction")}
        visible={linkSheetOpen}
        onClose={closeLinkSheet}
      >
        <View className="px-4 py-4 gap-3">
          <TextField
            value={linkUrl}
            onChangeText={(next) => {
              setLinkUrl(next);
              if (linkMutation.error) linkMutation.reset();
            }}
            placeholder={t("pullRequest.automation.linkPlaceholder")}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            invalid={!!linkError}
            editable={!linkMutation.isPending}
            onSubmitEditing={submitLink}
            returnKeyType="done"
          />
          {linkError ? (
            <Text className="text-caption text-destructive">{linkError}</Text>
          ) : autoLinkPRs && identifier ? (
            <Text className="text-caption text-muted-foreground">
              {t("pullRequest.automation.linkHint", { identifier })}
            </Text>
          ) : null}
          <View className="flex-row justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onPress={closeLinkSheet}
              disabled={linkMutation.isPending}
            >
              <Text>{t("common.cancel")}</Text>
            </Button>
            <Button
              size="sm"
              onPress={submitLink}
              disabled={!linkUrl.trim() || linkMutation.isPending}
            >
              <Text>{t("pullRequest.automation.linkSubmit")}</Text>
            </Button>
          </View>
        </View>
      </PickerSheet>
    </View>
  );
}

function AutoCompleteLine({
  prs,
  autoComplete,
  onUnlink,
  onEnableAutoComplete,
  busy,
}: {
  prs: GitHubPullRequest[];
  autoComplete: PRAutoComplete;
  onUnlink: (pr: GitHubPullRequest) => void;
  onEnableAutoComplete: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const c = usePrColors();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const catalog = useIssueStatuses(wsId);
  const statusLabel = useStatusLabel(wsId);

  const named = autoComplete.pull_request_ids
    .map((id) => prs.find((pr) => pr.id === id))
    .filter((pr): pr is GitHubPullRequest => !!pr);
  const list = named.map(prLabel).join(", ");
  const target = mergeTargetStatus(autoComplete);
  const targetEntry = catalog.entryOf(target);
  const targetLabel = statusLabel(target);

  switch (autoComplete.state) {
    case "waiting": {
      if (named.length === 0) return null;
      return (
        <View className="mt-1 flex-row items-start gap-2 px-4 py-1.5">
          <Ionicons
            name="ellipse-outline"
            size={13}
            color={c.muted}
            style={{ marginTop: 2 }}
          />
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1">
            <Text className="text-caption text-muted-foreground">
              {t(
                named.length === 1
                  ? "pullRequest.automation.waitingToOne"
                  : "pullRequest.automation.waitingToOther",
                { prs: list },
              )}
            </Text>
            <View className="flex-row items-center gap-1">
              <StatusIcon
                status={target}
                category={targetEntry?.category}
                color={
                  targetEntry?.is_system
                    ? undefined
                    : (targetEntry?.color ?? undefined)
                }
                size={12}
              />
              <Text className="text-caption font-medium text-foreground">
                {targetLabel}
              </Text>
            </View>
          </View>
        </View>
      );
    }
    case "not_merged": {
      if (named.length === 0) return null;
      const only = named.length === 1 ? named[0] : undefined;
      return (
        <View className="mt-1 flex-row items-start gap-2 px-4 py-1.5">
          <Ionicons
            name="warning-outline"
            size={13}
            color={c.warning}
            style={{ marginTop: 2 }}
          />
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text className="text-caption text-muted-foreground">
              {t("pullRequest.automation.notMerged", { prs: list })}
            </Text>
            {only ? (
              <Pressable
                onPress={() => onUnlink(only)}
                disabled={busy}
                hitSlop={6}
                accessibilityRole="button"
              >
                <Text className="text-caption font-medium text-foreground underline">
                  {t("pullRequest.automation.notMergedAction")}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      );
    }
    case "all_merged":
      return (
        <View className="mt-1 flex-row items-start gap-2 px-4 py-1.5">
          <Ionicons
            name="checkmark-circle-outline"
            size={13}
            color={c.muted}
            style={{ marginTop: 2 }}
          />
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1">
            <Text className="text-caption text-muted-foreground">
              {t("pullRequest.automation.allMergedTo", { status: targetLabel })}
            </Text>
            <StatusIcon
              status={target}
              category={targetEntry?.category}
              color={
                targetEntry?.is_system
                  ? undefined
                  : (targetEntry?.color ?? undefined)
              }
              size={12}
            />
          </View>
        </View>
      );
    case "issue_disabled":
      return (
        <View className="mt-1 flex-row items-start gap-2 px-4 py-1.5">
          <Ionicons
            name="ban-outline"
            size={13}
            color={c.muted}
            style={{ marginTop: 2 }}
          />
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text className="text-caption text-muted-foreground">
              {t("pullRequest.automation.issueDisabled")}
            </Text>
            <Pressable
              onPress={onEnableAutoComplete}
              disabled={busy}
              hitSlop={6}
              accessibilityRole="button"
            >
              <Text className="text-caption font-medium text-foreground underline">
                {t("pullRequest.automation.issueDisabledAction")}
              </Text>
            </Pressable>
          </View>
        </View>
      );
    default:
      return null;
  }
}

function PullRequestRow({
  pr,
  onPressMenu,
}: {
  pr: GitHubPullRequest;
  onPressMenu?: () => void;
}) {
  const { t } = useTranslation();
  const c = usePrColors();
  const isDraft = pr.state === "draft";

  const stateColor = getStateColor(pr.state, c);

  const onOpen = async () => {
    if (!pr.html_url) return;
    const ok = await Linking.canOpenURL(pr.html_url);
    if (ok) void Linking.openURL(pr.html_url);
  };

  return (
    <View className={`flex-row items-start px-4 py-1.5 ${isDraft ? "opacity-80" : ""}`}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="link"
        accessibilityLabel={`${pr.title}`}
        className="flex-1 min-w-0 flex-row items-start gap-2 active:opacity-70"
      >
        <Ionicons
          name={STATE_ICON[pr.state] ?? "git-pull-request"}
          size={14}
          color={stateColor}
          style={{ marginTop: 2 }}
        />
        <View className="min-w-0 flex-1">
          <Text
            className="text-label text-foreground font-medium"
            numberOfLines={1}
          >
            {pr.title}
          </Text>
          <Text className="text-micro text-muted-foreground" numberOfLines={1}>
            {pr.repo_owner}/{pr.repo_name}#{pr.number} ·{" "}
            {getStateLabel(pr.state, t)}
            {pr.author_login ? ` · @${pr.author_login}` : ""}
          </Text>
          <PullRequestRowDetails pr={pr} />
        </View>
      </Pressable>
      {onPressMenu ? (
        <Pressable
          onPress={onPressMenu}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t("pullRequest.automation.rowMenu")}
          className="ml-2 p-1 rounded-md active:bg-secondary"
        >
          <Ionicons name="ellipsis-horizontal" size={14} color={c.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function PullRequestRowDetails({ pr }: { pr: GitHubPullRequest }) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const c = usePrColors();

  const showStats = shouldShowPullRequestStats({
    additions: pr.additions,
    deletions: pr.deletions,
    changed_files: pr.changed_files,
  });

  // Neither status element is shown for terminal PRs — the leading state
  // icon already conveys merged / closed, and CI / mergeability are no
  // longer actionable there (web-identical gate).
  const isTerminal = pr.state === "merged" || pr.state === "closed";
  const checksBadge = isTerminal
    ? null
    : getChecksBadge(deriveChecksStatus(pr), c, t);
  const mergeBadge = isTerminal
    ? null
    : getMergeBadge(deriveMergeStatus(pr), c, t);

  // A stale snapshot (GitHub outage / revoked key) greys out both elements
  // and shows the snapshot age instead of pretending the data is fresh.
  const stale = !isTerminal && pr.snapshot_stale === true;
  const staleText = stale
    ? pr.snapshot_fetched_at
      ? t("pullRequest.snapshotStale", { time: timeAgo(pr.snapshot_fetched_at) })
      : t("pullRequest.snapshotStaleUnknown")
    : null;

  if (!showStats && !checksBadge && !mergeBadge) return null;

  return (
    <View className="mt-0.5 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
      {showStats ? (
        <Text className="text-micro text-muted-foreground tabular-nums">
          <Text className="text-micro font-medium" style={{ color: c.success }}>
            +{pr.additions ?? 0}
          </Text>{" "}
          <Text className="text-micro font-medium" style={{ color: c.danger }}>
            −{pr.deletions ?? 0}
          </Text>{" "}
          · {t("pullRequest.filesCount", { count: pr.changed_files ?? 0 })}
        </Text>
      ) : null}
      {checksBadge ? (
        <PullRequestBadge
          badge={checksBadge}
          colors={c}
          stale={stale}
          staleText={staleText}
        />
      ) : null}
      {mergeBadge ? (
        <PullRequestBadge
          badge={mergeBadge}
          colors={c}
          stale={stale}
          staleText={staleText}
        />
      ) : null}
      {stale && staleText ? (
        <Text className="text-micro text-muted-foreground">{staleText}</Text>
      ) : null}
    </View>
  );
}

interface BadgeConfig {
  icon: IoniconName;
  label: string;
  color: string;
}

function PullRequestBadge({
  badge,
  stale,
  staleText,
}: {
  badge: BadgeConfig;
  colors: ReturnType<typeof usePrColors>;
  stale?: boolean;
  staleText?: string | null;
}) {
  return (
    <View
      className="flex-row items-center gap-1"
      style={stale ? { opacity: 0.6 } : undefined}
      accessibilityHint={staleText ?? undefined}
    >
      <Ionicons name={badge.icon} size={12} color={badge.color} />
      <Text className="text-micro text-muted-foreground">{badge.label}</Text>
    </View>
  );
}

// CI element. A current snapshot with a null rollup renders "no checks yet";
// an unavailable/disabled snapshot renders nothing.
function getChecksBadge(
  status: PullRequestChecksStatus,
  c: ReturnType<typeof usePrColors>,
  t: (key: string, params?: Record<string, string | number>) => string,
): BadgeConfig | null {
  switch (status.kind) {
    case "failed":
      return {
        icon: "close-circle",
        color: c.danger,
        label: checksFailedLabel(status, t),
      };
    case "pending":
      return {
        icon: "ellipse-outline",
        color: c.warning,
        label: t("pullRequest.checksRunning", {
          passed: status.passed,
          total: status.total,
          running: status.running,
        }),
      };
    case "passed":
      return {
        icon: "checkmark-circle",
        color: c.success,
        label: t("pullRequest.checksAllPassed", { total: status.total }),
      };
    case "none":
      return {
        icon: "ellipse-outline",
        color: c.muted,
        label: t("pullRequest.checksNone"),
      };
    case "unavailable":
      return null;
  }
}

function checksFailedLabel(
  status: Extract<PullRequestChecksStatus, { kind: "failed" }>,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  const shown = status.names.slice(0, 2);
  if (shown.length === 0) {
    return t("pullRequest.checksFailedCount", {
      failed: status.failed,
      total: status.total,
    });
  }
  const remaining = status.names.length - shown.length;
  const parts = [...shown];
  if (remaining > 0) {
    parts.push(t("pullRequest.checksMore", { count: remaining }));
  }
  return t("pullRequest.checksFailedNamed", {
    failed: status.failed,
    total: status.total,
    names: parts.join(", "),
  });
}

// Mergeability element. Returns null for the "none" state — when GitHub has
// not decided, the card asserts neither "conflict" nor "ready".
function getMergeBadge(
  status: PullRequestMergeStatus,
  c: ReturnType<typeof usePrColors>,
  t: (key: string, params?: Record<string, string | number>) => string,
): BadgeConfig | null {
  switch (status.kind) {
    case "conflicting":
      return {
        icon: "alert-circle",
        color: c.warning,
        label: t("pullRequest.mergeConflicting"),
      };
    case "ready":
      return {
        icon: "checkmark-circle",
        color: c.success,
        label: t("pullRequest.mergeReady"),
      };
    case "blocked":
      return {
        icon: "ban-outline",
        color: c.muted,
        label: t("pullRequest.mergeBlocked"),
      };
    case "behind":
      return {
        icon: "ban-outline",
        color: c.muted,
        label: t("pullRequest.mergeBehind"),
      };
    case "unstable":
      return {
        icon: "ban-outline",
        color: c.muted,
        label: t("pullRequest.mergeUnstable"),
      };
    case "has_hooks":
      return {
        icon: "ban-outline",
        color: c.muted,
        label: t("pullRequest.mergeHasHooks"),
      };
    case "none":
      return null;
  }
}

function getStateColor(
  state: GitHubPullRequestState,
  c: ReturnType<typeof usePrColors>,
): string {
  switch (state) {
    case "open":
      return c.success;
    case "merged":
      return c.violet;
    case "closed":
      return c.danger;
    case "draft":
    default:
      return c.muted;
  }
}

function getStateLabel(
  state: GitHubPullRequestState,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (state) {
    case "open":
      return t("pullRequest.stateOpen");
    case "draft":
      return t("pullRequest.stateDraft");
    case "merged":
      return t("pullRequest.stateMerged");
    case "closed":
      return t("pullRequest.stateClosed");
    default:
      return state;
  }
}
