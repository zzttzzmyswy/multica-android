import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSquadImportIssuePayload,
  MAX_SQUAD_ARCHIVE_BYTES,
  parseGitHubSquadUrl,
  validateSquadArchiveMeta,
} from "@multica/core/squads/pack-archive";
import { SquadExportPreviewSchema } from "@/data/schemas";
import { useSquadImportHandoffStore } from "@/data/stores/squad-import-handoff-store";

describe("SQUAD.md export & import helpers", () => {
  it("parses SquadExportPreviewSchema resiliently", () => {
    const parsed = SquadExportPreviewSchema.parse({
      squad: {
        id: "sq-1",
        name: "Core Team",
        description: "Builds platform",
        handoff_mode: "hierarchical",
      },
      members: [
        {
          key: "agent:a1",
          member_type: "agent",
          member_id: "a1",
          name: "Lead",
          role: "Architect",
          is_leader: true,
          accessible: true,
          is_archived: false,
        },
      ],
      skills: [
        {
          id: "sk-1",
          name: "review-pr",
          origin_type: "workspace",
          agent_ids: ["a1"],
        },
      ],
    });
    expect(parsed.squad.name).toBe("Core Team");
    expect(parsed.members[0]?.is_leader).toBe(true);
    expect(parsed.skills[0]?.name).toBe("review-pr");
  });

  it("validates local .squad / .zip archive metadata", () => {
    expect(
      validateSquadArchiveMeta({ name: "core-team.squad", size: 4096 }),
    ).toEqual({
      ok: true,
      preview: {
        squadName: "core-team",
        filename: "core-team.squad",
        sizeBytes: 4096,
      },
    });
    expect(
      validateSquadArchiveMeta({ name: "notes.txt", size: 100 }),
    ).toEqual({ ok: false, error: "invalid_extension" });
    expect(
      validateSquadArchiveMeta({ name: "empty.squad", size: 0 }),
    ).toEqual({ ok: false, error: "empty" });
    expect(
      validateSquadArchiveMeta({
        name: "huge.zip",
        size: MAX_SQUAD_ARCHIVE_BYTES + 1,
      }),
    ).toEqual({ ok: false, error: "too_large" });
  });

  it("validates GitHub squad URLs and rejects credentials / tokens / query params", () => {
    expect(
      parseGitHubSquadUrl(
        "https://github.com/zzttzzmyswy/multica/tree/main/squads/dev",
      ),
    ).toEqual({
      ok: true,
      normalizedUrl:
        "https://github.com/zzttzzmyswy/multica/tree/main/squads/dev",
      displayName: "dev",
    });

    expect(
      parseGitHubSquadUrl("https://user:pass@github.com/org/repo"),
    ).toEqual({ ok: false, reason: "credentials" });
    expect(
      parseGitHubSquadUrl("https://github.com/org/repo?token=abc"),
    ).toEqual({ ok: false, reason: "credentials" });
    expect(
      parseGitHubSquadUrl(
        "https://github.com/org/ghp_1234567890abcdefghijklmnop",
      ),
    ).toEqual({ ok: false, reason: "credentials" });
    expect(parseGitHubSquadUrl("https://gitlab.com/org/repo")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("builds standardized import issue payloads for attachments and GitHub URLs", () => {
    const attPayload = buildSquadImportIssuePayload({
      squadName: "Core Team",
      titlePrefix: "Import squad",
      source: {
        kind: "attachment",
        filename: "core-team.squad",
        attachmentId: "att-1",
        attachmentUrl: "/api/attachments/att-1/download",
      },
      sourceWorkspaceName: "Source WS",
      customization: "Rename lead to Captain",
    });
    expect(attPayload.title).toBe("Import squad: Core Team");
    expect(attPayload.description).toContain(
      "!file[core-team.squad](/api/attachments/att-1/download)",
    );
    expect(attPayload.description).toContain("Source workspace: Source WS");
    expect(attPayload.description).toContain("Rename lead to Captain");

    const ghPayload = buildSquadImportIssuePayload({
      squadName: "Dev Squad",
      titlePrefix: "导入小队",
      source: {
        kind: "github",
        url: "https://github.com/org/dev-squad",
      },
    });
    expect(ghPayload.title).toBe("导入小队: Dev Squad");
    expect(ghPayload.description).toContain("https://github.com/org/dev-squad");

    expect(() =>
      buildSquadImportIssuePayload({
        squadName: "Bad",
        titlePrefix: "Import squad",
        source: {
          kind: "github",
          url: "https://user:secret@github.com/org/repo",
        },
      }),
    ).toThrow();
  });

  it("hands off exported archives cleanly across workspaces and wires UI entrypoints", () => {
    useSquadImportHandoffStore.getState().setPending({
      targetSlug: "target-ws",
      uri: "file:///cache/team.squad",
      filename: "team.squad",
      sizeBytes: 2048,
      squadName: "Team",
      sourceWorkspaceName: "Origin WS",
    });
    expect(useSquadImportHandoffStore.getState().consume("other-ws")).toBeNull();
    const consumed = useSquadImportHandoffStore.getState().consume("target-ws");
    expect(consumed?.filename).toBe("team.squad");
    expect(useSquadImportHandoffStore.getState().consume("target-ws")).toBeNull();

    const listSrc = readFileSync(
      path.resolve(__dirname, "../app/(app)/[workspace]/more/squads.tsx"),
      "utf8",
    );
    const detailSrc = readFileSync(
      path.resolve(__dirname, "../app/(app)/[workspace]/more/squads/[id].tsx"),
      "utf8",
    );
    expect(listSrc).toContain("ExportSquadSheet");
    expect(listSrc).toContain("ImportSquadSheet");
    expect(listSrc).toContain("useSquadImportHandoffStore");
    expect(detailSrc).toContain("ExportSquadSheet");
  });
});
