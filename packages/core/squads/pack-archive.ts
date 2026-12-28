/**
 * Pure, RN-safe Squad Pack archive & GitHub URL helpers (aligned with
 * v0.17.4 `packages/core/squads/pack-archive.ts`).
 *
 * Deliberately free of DOM `File` / `DataTransfer` / Node APIs so React Native,
 * Hermes, Web, and Node vitest share the exact same validation and import-issue
 * builder.
 */

export const MAX_SQUAD_ARCHIVE_BYTES = 16 << 20; // 16 MiB
export const MAX_SQUAD_FILE_BYTES = 1 << 20; // 1 MiB
export const MAX_SQUAD_FILE_COUNT = 512;

export type PreparedSquadArchiveError =
  | "missing_squad_md"
  | "empty"
  | "too_large"
  | "too_many_files"
  | "invalid_extension"
  | "unreadable";

export interface ValidatedSquadArchiveMeta {
  squadName: string;
  filename: string;
  sizeBytes: number;
}

export type SquadArchiveMetaResult =
  | { ok: true; preview: ValidatedSquadArchiveMeta }
  | { ok: false; error: PreparedSquadArchiveError };

export function isSquadArchiveFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".squad") || lower.endsWith(".zip");
}

export function stripSquadArchiveExtension(name: string): string {
  return name.replace(/\.(squad|zip)$/i, "");
}

/**
 * Validates a picked local `.squad` / `.zip` file's name and byte size
 * (React Native counterpart of `wrapExistingSquadArchive`).
 */
export function validateSquadArchiveMeta(input: {
  name: string;
  size: number | null | undefined;
}): SquadArchiveMetaResult {
  const base = input.name.replace(/\\/g, "/").split("/").pop() ?? input.name;
  if (!isSquadArchiveFilename(base)) {
    return { ok: false, error: "invalid_extension" };
  }
  const size = input.size ?? 0;
  if (size <= 0) {
    return { ok: false, error: "empty" };
  }
  if (size > MAX_SQUAD_ARCHIVE_BYTES) {
    return { ok: false, error: "too_large" };
  }
  const squadName = stripSquadArchiveExtension(base) || "squad";
  return {
    ok: true,
    preview: {
      squadName,
      filename: base,
      sizeBytes: size,
    },
  };
}

const EMBEDDED_TOKEN_RE =
  /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:mat|mul|mdt|mcn)_[0-9a-fA-F]{32,}|sk-[A-Za-z0-9_-]{20,})\b/i;

export type ParsedGitHubSquadUrl =
  | { ok: true; normalizedUrl: string; displayName: string }
  | { ok: false; reason: "empty" | "credentials" | "invalid" };

/**
 * Validates a GitHub repository or tree/directory URL pointing at a SQUAD.md
 * package (e.g. https://github.com/owner/repo or .../tree/main/squads/jsquad).
 * Rejects URLs containing embedded credentials, query strings, fragments, or
 * sensitive tokens so tokens are never written into an Import Issue.
 */
export function parseGitHubSquadUrl(raw: string): ParsedGitHubSquadUrl {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "invalid" };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    return { ok: false, reason: "invalid" };
  }
  if (
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    EMBEDDED_TOKEN_RE.test(trimmed)
  ) {
    return { ok: false, reason: "credentials" };
  }
  const segments = parsed.pathname
    .replace(/\.git$/i, "")
    .split("/")
    .filter(Boolean);
  if (segments.length < 2) return { ok: false, reason: "invalid" };

  const last = segments[segments.length - 1] ?? segments[1]!;
  const displayName =
    last.toLowerCase() === "squad.md" && segments.length >= 3
      ? segments[segments.length - 2]!
      : last;
  return {
    ok: true,
    normalizedUrl: `https://github.com/${segments.join("/")}`,
    displayName,
  };
}

export interface SquadImportIssueInput {
  squadName: string;
  source:
    | {
        kind: "attachment";
        filename: string;
        attachmentId: string;
        attachmentUrl: string;
      }
    | {
        kind: "github";
        url: string;
      };
  sourceWorkspaceName?: string;
  customization?: string;
  titlePrefix: string;
}

/**
 * Builds the standardized issue title and Markdown body that kicks off an
 * agent-driven squad reconstruction and customization workflow.
 */
export function buildSquadImportIssuePayload(input: SquadImportIssueInput): {
  title: string;
  description: string;
} {
  const cleanName = input.squadName.trim() || "Squad";
  const prefix = input.titlePrefix.trim().replace(/[:：]\s*$/, "");
  const title = prefix ? `${prefix}: ${cleanName}` : cleanName;

  const lines: string[] = [];

  if (input.source.kind === "attachment") {
    lines.push(
      `!file[${input.source.filename}](${input.source.attachmentUrl})`,
      "",
      `Import and reconstruct the squad from the attached \`.squad\` blueprint (\`${input.source.filename}\`, attachment ID \`${input.source.attachmentId}\`).`,
    );
    if (input.sourceWorkspaceName) {
      lines.push(`Source workspace: ${input.sourceWorkspaceName}`);
    }
  } else {
    const validated = parseGitHubSquadUrl(input.source.url);
    if (!validated.ok) {
      throw new Error(
        validated.reason === "credentials"
          ? "GitHub URL must not contain credentials, tokens, or query parameters."
          : "Invalid GitHub squad URL.",
      );
    }
    lines.push(
      `Import and reconstruct the squad from this GitHub \`SQUAD.md\` blueprint:`,
      "",
      validated.normalizedUrl,
    );
  }

  const custom = input.customization?.trim();
  if (custom) {
    lines.push("", "## Customization requests", "", custom);
  }

  lines.push(
    "",
    "## Instructions for the assigned agent",
    "",
    "Load the `multica-platform` skill (`references/squads.md`, section *Exporting and importing squads*) and follow its workflow:",
    "1. Download and unpack the attached `.squad` archive (or clone/fetch the GitHub repository directory) inside your working directory, then read `SQUAD.md`, `agents/*.md`, and any bundled `skills/`.",
    "2. Inspect this workspace's runtimes, agents, skills, members, and squads before writing.",
    "3. Check who will own what you create. If runtime selection, existing-agent reuse, human role mapping, skill conflicts, or access to new agents need confirmation, ask with interactive question cards (`multica issue question ask`) with recommended defaults, and wait for the answers before creating anything.",
    "4. Reconstruct skills, agents, and the squad in dependency order, apply any customization requests above, backfill portable `@handle` mentions to real workspace member/agent mentions in both newly created agent instructions (after all member IDs exist, then verify via `multica agent get`) and squad rules, verify with `multica squad briefs`, and post a concise summary comment with a clickable link to the new squad.",
  );

  return { title, description: lines.join("\n") };
}
