/**
 * Pure helpers for Skill version history & restore — mirrors web
 * `packages/views/skills/components/skill-versions-tab.tsx`.
 */
import type { SkillVersion, SkillVersionSummary } from "@multica/core/types";
import { SKILL_MD } from "@/lib/skill-file-paths";

export interface SkillVersionSourceLabel {
  key: string;
  params?: Record<string, string | number>;
}

export function skillVersionSourceLabel(
  v: Pick<SkillVersionSummary, "source" | "restored_from_version">,
): SkillVersionSourceLabel {
  switch (v.source) {
    case "baseline":
      return { key: "skills.detail.versions.source.baseline" };
    case "create":
      return { key: "skills.detail.versions.source.create" };
    case "import":
      return { key: "skills.detail.versions.source.import" };
    case "refresh":
      return { key: "skills.detail.versions.source.refresh" };
    case "restore":
      return v.restored_from_version !== null
        ? {
            key: "skills.detail.versions.source.restore",
            params: { version: v.restored_from_version },
          }
        : { key: "skills.detail.versions.source.update" };
    default:
      return { key: "skills.detail.versions.source.update" };
  }
}

/**
 * Follow the latest version until the user picks one, and drop a selection
 * that no longer exists in the list.
 */
export function resolveSelectedSkillVersion(
  versions: readonly SkillVersionSummary[],
  selected: number | null,
): { latest: number | null; selectedVersion: number | null } {
  const latest = versions[0]?.version ?? null;
  const selectedVersion =
    selected !== null && versions.some((v) => v.version === selected)
      ? selected
      : latest;
  return { latest, selectedVersion };
}

/**
 * Build the path → content map for a historical version, with `SKILL.md` first
 * followed by attached files in server order.
 */
export function buildSkillVersionFiles(
  detail: Pick<SkillVersion, "content" | "files"> | null | undefined,
): { fileMap: Map<string, string>; filePaths: string[] } {
  const fileMap = new Map<string, string>();
  fileMap.set(SKILL_MD, detail?.content ?? "");
  for (const file of detail?.files ?? []) {
    fileMap.set(file.path, file.content);
  }
  return { fileMap, filePaths: Array.from(fileMap.keys()) };
}
