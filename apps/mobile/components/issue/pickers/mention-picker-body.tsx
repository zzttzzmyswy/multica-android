/**
 * Pure picker body for the comment composer's @mention chips.
 *
 * Mirrors `LabelPickerBody`: multi-select with tap-to-toggle, sheet stays
 * open across toggles, user dismisses via grabber drag-down or Back. The
 * composer's chip row reflects the store live (sheet is presented over
 * the composer; the row is partly visible behind the sheet).
 *
 * Sections (alphabetical within each):
 *   1. `@all` (pinned top, filtered by query)
 *   2. People
 *   3. Agents
 *   4. Squads (archived hidden)
 *   5. Issues (server-side `api.searchIssues`, debounced 200ms; empty
 *      query → no issues section, matching web's mention-suggestion.tsx)
 *
 * All modes render the people-style sections; `mode` only decides the
 * surrounding chrome (chat shows "reference an issue" hint, comment groups
 * everything the same way).
 *
 * Mobile is the iOS-native equivalent of shadcn's `CommandDialog` — the
 * search input comes from the parent route (`usePickerSearch`: the native
 * UISearchController on iOS with a header, a body field elsewhere), groups
 * via uppercase section labels, empty state inline.
 */
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useColorScheme } from "nativewind";
import type {
  Agent,
  DocSummary,
  Issue,
  MemberWithUser,
  Project,
  Squad,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ActorAvatar } from "@/components/ui/actor-avatar";
import { StatusIcon } from "@/components/ui/status-icon";
import { CatalogEmptySlot } from "@/components/catalog/catalog-status";
import { useIssueStatuses } from "@/data/queries/issue-statuses";
import { memberListOptions } from "@/data/queries/members";
import { agentListOptions } from "@/data/queries/agents";
import { squadListOptions } from "@/data/queries/squads";
import { docTreeOptions } from "@/data/queries/docs";
import { projectListOptions } from "@/data/queries/projects";
import { api } from "@/data/api";
import { useWorkspaceStore } from "@/data/workspace-store";
import { catalogRead, retryCatalogs } from "@/lib/catalog-read";
import { matchesNameOrPinyin } from "@/lib/name-search";
import {
  MENTION_FILTER_TABS,
  filterMentionDocs,
  filterMentionProjects,
  mentionTabIncludes,
  type MentionFilterTab,
} from "@/lib/mention-filter-tabs";
import {
  useMentionDraftStore,
  type MentionChipDraft,
  type MentionTargetType,
} from "@/data/stores/mention-draft-store";
import { useScrollToTopOnChange } from "@/lib/use-scroll-to-top-on-change";
import { THEME } from "@/lib/theme";
import { isAgentRuntimeBound } from "@/lib/is-agent-runtime-bound";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n/react";

const AVATAR_SIZE = 36;

type Row =
  | { kind: "section"; label: string }
  | { kind: "all" }
  | { kind: "member"; member: MemberWithUser }
  | { kind: "agent"; agent: Agent }
  | { kind: "squad"; squad: Squad }
  | { kind: "issue"; issue: Issue }
  | { kind: "project"; project: Project }
  | { kind: "doc"; doc: DocSummary };

const TAB_LABEL_KEY: Record<MentionFilterTab, string> = {
  all: "mention.tabs.all",
  actors: "mention.tabs.actors",
  objects: "mention.tabs.objects",
};

interface Props {
  query: string;
  /** "comment" (default) renders @all + People + Agents + Squads + Issues.
   *  "chat" and "comment" render the same sections (people / agents /
   *  squads / issues). Chat previously hid the people-style rows as
   *  single-agent noise, which left the directory empty on open — the
   *  fix below (MYS-406). */
  mode?: "comment" | "chat";
}

export function MentionPickerBody({ query, mode = "comment" }: Props) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const statusCatalog = useIssueStatuses(wsId);
  const { t } = useTranslation();
  // Four-state reads (MYS-1907): the member / agent / squad directories gate
  // the empty slot. Issue search is a separate server query with its own
  // in-flight handling, and an empty query legitimately means "no issue
  // section", so it is not part of the absence claim.
  const membersRead = catalogRead(useQuery(memberListOptions(wsId)));
  const agentsRead = catalogRead(useQuery(agentListOptions(wsId)));
  const squadsRead = catalogRead(useQuery(squadListOptions(wsId)));
  const { data: docTree } = useQuery(docTreeOptions(wsId));
  const projectsQuery = useQuery(projectListOptions(wsId));
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const members = membersRead.items;
  const agents = agentsRead.items;
  const squads = squadsRead.items;
  // Category tab persists across query narrowing and async search refreshes.
  const [activeTab, setActiveTab] = useState<MentionFilterTab>("all");
  const runnableAgentIds = useMemo(
    () =>
      new Set(
        agents
          .filter((agent) => !agent.archived_at && isAgentRuntimeBound(agent))
          .map((agent) => agent.id),
      ),
    [agents],
  );
  const listRef = useScrollToTopOnChange(query);
  const { colorScheme } = useColorScheme();
  const checkColor =
    colorScheme === "dark" ? THEME.dark.primary : THEME.light.primary;

  const selected = useMentionDraftStore((s) => s.mentions);
  const toggle = useMentionDraftStore((s) => s.toggle);

  // Server-side issue search (mirrors web's mention-suggestion.tsx). Empty
  // query → no fetch + no issues section. Debounced 200ms; in-flight
  // cancelled on every keystroke via AbortController.
  const [issueResults, setIssueResults] = useState<Issue[]>([]);
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setIssueResults([]);
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      void api
        .searchIssues(
          { q: trimmed, limit: 8, include_closed: false },
          { signal: ac.signal },
        )
        .then((res) => setIssueResults(res.issues))
        .catch(() => setIssueResults([]));
    }, 200);
    return () => {
      ac.abort();
      clearTimeout(timer);
    };
  }, [query]);

  const isSelectedKey = (type: MentionTargetType, id: string) =>
    selected.some((m) => m.type === type && m.id === id);

  const isSelected = (row: Row): boolean => {
    if (row.kind === "section") return false;
    if (row.kind === "all") return isSelectedKey("all", "all");
    if (row.kind === "member")
      return isSelectedKey("member", row.member.user_id);
    if (row.kind === "agent") return isSelectedKey("agent", row.agent.id);
    if (row.kind === "squad") return isSelectedKey("squad", row.squad.id);
    if (row.kind === "project") return isSelectedKey("project", row.project.id);
    if (row.kind === "doc") return isSelectedKey("doc", row.doc.id);
    return isSelectedKey("issue", row.issue.id);
  };

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    const includeActors = mentionTabIncludes(activeTab, "member");
    const includeObjects = mentionTabIncludes(activeTab, "issue");

    const out: Row[] = [];

    if (includeActors) {
      if (!q || "all".includes(q)) {
        out.push({ kind: "all" });
      }
      const memberRows = [...members]
        .filter((m) => matchesNameOrPinyin(m.name, query))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m): Row => ({ kind: "member", member: m }));
      if (memberRows.length > 0) {
        out.push({ kind: "section", label: t("picker.people") }, ...memberRows);
      }
      const agentRows = [...agents]
        .filter((a) => matchesNameOrPinyin(a.name, query))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((a): Row => ({ kind: "agent", agent: a }));
      if (agentRows.length > 0) {
        out.push({ kind: "section", label: t("picker.agents") }, ...agentRows);
      }
      const squadRows = [...squads]
        .filter((s) => !s.archived_at && matchesNameOrPinyin(s.name, query))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s): Row => ({ kind: "squad", squad: s }));
      if (squadRows.length > 0) {
        out.push({ kind: "section", label: t("picker.squads") }, ...squadRows);
      }
    }

    if (includeObjects) {
      if (issueResults.length > 0) {
        out.push({ kind: "section", label: t("picker.issues") });
        for (const i of issueResults) {
          out.push({ kind: "issue", issue: i });
        }
      }
      const matchedDocs = filterMentionDocs(docTree, query);
      if (matchedDocs.length > 0) {
        out.push({ kind: "section", label: t("mention.docs") });
        for (const doc of matchedDocs) {
          out.push({ kind: "doc", doc });
        }
      }
      const matchedProjects = filterMentionProjects(projects, query);
      if (matchedProjects.length > 0) {
        out.push({ kind: "section", label: t("mention.projects") });
        for (const project of matchedProjects) {
          out.push({ kind: "project", project });
        }
      }
    }
    return out;
  }, [activeTab, members, agents, squads, issueResults, docTree, projects, query, t]);

  const pick = (row: Row) => {
    let chip: MentionChipDraft | null = null;
    if (row.kind === "all") chip = { type: "all", id: "all", name: "all" };
    else if (row.kind === "member")
      chip = {
        type: "member",
        id: row.member.user_id,
        name: row.member.name,
      };
    else if (row.kind === "agent")
      chip = { type: "agent", id: row.agent.id, name: row.agent.name };
    else if (row.kind === "squad")
      chip = { type: "squad", id: row.squad.id, name: row.squad.name };
    else if (row.kind === "project")
      chip = { type: "project", id: row.project.id, name: row.project.title };
    else if (row.kind === "doc")
      chip = { type: "doc", id: row.doc.id, name: row.doc.title };
    else if (row.kind === "issue")
      chip = {
        type: "issue",
        id: row.issue.id,
        name: row.issue.identifier,
      };
    if (chip) toggle(chip);
  };

  // FlatList returned as the route's direct child so RNSScreenContentWrapper
  // can find it as a direct subview and apply the iOS formSheet header
  // offset. See react-native-screens#3634.
  return (
    <FlatList
      ref={listRef}
      data={rows}
      className="flex-1"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
      ListHeaderComponent={
        <View
          accessibilityRole="tablist"
          className="flex-row items-center gap-2 border-b border-border/70 px-4 py-2.5"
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
                  "rounded-full px-3 py-1.5 active:opacity-75",
                  active ? "bg-brand/15" : "bg-secondary/60",
                )}
              >
                <Text
                  className={cn(
                    "text-caption font-medium",
                    active ? "text-brand" : "text-muted-foreground",
                  )}
                >
                  {t(TAB_LABEL_KEY[tab])}
                </Text>
              </Pressable>
            );
          })}
        </View>
      }
      keyExtractor={(row, idx) => {
        if (row.kind === "section") return `section:${row.label}:${idx}`;
        if (row.kind === "all") return "all";
        if (row.kind === "member") return `m:${row.member.user_id}`;
        if (row.kind === "agent") return `a:${row.agent.id}`;
        if (row.kind === "squad") return `s:${row.squad.id}`;
        if (row.kind === "project") return `p:${row.project.id}`;
        if (row.kind === "doc") return `d:${row.doc.id}`;
        return `i:${row.issue.id}`;
      }}
      renderItem={({ item }) => {
        if (item.kind === "section") {
          return (
            <View className="px-4 pt-4 pb-1">
              <Text className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {item.label}
              </Text>
            </View>
          );
        }
        const needsRuntime =
          (item.kind === "agent" && !isAgentRuntimeBound(item.agent)) ||
          (item.kind === "squad" &&
            !runnableAgentIds.has(item.squad.leader_id));
        const statusEntry =
          item.kind === "issue"
            ? statusCatalog.entryOf(item.issue.status)
            : undefined;
        return (
          <Pressable
            disabled={needsRuntime}
            onPress={() => pick(item)}
            className={cn(
              "flex-row items-center gap-3 px-4 py-3 active:bg-secondary",
              needsRuntime && "opacity-50",
            )}
          >
            {item.kind === "all" ? (
              <View
                className="rounded-full bg-primary/10 items-center justify-center"
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
              >
                <Ionicons name="people" size={20} color={checkColor} />
              </View>
            ) : item.kind === "member" ? (
              <ActorAvatar
                type="member"
                id={item.member.user_id}
                size={AVATAR_SIZE}
              />
            ) : item.kind === "agent" ? (
              <ActorAvatar type="agent" id={item.agent.id} size={AVATAR_SIZE} />
            ) : item.kind === "squad" ? (
              <ActorAvatar type="squad" id={item.squad.id} size={AVATAR_SIZE} />
            ) : item.kind === "doc" ? (
              <View
                className="rounded-lg bg-secondary items-center justify-center"
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
              >
                <Ionicons name="document-text-outline" size={20} color={checkColor} />
              </View>
            ) : item.kind === "project" ? (
              <View
                className="rounded-lg bg-secondary items-center justify-center"
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
              >
                <Ionicons name="folder-outline" size={20} color={checkColor} />
              </View>
            ) : (
              <View
                className="items-center justify-center"
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
              >
                <StatusIcon
                  status={item.issue.status}
                  category={statusEntry?.category}
                  color={statusEntry?.is_system ? undefined : (statusEntry?.color ?? undefined)}
                  size={22}
                />
              </View>
            )}
            {item.kind === "issue" ? (
              <View className="flex-1 flex-row items-center gap-2">
                <Text className="text-body font-medium text-muted-foreground">
                  {item.issue.identifier}
                </Text>
                <Text
                  className="flex-1 text-title-sm text-foreground"
                  numberOfLines={1}
                >
                  {item.issue.title}
                </Text>
              </View>
            ) : (
              <Text className="flex-1 text-title-sm text-foreground" numberOfLines={1}>
                {item.kind === "all"
                  ? t("picker.everyoneAtAll")
                  : item.kind === "member"
                    ? item.member.name
                    : item.kind === "agent"
                      ? item.agent.name
                      : item.kind === "squad"
                        ? item.squad.name
                        : item.kind === "doc"
                          ? item.doc.title
                          : item.project.title}
              </Text>
            )}
            {item.kind === "agent" ? (
              <Text className="text-body text-muted-foreground">
                {isAgentRuntimeBound(item.agent) ? t("picker.agent") : t("picker.needsRuntime")}
              </Text>
            ) : item.kind === "squad" ? (
              <Text className="text-body text-muted-foreground">
                {needsRuntime ? t("picker.leaderNeedsRuntime") : t("picker.squad")}
              </Text>
            ) : item.kind === "doc" ? (
              <Text className="text-body text-muted-foreground">
                {t("mention.doc")}
              </Text>
            ) : item.kind === "project" ? (
              <Text className="text-body text-muted-foreground">
                {t("mention.project")}
              </Text>
            ) : null}
            {isSelected(item) ? (
              <Ionicons name="checkmark" size={20} color={checkColor} />
            ) : null}
          </Pressable>
        );
      }}
      ListEmptyComponent={
        <CatalogEmptySlot
          states={[membersRead.state, agentsRead.state, squadsRead.state]}
          onRetry={() => retryCatalogs(membersRead, agentsRead, squadsRead)}
          emptyMessage={t("picker.noMembersAgents")}
          query={query}
        />
      }
    />
  );
}
