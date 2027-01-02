import { describe, expect, it } from "vitest";
import {
  buildGitIdentityPatch,
  deriveAgentGitIdentityMode,
  deriveCoAuthorTrailer,
  gitIdentityFormDirty,
  mergeAgentGitIdentityMode,
} from "./git-identity";

describe("deriveCoAuthorTrailer", () => {
  it("uses manual git_name and git_email overrides first", () => {
    expect(
      deriveCoAuthorTrailer({
        gitName: "  Alice Dev ",
        gitEmail: " alice@corp.dev ",
        userName: "Alice",
        githubLogin: "alicegh",
        githubNoreplyEmail: "123+alicegh@users.noreply.github.com",
      }),
    ).toBe("Co-authored-by: Alice Dev <alice@corp.dev>");
  });

  it("falls back to profile name + GitHub noreply email when manual fields are empty", () => {
    expect(
      deriveCoAuthorTrailer({
        gitName: "",
        gitEmail: "",
        userName: "Alice",
        githubLogin: "alicegh",
        githubNoreplyEmail: "123+alicegh@users.noreply.github.com",
      }),
    ).toBe("Co-authored-by: Alice <123+alicegh@users.noreply.github.com>");
  });

  it("falls back to github_login when both git_name and profile name are blank", () => {
    expect(
      deriveCoAuthorTrailer({
        gitName: "",
        gitEmail: "",
        userName: "  ",
        githubLogin: "alicegh",
        githubNoreplyEmail: "123+alicegh@users.noreply.github.com",
      }),
    ).toBe("Co-authored-by: alicegh <123+alicegh@users.noreply.github.com>");
  });

  it("returns null when no commit email exists (never falls back to login email)", () => {
    expect(
      deriveCoAuthorTrailer({
        gitName: "Alice",
        gitEmail: "",
        userName: "Alice",
        githubLogin: "alicegh",
        githubNoreplyEmail: null,
      }),
    ).toBeNull();
  });

  it("returns null when no display name exists", () => {
    expect(
      deriveCoAuthorTrailer({
        gitName: "",
        gitEmail: "alice@example.com",
        userName: "",
        githubLogin: null,
        githubNoreplyEmail: null,
      }),
    ).toBeNull();
  });
});

describe("buildGitIdentityPatch & gitIdentityFormDirty", () => {
  it("returns an empty patch when nothing changed (ignoring surrounding whitespace)", () => {
    const saved = { gitName: "Alice", gitEmail: "alice@example.com" };
    const values = { gitName: " Alice ", gitEmail: " alice@example.com " };
    expect(buildGitIdentityPatch(saved, values)).toEqual({});
    expect(gitIdentityFormDirty(saved, values)).toBe(false);
  });

  it("emits ONLY the changed field so untouched fields are preserved across devices", () => {
    const saved = { gitName: "Alice", gitEmail: "alice@example.com" };
    expect(
      buildGitIdentityPatch(saved, {
        gitName: "Alice",
        gitEmail: "new@example.com",
      }),
    ).toEqual({ git_email: "new@example.com" });

    expect(
      buildGitIdentityPatch(saved, {
        gitName: "Alice B",
        gitEmail: "alice@example.com",
      }),
    ).toEqual({ git_name: "Alice B" });
  });

  it("sends empty string to clear an existing override", () => {
    const saved = { gitName: "Alice", gitEmail: "alice@example.com" };
    expect(
      buildGitIdentityPatch(saved, { gitName: "   ", gitEmail: "" }),
    ).toEqual({ git_name: "", git_email: "" });
    expect(
      gitIdentityFormDirty(saved, { gitName: "", gitEmail: "" }),
    ).toBe(true);
  });
});

describe("deriveAgentGitIdentityMode & mergeAgentGitIdentityMode", () => {
  it("defaults to host when workspace or setting is absent or unrecognized", () => {
    expect(deriveAgentGitIdentityMode(null)).toBe("host");
    expect(deriveAgentGitIdentityMode({ settings: {} })).toBe("host");
    expect(
      deriveAgentGitIdentityMode({
        settings: { agent_git_identity_mode: "unknown" },
      }),
    ).toBe("host");
  });

  it("returns bot only when explicitly configured to bot", () => {
    expect(
      deriveAgentGitIdentityMode({
        settings: { agent_git_identity_mode: "bot" },
      }),
    ).toBe("bot");
    expect(
      deriveAgentGitIdentityMode({
        settings: { agent_git_identity_mode: "host" },
      }),
    ).toBe("host");
  });

  it("merges agent_git_identity_mode without dropping unrelated workspace settings", () => {
    expect(
      mergeAgentGitIdentityMode(
        { github_enabled: true, pr_merge_status: "done" },
        "bot",
      ),
    ).toEqual({
      github_enabled: true,
      pr_merge_status: "done",
      agent_git_identity_mode: "bot",
    });
    expect(mergeAgentGitIdentityMode(null, "host")).toEqual({
      agent_git_identity_mode: "host",
    });
  });
});
