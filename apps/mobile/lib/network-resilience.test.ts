import fs from "node:fs";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { Issue } from "@multica/core/types";
import {
  FETCH_TIMEOUT_MS,
  findCachedIssueInQueries,
  HEAVY_GET_TIMEOUT_MS,
  isTerminalResourceError,
  isTransientReadError,
  resilientGetPolicy,
  shouldRetryTransientRead,
  STANDARD_GET_TIMEOUT_MS,
  transientReadRetryDelay,
} from "./network-resilience";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const okHttpPlugin = require("../plugins/with-okhttp-network-config.js") as {
  spliceOkHttpConfig: (contents: string) => string;
};

const APP_ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(APP_ROOT, rel), "utf8");

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: "01a2b312-40ba-7057-a5b5-5e9591a4038e",
    workspace_id: "ws-1",
    number: 3790,
    identifier: "MYS-3790",
    title: "Test issue",
    description: "Body",
    status: "in_progress",
    priority: "medium",
    assignee_type: null,
    assignee_id: null,
    creator_type: "member",
    creator_id: "u-1",
    parent_issue_id: null,
    project_id: null,
    position: 0,
    stage: null,
    due_date: null,
    start_date: null,
    metadata: {},
    properties: {},
    created_at: "2026-12-26T00:00:00Z",
    updated_at: "2026-12-26T00:00:00Z",
    ...overrides,
  };
}

describe("network-resilience policy (4G / CGNAT timeout defense)", () => {
  it("applies fast-fail + retry to ALL idempotent GET endpoints, including issue detail", () => {
    expect(resilientGetPolicy("/api/issues/01a2b312", "GET")).toEqual({
      timeoutMs: STANDARD_GET_TIMEOUT_MS,
      retries: 1,
    });
    expect(resilientGetPolicy("/api/inbox", "GET")).toEqual({
      timeoutMs: STANDARD_GET_TIMEOUT_MS,
      retries: 1,
    });
    expect(resilientGetPolicy("/api/projects/proj-1", "GET")).toEqual({
      timeoutMs: STANDARD_GET_TIMEOUT_MS,
      retries: 1,
    });
    expect(resilientGetPolicy("/api/docs/doc-1", "HEAD")).toEqual({
      timeoutMs: STANDARD_GET_TIMEOUT_MS,
      retries: 1,
    });
    expect(resilientGetPolicy("/api/issues/01a2b312/timeline", "GET")).toEqual({
      timeoutMs: HEAVY_GET_TIMEOUT_MS,
      retries: 1,
    });
    expect(resilientGetPolicy("/api/issues/search?q=foo", "GET")).toEqual({
      timeoutMs: HEAVY_GET_TIMEOUT_MS,
      retries: 1,
    });

    // Writes never auto-retry.
    expect(resilientGetPolicy("/api/issues/01a2b312", "PATCH")).toEqual({
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: 0,
    });
    expect(resilientGetPolicy("/api/issues", "POST")).toEqual({
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: 0,
    });
  });

  it("classifies transient vs terminal resource errors cleanly", () => {
    expect(isTransientReadError({ status: 0 })).toBe(true);
    expect(isTransientReadError({ status: 408 })).toBe(true);
    expect(isTransientReadError({ status: 502 })).toBe(true);
    expect(isTransientReadError({ status: 503 })).toBe(true);
    expect(isTransientReadError({ status: 504 })).toBe(true);
    expect(isTransientReadError({ status: 404 })).toBe(false);
    expect(isTransientReadError({ status: 401 })).toBe(false);
    expect(isTransientReadError({ status: 403 })).toBe(false);

    expect(shouldRetryTransientRead(0, { status: 0 })).toBe(true);
    expect(shouldRetryTransientRead(1, { status: 503 })).toBe(true);
    expect(shouldRetryTransientRead(2, { status: 0 })).toBe(false);
    expect(shouldRetryTransientRead(0, { status: 404 })).toBe(false);

    expect(transientReadRetryDelay(0)).toBe(600);
    expect(transientReadRetryDelay(1)).toBe(1200);
    expect(transientReadRetryDelay(5)).toBe(2500);

    expect(isTerminalResourceError({ status: 404 })).toBe(true);
    expect(isTerminalResourceError({ status: 403 })).toBe(true);
    expect(isTerminalResourceError({ status: 410 })).toBe(true);
    expect(isTerminalResourceError({ status: 0 })).toBe(false);
    expect(isTerminalResourceError({ status: 503 })).toBe(false);
  });

  it("seeds an issue synchronously from in-memory infinite list caches across UUID and identifier", () => {
    const qc = new QueryClient();
    const issue = makeIssue();
    qc.setQueryData(["issues", "ws-1", "list"], {
      pages: [{ issues: [issue], total: 1 }],
      pageParams: [0],
    });

    expect(findCachedIssueInQueries(qc, "ws-1", issue.id)?.identifier).toBe(
      "MYS-3790",
    );
    expect(findCachedIssueInQueries(qc, "ws-1", "mys-3790")?.id).toBe(issue.id);
    // Respects workspace isolation.
    expect(findCachedIssueInQueries(qc, "ws-other", issue.id)).toBeUndefined();
  });

  it("hardens Android OkHttp with a 45s CGNAT-safe connection pool and 15s HTTP/2 ping", () => {
    const sample = `package ai.multica.mobile.dev

import android.app.Application
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative

class MainApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
`;
    const out = okHttpPlugin.spliceOkHttpConfig(sample);
    expect(out).toContain("import okhttp3.ConnectionPool");
    expect(out).toContain(".connectionPool(ConnectionPool(5, 45, TimeUnit.SECONDS))");
    expect(out).toContain(".connectTimeout(10, TimeUnit.SECONDS)");
    expect(out).toContain(".readTimeout(20, TimeUnit.SECONDS)");
    expect(out).toContain(".pingInterval(15, TimeUnit.SECONDS)");
  });

  it("keeps loaded issue, project, and doc screens visible with a non-destructive banner on transient refresh errors", () => {
    const issueScreen = read("app/(app)/[workspace]/issue/[id].tsx");
    expect(issueScreen).not.toContain("detail.error || !issue");
    expect(issueScreen).toContain("RefreshErrorBanner");
    expect(issueScreen).toContain("findCachedIssueInQueries");
    expect(issueScreen).toContain("isTerminalResourceError(detail.error)");

    const projectScreen = read("app/(app)/[workspace]/project/[id].tsx");
    expect(projectScreen).not.toContain("detail.error || projectMissing");
    expect(projectScreen).toContain("RefreshErrorBanner");

    const docScreen = read("app/(app)/[workspace]/docs/[id].tsx");
    expect(docScreen).not.toContain("detail.error || !doc");
    expect(docScreen).toContain("RefreshErrorBanner");

    const queryClientSrc = read("data/query-client.ts");
    expect(queryClientSrc).toContain("shouldRetryTransientRead");
  });
});
