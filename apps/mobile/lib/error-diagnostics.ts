/**
 * Pure diagnostic formatter shared by RootErrorBoundary and
 * WorkspaceErrorBoundary so it stays testable in the Node-only vitest lane.
 */
export function formatErrorDiagnostics(error: unknown): string {
  if (error instanceof Error) {
    const header = error.name
      ? `${error.name}: ${error.message || "Unknown error"}`
      : error.message || "Unknown error";
    return error.stack ? `${header}\n\n${error.stack}` : header;
  }
  if (typeof error === "string" && error.trim()) return error;
  try {
    return JSON.stringify(error, null, 2);
  } catch {
    return String(error);
  }
}
