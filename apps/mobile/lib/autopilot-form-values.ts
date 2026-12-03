/**
 * Pure serializers for the autopilot create/edit form (shared by
 * `more/autopilots/new.tsx` and `more/autopilots/[id]/edit.tsx`), mirroring
 * web `autopilot-dialog.tsx` submit semantics. Kept free of React/RN so the
 * wire payloads are unit-testable.
 *
 * - `resolvedProjectId` — project binding is only meaningful when the run
 *   actually creates an issue; run_only autopilots always send null (web
 *   dialog parity).
 * - `serializedDescription` — create omits an empty description (undefined),
 *   edit clears it explicitly (null).
 * - `buildCreateAutopilotRequest` — form state → the create wire body.
 * - `buildAutopilotChanges` — form state → the PATCH body, carrying only what
 *   moved. `buildUpdateAutopilotRequest` used to send every field and was
 *   removed in iteration 310: it was the reason a phone save reverted edits
 *   made elsewhere. assignee_type travels WITH assignee_id either way, so a
 *   type swap (agent ↔ squad) never leaves the server guessing.
 */
import type {
  AutopilotAssigneeType,
  AutopilotExecutionMode,
  AutopilotSubscriberInput,
  CreateAutopilotRequest,
  UpdateAutopilotRequest,
} from "@multica/core/types";

/** Neutral form state — what `AutopilotForm` collects. */
export interface AutopilotFormValues {
  title: string;
  description: string;
  projectId: string | null;
  assigneeType: AutopilotAssigneeType;
  assigneeId: string;
  executionMode: AutopilotExecutionMode;
  subscriberUserIds: string[];
}

export function resolvedProjectId(
  executionMode: AutopilotExecutionMode,
  projectId: string | null,
): string | null {
  return executionMode === "create_issue" ? projectId : null;
}

export function serializedDescription(
  mode: "create",
  raw: string,
): string | undefined;
export function serializedDescription(
  mode: "edit",
  raw: string,
): string | null;
export function serializedDescription(
  mode: "create" | "edit",
  raw: string,
): string | undefined | null {
  const value = raw.trim();
  if (mode === "create") return value || undefined;
  return value || null;
}

function toSubscribers(ids: string[]): AutopilotSubscriberInput[] {
  return ids.map((user_id) => ({ user_type: "member" as const, user_id }));
}

export function buildCreateAutopilotRequest(
  v: AutopilotFormValues,
): CreateAutopilotRequest {
  return {
    title: v.title.trim(),
    description: serializedDescription("create", v.description),
    project_id: resolvedProjectId(v.executionMode, v.projectId),
    assignee_type: v.assigneeType,
    assignee_id: v.assigneeId,
    execution_mode: v.executionMode,
    subscribers: toSubscribers(v.subscriberUserIds),
  };
}

/**
 * Only the fields this form actually changed, for `PATCH /api/autopilots/{id}`.
 *
 * The server reads presence, not absence-of-value: a field the body omits is
 * left alone (`UpdateAutopilot` in `server/internal/handler/autopilot.go`
 * branches on `rawFields[...]`, and `UpdateAutopilotRequest.Subscribers` is
 * documented as "omit to leave subscribers untouched"). Submitting every field
 * every time turns each save into an overwrite of anything edited elsewhere
 * while the form was open — which is what this module used to do. Web fixed this in #11499 (`autopilot-dialog.tsx`: `openedRef` +
 * `changes`); this is the mobile mirror.
 *
 * `opened` is a snapshot of the form values taken when the sheet mounted. The
 * comparison is always between the value that would be WRITTEN and what was
 * opened (`title` trimmed, `description` in its edit-mode serialization, the
 * *effective* project id) — otherwise a whitespace-only difference the writer
 * normalizes away would still produce a PATCH.
 *
 * `assignee_type` travels with `assignee_id` on any change, because the server
 * validates them as a pair and expects both (`autopilot.go`: "The client is
 * expected to send both fields on any change; partial updates that change only
 * one are rejected").
 */
export function buildAutopilotChanges(
  opened: AutopilotFormValues,
  next: AutopilotFormValues,
): UpdateAutopilotRequest {
  const changes: UpdateAutopilotRequest = {};

  const openedTitle = opened.title.trim();
  if (next.title.trim() !== openedTitle) changes.title = next.title.trim();

  // `description` must be compared in the form it is written in: edit mode
  // clears with null, so "blank then blank" is not a change but "text then
  // blank" is.
  const openedDescription = serializedDescription("edit", opened.description);
  const nextDescription = serializedDescription("edit", next.description);
  if (nextDescription !== openedDescription) changes.description = nextDescription;

  const openedProject = resolvedProjectId(opened.executionMode, opened.projectId);
  const nextProject = resolvedProjectId(next.executionMode, next.projectId);
  if (nextProject !== openedProject) changes.project_id = nextProject;

  if (next.executionMode !== opened.executionMode) {
    changes.execution_mode = next.executionMode;
  }

  if (next.assigneeType !== opened.assigneeType || next.assigneeId !== opened.assigneeId) {
    changes.assignee_type = next.assigneeType;
    changes.assignee_id = next.assigneeId;
  }

  // Subscribers are a set on the server; a reordered list is not a change.
  // Comparing sorted copies keeps a stable order out of the payload without
  // dropping a genuine add/remove.
  if (!sameMembers(opened.subscriberUserIds, next.subscriberUserIds)) {
    changes.subscribers = toSubscribers(next.subscriberUserIds);
  }

  return changes;
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((id, index) => id === b[index]);
}