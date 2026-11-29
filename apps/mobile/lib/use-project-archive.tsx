/**
 * Archive / restore flow shared by every project surface (iteration 302).
 *
 * Ported from web's `useArchiveProjects` / `useRestoreProjects`
 * (`views/projects/components/project-archive.tsx`), with the platform
 * adaptations this app already makes for confirming actions:
 *
 *   - The confirmation is a native `Alert`, not a rendered `Dialog` — the same
 *     choice `project-row-menu.tsx` and the detail page's delete already make.
 *   - No undo toast. Web offers "撤销" on the archive toast; this app has no
 *     toast host with an action button. Restore is reachable from the archived
 *     scope's row menu and from the detail page's notice, which is where
 *     someone who changed their mind looks anyway.
 *
 * ## One instance for the whole list
 *
 * Both mutations take the project id as their VARIABLE rather than binding it
 * at hook construction, so a caller mounts this once and passes a `Project` per
 * call. A per-row hook would stand up one mutation object per row.
 *
 * ## Dry projects archive without a question
 *
 * Web's rule, kept: a project with no open issues and no active autopilots that
 * file into it archives immediately, because the dialog would only report that
 * nothing happens. The question exists for the two costs that are NOT obvious —
 * issues left open, and autopilots that stop — so it is asked exactly when one
 * of them applies.
 *
 * ## What the copy must not imply
 *
 * Archive deletes nothing and is reversible, and **paused autopilots do not
 * resume on restore**. Both are stated in the dialog copy: a user who thinks
 * archive is delete never uses it, and one who thinks restore resumes their
 * autopilots loses a day of runs.
 *
 * ## Failure is spoken
 *
 * Every write ends in a success alert or a failure alert carrying the server's
 * message. Silence here would leave the row looking archived until the refetch
 * quietly put it back.
 */
import { useCallback, useMemo } from "react";
import { Alert } from "react-native";
import { useQuery } from "@tanstack/react-query";
import type { Project } from "@multica/core/types";
import { isProjectArchived } from "@multica/core/projects/archive";
import { autopilotListOptions } from "@/data/queries/autopilots";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useArchiveProject, useRestoreProject } from "@/data/mutations/projects";
import { useTranslation } from "@/lib/i18n/react";

/** Issues past `done`/`cancelled` — the ones an archive leaves open. Web reads
 *  the same `issue_count - done_count`, which is the server's own live count
 *  rather than a client-side recount of whatever page is loaded. */
export function openIssueCount(
  project: Pick<Project, "issue_count" | "done_count">,
): number {
  return Math.max(0, project.issue_count - project.done_count);
}

export function useProjectArchiveActions() {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const archive = useArchiveProject();
  const restore = useRestoreProject();

  // Active autopilots that file into projects. Read once and indexed by project
  // id, so the count for a given row does not need its own subscription.
  const { data: autopilots } = useQuery(autopilotListOptions(wsId));
  const autopilotCountByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of autopilots ?? []) {
      if (a.status !== "active" || !a.project_id) continue;
      counts.set(a.project_id, (counts.get(a.project_id) ?? 0) + 1);
    }
    return counts;
  }, [autopilots]);

  const runArchive = useCallback(
    (project: Project) => {
      archive.mutate(project.id, {
        onSuccess: (res) => {
          const paused = res.paused_autopilot_ids.length;
          Alert.alert(
            t("project.archiveToast", { name: project.title }),
            paused > 0
              ? t("project.archiveToastPaused", { count: paused })
              : undefined,
          );
        },
        onError: (err) =>
          Alert.alert(
            t("project.archiveFailed"),
            err instanceof Error ? err.message : t("common.unknownError"),
          ),
      });
    },
    [archive, t],
  );

  const requestArchive = useCallback(
    (project: Project) => {
      // Already archived: the server answers 409 and there is nothing to do.
      if (isProjectArchived(project)) return;
      const openIssues = openIssueCount(project);
      const autopilots = autopilotCountByProject.get(project.id) ?? 0;
      if (openIssues === 0 && autopilots === 0) {
        runArchive(project);
        return;
      }
      const lines: string[] = [t("project.archiveDialogDescription")];
      if (openIssues > 0) {
        lines.push(t("project.archiveDialogOpenIssues", { count: openIssues }));
      }
      if (autopilots > 0) {
        lines.push(t("project.archiveDialogAutopilots", { count: autopilots }));
      }
      lines.push(t("project.archiveDialogRestoreHint"));
      Alert.alert(
        t("project.archiveDialogTitle", { name: project.title }),
        lines.join("\n\n"),
        [
          { text: t("project.archiveCancel"), style: "cancel" },
          {
            text: t("project.archiveConfirm"),
            style: "destructive",
            onPress: () => runArchive(project),
          },
        ],
      );
    },
    [autopilotCountByProject, runArchive, t],
  );

  const requestRestore = useCallback(
    (project: Project) => {
      if (!isProjectArchived(project)) return;
      restore.mutate(project.id, {
        onSuccess: () => Alert.alert(t("project.restoreToast", { name: project.title })),
        onError: (err) =>
          Alert.alert(
            t("project.restoreFailed"),
            err instanceof Error ? err.message : t("common.unknownError"),
          ),
      });
    },
    [restore, t],
  );

  return {
    requestArchive,
    requestRestore,
    pending: archive.isPending || restore.isPending,
  };
}
