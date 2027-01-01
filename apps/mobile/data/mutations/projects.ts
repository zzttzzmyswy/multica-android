/**
 * Project mutations. Mirrors the optimistic-patch + event-always-wins pattern
 * of `useUpdateIssue` (data/mutations/issues.ts:276): apply the patch to
 * both list and detail caches up-front, server response or WS event later
 * overwrites with authoritative state.
 *
 * Cache shapes touched:
 *   - projectKeys.list(wsId)      → `Project[]`     (patch in place)
 *   - projectKeys.detail(wsId,id) → `Project`       (replace fully)
 *   - projectKeys.resources(...)  → `ProjectResource[]` (append / filter)
 *
 * No realtime-driven `project:*` updaters exist on web yet (see
 * apps/mobile/CLAUDE.md realtime section) so mobile mirrors the design
 * — mobile-owned ws-updaters live in `data/realtime/project-ws-updaters.ts`
 * and are invoked by `use-projects-realtime.ts` + `use-project-realtime.ts`.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  ChatMessage,
  CreateProjectRequest,
  CreateProjectResourceRequest,
  Project,
  ProjectCheckinStatus,
  ProjectResource,
  ProjectSubscription,
  UpdateProjectRequest,
  UpdateProjectResourceRequest,
} from "@multica/core/types";
import { api } from "@/data/api";
import { chatKeys } from "@/data/queries/chat";
import { projectKeys } from "@/data/queries/projects";
import { issueKeys } from "@/data/queries/issue-keys";
import {
  applyArchiveState,
  applyArchiveStateToList,
  type ArchiveState,
} from "@/data/project-archive-cache";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  WRITE_FAILURE_HANDLED_KEY,
  WRITE_FAILURE_TITLE_KEY,
} from "@/lib/write-failure";

export function useCreateProject() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationFn: (body: CreateProjectRequest) => api.createProject(body),
    onSuccess: (project) => {
      // Seed the detail cache so the post-create navigation lands on a
      // populated page (no spinner flash). The list cache gets a prepend
      // — list ordering is server-driven, so a brief out-of-order render
      // is acceptable and corrected by the WS `project:created` event
      // (or the next refetch).
      qc.setQueryData<Project>(projectKeys.detail(wsId, project.id), project);
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old ? [project, ...old.filter((p) => p.id !== project.id)] : [project],
      );
    },
  });
}

export function useUpdateProject(
  projectId: string,
  titleKey: string = "projects.updateFailed",
) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["updateProject", projectId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: titleKey },
    mutationFn: (patch: UpdateProjectRequest) =>
      api.updateProject(projectId, patch),
    onMutate: async (patch) => {
      const detailKey = projectKeys.detail(wsId, projectId);
      const listKey = projectKeys.list(wsId);
      // Cancel both — a concurrent list refetch can race-overwrite the
      // optimistic patch otherwise (brief stale flash on screen).
      await Promise.all([
        qc.cancelQueries({ queryKey: detailKey }),
        qc.cancelQueries({ queryKey: listKey }),
      ]);

      const prevDetail = qc.getQueryData<Project>(detailKey);
      const prevList = qc.getQueryData<Project[]>(listKey);

      if (prevDetail) {
        qc.setQueryData<Project>(detailKey, { ...prevDetail, ...patch });
      }
      qc.setQueryData<Project[]>(listKey, (old) =>
        old
          ? old.map((p) => (p.id === projectId ? { ...p, ...patch } : p))
          : old,
      );

      return { prevDetail, prevList, detailKey, listKey };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prevDetail !== undefined) {
        qc.setQueryData(ctx.detailKey, ctx.prevDetail);
      }
      if (ctx.prevList !== undefined) {
        qc.setQueryData(ctx.listKey, ctx.prevList);
      }
    },
    onSuccess: (server, patch) => {
      // Server response is authoritative — replace the optimistic merge
      // so any server-side normalisation (e.g. trimmed title) wins.
      qc.setQueryData<Project>(projectKeys.detail(wsId, projectId), server);
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old
          ? old.map((p) => (p.id === projectId ? server : p))
          : old,
      );
      if (
        server.chat_session_id &&
        ("checkin_enabled" in patch ||
          "checkin_interval_seconds" in patch ||
          "checkin_daily_time" in patch ||
          "checkin_quiet_hours" in patch ||
          "checkin_instructions" in patch ||
          "lead_agent_id" in patch)
      ) {
        void qc.invalidateQueries({
          queryKey: projectKeys.checkin(wsId, projectId, server.chat_session_id),
        });
      }
    },
  });
}

export function useDeleteProject(projectId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["deleteProject", projectId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "project.deleteFailed" },
    mutationFn: () => api.deleteProject(projectId),
    onMutate: async () => {
      const listKey = projectKeys.list(wsId);
      await qc.cancelQueries({ queryKey: listKey });
      const prevList = qc.getQueryData<Project[]>(listKey);
      qc.setQueryData<Project[]>(listKey, (old) =>
        old ? old.filter((p) => p.id !== projectId) : old,
      );
      return { prevList, listKey };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevList !== undefined) {
        qc.setQueryData(ctx.listKey, ctx.prevList);
      }
    },
    onSettled: () => {
      qc.removeQueries({ queryKey: projectKeys.detail(wsId, projectId) });
      qc.removeQueries({ queryKey: projectKeys.resources(wsId, projectId) });
    },
  });
}

/**
 * Archive a project (MUL-8861, iteration 302).
 *
 * The optimistic patch sets `archived_at` in BOTH caches so the row leaves the
 * live scopes immediately instead of after the round-trip. `archived_by_*` is
 * filled with the current actor rather than the server's answer, because the
 * timestamp is the only field the scope filter reads and a row that moves
 * between scopes should not also flash "archived by nobody".
 *
 * The response carries `paused_autopilot_ids` — autopilots the archive paused.
 * It is passed to `onArchived` rather than stored in the cache: nothing else in
 * the app reads it, and the caller is the one that can say what stopped.
 */
export function useArchiveProject() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["archiveProject", wsId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "project.archiveFailed" },
    mutationFn: (projectId: string) => api.archiveProject(projectId),
    onMutate: async (projectId) => {
      const listKey = projectKeys.list(wsId);
      const detailKey = projectKeys.detail(wsId, projectId);
      await Promise.all([
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: detailKey }),
      ]);
      const prevList = qc.getQueryData<Project[]>(listKey);
      const prevDetail = qc.getQueryData<Project>(detailKey);
      // `byType` / `byId` stay null until the server answers: who archived it
      // is the server's fact, and the only field the scope filter reads is
      // `archived_at`. Claiming an actor here would be a guess rendered as a
      // fact for one frame.
      const patch: ArchiveState = { archived: true, at: new Date().toISOString() };
      qc.setQueryData<Project[]>(listKey, (old) =>
        old ? applyArchiveStateToList(old, projectId, patch) : old,
      );
      if (prevDetail) {
        qc.setQueryData<Project>(detailKey, applyArchiveState(prevDetail, patch));
      }
      return { prevList, prevDetail, listKey, detailKey };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevList !== undefined) qc.setQueryData(ctx.listKey, ctx.prevList);
      if (ctx?.prevDetail !== undefined) qc.setQueryData(ctx.detailKey, ctx.prevDetail);
    },
    onSuccess: (res, projectId) => {
      // Server is authoritative for the timestamp and the actor.
      qc.setQueryData<Project>(projectKeys.detail(wsId, projectId), res);
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old ? old.map((p) => (p.id === projectId ? { ...p, ...res } : p)) : old,
      );
    },
  });
}

/**
 * Restore an archived project. Only clears the flag — autopilots the archive
 * paused stay paused, which is why no autopilot call is made here.
 */
export function useRestoreProject() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["restoreProject", wsId] as const,
    meta: { [WRITE_FAILURE_TITLE_KEY]: "project.restoreFailed" },
    mutationFn: (projectId: string) => api.restoreProject(projectId),
    onMutate: async (projectId) => {
      const listKey = projectKeys.list(wsId);
      const detailKey = projectKeys.detail(wsId, projectId);
      await Promise.all([
        qc.cancelQueries({ queryKey: listKey }),
        qc.cancelQueries({ queryKey: detailKey }),
      ]);
      const prevList = qc.getQueryData<Project[]>(listKey);
      const prevDetail = qc.getQueryData<Project>(detailKey);
      qc.setQueryData<Project[]>(listKey, (old) =>
        old ? applyArchiveStateToList(old, projectId, { archived: false }) : old,
      );
      if (prevDetail) {
        qc.setQueryData<Project>(detailKey, applyArchiveState(prevDetail, { archived: false }));
      }
      return { prevList, prevDetail, listKey, detailKey };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevList !== undefined) qc.setQueryData(ctx.listKey, ctx.prevList);
      if (ctx?.prevDetail !== undefined) qc.setQueryData(ctx.detailKey, ctx.prevDetail);
    },
    onSuccess: (project, projectId) => {
      qc.setQueryData<Project>(projectKeys.detail(wsId, projectId), project);
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old ? old.map((p) => (p.id === projectId ? { ...p, ...project } : p)) : old,
      );
    },
  });
}

export function useCreateProjectResource(projectId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["createProjectResource", projectId] as const,
    mutationFn: (body: CreateProjectResourceRequest) =>
      api.createProjectResource(projectId, body),
    onSuccess: (resource) => {
      qc.setQueryData<ProjectResource[]>(
        projectKeys.resources(wsId, projectId),
        (old) =>
          old
            ? [...old.filter((r) => r.id !== resource.id), resource]
            : [resource],
      );
      // Bump the parent's resource_count so the chip on detail/list
      // increments without a refetch.
      const bumpCount = (p: Project): Project => ({
        ...p,
        resource_count: p.resource_count + 1,
      });
      qc.setQueryData<Project>(
        projectKeys.detail(wsId, projectId),
        (old) => (old ? bumpCount(old) : old),
      );
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old
          ? old.map((p) => (p.id === projectId ? bumpCount(p) : p))
          : old,
      );
    },
  });
}

export function useDeleteProjectResource(projectId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    // Web's `handleRemove` awaits the same write inside a try and toasts the
    // failure (project-resources-section.tsx:314-321). The confirm sheet here
    // asks "detach this resource?" and the row leaves the list either way, so
    // silence was indistinguishable from success.
    meta: { [WRITE_FAILURE_TITLE_KEY]: "resource.removeFailed" },
    mutationKey: ["deleteProjectResource", projectId] as const,
    mutationFn: (resourceId: string) =>
      api.deleteProjectResource(projectId, resourceId).then(() => resourceId),
    onMutate: async (resourceId) => {
      const key = projectKeys.resources(wsId, projectId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ProjectResource[]>(key);
      qc.setQueryData<ProjectResource[]>(key, (old) =>
        old ? old.filter((r) => r.id !== resourceId) : old,
      );
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev !== undefined) {
        qc.setQueryData(ctx.key, ctx.prev);
      }
    },
    onSuccess: () => {
      const dropCount = (p: Project): Project => ({
        ...p,
        resource_count: Math.max(0, p.resource_count - 1),
      });
      qc.setQueryData<Project>(
        projectKeys.detail(wsId, projectId),
        (old) => (old ? dropCount(old) : old),
      );
      qc.setQueryData<Project[]>(projectKeys.list(wsId), (old) =>
        old
          ? old.map((p) => (p.id === projectId ? dropCount(p) : p))
          : old,
      );
    },
  });
}

/**
 * Edit a mounted resource (iteration 135). Only used for a local_directory's
 * `execution_mode` today — the server exposes no path/daemon change, and a
 * repo url is not editable either (you detach and re-attach). The cache write
 * replaces the row in place, so the list keeps its position instead of
 * jumping to the end the way a refetch-then-sort could.
 *
 * The ref is passed through whole by the caller: the server REPLACES a
 * supplied `resource_ref` rather than deep-merging it
 * (server/internal/handler/project_resource.go:60), so sending only
 * `{execution_mode}` would drop `local_path` and `daemon_id`.
 */
export function useUpdateProjectResource(projectId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["updateProjectResource", projectId] as const,
    mutationFn: (vars: {
      resourceId: string;
      data: UpdateProjectResourceRequest;
    }) => api.updateProjectResource(projectId, vars.resourceId, vars.data),
    onSuccess: (resource) => {
      qc.setQueryData<ProjectResource[]>(
        projectKeys.resources(wsId, projectId),
        (old) =>
          old
            ? old.map((r) => (r.id === resource.id ? resource : r))
            : [resource],
      );
    },
  });
}

/**
 * Subscribe to / unsubscribe from a project (iteration 303).
 *
 * Mirrors web's `useSetProjectSubscription`
 * (`packages/core/projects/mutations.ts:168-181`) in what it writes, with the
 * two mobile-side adaptations this app already makes:
 *
 *   - **Optimistic patch + rollback.** Web waits for the response and then
 *     seeds the cache. The phone is often on cellular, so the menu entry would
 *     visibly flip only after a round trip; the patch lands first and the
 *     server's answer (or a rollback) settles it. Same pattern as every other
 *     mutation in this file.
 *   - **The caller's `onError` reports.** Web toasts; this app's alert channel
 *     is driven from `MutationCache`, so the hook claims the failure with
 *     `WRITE_FAILURE_HANDLED_KEY` and the caller raises the alert. Without the
 *     claim both would fire and the user would see the same failure twice.
 *
 * ## Why the variables carry the desired state, not a toggle
 *
 * `{ projectId, subscribed }` — the END state. `PUT` and `DELETE` are
 * idempotent setters, so expressing the target makes a double tap harmless and
 * a stale read survivable. Passing "flip it" would make the request depend on
 * what the client believed a moment ago, which is the guess
 * `lib/project-subscription-known.ts` exists to forbid.
 *
 * ## Why the issue subscriber caches are invalidated
 *
 * A project subscription is not a private matter between the member and the
 * project page: `ListProjectSubscribersForIssue` folds project subscribers into
 * every issue's effective subscriber list
 * (`server/internal/handler/subscriber.go:61-100`, and each row carries
 * `project_covered`). Subscribing to a project therefore adds the member to
 * every issue's list, and unsubscribing removes them — including from issue
 * pages already open. Web does the same
 * (`mutations.ts:178-179`, `issueKeys.subscribersAll()`), and skipping it would
 * leave the phone's issue subscribe button reading "Subscribe" for someone who
 * now follows the whole project.
 */
export function useSetProjectSubscription() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["setProjectSubscription", wsId] as const,
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "project.subscriptionFailed",
      // This hook reports nothing itself; the caller's `onError` raises the
      // alert with the server's own message. See the module doc above.
      [WRITE_FAILURE_HANDLED_KEY]: true,
    },
    mutationFn: ({
      projectId,
      subscribed,
    }: {
      projectId: string;
      subscribed: boolean;
    }) => api.setProjectSubscription(projectId, subscribed),
    onMutate: async ({ projectId, subscribed }) => {
      const key = projectKeys.subscription(wsId, projectId);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ProjectSubscription>(key);
      qc.setQueryData<ProjectSubscription>(key, { subscribed });
      return { prev, key };
    },
    onError: (_err, _vars, ctx) => {
      // Restore only when there WAS a readable value. Writing the old
      // `undefined` back would turn "we never knew" into a cache entry the
      // screen could then mistake for an answer.
      if (ctx?.prev !== undefined) qc.setQueryData(ctx.key, ctx.prev);
      else if (ctx?.key) qc.removeQueries({ queryKey: ctx.key, exact: true });
    },
    onSuccess: (res, { projectId }) => {
      // The server is authoritative for the resulting state.
      qc.setQueryData<ProjectSubscription>(
        projectKeys.subscription(wsId, projectId),
        res,
      );
    },
    onSettled: (_data, _err, { projectId }) => {
      // A project subscription adds/removes the member from EVERY issue's
      // subscriber list in the project — see the module doc.
      void qc.invalidateQueries({ queryKey: issueKeys.subscribersAll(wsId) });
      // Cheap insurance against a concurrent writer: the read is one row and
      // the detail screen is the only consumer.
      void qc.invalidateQueries({
        queryKey: projectKeys.subscription(wsId, projectId),
      });
    },
  });
}

/**
 * Trigger an immediate proactive project check-in (`POST /api/projects/{id}/checkin/run`).
 * Explicit user action: never auto-retried or replayed on reconnect.
 */
export function useRunProjectCheckin(projectId: string, sessionId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const queryKey = projectKeys.checkin(wsId, projectId, sessionId);

  return useMutation({
    mutationKey: ["runProjectCheckin", projectId, sessionId] as const,
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "project.checkin.errorFailed",
      [WRITE_FAILURE_HANDLED_KEY]: true,
    },
    mutationFn: () => api.runProjectCheckin(projectId),
    onMutate: () => ({
      previousRunAt: qc.getQueryData<ProjectCheckinStatus>(queryKey)?.at,
    }),
    networkMode: "always",
    retry: false,
    onSuccess: async (run) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<ProjectCheckinStatus>(queryKey, run);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey });
    },
  });
}

/**
 * Save custom check-in instructions (`PUT /api/projects/{id}` with
 * `checkin_instructions`); passing `null` restores the server default.
 */
export function useUpdateProjectCheckinInstructions(
  projectId: string,
  sessionId: string,
) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const queryKey = projectKeys.checkin(wsId, projectId, sessionId);

  return useMutation({
    mutationKey: ["updateProjectCheckinInstructions", projectId] as const,
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "project.checkin.updateFailed",
      [WRITE_FAILURE_HANDLED_KEY]: true,
    },
    mutationFn: (instructions: string | null) =>
      api.updateProject(projectId, { checkin_instructions: instructions }),
    onSuccess: async (_project, instructions) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<ProjectCheckinStatus>(queryKey, (old) =>
        old ? { ...old, instructions: instructions ?? "" } : old,
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey });
    },
  });
}

/**
 * Manually organize/compact earlier Project Chat context
 * (`POST /api/projects/{id}/chat/compact`, MUL-11913).
 * Appends the returned `project_notice` divider into the local messages cache
 * so the user sees immediate confirmation without waiting for a refetch.
 */
export function useCompactProjectChat(projectId: string, sessionId: string) {
  const qc = useQueryClient();

  return useMutation({
    mutationKey: ["compactProjectChat", projectId, sessionId] as const,
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "project.chat.compactFailed",
      [WRITE_FAILURE_HANDLED_KEY]: true,
    },
    mutationFn: () => api.compactProjectChat(projectId),
    networkMode: "always",
    retry: false,
    onSuccess: (res) => {
      const notice = res.notice_message;
      if (!notice || !sessionId) return;
      qc.setQueryData<ChatMessage[]>(chatKeys.messages(sessionId), (old) => {
        if (!old) return old;
        if (old.some((m) => m.id === notice.id)) return old;
        return [...old, notice];
      });
    },
  });
}

/**
 * Workspace owner joining a private project they could not see
 * (`POST /api/projects/{id}/join`, v0.17.4-myswy.2).
 * Refreshes the private-project overview, workspace project list/detail, and
 * issues caches because project visibility just widened for this user.
 */
export function useJoinPrivateProject() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);

  return useMutation({
    mutationKey: ["joinPrivateProject", wsId] as const,
    meta: { [WRITE_FAILURE_HANDLED_KEY]: true },
    mutationFn: (id: string) => api.joinPrivateProject(id),
    onSuccess: (project, id) => {
      if (project.id) {
        qc.setQueryData<Project>(projectKeys.detail(wsId, id), project);
      }
    },
    onSettled: (_data, _err, id) => {
      void qc.invalidateQueries({ queryKey: projectKeys.privateOverview(wsId) });
      void qc.invalidateQueries({ queryKey: projectKeys.list(wsId) });
      void qc.invalidateQueries({ queryKey: projectKeys.detail(wsId, id) });
      void qc.invalidateQueries({ queryKey: projectKeys.all(wsId) });
      void qc.invalidateQueries({ queryKey: issueKeys.all(wsId) });
    },
  });
}
