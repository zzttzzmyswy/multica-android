import { describe, expect, it } from "vitest";
import type { IssuePullRequestSummary } from "@multica/core/types";
import {
  formatPullRequestChipsModel,
  isSafePullRequestUrl,
  normalizePullRequestState,
} from "./pull-request-chips";

function makePr(
  overrides: Partial<IssuePullRequestSummary> & { id: string; number: number },
): IssuePullRequestSummary {
  return {
    issue_id: "iss-1",
    provider: "github",
    repo_owner: "zzttzzmyswy",
    repo_name: "multica-android",
    title: "Add PR chips",
    state: "open",
    html_url: `https://github.com/zzttzzmyswy/multica-android/pull/${overrides.number}`,
    ...overrides,
  };
}

describe("normalizePullRequestState", () => {
  it("preserves known states and falls back unknown future states to open", () => {
    expect(normalizePullRequestState("open")).toBe("open");
    expect(normalizePullRequestState("draft")).toBe("draft");
    expect(normalizePullRequestState("merged")).toBe("merged");
    expect(normalizePullRequestState("closed")).toBe("closed");
    expect(normalizePullRequestState("queued")).toBe("open");
  });
});

describe("formatPullRequestChipsModel", () => {
  it("returns empty model for empty input", () => {
    expect(formatPullRequestChipsModel([], 2)).toEqual({
      visible: [],
      hiddenCount: 0,
      showRepo: false,
    });
  });

  it("omits repo prefix when every linked PR belongs to the same repository", () => {
    const model = formatPullRequestChipsModel(
      [
        makePr({ id: "pr-2", number: 214, state: "merged" }),
        makePr({ id: "pr-1", number: 213, state: "open" }),
      ],
      3,
    );
    expect(model.showRepo).toBe(false);
    expect(model.hiddenCount).toBe(0);
    expect(model.visible.map((v) => ({ prefix: v.repoPrefix, num: v.numberLabel, state: v.state }))).toEqual([
      { prefix: null, num: "#214", state: "merged" },
      { prefix: null, num: "#213", state: "open" },
    ]);
  });

  it("adds repo_name prefix when linked PRs span multiple repositories and folds overflow into +N", () => {
    const model = formatPullRequestChipsModel(
      [
        makePr({ id: "pr-3", number: 30, repo_name: "multica", state: "draft" }),
        makePr({ id: "pr-2", number: 214, repo_name: "multica-android", state: "closed" }),
        makePr({ id: "pr-1", number: 12, repo_name: "multica", state: "merged" }),
      ],
      2,
    );
    expect(model.showRepo).toBe(true);
    expect(model.hiddenCount).toBe(1);
    expect(model.visible.map((v) => `${v.repoPrefix}${v.numberLabel}:${v.state}`)).toEqual([
      "multica#30:draft",
      "multica-android#214:closed",
    ]);
  });
});

describe("isSafePullRequestUrl", () => {
  it("allows only http and https URLs", () => {
    expect(isSafePullRequestUrl("https://github.com/org/repo/pull/1")).toBe(true);
    expect(isSafePullRequestUrl("http://git.local/org/repo/pulls/2")).toBe(true);
    expect(isSafePullRequestUrl("javascript:alert(1)")).toBe(false);
    expect(isSafePullRequestUrl("file:///etc/passwd")).toBe(false);
    expect(isSafePullRequestUrl("")).toBe(false);
  });
});
