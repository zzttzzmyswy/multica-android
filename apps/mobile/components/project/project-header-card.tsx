/**
 * Header card for the project detail screen. Large emoji icon centered above
 * the title, with the description shown in full (no truncation) below.
 *
 * Mirrors the visual emphasis of web's `project-header.tsx` but in a single
 * vertical stack instead of the web sidebar layout — phones don't have the
 * horizontal real estate for a side-by-side header + properties layout.
 *
 * Progress section mirrors web's progress strip: a horizontal bar split into
 * completed / started, plus "X / Y · N%". The numbers come from the server's
 * `progress` (see `ProgressSection` below) — NOT from a local
 * `done_count / issue_count` division, which reports a different percentage
 * for any project that has cancelled issues. Hidden when the project has no
 * issues at all: an empty bar carries no information.
 *
 * The description is Markdown, rendered through the shared `lib/markdown`
 * pipeline — web's project description is a `ContentEditor` (a real markdown
 * editor, `project-detail.tsx:453-465`), so a project written on the web with
 * headings, lists, links or code arrives here as markdown source. Rendering it
 * as a plain `<Text>` showed that source verbatim ("## Goals", literal
 * brackets around links) and would have round-tripped the raw text back on the
 * next mobile save.
 */
import { Pressable, View } from "react-native";
import type { Project } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { ProjectIcon } from "@/components/ui/project-icon";
import { Markdown } from "@/lib/markdown";
import { useTranslation } from "@/lib/i18n/react";
import { progressShare } from "@multica/core/projects/progress";
import { resolveProjectProgress } from "./project-progress-panel";

interface Props {
  project: Project;
  onEdit?: () => void;
}

export function ProjectHeaderCard({ project, onEdit }: Props) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onEdit}
      disabled={!onEdit}
      className="px-4 pt-4 pb-3 active:bg-secondary/40"
    >
      <View className="items-start gap-2">
        <ProjectIcon icon={project.icon} size="lg" />
        <Text
          className="text-display-sm font-bold text-foreground"
          selectable
        >
          {project.title}
        </Text>
        {project.description ? (
          <View className="w-full">
            <Markdown content={project.description} />
          </View>
        ) : onEdit ? (
          <Text className="text-body text-muted-foreground/60 italic">
            {t("project.addDescription")}
          </Text>
        ) : null}
        {project.issue_count > 0 ? <ProgressSection project={project} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * The header's one-line progress strip.
 *
 * The percentage is the SERVER's (`progress.percent`), resolved through
 * `resolveProjectProgress`. It used to be `done_count / issue_count`, which is
 * a different number by construction: `progress.scope` excludes cancelled
 * issues while `issue_count` includes them, and `done_count` counts them as
 * done. On the deployment this iteration was written against, the server says
 * 96% and the local division says 97% for the same project — the phone was
 * quietly disagreeing with the web for every project that has any cancelled
 * issues.
 *
 * A server that predates `progress` still gets a real number: the resolver
 * falls back to the old ratio, which is the best available there.
 */
function ProgressSection({ project }: { project: Project }) {
  const { t } = useTranslation();
  const progress = resolveProjectProgress(project);
  const completedShare = progressShare(progress, progress.completed);
  const startedShare = progressShare(progress, progress.started);

  return (
    <View className="w-full pt-2 gap-1.5">
      <View className="flex-row items-center justify-between">
        <Text className="text-caption uppercase tracking-wider text-muted-foreground">
          {t("project.progress")}
        </Text>
        <Text className="text-caption tabular-nums text-muted-foreground">
          {progress.completed} / {progress.scope} · {progress.percent}%
        </Text>
      </View>
      <View className="h-1.5 flex-row overflow-hidden rounded-full bg-secondary">
        <View
          className="h-full rounded-full bg-brand"
          style={{ width: `${completedShare * 100}%` }}
        />
        <View
          className="h-full rounded-full bg-warning"
          style={{ width: `${startedShare * 100}%` }}
        />
      </View>
    </View>
  );
}
