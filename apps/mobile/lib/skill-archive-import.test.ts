import { describe, expect, it } from "vitest";
import {
  ApiError,
  SkillImportSkippedError,
  remapSkillImportError,
} from "@/data/api-error";
import {
  SkillImportResultSchema,
} from "@/data/schemas";
import {
  MAX_SKILL_ARCHIVE_BYTES,
  SKILL_IMPORT_CONFLICT_STRATEGIES,
  formatArchiveFileSize,
  isSkillArchiveFileName,
  validateSkillArchiveFile,
} from "./skill-import";

describe("skill archive validation", () => {
  it("accepts .skill and .zip extensions case-insensitively", () => {
    expect(isSkillArchiveFileName("review-helper.skill")).toBe(true);
    expect(isSkillArchiveFileName("PACK.ZIP")).toBe(true);
    expect(isSkillArchiveFileName("README.md")).toBe(false);
    expect(isSkillArchiveFileName("archive.tar.gz")).toBe(false);
  });

  it("validates filename, strips directory prefix, and infers skill name", () => {
    expect(
      validateSkillArchiveFile({
        name: "folder/my-skill.skill",
        size: 4096,
      }),
    ).toEqual({
      ok: true,
      filename: "my-skill.skill",
      sizeBytes: 4096,
      inferredName: "my-skill",
    });
  });

  it("rejects invalid extension, empty archive, and oversized archive", () => {
    expect(
      validateSkillArchiveFile({ name: "notes.txt", size: 120 }),
    ).toEqual({ ok: false, error: "invalid_extension" });

    expect(
      validateSkillArchiveFile({ name: "empty.zip", size: 0 }),
    ).toEqual({ ok: false, error: "empty" });

    expect(
      validateSkillArchiveFile({
        name: "huge.skill",
        size: MAX_SKILL_ARCHIVE_BYTES + 1,
      }),
    ).toEqual({ ok: false, error: "too_large" });
  });

  it("tolerates unknown file size (null/undefined) from document providers", () => {
    expect(
      validateSkillArchiveFile({ name: "cloud.zip", size: null }),
    ).toEqual({
      ok: true,
      filename: "cloud.zip",
      sizeBytes: null,
      inferredName: "cloud",
    });
  });

  it("exposes all four server conflict strategies", () => {
    expect(SKILL_IMPORT_CONFLICT_STRATEGIES).toEqual([
      "fail",
      "overwrite",
      "rename",
      "skip",
    ]);
  });

  it("formats archive file sizes cleanly", () => {
    expect(formatArchiveFileSize(null)).toBe("");
    expect(formatArchiveFileSize(512)).toBe("512 B");
    expect(formatArchiveFileSize(2048)).toBe("2.0 KB");
    expect(formatArchiveFileSize(2.5 * 1024 * 1024)).toBe("2.50 MB");
  });
});

describe("remapSkillImportError & SkillImportResultSchema", () => {
  it("prefers structured body.reason over generic ApiError message", () => {
    const err = new ApiError("HTTP 409", 409, {
      status: "failed",
      reason: "a skill with this name already exists",
      error: "conflict",
    });
    const remapped = remapSkillImportError(err);
    expect(remapped).toBeInstanceOf(ApiError);
    expect((remapped as ApiError).message).toBe(
      "a skill with this name already exists",
    );
    expect((remapped as ApiError).status).toBe(409);
  });

  it("falls back to body.error when reason is absent", () => {
    const err = new ApiError("HTTP 400", 400, {
      error: "SKILL.md missing in archive",
    });
    const remapped = remapSkillImportError(err);
    expect((remapped as ApiError).message).toBe("SKILL.md missing in archive");
  });

  it("passes non-ApiError values through unchanged", () => {
    const plain = new Error("timeout");
    expect(remapSkillImportError(plain)).toBe(plain);
  });

  it("parses created/updated/skipped import result envelopes", () => {
    const created = SkillImportResultSchema.parse({
      status: "created",
      skill: {
        id: "sk-1",
        workspace_id: "ws-1",
        name: "lint-helper",
      },
    });
    expect(created.status).toBe("created");
    expect(created.skill?.id).toBe("sk-1");

    const skipped = SkillImportResultSchema.parse({
      status: "skipped",
      reason: "a skill with this name already exists",
      existing_skill: { id: "sk-0", name: "lint-helper", created_by: "u-1" },
    });
    expect(skipped.status).toBe("skipped");
    expect(skipped.existing_skill?.name).toBe("lint-helper");

    const skipErr = new SkillImportSkippedError(
      skipped.reason,
      skipped.existing_skill,
    );
    expect(skipErr).toBeInstanceOf(Error);
    expect(skipErr.existingSkill?.id).toBe("sk-0");
  });
});
