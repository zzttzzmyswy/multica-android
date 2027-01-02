import { describe, expect, it } from "vitest";
import {
  CliLoginCodeResponseSchema,
  EMPTY_CLI_LOGIN_CODE_RESPONSE,
  EMPTY_ISSUE_PULL_REQUEST_SUMMARIES_RESPONSE,
  InvolvedSquadIdsSchema,
  IssuePullRequestSummariesResponseSchema,
  PersonalGitHubConnectResponseSchema,
  SkillImportResultSchema,
  UserSchema,
} from "./schemas";
import { groupPullRequestSummariesByIssue } from "@/lib/pull-request-chips";

describe("iter334 schemas & query grouping", () => {
  it("UserSchema preserves personal Git identity fields and tolerates older servers omitting them", () => {
    const full = UserSchema.parse({
      id: "u-1",
      name: "Alice",
      email: "alice@example.com",
      github_login: "alicegh",
      github_noreply_email: "12+alicegh@users.noreply.github.com",
      git_name: "Alice Dev",
      git_email: "alice@corp.dev",
    });
    expect(full.github_login).toBe("alicegh");
    expect(full.github_noreply_email).toBe("12+alicegh@users.noreply.github.com");
    expect(full.git_name).toBe("Alice Dev");
    expect(full.git_email).toBe("alice@corp.dev");

    const legacy = UserSchema.parse({ id: "u-2" });
    expect(legacy.github_login).toBeUndefined();
    expect(legacy.git_name).toBeUndefined();
  });

  it("PersonalGitHubConnectResponseSchema parses configured and unconfigured payloads", () => {
    expect(
      PersonalGitHubConnectResponseSchema.parse({
        configured: true,
        url: "https://github.com/login/oauth/authorize?client_id=1",
      }),
    ).toMatchObject({
      configured: true,
      url: "https://github.com/login/oauth/authorize?client_id=1",
    });
    expect(PersonalGitHubConnectResponseSchema.parse({})).toEqual({
      configured: false,
    });
  });

  it("CliLoginCodeResponseSchema parses code & expires_in and fails closed on empty fallback", () => {
    expect(
      CliLoginCodeResponseSchema.parse({ code: "MC-1234", expires_in: 300 }),
    ).toEqual({ code: "MC-1234", expires_in: 300 });
    expect(EMPTY_CLI_LOGIN_CODE_RESPONSE).toEqual({ code: "", expires_in: 0 });
  });

  it("IssuePullRequestSummariesResponseSchema drops malformed rows without blanking valid summaries", () => {
    const parsed = IssuePullRequestSummariesResponseSchema.parse({
      pull_requests: [
        {
          issue_id: "iss-1",
          id: "pr-2",
          repo_owner: "org",
          repo_name: "app",
          number: 42,
          state: "merged",
          html_url: "https://github.com/org/app/pull/42",
        },
        { bad: "row" },
        {
          issue_id: "iss-1",
          id: "pr-1",
          repo_owner: "org",
          repo_name: "app",
          number: 41,
          state: "open",
          html_url: "https://github.com/org/app/pull/41",
        },
      ],
    });
    expect(parsed.pull_requests).toHaveLength(2);
    expect(EMPTY_ISSUE_PULL_REQUEST_SUMMARIES_RESPONSE).toEqual({
      pull_requests: [],
    });

    const grouped = groupPullRequestSummariesByIssue(parsed.pull_requests);
    expect(grouped["iss-1"]?.map((p) => p.number)).toEqual([42, 41]);
  });

  it("InvolvedSquadIdsSchema filters non-string elements and rejects payloads missing squad_ids", () => {
    expect(
      InvolvedSquadIdsSchema.parse({
        squad_ids: ["sq-1", "", 42, null, "sq-2"],
      }),
    ).toEqual({ squad_ids: ["sq-1", "sq-2"] });

    expect(InvolvedSquadIdsSchema.safeParse({}).success).toBe(false);
    expect(InvolvedSquadIdsSchema.safeParse({ squad_ids: "bad" }).success).toBe(
      false,
    );
  });

  it("SkillImportResultSchema handles structured archive responses", () => {
    const parsed = SkillImportResultSchema.parse({
      status: "updated",
      reason: "",
      skill: {
        id: "sk-9",
        workspace_id: "ws-1",
        name: "release-kit",
        description: "Release automation",
      },
    });
    expect(parsed.status).toBe("updated");
    expect(parsed.skill?.name).toBe("release-kit");
  });
});
