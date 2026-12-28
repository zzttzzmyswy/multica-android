/**
 * Above-input suggestion bar for @mentions.
 *
 * Two modes — `comment` (the default, used in issue comment composer
 * and new-issue body) and `chat` (used in chat composer).
 *
 * `comment` sections:
 *   1. `@all` (single static row; visible when query matches "all"
 *      prefix or is empty)
 *   2. Members — sorted alphabetically
 *   3. Agents — sorted alphabetically
 *   4. Squads — sorted alphabetically (archived hidden). Selecting a squad
 *      emits `mention://squad/<uuid>`; backend wakes the squad's leader
 *      agent (server/internal/handler/comment.go:444).
 *
 * `chat` sections (chat is user ↔ single agent — `@member`/`@agent` are
 * noise; `@` here means "reference a resource for the agent"):
 *   1. Recent — issues the user opened most recently (from the in-memory
 *      viewed-issues store), max 5
 *   2. My issues — assigned-to-me, deduped against Recent, max 10
 *
 * Closed issues (status `done` / `cancelled`) are dimmed but selectable,
 * matching web's behaviour (mention-suggestion.tsx).
 */
import { useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import type {
  Agent,
  DocSummary,
  Issue,
  MemberWithUser,
  Project,
  Squad,
} from "@multica/core/types";
import { canAssignAgentToIssue } from "@multica/core/permissions";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { issueStatusCategoryOfIssue } from "@/lib/issue-status-catalog";
import { memberListOptions } from "@/data/queries/members";
import { agentListOptions } from "@/data/queries/agents";
import { squadListOptions } from "@/data/queries/squads";
import { docTreeOptions } from "@/data/queries/docs";
import { projectListOptions } from "@/data/queries/projects";
import { CatalogEmptySlot } from "@/components/catalog/catalog-status";
import { catalogRead, retryCatalogs } from "@/lib/catalog-read";
import { matchesNameOrPinyin } from "@/lib/name-search";
import {
  MENTION_FILTER_TABS,
  filterMentionDocs,
  filterMentionProjects,
  mentionTabIncludes,
  type MentionFilterTab,
} from "@/lib/mention-filter-tabs";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { issueDetailOptions } from "@/data/queries/issues";
import { myIssueListOptions } from "@/data/queries/my-issues";
import { readIssueRows } from "@/data/queries/issue-list-cache";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  selectViewedIssueIds,
  useViewedIssuesStore,
} from "@/data/viewed-issues-store";
import type { MentionMarker } from "@/lib/mention-serialize";
import { cn } from "@/lib/utils";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";

type Mode = "comment" | "chat";

type Row =
  | { kind: "all" }
  | { kind: "section"; label: string }
  | { kind: "member"; member: MemberWithUser }
  | { kind: "agent"; agent: Agent }
  | { kind: "squad"; squad: Squad }
  | { kind: "issue"; issue: Issue }
  | { kind: "project"; project: Project }
  | { kind: "doc"; doc: DocSummary }
  | { kind: "empty" };

const TAB_LABEL_KEY: Record<MentionFilterTab, string> = {
  all: "mention.tabs.all",
  actors: "mention.tabs.actors",
  objects: "mention.tabs.objects",
};

interface Props {
  visible: boolean;
  query: string;
  onSelect: (mention: MentionMarker) => void;
  /** Default `"comment"` to preserve existing comment-composer and
   *  new-issue behaviour. `"chat"` switches the bar to issue mode. */
  mode?: Mode;
}

const RECENT_LIMIT = 5;
const MY_ISSUES_LIMIT = 10;

export function MentionSuggestionBar({
  visible,
  query,
  onSelect,
  mode = "comment",
}: Props) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const statusCatalog = useIssueStatuses(wsId);
  const isChat = mode === "chat";
  // Selected category tab persists across query narrowing and async search
  // (never silently resets to "all" while typing — aligned with MUL-11460).
  const [activeTab, setActiveTab] = useState<MentionFilterTab>("all");

  // Comment-mode data — disabled in chat mode to avoid wasted fetches.
  const membersRead = catalogRead(
    useQuery({ ...memberListOptions(wsId), enabled: !isChat && !!wsId }),
  );
  const agentsRead = catalogRead(
    useQuery({ ...agentListOptions(wsId), enabled: !isChat && !!wsId }),
  );
  const squadsRead = catalogRead(
    useQuery({ ...squadListOptions(wsId), enabled: !isChat && !!wsId }),
  );
  const { data: docTree } = useQuery({
    ...docTreeOptions(wsId),
    enabled: !!wsId && visible,
  });
  const projectsQuery = useQuery({
    ...projectListOptions(wsId),
    enabled: !!wsId && visible,
  });
  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data],
  );
  const members = membersRead.items;
  const agents = agentsRead.items;
  const squads = squadsRead.items;

  // Chat-mode data.
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const viewedIds = useViewedIssuesStore(selectViewedIssueIds(wsId));
  const recentIds = useMemo(
    () => viewedIds.slice(0, RECENT_LIMIT),
    [viewedIds],
  );
  const recentQueries = useQueries({
    queries: recentIds.map((id) => ({
      ...issueDetailOptions(wsId, id),
      enabled: visible && !!wsId,
    })),
  });
  const recentIssues = useMemo<Issue[]>(
    () =>
      recentQueries
        .map((q) => q.data)
        .filter((i): i is Issue => !!i),
    [recentQueries],
  );

  const myFilter = useMemo(
    () => (userId ? { assignee_id: userId } : { assignee_id: "" }),
    [userId],
  );
  const { data: myIssuesData } = useInfiniteQuery({
    ...myIssueListOptions(wsId, "assigned", myFilter),
    enabled: visible && !!wsId && !!userId,
  });
  const myIssuesAll = useMemo(
    () => readIssueRows(myIssuesData),
    [myIssuesData],
  );

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedDocs = filterMentionDocs(docTree, query);
    const matchedProjects = filterMentionProjects(projects, query);
    const issueMatches = (i: Issue) =>
      !q ||
      i.identifier.toLowerCase().includes(q) ||
      i.title.toLowerCase().includes(q);
    const matchedRecent = recentIssues.filter(issueMatches);
    const recentIdSet = new Set(matchedRecent.map((i) => i.id));
    const matchedMine = myIssuesAll
      .filter((i) => !recentIdSet.has(i.id) && issueMatches(i))
      .slice(0, MY_ISSUES_LIMIT);

    if (isChat) {
      const out: Row[] = [];
      if (matchedRecent.length > 0) {
        out.push({ kind: "section", label: t("mention.recent") });
        for (const i of matchedRecent) out.push({ kind: "issue", issue: i });
      }
      if (matchedMine.length > 0) {
        out.push({ kind: "section", label: t("mention.myIssues") });
        for (const i of matchedMine) out.push({ kind: "issue", issue: i });
      }
      if (matchedDocs.length > 0) {
        out.push({ kind: "section", label: t("mention.docs") });
        for (const doc of matchedDocs) out.push({ kind: "doc", doc });
      }
      if (matchedProjects.length > 0) {
        out.push({ kind: "section", label: t("mention.projects") });
        for (const project of matchedProjects) {
          out.push({ kind: "project", project });
        }
      }
      if (out.length === 0) out.push({ kind: "empty" });
      return out;
    }

    // Comment mode with 3-category tab filter (`all` | `actors` | `objects`).
    const out: Row[] = [];
    const includeActors = mentionTabIncludes(activeTab, "member");
    const includeObjects = mentionTabIncludes(activeTab, "issue");

    if (includeActors) {
      const showAll = !q || "all".startsWith(q);
      const matchedMembers = [...members]
        .filter((m) => matchesNameOrPinyin(m.name, query))
        .sort((a, b) => a.name.localeCompare(b.name));
      const myRole =
        members.find((m) => m.user_id === userId)?.role ?? null;
      const runnableAgentIds = new Set(
        agents
          .filter(
            (agent) =>
              !agent.archived_at && isAgentRuntimeBound(agent),
          )
          .map((agent) => agent.id),
      );
      const matchedAgents = [...agents]
        .filter(
          (a) =>
            !a.archived_at &&
            isAgentRuntimeBound(a) &&
            matchesNameOrPinyin(a.name, query) &&
            canAssignAgentToIssue(a, { userId, role: myRole }).allowed,
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      const matchedSquads = [...squads]
        .filter(
          (s) =>
            !s.archived_at &&
            runnableAgentIds.has(s.leader_id) &&
            matchesNameOrPinyin(s.name, query),
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      if (showAll) out.push({ kind: "all" });
      if (matchedMembers.length > 0) {
        out.push({ kind: "section", label: t("mention.members") });
        for (const m of matchedMembers) out.push({ kind: "member", member: m });
      }
      if (matchedAgents.length > 0) {
        out.push({ kind: "section", label: t("picker.agents") });
        for (const a of matchedAgents) out.push({ kind: "agent", agent: a });
      }
      if (matchedSquads.length > 0) {
        out.push({ kind: "section", label: t("mention.squads") });
        for (const s of matchedSquads) out.push({ kind: "squad", squad: s });
      }
    }

    if (includeObjects) {
      const combinedIssues = [...matchedRecent, ...matchedMine];
      if (combinedIssues.length > 0) {
        out.push({ kind: "section", label: t("picker.issues") });
        for (const issue of combinedIssues) out.push({ kind: "issue", issue });
      }
      if (matchedDocs.length > 0) {
        out.push({ kind: "section", label: t("mention.docs") });
        for (const doc of matchedDocs) out.push({ kind: "doc", doc });
      }
      if (matchedProjects.length > 0) {
        out.push({ kind: "section", label: t("mention.projects") });
        for (const project of matchedProjects) {
          out.push({ kind: "project", project });
        }
      }
    }

    if (out.length === 0) out.push({ kind: "empty" });
    return out;
  }, [
    isChat,
    activeTab,
    query,
    recentIssues,
    myIssuesAll,
    docTree,
    projects,
    members,
    agents,
    squads,
    userId,
    t,
  ]);

  if (!visible) return null;

  return (
    <View
      className="bg-background border-b border-border"
      style={{ maxHeight: 260 }}
    >
      {!isChat ? (
        <View
          accessibilityRole="tablist"
          className="flex-row items-center gap-1.5 border-b border-border/70 px-3 py-1.5"
        >
          {MENTION_FILTER_TABS.map((tab) => {
            const active = tab === activeTab;
            return (
              <Pressable
                key={tab}
                onPress={() => setActiveTab(tab)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={cn(
                  "rounded-full px-2.5 py-1 active:opacity-75",
                  active ? "bg-brand/15" : "bg-secondary/50",
                )}
              >
                <Text
                  className={cn(
                    "text-micro font-medium",
                    active ? "text-brand" : "text-muted-foreground",
                  )}
                >
                  {t(TAB_LABEL_KEY[tab])}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <FlatList
        data={rows}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row, i) =>
          row.kind === "all"
            ? "row:all"
            : row.kind === "section"
              ? `row:section:${row.label}`
              : row.kind === "member"
                ? `row:m:${row.member.user_id}`
                : row.kind === "agent"
                  ? `row:a:${row.agent.id}`
                  : row.kind === "squad"
                    ? `row:s:${row.squad.id}`
                    : row.kind === "issue"
                      ? `row:i:${row.issue.id}`
                      : row.kind === "project"
                        ? `row:p:${row.project.id}`
                        : row.kind === "doc"
                          ? `row:d:${row.doc.id}`
                          : `row:empty:${i}`
        }
        renderItem={({ item, index }) => {
          if (item.kind === "section") {
            return (
              <View
                className={cn(
                  "px-3 pt-2 pb-1",
                  index > 0 && "border-t border-border/60 mt-1",
                )}
              >
                <Text className="text-micro uppercase tracking-wider text-muted-foreground/80 font-medium">
                  {item.label}
                </Text>
              </View>
            );
          }
          if (item.kind === "empty") {
            // Comment mode draws this row when the query matched nothing — but
            // "matched nothing" is only a fact once the directories settled. A
            // failed member read used to produce 「无匹配项。」 for a member who
            // was right there (MYS-1907). Chat mode's rows come from the issue
            // caches, not a directory, so it keeps the plain no-match line.
            return isChat ? (
              <View className="px-3 py-3">
                <Text className="text-caption text-muted-foreground">
                  {t("mention.noMatches")}
                </Text>
              </View>
            ) : (
              <CatalogEmptySlot
                states={[membersRead.state, agentsRead.state, squadsRead.state]}
                onRetry={() =>
                  retryCatalogs(membersRead, agentsRead, squadsRead)
                }
                emptyMessage={t("mention.noMatches")}
                query={query}
              />
            );
          }
          if (item.kind === "all") {
            return (
              <Pressable
                onPress={() =>
                  onSelect({ type: "all", id: "all", name: "all" })
                }
                className="flex-row items-center gap-3 px-3 py-2 active:bg-secondary"
              >
                <View className="size-7 rounded-full bg-brand/15 items-center justify-center">
                  <Text className="text-caption font-medium text-brand">@</Text>
                </View>
                <Text className="flex-1 text-body text-foreground">
                  {t("mention.everyone")}
                </Text>
                <Badge label={t("mention.all")} />
              </Pressable>
            );
          }
          if (item.kind === "member") {
            return (
              <Pressable
                onPress={() =>
                  onSelect({
                    type: "member",
                    id: item.member.user_id,
                    name: item.member.name,
                  })
                }
                className="flex-row items-center gap-3 px-3 py-2 active:bg-secondary"
              >
                <ActorAvatar
                  type="member"
                  id={item.member.user_id}
                  size={28}
                />
                <Text className="flex-1 text-body text-foreground">
                  {item.member.name}
                </Text>
                <Badge label={t("mention.member")} />
              </Pressable>
            );
          }
          if (item.kind === "agent") {
            const runtimeBound = isAgentRuntimeBound(item.agent);
            return (
              <Pressable
                disabled={!runtimeBound}
                onPress={() =>
                  onSelect({
                    type: "agent",
                    id: item.agent.id,
                    name: item.agent.name,
                  })
                }
                className={cn(
                  "flex-row items-center gap-3 px-3 py-2 active:bg-secondary",
                  !runtimeBound && "opacity-50",
                )}
              >
                <ActorAvatar type="agent" id={item.agent.id} size={28} showPresence />
                <Text className="flex-1 text-body text-foreground">
                  {item.agent.name}
                </Text>
                <Badge
                  label={
                    runtimeBound ? t("picker.agent") : t("picker.needsRuntime")
                  }
                  tone={runtimeBound ? "brand" : "outline"}
                />
              </Pressable>
            );
          }
          if (item.kind === "squad") {
            return (
              <Pressable
                onPress={() =>
                  onSelect({
                    type: "squad",
                    id: item.squad.id,
                    name: item.squad.name,
                  })
                }
                className="flex-row items-center gap-3 px-3 py-2 active:bg-secondary"
              >
                <ActorAvatar type="squad" id={item.squad.id} size={28} />
                <Text className="flex-1 text-body text-foreground">
                  {item.squad.name}
                </Text>
                <Badge label={t("mention.squad")} tone="outline" />
              </Pressable>
            );
          }
          if (item.kind === "doc") {
            return (
              <Pressable
                onPress={() =>
                  onSelect({
                    type: "doc",
                    id: item.doc.id,
                    name: item.doc.title,
                  })
                }
                className="flex-row items-center gap-3 px-3 py-2 active:bg-secondary"
              >
                <View className="size-7 items-center justify-center rounded-md bg-secondary">
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={palette.mutedForeground}
                  />
                </View>
                <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
                  {item.doc.title}
                </Text>
                <Badge label={t("mention.doc")} tone="outline" />
              </Pressable>
            );
          }
          if (item.kind === "project") {
            return (
              <Pressable
                onPress={() =>
                  onSelect({
                    type: "project",
                    id: item.project.id,
                    name: item.project.title,
                  })
                }
                className={cn(
                  "flex-row items-center gap-3 px-3 py-2 active:bg-secondary",
                  item.project.archived_at && "opacity-60",
                )}
              >
                <View className="size-7 items-center justify-center rounded-md bg-secondary">
                  <Ionicons
                    name="folder-outline"
                    size={15}
                    color={palette.mutedForeground}
                  />
                </View>
                <Text className="flex-1 text-body text-foreground" numberOfLines={1}>
                  {item.project.title}
                </Text>
                <Badge label={t("mention.project")} tone="outline" />
              </Pressable>
            );
          }
          // issue — status-coupled behavior resolves by CATEGORY, so a custom
          // status in the done/cancelled category still closes the row.
          const statusEntry = statusCatalog.entryOf(item.issue.status);
          const statusCategory = issueStatusCategoryOfIssue(item.issue);
          const closed = statusCategory === "done" || statusCategory === "cancelled";
          return (
            <Pressable
              onPress={() =>
                onSelect({
                  type: "issue",
                  id: item.issue.id,
                  name: item.issue.identifier,
                })
              }
              className={cn(
                "flex-row items-center gap-3 px-3 py-2 active:bg-secondary",
                closed && "opacity-60",
              )}
            >
              <View className="size-7 items-center justify-center">
                <StatusIcon
                  status={item.issue.status}
                  category={statusEntry?.category}
                  color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
                  size={16}
                />
              </View>
              <Text className="text-body font-medium text-foreground">
                {item.issue.identifier}
              </Text>
              <Text
                className="flex-1 text-body text-muted-foreground"
                numberOfLines={1}
              >
                {item.issue.title}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

function Badge({
  label,
  tone = "muted",
}: {
  label: string;
  tone?: "muted" | "brand" | "outline";
}) {
  return (
    <View
      className={cn(
        "px-1.5 py-0.5 rounded",
        tone === "brand"
          ? "bg-brand/10"
          : tone === "outline"
            ? "border border-border"
            : "bg-secondary",
      )}
    >
      <Text
        className={cn(
          "text-micro uppercase tracking-wide",
          tone === "brand" ? "text-brand" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
    </View>
  );
}
