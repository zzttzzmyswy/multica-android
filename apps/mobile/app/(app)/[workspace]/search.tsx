/**
 * Workspace global search modal.
 *
 * Mirrors packages/views/search/search-command.tsx but is scoped to
 * search-only — mobile IA puts page nav in the More popover and
 * workspace switching in Settings, so a command-palette here would
 * duplicate them (see feedback_mobile_ia_main_vs_more).
 *
 * Iteration 205 narrows that boundary rather than moving it: the header stays
 * the only entry point, and the field gains an answer for queries it used to
 * reject outright. Before this, typing `settings` matched nothing (the server
 * searches issues and projects) and the screen said "No results" — a dead end
 * for anyone who reasonably typed a destination. It now also answers with
 * web's Pages and Commands groups (`lib/search-commands.ts`): 8 destinations
 * and the 3 theme switches. Nav is still reachable from the More popover; this
 * is a second route to it, not a replacement.
 *
 * Result categories, ordering (pages → commands → live projects → live issues
 * → a trailing Cancelled section — see lib/search-rows.ts), debounce (300ms),
 * abort policy, and Recent rendering mirror the web source.
 * Highlight + snippet lines preserve the "why did this match" signal users
 * rely on when scanning results, and the row's trailing slot carries the
 * assignee so "who owns this" survives the scan too.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  Text as RNText,
  View,
  type ListRenderItem,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  Issue,
  MemberWithUser,
  SearchDocResult,
  SearchIssueResult,
  SearchProjectResult,
} from "@multica/core/types";
import { SearchField } from "@/components/ui/search-field";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import { StatusIcon } from "@/components/ui/status-icon";
import { PriorityIcon } from "@/components/ui/priority-icon";
import { ProjectIcon } from "@/components/ui/project-icon";
import { ProjectStatusIcon } from "@/components/ui/project-status-icon";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { api } from "@/data/api";
import { getWebBaseUrl } from "@/data/server-config";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  selectViewedIssueIds,
  useViewedIssuesStore,
} from "@/data/viewed-issues-store";
import { issueDetailOptions, issueTimelineOptions } from "@/data/queries/issues";
import { memberListOptions } from "@/data/queries/members";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { useCommentCollapseStore } from "@/data/stores/comment-collapse-store";
import { useResolvedExpandStore } from "@/data/stores/resolved-expand-store";
import {
  resolvedThreadRootIds,
  rootCommentIds,
} from "@/lib/thread-resolution";
import { projectStatusLabel } from "@/lib/project-status";
import { buildSearchRows, type RowItem } from "@/lib/search-rows";
import {
  buildSearchCommands,
  buildSearchPages,
  filterSearchCommands,
  filterSearchPages,
  type SearchCommand,
  type SearchCommandKey,
  type SearchPage,
  type SearchPageKey,
} from "@/lib/search-commands";
import { searchHighlightParts } from "@/lib/search-highlight";
import { searchIssueSnippets } from "@/lib/search-snippets";
import { filterMemberMatches } from "@/lib/member-search";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useColorScheme } from "@/lib/use-color-scheme";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const DEBOUNCE_MS = 300;
const ISSUE_LIMIT = 20;
const PROJECT_LIMIT = 10;
const DOC_LIMIT = 10;
/**
 * How many of the stored recents to render. Web renders the whole
 * `MAX_RECENT_ISSUES` bucket (20) — this matches it, and the store's capacity
 * (`data/viewed-issues-store.ts` CAPACITY) is 20 for the same reason. It used
 * to be 5 against a capacity of 10, so a phone in an 11-project workspace
 * answered "what was I just looking at?" with a third of what web showed.
 */
const RECENT_LIMIT = 20;

// =====================================================
// HighlightText — mobile port of web's HighlightText
// =====================================================
// Web uses an HTML <mark> which doesn't exist in RN, so we segment the
// string ourselves and wrap matched parts in a styled <Text>. Same regex
// escape + case-insensitive substring match as
// packages/views/search/search-command.tsx:55-89.

interface HighlightTextProps {
  text: string;
  query: string;
  className?: string;
  numberOfLines?: number;
}

function HighlightText({
  text,
  query,
  className,
  numberOfLines,
}: HighlightTextProps) {
  const palette = useThemePalette();
  const parts = useMemo(() => searchHighlightParts(text, query), [text, query]);
  return (
    <Text className={className} numberOfLines={numberOfLines}>
      {parts.map((part, index) =>
        part.hit ? (
          <RNText key={index} style={{ backgroundColor: palette.secondary, color: palette.foreground, fontWeight: "700" }}>
            {part.text}
          </RNText>
        ) : part.text,
      )}
    </Text>
  );
}

// =====================================================
// Row item types — drives the single FlatList render
// =====================================================
// RowItem + buildSearchRows live in lib/search-rows.ts so the ordering rules
// (including the cancelled partition) are testable without mounting the screen.

function navigateOnTap(slug: string | null, path: string) {
  // Search is `presentation: "modal"` (see (app)/[workspace]/_layout.tsx).
  // `router.replace` swaps the modal out for the destination in a single
  // atomic transition — the new screen renders with its own presentation
  // (default `card`), and the resulting history is `[..., inbox, detail]`,
  // so the user's back gesture lands on the screen that was under search.
  if (!slug) return;
  router.replace(path);
}

/**
 * Trailing assignee avatar, mirroring web's `IssueAssigneeAvatar`
 * (search-command.tsx:111-127). Renders nothing when the issue is unassigned —
 * an empty actor chip would read as "assigned to nobody in particular" rather
 * than "unassigned".
 */
function IssueAssigneeAvatar({
  assigneeType,
  assigneeId,
}: {
  assigneeType?: string | null;
  assigneeId?: string | null;
}) {
  if (!assigneeType || !assigneeId) return null;
  return (
    <ActorAvatar
      type={assigneeType as React.ComponentProps<typeof ActorAvatar>["type"]}
      id={assigneeId}
      size={20}
    />
  );
}

interface SearchIssueRowProps {
  item: SearchIssueResult;
  query: string;
  slug: string | null;
}

function SearchIssueRow({ item, query, slug }: SearchIssueRowProps) {
  const palette = useThemePalette();
  // One line per snippet kind, in web's order (description then comment);
  // a result can carry both. Reading the canonical fields rather than
  // `match_source` + `matched_snippet` is what makes a description-only hit
  // visible at all — see lib/search-snippets.ts for the server field semantics.
  const snippets = searchIssueSnippets(item);
  const muted = palette.mutedForeground;
  const statusEntry = useIssueStatuses().entryOf(item.status);
  return (
    <Pressable
      onPress={() => navigateOnTap(slug, `/${slug}/issue/${item.id}`)}
      accessibilityRole="button"
      className="mx-3 min-h-12 gap-1.5 rounded-xl px-3 py-3 active:bg-secondary"
    >
      <HighlightText
        text={item.title}
        query={query}
        className="text-body-lg font-semibold text-foreground"
        numberOfLines={2}
      />
      <View className="flex-row flex-wrap items-center gap-2">
        <StatusIcon
          status={item.status}
          category={statusEntry?.category}
          color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
          size={14}
        />
        <PriorityIcon priority={item.priority} size={14} />
        <Text className="shrink text-caption font-medium text-muted-foreground" numberOfLines={1}>
          {item.identifier}
        </Text>
        <IssueAssigneeAvatar assigneeType={item.assignee_type} assigneeId={item.assignee_id} />
      </View>
      {snippets.map((snippet) => (
        <View key={snippet.kind} className="flex-row items-start gap-2 rounded-lg bg-surface-1 px-2 py-1.5">
          <Ionicons
            name={snippet.kind === "description" ? "document-text-outline" : "chatbubble-outline"}
            size={13}
            color={muted}
            style={{ marginTop: 2 }}
          />
          <HighlightText
            text={snippet.text}
            query={query}
            className="min-w-0 flex-1 text-caption text-muted-foreground"
            numberOfLines={2}
          />
        </View>
      ))}
    </Pressable>
  );
}

interface SearchProjectRowProps {
  item: SearchProjectResult;
  query: string;
  slug: string | null;
}

function SearchProjectRow({ item, query, slug }: SearchProjectRowProps) {
  const showSnippet =
    item.match_source === "description" && !!item.matched_snippet;
  return (
    <Pressable
      onPress={() => navigateOnTap(slug, `/${slug}/project/${item.id}`)}
      accessibilityRole="button"
      className="mx-3 min-h-12 rounded-xl px-3 py-3 active:bg-secondary"
    >
      <View className="flex-row items-start gap-3">
        <View className="size-8 items-center justify-center rounded-lg bg-surface-1">
          <ProjectIcon icon={item.icon} size="md" />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <HighlightText
            text={item.title}
            query={query}
            className="text-body-lg font-semibold text-foreground"
            numberOfLines={2}
          />
          <View className="flex-row items-center gap-1.5">
            <ProjectStatusIcon status={item.status} size={12} />
            <Text className="shrink text-caption text-muted-foreground">{projectStatusLabel(item.status)}</Text>
          </View>
          {showSnippet ? (
            <HighlightText
              text={item.matched_snippet ?? ""}
              query={query}
              className="text-caption text-muted-foreground"
              numberOfLines={2}
            />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

interface SearchDocRowProps {
  item: SearchDocResult;
  query: string;
  slug: string | null;
}

function SearchDocRow({ item, query, slug }: SearchDocRowProps) {
  const palette = useThemePalette();
  const { t } = useTranslation();
  const title = item.title || t("docs.untitled");
  const isPrivate = item.visibility === "private";
  const showSnippet = item.matchSource === "content" && !!item.matchedSnippet;
  return (
    <Pressable
      onPress={() => navigateOnTap(slug, `/${slug}/docs/${item.id}`)}
      accessibilityRole="button"
      className="mx-3 min-h-12 rounded-xl px-3 py-3 active:bg-secondary"
    >
      <View className="flex-row items-start gap-3">
        <View className="size-8 items-center justify-center rounded-lg bg-surface-1">
          <Ionicons
            name={isPrivate ? "lock-closed-outline" : "document-text-outline"}
            size={16}
            color={palette.mutedForeground}
          />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <HighlightText
            text={title}
            query={query}
            className="text-body-lg font-semibold text-foreground"
            numberOfLines={2}
          />
          <View className="flex-row items-center gap-1.5">
            <Text className="text-caption text-muted-foreground">
              {isPrivate ? t("docs.visibility.private") : t("docs.visibility.workspace")}
            </Text>
            <Text className="text-caption text-muted-foreground">
              · {t("docs.versionNumber", { number: item.versionCount })}
            </Text>
          </View>
          {showSnippet ? (
            <HighlightText
              text={item.matchedSnippet ?? ""}
              query={query}
              className="text-caption text-muted-foreground"
              numberOfLines={2}
            />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

interface SearchMemberRowProps {
  member: MemberWithUser;
  query: string;
  slug: string | null;
}

function SearchMemberRow({ member, query, slug }: SearchMemberRowProps) {
  return (
    <Pressable
      onPress={() => navigateOnTap(slug, `/${slug}/more/members/${member.id}`)}
      accessibilityRole="button"
      className="mx-3 min-h-12 rounded-xl px-3 py-3 active:bg-secondary"
    >
      <View className="flex-row items-center gap-3">
        <ActorAvatar type="member" id={member.user_id} size={28} />
        <View className="flex-1 min-w-0 gap-0.5">
          <HighlightText
            text={member.name}
            query={query}
            className="text-body text-foreground"
            numberOfLines={1}
          />
          <HighlightText
            text={member.email}
            query={query}
            className="text-caption text-muted-foreground"
            numberOfLines={1}
          />
        </View>
        <Text className="text-caption text-muted-foreground shrink-0">
          {member.role}
        </Text>
      </View>
    </Pressable>
  );
}

interface RecentRowProps {
  item: Issue;
  slug: string | null;
}

function RecentRow({ item, slug }: RecentRowProps) {
  const statusEntry = useIssueStatuses().entryOf(item.status);
  return (
    <Pressable
      onPress={() => navigateOnTap(slug, `/${slug}/issue/${item.id}`)}
      accessibilityRole="button"
      className="mx-3 min-h-12 rounded-xl px-3 py-3 active:bg-secondary"
    >
      <View className="gap-1.5">
        <Text className="text-body-lg font-semibold text-foreground" numberOfLines={2}>
          {item.title}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <StatusIcon
            status={item.status}
            category={statusEntry?.category}
            color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
            size={14}
          />
          <Text className="shrink text-caption text-muted-foreground" numberOfLines={1}>
            {item.identifier}
          </Text>
          <IssueAssigneeAvatar assigneeType={item.assignee_type} assigneeId={item.assignee_id} />
        </View>
      </View>
    </Pressable>
  );
}

// =====================================================
// Action rows — Pages + Commands
// =====================================================
// One component for both groups: web renders them from the same item markup
// (`search-command.tsx:686-720`), and neither carries a subtitle or trailing
// record — just icon + label + optional checkmark.
//
// Icons are chosen per key rather than derived from the route (web uses
// `routeIconForPath`). Mobile has no route→icon table, and the More popover
// already names an icon for every one of these destinations; these match
// those so a destination looks the same wherever it is listed.

const PAGE_ICONS: Record<SearchPageKey, keyof typeof Ionicons.glyphMap> = {
  // Same glyphs the destination already carries elsewhere: the tab bar for
  // Inbox / My Issues / Projects, the More popover for the rest. A page that
  // looked different here than in the nav it mirrors would be harder to
  // recognise, not easier.
  inbox: "file-tray-outline",
  myIssues: "checkbox-outline",
  issues: "list",
  projects: "layers-outline",
  agents: "hardware-chip",
  runtimes: "server",
  skills: "extension-puzzle",
  settings: "settings-outline",
};

const COMMAND_ICONS: Record<SearchCommandKey, keyof typeof Ionicons.glyphMap> = {
  "new-issue": "add-circle-outline",
  "new-project": "add-circle-outline",
  // Web pairs these four with Link2 / Copy / ListChevronsDownUp /
  // ListChevronsUpDown (lucide). Ionicons has no chevron-pair glyph, so the
  // fold pair uses the single chevron that points the way each row acts —
  // the same direction convention the folded comment header already uses
  // (`comment-card.tsx`: chevron-forward when folded, chevron-down when open).
  "copy-issue-link": "link-outline",
  "copy-issue-identifier": "copy-outline",
  "fold-all-comments": "chevron-collapse-outline",
  "unfold-all-comments": "chevron-expand-outline",
  "theme-light": "sunny-outline",
  "theme-dark": "moon-outline",
  "theme-system": "phone-portrait-outline",
};

function ActionRow({
  icon,
  label,
  query,
  trailing,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  query: string;
  trailing?: React.ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="mx-3 min-h-12 rounded-xl px-3 py-3 active:bg-secondary">
      <View className="flex-row items-center gap-3">
        {icon}
        <HighlightText
          text={label}
          query={query}
          className="flex-1 text-body text-foreground"
          numberOfLines={1}
        />
        {trailing}
      </View>
    </Pressable>
  );
}

// =====================================================
// Screen
// =====================================================

interface SearchResultsState {
  issues: SearchIssueResult[];
  projects: SearchProjectResult[];
  docs: SearchDocResult[];
}

const EMPTY_RESULTS: SearchResultsState = { issues: [], projects: [], docs: [] };

export default function SearchModal() {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const slug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  // Which issue this panel was opened over, if any. Travels as a route param
  // because the panel is its own modal route and cannot read it off the
  // pathname the way web's portal does — see `lib/search-route.ts`.
  const { issueId } = useLocalSearchParams<{ issueId?: string }>();
  const queryClient = useQueryClient();
  const { preference: themePreference, setPreference } = useColorScheme();
  const theme = useThemePalette();
  const { t } = useTranslation();

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultsState>(EMPTY_RESULTS);
  const [isLoading, setIsLoading] = useState(false);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Recent — mirrors mention-suggestion-bar.tsx:85-95.
  const viewedIds = useViewedIssuesStore(selectViewedIssueIds(wsId));
  const recentIds = useMemo(
    () => viewedIds.slice(0, RECENT_LIMIT),
    [viewedIds],
  );
  const recentQueries = useQueries({
    queries: recentIds.map((id) => issueDetailOptions(wsId, id)),
  });
  const recentIssues = useMemo<Issue[]>(
    () =>
      recentQueries
        .map((q) => q.data)
        .filter((i): i is Issue => !!i),
    [recentQueries],
  );

  // Members for the member search section (iteration 89). Loaded once per
  // workspace; filtering happens client-side in filterMemberMatches
  // (port of web search-command.tsx).
  const { data: memberRows = [] } = useQuery(memberListOptions(wsId));

  // Cleanup pending debounce + abort on unmount. Without this, navigating
  // away mid-request leaves a dangling timeout + an in-flight fetch whose
  // setState would warn against an unmounted component.
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const runSearch = useCallback((q: string) => {
    // Race-correctness: clear the pending debounce AND abort any in-flight
    // controller BEFORE the early-return / state writes below. The abort
    // is synchronous (signal.aborted flips immediately), so the post-await
    // guard in the timeout body will skip stale `setResults` / `setIsLoading`
    // even if the network response arrives later.
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (abortRef.current) abortRef.current.abort();

    if (!q.trim()) {
      setResults(EMPTY_RESULTS);
      setIsLoading(false);
      return;
    }

    // Do not show the previous query's results under the new input.
    setResults(EMPTY_RESULTS);
    setIsLoading(true);
    debounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const [issueRes, projectRes, docRes] = await Promise.all([
          api.searchIssues(
            { q: q.trim(), limit: ISSUE_LIMIT, include_closed: true },
            { signal: controller.signal },
          ),
          api.searchProjects(
            { q: q.trim(), limit: PROJECT_LIMIT, include_closed: true },
            { signal: controller.signal },
          ),
          api
            .searchDocs(
              { q: q.trim(), limit: DOC_LIMIT },
              { signal: controller.signal },
            )
            .catch(() => ({ docs: [] })),
        ]);
        if (!controller.signal.aborted) {
          setResults({
            issues: issueRes.issues,
            projects: projectRes.projects,
            docs: docRes.docs,
          });
          setIsLoading(false);
        }
      } catch {
        // Abort throws here too; ignore — a newer request is in flight, or
        // the user dismissed the modal. Drift / network errors are already
        // logged inside parseWithFallback + the api logger.
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, DEBOUNCE_MS);
  }, []);

  const handleChange = useCallback(
    (value: string) => {
      setQuery(value);
      runSearch(value);
    },
    [runSearch],
  );

  // ---- Page + command activation -----------------------------------------
  // Each key maps to the same destination the More tab pushes, so a page row
  // and its nav row can never drift apart.
  const PAGE_PATHS: Record<SearchPageKey, (slug: string) => string> = useMemo(
    () => ({
      inbox: (s) => `/${s}`,
      myIssues: (s) => `/${s}/my-issues`,
      issues: (s) => `/${s}/more/issues`,
      projects: (s) => `/${s}/projects`,
      agents: (s) => `/${s}/more/agents`,
      runtimes: (s) => `/${s}/more/runtimes`,
      skills: (s) => `/${s}/more/skills`,
      settings: (s) => `/${s}/more/settings`,
    }),
    [],
  );

  const navigate = useCallback(
    (path: string) => navigateOnTap(slug, path),
    [slug],
  );

  const onPressPage = useCallback(
    (page: SearchPage) => {
      if (!slug) return;
      navigate(PAGE_PATHS[page.key](slug));
    },
    [PAGE_PATHS, navigate, slug],
  );

  // The issue this panel was opened over. Web derives `currentIssueId` from
  // the route and gates its four issue-scoped commands on it AND on the issue
  // detail having loaded (the identifier is what the copy rows put on the
  // clipboard). Same two conditions here: the param names the issue, and this
  // query supplies the identifier. Off an issue page the param is absent, the
  // query stays disabled, and the four rows never appear.
  const { data: currentIssue = null } = useQuery({
    ...issueDetailOptions(wsId, issueId ?? ""),
    enabled: !!issueId,
  });

  /**
   * Web's command handlers all end in `setOpen(false)` — including the theme
   * switches, where the whole app repainting is the confirmation and leaving
   * the palette up would only delay seeing it. The two creation commands
   * replace the modal with their destination, same as a page row; the theme
   * rows have no destination, so they dismiss back to whatever was under
   * search.
   */
  const onPressCommand = useCallback(
    (key: SearchCommandKey) => {
      switch (key) {
        case "new-issue":
          if (slug) navigate(`/${slug}/new-issue`);
          break;
        case "new-project":
          if (slug) navigate(`/${slug}/project/new`);
          break;
        case "copy-issue-link": {
          if (!currentIssue || !slug) break;
          // Web copies `getShareableUrl(paths.issueDetail(identifier))` — the
          // identifier form, so a pasted link says which issue it points at.
          // The web origin comes from the same helper the issue page's own
          // "copy link" uses, so the two can never disagree.
          const base = getWebBaseUrl();
          if (!base) break;
          const url = `${base}/${slug}/issues/${encodeURIComponent(currentIssue.identifier)}`;
          void Clipboard.setStringAsync(url).then((ok) => {
            if (ok) {
              Alert.alert(t("search.toast.linkCopied"));
              void Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
            }
          });
          router.back();
          break;
        }
        case "copy-issue-identifier": {
          if (!currentIssue) break;
          const identifier = currentIssue.identifier;
          void Clipboard.setStringAsync(identifier).then((ok) => {
            if (ok) {
              Alert.alert(t("search.toast.copiedIdentifier", { identifier }));
              void Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
            }
          });
          router.back();
          break;
        }
        case "fold-all-comments":
        case "unfold-all-comments": {
          if (!issueId || !wsId) break;
          const fold = key === "fold-all-comments";
          // The timeline is already cached whenever the issue page has
          // rendered, so `ensureQueryData` only fetches on a cold cache — web
          // does exactly this. If it still cannot load, there are no comments
          // on screen to fold and the action is a no-op, which matches what
          // the reader can see.
          void queryClient
            .ensureQueryData(issueTimelineOptions(wsId, issueId))
            .then((entries) => {
              const collapse = useCommentCollapseStore.getState();
              const resolvedExpand = useResolvedExpandStore.getState();
              if (fold) {
                // Fold BOTH kinds of folding, as web does: the per-comment
                // fold store and the resolved-thread expand set. Doing only
                // the first would leave every resolved thread still showing
                // its expanded body, i.e. "fold all" that visibly did not.
                collapse.collapseAll(wsId, issueId, rootCommentIds(entries));
                resolvedExpand.collapseAll(issueId);
              } else {
                collapse.expandAll(wsId, issueId);
                resolvedExpand.expandAll(
                  issueId,
                  resolvedThreadRootIds(entries),
                );
              }
            })
            .catch(() => {});
          router.back();
          break;
        }
        case "theme-light":
          setPreference("light");
          router.back();
          break;
        case "theme-dark":
          setPreference("dark");
          router.back();
          break;
        case "theme-system":
          setPreference("system");
          router.back();
          break;
      }
    },
    [currentIssue, navigate, queryClient, setPreference, slug, issueId, wsId, t],
  );

  const trimmedQuery = query.trim();
  const filteredMembers = useMemo(
    () => filterMemberMatches(memberRows, trimmedQuery),
    [memberRows, trimmedQuery],
  );

  // The two action groups, already matched against the query.
  // `lib/search-commands.ts` owns the matching rules; this screen owns the
  // labels' translations and the activation handlers.
  const pages = useMemo(
    () => filterSearchPages(buildSearchPages(), query),
    [query],
  );
  const commands = useMemo(
    () =>
      filterSearchCommands(
        buildSearchCommands({ issueIdentifier: currentIssue?.identifier }),
        query,
      ),
    [query, currentIssue],
  );

  const hasResults =
    results.issues.length > 0 ||
    results.projects.length > 0 ||
    results.docs.length > 0 ||
    filteredMembers.length > 0 ||
    pages.length > 0 ||
    commands.length > 0;

  // Build the FlatList data. One flat array of discriminated rows means a
  // single virtualised list covers Recent (empty-state) and the search results
  // without nesting SectionList inside another scroller. Ordering lives in
  // buildSearchRows (lib/search-rows.ts).
  const data = useMemo<RowItem[]>(
    () =>
      buildSearchRows({
        query,
        issues: results.issues,
        projects: results.projects,
        docs: results.docs,
        members: filteredMembers,
        recentIssues,
        pages,
        commands,
      }),
    [query, results, filteredMembers, recentIssues, pages, commands],
  );

  const renderItem = useCallback<ListRenderItem<RowItem>>(
    ({ item }) => {
      switch (item.kind) {
        case "header":
          return (
            <Text accessibilityRole="header" className="px-6 pt-4 pb-1 text-label font-semibold text-muted-foreground">
              {item.title}
            </Text>
          );
        case "page":
          return (
            <ActionRow
              icon={<Ionicons name={PAGE_ICONS[item.page.key]} size={18} color={theme.mutedForeground} />}
              label={item.page.label}
              query={item.query}
              onPress={() => onPressPage(item.page)}
            />
          );
        case "command":
          return (
            <ActionRow
              icon={<Ionicons name={COMMAND_ICONS[item.command.key]} size={18} color={theme.mutedForeground} />}
              label={item.command.label}
              query={item.query}
              trailing={
                item.command.theme === themePreference ? (
                  <Ionicons name="checkmark" size={16} color={theme.mutedForeground} />
                ) : null
              }
              onPress={() => onPressCommand(item.command.key)}
            />
          );
        case "issue":
          return <SearchIssueRow item={item.issue} query={item.query} slug={slug} />;
        case "project":
          return <SearchProjectRow item={item.project} query={item.query} slug={slug} />;
        case "doc":
          return <SearchDocRow item={item.doc} query={item.query} slug={slug} />;
        case "member":
          return <SearchMemberRow member={item.member} query={item.query} slug={slug} />;
        case "recent":
          return <RecentRow item={item.issue} slug={slug} />;
      }
    },
    [onPressCommand, onPressPage, slug, theme.mutedForeground, themePreference],
  );

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["bottom"]}>
      <KeyboardAvoidingView
        className="flex-1"
        behavior={keyboardBehavior}
      >
        <SearchField
          className="mx-4 my-2"
          value={query}
          onChange={handleChange}
          placeholder={t("search.placeholder")}
          autoFocus
        />

        {/* Body */}
        <FlatList
          data={data}
          renderItem={renderItem}
          keyExtractor={(item) => item.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListEmptyComponent={
            isLoading ? (
              <View className="items-center justify-center py-12">
                <ActivityIndicator color={theme.mutedForeground} />
              </View>
            ) : trimmedQuery && !hasResults ? (
              <EmptyState icon="search-outline" title={t("a11y.search")} description={t("search.noResults", { query: trimmedQuery })} />
            ) : !trimmedQuery && recentIssues.length === 0 ? (
              <EmptyState icon="search-outline" title={t("a11y.search")} description={t("search.empty")} />
            ) : null
          }
          ListFooterComponent={
            isLoading && hasResults ? (
              <View className="items-center justify-center py-4">
                <ActivityIndicator color={theme.mutedForeground} />
              </View>
            ) : null
          }
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
