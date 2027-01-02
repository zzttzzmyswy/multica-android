/**
 * Personal Git identity & workspace Agent Git identity mode helpers (MUL-10855).
 *
 * Pure and dependency-free so every derivation and partial-write rule is
 * unit-testable in the Node vitest lane without React Native or API mocks.
 *
 * Mirrors web:
 *   - `packages/views/settings/components/git-identity-section.tsx`
 *     (`Co-authored-by` trailer derivation + `PATCH /api/me` partial update)
 *   - `packages/core/github/settings.ts`
 *     (`agent_git_identity_mode` defaults to `"host"` when absent so existing
 *     workspaces upgrade without changing commit/PR behavior until opted in)
 */
import type { UpdateMeRequest } from "@multica/core/types";

export type AgentGitIdentityMode = "bot" | "host";

export interface GitIdentityFormValues {
  gitName: string;
  gitEmail: string;
}

export interface SavedGitIdentity {
  gitName: string | null | undefined;
  gitEmail: string | null | undefined;
}

export interface CoAuthorTrailerInput {
  gitName?: string | null;
  gitEmail?: string | null;
  userName?: string | null;
  githubLogin?: string | null;
  githubNoreplyEmail?: string | null;
}

/**
 * Derive the live `Co-authored-by: <name> <email>` preview line.
 *
 * Matches web `git-identity-section.tsx:180-185`:
 *   - Email prefers the manual `git_email` override, then the synced GitHub
 *     noreply email; the Multica login email is NEVER used as a fallback.
 *   - Name prefers the manual `git_name` override, then the user's profile
 *     display name, then the linked GitHub login.
 *   - Returns `null` when either effective name or effective email is empty.
 */
export function deriveCoAuthorTrailer(input: CoAuthorTrailerInput): string | null {
  const effectiveEmail =
    (input.gitEmail ?? "").trim() || (input.githubNoreplyEmail ?? "").trim();
  const effectiveName =
    (input.gitName ?? "").trim() ||
    (input.userName ?? "").trim() ||
    (input.githubLogin ?? "").trim();
  if (!effectiveEmail || !effectiveName) return null;
  return `Co-authored-by: ${effectiveName} <${effectiveEmail}>`;
}

/**
 * Build a minimal `PATCH /api/me` payload carrying ONLY changed Git identity
 * fields — mirrors `lib/profile-patch.ts`'s omit-untouched discipline so
 * editing one field never overwrites a change made on another device.
 *
 * Clearing an override sends `""` (the server converts `""` to NULL);
 * untouched fields stay `undefined` and are omitted by `JSON.stringify`.
 */
export function buildGitIdentityPatch(
  saved: SavedGitIdentity,
  values: GitIdentityFormValues,
): Pick<UpdateMeRequest, "git_name" | "git_email"> {
  const patch: Pick<UpdateMeRequest, "git_name" | "git_email"> = {};

  const nextName = values.gitName.trim();
  const prevName = (saved.gitName ?? "").trim();
  if (nextName !== prevName) {
    patch.git_name = nextName;
  }

  const nextEmail = values.gitEmail.trim();
  const prevEmail = (saved.gitEmail ?? "").trim();
  if (nextEmail !== prevEmail) {
    patch.git_email = nextEmail;
  }

  return patch;
}

/** True when `buildGitIdentityPatch` would emit at least one field. */
export function gitIdentityFormDirty(
  saved: SavedGitIdentity,
  values: GitIdentityFormValues,
): boolean {
  return Object.keys(buildGitIdentityPatch(saved, values)).length > 0;
}

/**
 * Workspace Agent Git execution identity mode (MUL-10855).
 * Defaults to `"host"` when absent or unrecognized, matching web
 * `packages/core/github/settings.ts` and `server/internal/daemon/daemon.go`.
 */
export function deriveAgentGitIdentityMode(
  workspace: { settings?: Record<string, unknown> | null } | null | undefined,
): AgentGitIdentityMode {
  const settings = workspace?.settings;
  return settings && settings.agent_git_identity_mode === "bot" ? "bot" : "host";
}

/**
 * Merge `agent_git_identity_mode` into a workspace settings bag while
 * preserving every unrelated setting.
 */
export function mergeAgentGitIdentityMode(
  settings: Record<string, unknown> | null | undefined,
  mode: AgentGitIdentityMode,
): Record<string, unknown> {
  return { ...(settings ?? {}), agent_git_identity_mode: mode };
}
