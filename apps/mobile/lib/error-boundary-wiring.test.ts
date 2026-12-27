import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatErrorDiagnostics } from "@/lib/error-diagnostics";

const APP_ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => readFileSync(path.join(APP_ROOT, rel), "utf8");

describe("Root / Workspace ErrorBoundary exports & wiring", () => {
  it("exports RootErrorBoundary as ErrorBoundary in root _layout while preserving FatalErrorBoundary", () => {
    const src = read("app/_layout.tsx");
    expect(src).toContain(
      'export { RootErrorBoundary as ErrorBoundary } from "@/components/root-error-boundary";',
    );
    expect(src).toContain("<FatalErrorBoundary>");
  });

  it("exports WorkspaceErrorBoundary as ErrorBoundary in workspace _layout", () => {
    const src = read("app/(app)/[workspace]/_layout.tsx");
    expect(src).toContain(
      'export { WorkspaceErrorBoundary as ErrorBoundary } from "@/components/workspace-error-boundary";',
    );
  });

  it("keeps RootErrorBoundary provider-free with static safe colors, retry, and collapsible diagnostics", () => {
    const src = read("components/root-error-boundary.tsx");
    expect(src).toContain('import { translate } from "@/lib/i18n"');
    expect(src).not.toContain("useTranslation");
    expect(src).toContain("retry()");
    expect(src).toContain("errorBoundary.diagnostics");
  });

  it("offers both retry and Back to Inbox navigation in WorkspaceErrorBoundary", () => {
    const src = read("components/workspace-error-boundary.tsx");
    expect(src).toContain("useTranslation");
    expect(src).toContain("retry()");
    expect(src).toContain("router.replace(`/${workspace}/inbox`)");
    expect(src).toContain("errorBoundary.backToInbox");
  });

  it("formats error diagnostics cleanly for Error, string, and object inputs", () => {
    const err = new TypeError("boom");
    expect(formatErrorDiagnostics(err)).toContain("TypeError: boom");
    expect(formatErrorDiagnostics("plain failure")).toBe("plain failure");
    expect(formatErrorDiagnostics({ code: 500 })).toContain('"code": 500');
  });

  it("wires V1 inbox sections, Waiting tab, two-stage snooze, and non-inbox issue snooze", () => {
    const inboxSrc = read("app/(app)/[workspace]/(tabs)/inbox.tsx");
    expect(inboxSrc).toContain("isV1InboxEnabled");
    expect(inboxSrc).toContain("useV1WaitingIssues");
    expect(inboxSrc).toContain("subscribedIssueIdsOptions");
    expect(inboxSrc).toContain("<InboxWaitingList");
    expect(inboxSrc).toContain("<InboxSnoozeSheet");
    expect(inboxSrc).toContain("<V1WorkingSettingsSheet");

    const issueSrc = read("app/(app)/[workspace]/issue/[id].tsx");
    expect(issueSrc).toContain("snoozedInboxOptions");
    expect(issueSrc).toContain("useSnoozeInboxIssue");
    expect(issueSrc).toContain("useUnsnoozeInboxIssue");
    expect(issueSrc).toContain("<InboxSnoozeSheet");
    expect(issueSrc).toContain("discard: true");
  });
});
