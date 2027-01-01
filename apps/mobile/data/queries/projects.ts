/**
 * Workspace project queries. Three query shapes:
 *
 *   - List       (projectKeys.list)       — `Project[]`
 *   - Detail     (projectKeys.detail)     — `Project`
 *   - Resources  (projectKeys.resources)  — `ProjectResource[]` (per project)
 *
 * Detail and Resources are workspace-scoped via the `wsId` segment so
 * switching workspaces flips the cache without manual invalidate, per the
 * root CLAUDE.md "Workspace-scoped queries must key on wsId" rule.
 *
 * Issues belonging to a project are NOT a project query — they live under
 * `issueKeys.list(wsId, { project_id })` and reuse the issues cache shape.
 * See `projectIssuesOptions` below for the binding helper.
 */
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { Project } from "@multica/core/types";
import { api } from "@/data/api";
import {
  issueKeys,
  issueParamsKey,
  type IssueListWindowParams,
} from "@/data/queries/issue-keys";
import {
  ISSUE_PAGE_SIZE,
  makeIssuePage,
  nextIssuePageParam,
} from "@/lib/issue-pagination";

export const projectKeys = {
  all: (wsId: string | null) => ["projects", wsId] as const,
  replies: (wsId: string | null) => [...projectKeys.all(wsId), "replies"] as const,
  list: (wsId: string | null) => [...projectKeys.all(wsId), "list"] as const,
  detail: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id] as const,
  checkin: (wsId: string | null, id: string, sessionId: string) =>
    [...projectKeys.detail(wsId, id), "checkin", sessionId] as const,
  resources: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id, "resources"] as const,
  // The project's member rows (MUL-8472), separate from the workspace member
  // directory: a private project's members are a strict subset of the
  // workspace's, and the two are fetched from different endpoints.
  members: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id, "members"] as const,
  // The signed-in member's subscription to this project (iteration 303).
  // Under the detail prefix on purpose: leaving the project forgets it.
  subscription: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id, "subscription"] as const,
  // The progress panel's series / forecast / breakdown (iteration 304). Under
  // the detail prefix for the same reason web puts it there: every issue
  // mutation that invalidates the project detail also refreshes the trend and
  // the per-assignee split, which are nothing but aggregates OF those issues.
  progress: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id, "progress"] as const,
  activity: (wsId: string | null, id: string) =>
    [...projectKeys.all(wsId), "detail", id, "activity"] as const,
  // Owner-only private-project recovery listing (`GET /api/projects/private`).
  privateOverview: (wsId: string | null) =>
    [...projectKeys.all(wsId), "privateOverview"] as const,
};

/**
 * `GET /api/projects/{id}/subscription` (iteration 303).
 *
 * `enabled: !!project` mirrors web (`project-detail.tsx:283-286`): asking about
 * a project the screen has not loaded yet is a request whose answer the caller
 * would throw away.
 *
 * `retry: false` is a deliberate divergence from this app's default of one
 * retry. The endpoint answers 403 for an agent actor — an answer that will not
 * change on a second attempt — and the query's failure is rendered as "we
 * don't know your subscription", which is already the honest state. A retry
 * would only delay that by the fetch timeout. Transient failures still get the
 * ordinary treatment when the user pulls to refresh.
 */
export const projectSubscriptionOptions = (
  wsId: string | null,
  id: string,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: projectKeys.subscription(wsId, id),
    queryFn: ({ signal }) => api.getProjectSubscription(id, { signal }),
    enabled: !!wsId && !!id && (opts?.enabled ?? true),
    retry: false,
  });

export const projectMembersOptions = (wsId: string | null, id: string) =>
  queryOptions({
    queryKey: projectKeys.members(wsId, id),
    queryFn: async ({ signal }) => api.listProjectMembers(id, { signal }),
    enabled: !!wsId && !!id,
  });

/**
 * Owner-only private-project recovery overview (`GET /api/projects/private`).
 * Callers must gate `enabled` on `isOwner` so non-owners fire zero requests.
 */
export const privateProjectOverviewOptions = (
  wsId: string | null,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: projectKeys.privateOverview(wsId),
    queryFn: ({ signal }) => api.listPrivateProjectsForOwner({ signal }),
    select: (data) => data.projects,
    enabled: !!wsId && (opts?.enabled ?? true),
    retry: false,
  });

/**
 * The workspace's projects, ARCHIVED ONES INCLUDED.
 *
 * `include_archived: true` is not a preference — this cache doubles as the
 * id → project lookup for every issue row, breadcrumb, board-column heading and
 * filter chip, and an issue sitting in an archived project still needs its
 * project's name. Without it the server's default (archived opt-in) applies and
 * the moment a project is archived on the web, every issue in it loses its
 * project name on the phone — a silent, wide blast radius for what looks like a
 * list-only change. Web's own `projectListOptions` fetches the same way.
 *
 * Surfaces that OFFER a project as a choice filter archived ones out
 * (`selectableProjects` in @multica/core/projects/archive); the projects
 * browser filters them by scope (`inProjectScope`). Neither hides them from the
 * fetch.
 */
export const projectListOptions = (wsId: string | null) =>
  queryOptions({
    queryKey: projectKeys.list(wsId),
    queryFn: async ({ signal }) => {
      const res = await api.listProjects({ signal, include_archived: true });
      return res.projects;
    },
    enabled: !!wsId,
  });

export const projectDetailOptions = (wsId: string | null, id: string) =>
  queryOptions({
    queryKey: projectKeys.detail(wsId, id),
    queryFn: ({ signal }) => api.getProject(id, { signal }),
    enabled: !!wsId && !!id,
  });

/**
 * Owner-only proactive check-in status (`GET /api/projects/{id}/checkin`).
 *
 * Polling is strictly scoped to when the Check-in sheet is open (`opts.enabled`)
 * so a closed panel incurs zero background requests:
 *   - running → 1.5s
 *   - overdue → 15s
 *   - scheduled → wait until `min(quiet_boundary, next_at) + 100ms` (or 15s if already passed)
 *   - errored / unscheduled → stop polling (`false`)
 */
export const projectCheckinOptions = (
  wsId: string | null,
  id: string,
  sessionId: string,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: projectKeys.checkin(wsId, id, sessionId),
    queryFn: ({ signal }) => api.getProjectCheckin(id, { signal }),
    enabled: !!wsId && !!id && !!sessionId && (opts?.enabled ?? true),
    staleTime: 0,
    retry: false,
    networkMode: "always" as const,
    refetchOnMount: "always" as const,
    refetchInterval: ({ state }) => {
      if (state.error) return false;
      const run = state.data;
      if (run?.status === "running") return 1500;
      if (run?.overdue) return 15_000;
      if (!run?.next_at) return false;
      const boundary = Date.parse(run.quiet_boundary ?? "");
      const due = Date.parse(run.next_at);
      const ms =
        (Number.isFinite(boundary) ? Math.min(boundary, due) : due) -
        Date.now();
      return Number.isFinite(ms) ? (ms > 0 ? ms + 100 : 15_000) : false;
    },
  });

/** Unread Lead Agent replies across the workspace's projects (`GET /api/chat/project-activity`). */
export const projectChatActivityOptions = (
  wsId: string | null,
  opts?: { enabled?: boolean },
) =>
  queryOptions({
    queryKey: projectKeys.replies(wsId),
    queryFn: ({ signal }) => api.getProjectChatActivity(undefined, { signal }),
    enabled: !!wsId && (opts?.enabled ?? true),
    retry: false,
  });

/**
 * `GET /api/projects/{id}/progress` (iteration 304) — the weekly series, the
 * forecast and the assignee / label breakdown.
 *
 * Separate from the detail read even though the detail also carries
 * `progress`: the summary is cheap and comes with the project, while the
 * series costs a query of its own, and the header must render its percentage
 * from the detail alone rather than waiting on this. `enabled` mirrors the
 * other project queries — asking about a project the screen has not loaded is
 * a request whose answer the caller throws away.
 */
export const projectProgressOptions = (wsId: string | null, id: string) =>
  queryOptions({
    queryKey: projectKeys.progress(wsId, id),
    queryFn: ({ signal }) => api.getProjectProgress(id, { signal }),
    enabled: !!wsId && !!id,
  });

/**
 * `GET /api/projects/{id}/activity` (iteration 304) — newest first, a page at
 * a time.
 *
 * The page param is the previous page's `next_cursor`, echoed verbatim.
 * `undefined` starts the feed. It is a CURSOR, not an offset: paging by
 * offset skips or repeats rows the moment something lands at the head of the
 * feed, which on a busy project is every few seconds.
 */
export const PROJECT_ACTIVITY_PAGE_SIZE = 30;

export const projectActivityOptions = (
  wsId: string | null,
  id: string,
  pageSize: number = PROJECT_ACTIVITY_PAGE_SIZE,
) =>
  infiniteQueryOptions({
    queryKey: [...projectKeys.activity(wsId, id), pageSize],
    queryFn: ({ pageParam, signal }) =>
      api.listProjectActivity(
        id,
        { before: pageParam, limit: pageSize },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: !!wsId && !!id,
  });

export const projectResourcesOptions = (wsId: string | null, id: string) =>
  queryOptions({
    queryKey: projectKeys.resources(wsId, id),
    queryFn: async ({ signal }) => {
      const res = await api.listProjectResources(id, { signal });
      return res.resources;
    },
    enabled: !!wsId && !!id,
  });

/**
 * Issues filtered by `project_id`. Lives under the issues cache prefix
 * (not the projects one) so a WS `issue:*` event invalidating
 * `issueKeys.list(wsId)` also refreshes this list — single source of
 * truth for issue caches. Paginated like the workspace list
 * (`InfiniteData<IssuePage>`); read it with `readIssueRows`.
 *
 * `window` (MYS-2066) carries this surface's server-side narrowing. It used to
 * take none: the project page's filters were applied purely client-side, which
 * is only equivalent while a project fits in one page — and measured on the
 * deployment, four of twelve projects hold more than 100 issues (432 at the
 * top), so 「显示子任务」 off hid the sub-issues that happened to be in the
 * loaded page rather than all of them. The window rides IN the key (suffix,
 * mirroring `myWindowSuffix`) so each narrowing keeps its own cache entry.
 *
 * The key stays under the `[…, "byProject", projectId]` prefix whether or not a
 * window is present, which is what lets the realtime patcher reach every window
 * variant of one project with a single prefix match.
 */
export const projectIssuesOptions = (
  wsId: string | null,
  projectId: string,
  window: IssueListWindowParams = {},
) => {
  const key: unknown[] = [...issueKeys.list(wsId), "byProject", projectId];
  // Same rule as the other two surfaces: a bag with no active dimension keeps
  // the historical key shape, so nothing that already reads it needs updating.
  if (Object.keys(window).length > 0) key.push(`w:${issueParamsKey(window)}`);
  return infiniteQueryOptions({
    queryKey: key,
    queryFn: async ({ pageParam, signal }) => {
      const res = await api.listIssues(
        {
          project_id: projectId,
          ...window,
          limit: ISSUE_PAGE_SIZE,
          offset: pageParam,
        },
        { signal },
      );
      return makeIssuePage(res.issues, res.total);
    },
    initialPageParam: 0,
    getNextPageParam: (_lastPage, allPages) => nextIssuePageParam(allPages),
    enabled: !!wsId && !!projectId,
  });
};

/**
 * Helper for the read-only project chip — returns the project matching id,
 * or undefined. Caller selects from the list query and looks up by id.
 */
export function findProject(
  projects: Project[],
  id: string | null,
): Project | undefined {
  if (!id) return undefined;
  return projects.find((p) => p.id === id);
}
