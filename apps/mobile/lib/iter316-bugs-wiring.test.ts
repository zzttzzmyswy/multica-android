/**
 * Wiring regression guards for iteration 316:
 *   1. Long issues load into a bounded tail-anchored lazy window without
 *      remounting or jumping during load.
 *   2. Inbox timeouts are mitigated across native OkHttp, transport retry,
 *      realtime coalescing, disk SWR hydration, and non-destructive error UI.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = path.resolve(__dirname, "..");

function code(rel: string): string {
  return readFileSync(path.join(APP_ROOT, rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("long-issue lazy loading & anti-jump wiring (iter 316)", () => {
  it("uses bidirectional lazy windowing in TimelineList with stationary initial loading shell", () => {
    const timeline = code("components/issue/timeline-list.tsx");
    expect(timeline).toContain("createInitialTimelineWindow(");
    expect(timeline).toContain("expandWindowOlder(");
    expect(timeline).toContain("expandWindowNewer(");
    expect(timeline).toContain("reconcileTimelineWindow(");
    expect(timeline).toContain("OlderTimelineHeader");
    expect(timeline).toContain("NewerTimelineFooter");
    expect(timeline).toMatch(/if\s*\(entries === undefined && timelineLoading\)/);
    expect(timeline).toContain("onStartReached={");
    expect(timeline).toContain("onEndReached={");
    // Must keep FlashList key stable per (issue.id, epoch) instead of flipping
    // on `hasData` transitions.
    expect(timeline).toContain("`${issue.id}:${activeWindowState.epoch}`");
  });

  it("forwards inbox/highlight tail preference from IssueDetail", () => {
    const screen = code("app/(app)/[workspace]/issue/[id].tsx");
    expect(screen).toContain("preferLatest={fromInbox || Boolean(highlight)}");
  });

  it("stops task:progress from refetching the entire timeline", () => {
    const rt = code("data/realtime/use-issue-realtime.ts");
    expect(rt).toContain('ws.on("task:progress", onTaskProgress)');
    expect(rt).not.toContain('ws.on("task:progress", onTaskEvent)');
  });

  it("pre-hydrates comment collapse state at workspace entry", () => {
    const layout = code("app/(app)/[workspace]/_layout.tsx");
    expect(layout).toContain("useCommentCollapseStore.getState().hydrate(");
  });
});

describe("inbox timeout resilience wiring (iter 316)", () => {
  it("registers the native OkHttp resilience config plugin in app.config.ts", () => {
    expect(code("app.config.ts")).toContain("./plugins/with-okhttp-network-config.js");
  });

  it("preserves loaded inbox rows on transient refresh errors and hydrates from disk SWR", () => {
    const inbox = code("app/(app)/[workspace]/(tabs)/inbox.tsx");
    expect(inbox).toContain("readInboxSnapshotSync(");
    expect(inbox).toContain("scheduleWriteInboxSnapshot(");
    expect(inbox).toContain("InboxRefreshErrorBanner");
    expect(inbox).toContain("error && rawItems === undefined");
    expect(inbox).toContain("archivedError && rawArchivedItems.length === 0");
  });

  it("coalesces realtime inbox invalidation bursts and retries transient inbox queries", () => {
    const rt = code("data/realtime/use-inbox-realtime.ts");
    expect(rt).toContain("invalidateTimer");
    const queries = code("data/queries/inbox.ts");
    expect(queries).toContain("retry: shouldRetryInboxQuery");
  });
});
