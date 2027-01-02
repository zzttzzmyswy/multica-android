/**
 * Compact PR status chips for Issue list rows and board cards.
 *
 * Mirrors web `packages/views/issues/components/pull-request-chips.tsx`:
 *   - One workspace-wide query (`GET /api/issues/pull-requests`) provided at
 *     the issue-surface level via `IssuePullRequestSummariesProvider` — zero
 *     requests when `cardProperties.pullRequests` is off, and zero per-row
 *     `useQuery` observers on 200+ item FlashLists.
 *   - `IssuePullRequestChipsForIssue` is a tiny memoized leaf child so
 *     `IssueRow` and `BoardCard` themselves do not re-render when the PR
 *     summary map resolves or refreshes.
 *   - Outside a provider (e.g. sub-issue rows inside issue detail), the leaf
 *     sees `null` context and immediately renders `null`.
 */
import { createContext, memo, useContext, type ComponentProps, type ReactNode } from "react";
import { Linking, Pressable, View, type GestureResponderEvent } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import type {
  GitHubPullRequestState,
  IssuePullRequestSummary,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import {
  issuePullRequestSummariesOptions,
  type IssuePullRequestSummariesByIssue,
} from "@/data/queries/github";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  formatPullRequestChipsModel,
  isSafePullRequestUrl,
} from "@/lib/pull-request-chips";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

type IoniconName = ComponentProps<typeof Ionicons>["name"];

const STATE_ICON: Record<GitHubPullRequestState, IoniconName> = {
  open: "git-pull-request",
  draft: "git-pull-request-outline",
  merged: "git-merge",
  closed: "git-pull-request",
};

const EMPTY_SUMMARIES: readonly IssuePullRequestSummary[] = [];

const IssuePullRequestSummariesContext =
  createContext<IssuePullRequestSummariesByIssue | null>(null);

/**
 * Provides workspace-wide PR summaries to every `IssueRow` and `BoardCard`
 * inside an issue surface with a single TanStack Query subscription.
 * When `enabled` is false (`cardProperties.pullRequests === false`), the query
 * is disabled and no network request fires.
 */
export function IssuePullRequestSummariesProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { data } = useQuery({
    ...issuePullRequestSummariesOptions(wsId),
    enabled: enabled && !!wsId,
  });

  return (
    <IssuePullRequestSummariesContext.Provider
      value={enabled ? (data ?? null) : null}
    >
      {children}
    </IssuePullRequestSummariesContext.Provider>
  );
}

function usePrChipColors() {
  const { isDarkColorScheme } = useColorScheme();
  return {
    open: isDarkColorScheme ? "#34d399" : "#059669",
    draft: isDarkColorScheme ? "#a1a1aa" : "#71717a",
    merged: isDarkColorScheme ? "#a78bfa" : "#7c3aed",
    closed: isDarkColorScheme ? "#fb7185" : "#e11d48",
  };
}

function stateAccessibilityLabel(
  state: GitHubPullRequestState,
  t: (key: string) => string,
): string {
  switch (state) {
    case "merged":
      return t("pullRequest.stateMerged");
    case "closed":
      return t("pullRequest.stateClosed");
    case "draft":
      return t("pullRequest.stateDraft");
    default:
      return t("pullRequest.stateOpen");
  }
}

export const IssuePullRequestChips = memo(function IssuePullRequestChips({
  pullRequests,
  max = 2,
  className,
}: {
  pullRequests: readonly IssuePullRequestSummary[];
  max?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const colors = usePrChipColors();

  if (pullRequests.length === 0) return null;

  const model = formatPullRequestChipsModel(pullRequests, max);
  if (model.visible.length === 0) return null;

  const handlePress = (e: GestureResponderEvent, url: string) => {
    e.stopPropagation();
    if (!isSafePullRequestUrl(url)) return;
    void Linking.openURL(url);
  };

  return (
    <View className={cn("flex-row flex-wrap items-center gap-1", className)}>
      {model.visible.map(({ pr, state, repoPrefix, numberLabel }) => {
        const iconName = STATE_ICON[state];
        const iconColor = colors[state];
        const stateText = stateAccessibilityLabel(state, t);
        const a11yLabel = `${pr.repo_owner}/${pr.repo_name}${numberLabel} · ${stateText}`;
        return (
          <Pressable
            key={pr.id}
            onPress={(e) => handlePress(e, pr.html_url)}
            hitSlop={4}
            accessibilityRole="link"
            accessibilityLabel={a11yLabel}
            className="max-w-[140px] flex-row items-center gap-1 rounded-full bg-secondary/70 px-1.5 py-0.5 active:bg-secondary"
          >
            <Ionicons name={iconName} size={11} color={iconColor} />
            <View className="flex-row items-center min-w-0">
              {repoPrefix ? (
                <Text
                  numberOfLines={1}
                  className="min-w-0 shrink text-micro text-muted-foreground"
                >
                  {repoPrefix}
                </Text>
              ) : null}
              <Text className="shrink-0 text-micro font-medium text-muted-foreground tabular-nums">
                {numberLabel}
              </Text>
            </View>
          </Pressable>
        );
      })}
      {model.hiddenCount > 0 ? (
        <Text className="text-micro text-muted-foreground tabular-nums">
          +{model.hiddenCount}
        </Text>
      ) : null}
    </View>
  );
});

/**
 * Isolated leaf slot reading the surface-level PR summaries map. Returns `null`
 * immediately when disabled, outside a provider, or when the issue has no PRs.
 */
export const IssuePullRequestChipsForIssue = memo(
  function IssuePullRequestChipsForIssue({
    issueId,
    enabled = true,
    max = 2,
    className,
  }: {
    issueId: string;
    enabled?: boolean;
    max?: number;
    className?: string;
  }) {
    const byIssue = useContext(IssuePullRequestSummariesContext);
    if (!enabled || !byIssue) return null;
    const prs = byIssue[issueId] ?? EMPTY_SUMMARIES;
    if (prs.length === 0) return null;
    return (
      <IssuePullRequestChips
        pullRequests={prs}
        max={max}
        className={className}
      />
    );
  },
);
