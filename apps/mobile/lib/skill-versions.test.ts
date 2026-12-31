import { describe, expect, it } from "vitest";
import type { SkillVersionSummary } from "@multica/core/types";
import {
  buildSkillVersionFiles,
  resolveSelectedSkillVersion,
  skillVersionSourceLabel,
} from "./skill-versions";
import {
  SkillVersionSchema,
  SkillVersionSummaryListSchema,
} from "@/data/schemas";

function makeVersion(
  version: number,
  overrides: Partial<SkillVersionSummary> = {},
): SkillVersionSummary {
  return {
    id: `v-${version}`,
    skill_id: "s1",
    version,
    name: "Skill",
    source: "update",
    restored_from_version: null,
    created_by: "u1",
    created_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("skillVersionSourceLabel", () => {
  it("maps every known source and includes restored_from_version when present", () => {
    expect(
      skillVersionSourceLabel({ source: "baseline", restored_from_version: null }),
    ).toEqual({ key: "skills.detail.versions.source.baseline" });
    expect(
      skillVersionSourceLabel({ source: "create", restored_from_version: null }),
    ).toEqual({ key: "skills.detail.versions.source.create" });
    expect(
      skillVersionSourceLabel({ source: "import", restored_from_version: null }),
    ).toEqual({ key: "skills.detail.versions.source.import" });
    expect(
      skillVersionSourceLabel({ source: "refresh", restored_from_version: null }),
    ).toEqual({ key: "skills.detail.versions.source.refresh" });
    expect(
      skillVersionSourceLabel({ source: "restore", restored_from_version: 2 }),
    ).toEqual({
      key: "skills.detail.versions.source.restore",
      params: { version: 2 },
    });
    expect(
      skillVersionSourceLabel({ source: "restore", restored_from_version: null }),
    ).toEqual({ key: "skills.detail.versions.source.update" });
  });
});

describe("resolveSelectedSkillVersion & buildSkillVersionFiles", () => {
  it("defaults to latest and falls back when selection vanishes", () => {
    const list = [makeVersion(3), makeVersion(2), makeVersion(1)];
    expect(resolveSelectedSkillVersion(list, null)).toEqual({
      latest: 3,
      selectedVersion: 3,
    });
    expect(resolveSelectedSkillVersion(list, 2)).toEqual({
      latest: 3,
      selectedVersion: 2,
    });
    expect(resolveSelectedSkillVersion(list, 99)).toEqual({
      latest: 3,
      selectedVersion: 3,
    });
    expect(resolveSelectedSkillVersion([], 1)).toEqual({
      latest: null,
      selectedVersion: null,
    });
  });

  it("places SKILL.md first followed by attached files", () => {
    const { fileMap, filePaths } = buildSkillVersionFiles({
      content: "# Skill",
      files: [{ path: "references/guide.md", content: "guide" }],
    });
    expect(filePaths).toEqual(["SKILL.md", "references/guide.md"]);
    expect(fileMap.get("SKILL.md")).toBe("# Skill");
    expect(fileMap.get("references/guide.md")).toBe("guide");
  });

  it("parses skill version schemas with unknown source degradation", () => {
    const summaries = SkillVersionSummaryListSchema.parse([
      { id: "v1", skill_id: "s1", version: 1, source: "future_source" },
    ]);
    expect(summaries[0]!.source).toBe("update");

    const detail = SkillVersionSchema.parse({
      id: "v2",
      skill_id: "s1",
      version: 2,
      source: "restore",
      restored_from_version: 1,
      content: "# Restored",
      files: [{ path: "a.txt", content: "hi" }],
    });
    expect(detail.restored_from_version).toBe(1);
    expect(detail.files).toEqual([{ path: "a.txt", content: "hi" }]);
  });
});
