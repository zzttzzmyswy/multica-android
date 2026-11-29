/**
 * A failed write must say so — the write-side twin of `catalog-state.ts`.
 *
 * Earlier rounds in this defect family closed *reads* that lied: a failed fetch
 * painted as 「该工作区还没有…」 (MYS-1892 / MYS-1907), as 「…不存在」 (MYS-1908),
 * and finally as 「此工作区中没有智能体」 with the chat composer disabled
 * (MYS-1924). They shared one read shape — default the rows to `[]`, then branch
 * on `length === 0`.
 *
 * The write side has the mirror-image defect and it is worse in one way: it is
 * *silent* rather than wrong. Every mutation in `data/mutations/` pairs an
 * optimistic patch with an `onError` that only restores the cache. That rollback
 * is correct, but on its own it tells the user nothing: they tap 「进行中」, the
 * sheet closes, the detail page still reads 「待办」, and there is no way to learn
 * a request failed, let alone retry it. Web's equivalent write path raises a
 * `toast.error`; mobile had no equivalent.
 *
 * The reporting channel has to outlive the surface that started the write. Every
 * picker route calls `mutate(patch)` and then `router.back()`s on the next
 * frame, while a real failure arrives up to `FETCH_TIMEOUT_MS` (30s, api.ts)
 * later. A per-call `onError` does NOT survive that: `mutationObserver.js:77`
 * guards the per-call options with `hasListeners()`, and unmounting the
 * component unsubscribes the observer, so the handler never runs. Hence the
 * alert is driven from the QueryClient's `MutationCache` (see
 * `write-failure-alert.ts`), which is called directly by `mutation.js:148` with
 * no listener gate.
 *
 * That channel cannot see a per-call `meta` (it only reads
 * `mutation.options.meta`, i.e. the hook's own options), so the title travels on
 * the HOOK's `meta` under `WRITE_FAILURE_TITLE_KEY`. This module owns the key
 * and the message rules; it stays free of `react-native` and `@tanstack/*` so
 * the decision is unit-testable in the Node vitest lane, where there is no RN
 * renderer (see `vitest.config.ts`).
 */

/**
 * Meta key carrying the i18n id of the line to show when this mutation fails.
 *
 * Lives on the mutation's own options (the `useMutation({...})` call), never on
 * the per-call options passed to `mutate` — the global handler reads
 * `mutation.options.meta` and cannot see per-call meta, so a title placed there
 * would be silently dropped.
 */
export const WRITE_FAILURE_TITLE_KEY = "writeFailureTitleKey";

// The workflow refusal reader lives in its own module (pure, duck-typed) and is
// re-exported here so every caller of the write-failure rules finds it at one
// import site.
import { workflowWriteRefusal } from "@/lib/workflow-write-refusal";
import { isProjectArchivedError } from "@/lib/project-archived-error";


/** The slice of a mutation this module needs: its meta, and nothing else. */
export interface WriteFailureMutationLike {
  options?: { meta?: Record<string, unknown> | null } | null;
}

/**
 * Meta key that hands the failure report to the mutation's OWN `onError`.
 *
 * The shared alert and a hook-level `onError` would otherwise BOTH fire for one
 * failure, because the two run in sequence (`mutation.ts:276` then `:288`): the
 * cache-level handler is not a fallback for a missing per-call handler, it runs
 * alongside it. That is exactly right for the common case — a hook-level
 * handler is gated on a live observer and goes silent when its component
 * unmounts, which is why the cache-level channel exists at all — but it makes
 * double-reporting the default for any hook that wants to say something more
 * specific than a title and the server's message.
 *
 * Setting this key means "this hook has taken responsibility for reporting its
 * own failures". The cache-level handler then stays silent for it, and the hook
 * carries the obligation to alert on every failure path, not only the ones it
 * has a special sentence for.
 *
 * Carries no value: presence is the signal. A `true`/`false` flag would invite
 * the reading that `false` means "report it", when the correct default for an
 * ABSENT key is already to report.
 */
export const WRITE_FAILURE_HANDLED_KEY = "writeFailureHandledByHook";

/** Whether a mutation reports its own failures — see {@link WRITE_FAILURE_HANDLED_KEY}. */
export function writeFailureHandledByHook(
  mutation: WriteFailureMutationLike | null | undefined,
): boolean {
  return mutation?.options?.meta?.[WRITE_FAILURE_HANDLED_KEY] === true;
}

/**
 * The i18n id to raise for a failed mutation, or `null` when the write opted out
 * of reporting.
 *
 * Returning `null` is a first-class outcome, not an error: some writes are
 * background bookkeeping where an alert would be pure noise — the user did not
 * ask for them and cannot act on the failure. `useMarkChatSessionRead` is the
 * remaining one: web fires it from a timer on the active session
 * (`use-chat-controller.ts:381`) and raises nothing. It simply carries no meta.
 *
 * Mark-read is NOT opted out as a class — only where the user did not ask for
 * it. `useMarkInboxRead` is the counter-example: the inbox screen calls it both
 * from navigation (line 117) and from an explicit menu action (line 189), and
 * web toasts the failure for both (`inbox-page.tsx:246-255,290-295`). One hook
 * serving both paths reports, because the menu path is a write the user asked
 * for and silence there is indistinguishable from success.
 *
 * A non-string meta value is treated as absent rather than coerced: only a
 * translator-produced id is meaningful here, and `String(undefined)` would put
 * the literal "undefined" on screen.
 */
export function writeFailureTitleKey(
  mutation: WriteFailureMutationLike | null | undefined,
): string | null {
  const value = mutation?.options?.meta?.[WRITE_FAILURE_TITLE_KEY];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** The server's own message for a failed write, or `undefined` when it had none.
 *
 *  The API's messages are written for users (a validation rule, a changed
 *  permission) and are strictly more useful than any static line — with one
 *  exception: a 409 body describes a concurrency race, not a mistake the member
 *  made, so a mutation carrying `WRITE_FAILURE_CONFLICT_KEY` substitutes its own
 *  line there instead.
 *
 *  A blank message is treated as absent: `Error("")` carries no information, and
 *  passing it through would give the alert an empty body where `undefined`
 *  correctly renders the title alone — the same distinction `Alert.alert(title)`
 *  makes.
 *
 *  WORKFLOW REFUSALS DO NOT COME THROUGH HERE. They are a family of server
 *  codes whose body is written for an agent reading a CLI response
 *  (`status "in_progress" is not part of this project's workflow "Content"; use
 *  one of: …`), and they need a sentence this function cannot build — one that
 *  names the allowed statuses in the member's language. `reportWriteFailure`
 *  therefore takes them off the channel before this is ever called, via
 *  `workflowRefusalCopy`. See `lib/workflow-write-refusal.ts`. */
export function writeFailureDetail(
  error: unknown,
  mutation?: WriteFailureMutationLike | null,
  translate?: (id: string) => string,
): string | undefined {
  // The archived-project refusal comes FIRST, before the generic 409 conflict
  // line. Both are 409s, but this one is not a race the user can retry away and
  // it names a concrete remedy (restore the project), so it must not be
  // replaced by "有人同时修改了这条记录，请重试" — the retry would fail
  // identically forever. (iteration 302)
  if (translate && isProjectArchivedError(error)) {
    return translate("project.archivedWriteRefused");
  }
  const conflictKey = writeFailureConflictKey(mutation);
  if (conflictKey && translate && isConflictFor(error, mutation)) {
    return translate(conflictKey);
  }
  const permissionKey = writeFailurePermissionKey(mutation);
  if (permissionKey && translate && isPermissionError(error)) {
    return translate(permissionKey);
  }
  if (error instanceof Error) {
    const message = error.message?.trim();
    if (message) return message;
  }
  return undefined;
}

/** The minimal shape of `Alert.alert` this module needs. */
export type WriteFailureAlerter = (
  title: string,
  message: string | undefined,
) => void;

/** Meta key carrying the i18n id of a SECOND line, shown in place of the
 *  server's message when the write lost a lost-update race (HTTP 409).
 *
 *  The server's 409 body is written for a developer — ``revision mismatch``,
 *  or nothing at all on a bare conflict. Web learnt this the hard way: the
 *  saved-view dialog branches on `err.status === 409` and shows a line that
 *  tells the member what to do about it (save-view-dialog.tsx:625-633,
 *  `save_view.toast_conflict`), rather than echoing the raw body. A stale
 *  editor is the one failure the member can actually recover from, so the
 *  generic line is strictly worse there than a specific one.
 *
 *  Absent means "let the server's message through", which stays right for
 *  every write whose 409 has no better phrasing than the API's own. */
export const WRITE_FAILURE_CONFLICT_KEY = "writeFailureConflictKey";

/** Meta key naming the SERVER CODE that the conflict line is allowed to replace.
 *
 *  `WRITE_FAILURE_CONFLICT_KEY` on its own keys off the HTTP status, which was
 *  enough while every 409 a titled mutation could see was a lost update. That
 *  stopped being true when `PUT /api/issues/:id` grew a second and third 409:
 *  the status-archive race ("reload the status list and retry") and the two
 *  duplicate-mark refusals ("pick the original instead"). All three are 409s on
 *  the same endpoint as the revision conflict, and none of them is a race the
 *  member can resolve by comparing versions — substituting the conflict line for
 *  them hides the one sentence that says what to do.
 *
 *  A mutation that sets this key opts into the narrower rule: the substitution
 *  happens only when the body carries this exact code. Absent — the default —
 *  keeps the status-only rule, which is still right for the endpoints where
 *  409 means exactly one thing (saved views, wakeup rules).
 *
 *  Opt-in rather than a blanket narrowing because narrowing would silently drop
 *  the substitution for those endpoints' 409s, which carry no code at all. */
export const WRITE_FAILURE_CONFLICT_CODE_KEY = "writeFailureConflictCodeKey";

/** The i18n id to substitute for the server's message on a 409, or `null`. */
export function writeFailureConflictKey(
  mutation: WriteFailureMutationLike | null | undefined,
): string | null {
  const value = mutation?.options?.meta?.[WRITE_FAILURE_CONFLICT_KEY];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** The server code the substitution is restricted to, or `null` for the
 *  status-only rule — see {@link WRITE_FAILURE_CONFLICT_CODE_KEY}. */
export function writeFailureConflictCode(
  mutation: WriteFailureMutationLike | null | undefined,
): string | null {
  const value = mutation?.options?.meta?.[WRITE_FAILURE_CONFLICT_CODE_KEY];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** The `code` a failure body carries, or `null`.
 *
 *  Duck-typed on the body rather than read through `@multica/core/api`'s
 *  `errorCode`, because that helper is `instanceof` against core's OWN
 *  `ApiError` and every mobile failure is thrown by `apps/mobile/data/api.ts`'s
 *  class instead — so it answers `undefined` for all of them. A rule that
 *  decides which sentence the member sees cannot depend on a class identity the
 *  app never constructs. */
function errorCodeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const body = (error as { body?: unknown }).body;
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

/**
 * Whether this failure is the one the conflict line may replace.
 *
 * The status-only rule unless the mutation named a code, in which case BOTH
 * must hold. Fails closed on the narrower rule: a 409 whose body carries a
 * different code, or none at all, keeps the server's own message.
 */
export function isConflictFor(
  error: unknown,
  mutation?: WriteFailureMutationLike | null,
): boolean {
  if (!isConflictError(error)) return false;
  const code = writeFailureConflictCode(mutation);
  if (code === null) return true;
  return errorCodeOf(error) === code;
}

/** Whether the write lost an optimistic-concurrency race.
 *
 *  Duck-typed on `status` rather than `instanceof ApiError`: this module stays
 *  free of `@/data/api` (which imports the transport) so the Node vitest lane
 *  can load it, and the check is the same one `lib/runtime-profile-conflict.ts`
 *  uses for its own 409 branch. */
export function isConflictError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { status?: unknown }).status === 409
  );
}

/** Meta key carrying the i18n id of a SECOND line, shown in place of the
 *  server's message when the write was refused (HTTP 403).
 *
 *  The twin of `WRITE_FAILURE_CONFLICT_KEY`, for the same class of failure: a
 *  403 is not something the member can retry away, and the API's body for one
 *  is written for a caller rather than a person ("wakeup permission denied").
 *  Web branches on exactly this and shows a sentence naming who to ask
 *  (`wakeup-presentation.ts:342-352` → `wakeups.permission_error`).
 *
 *  Absent keeps the server's own message, which stays right for every write
 *  whose 403 has no better phrasing than the API's. */
export const WRITE_FAILURE_PERMISSION_KEY = "writeFailurePermissionKey";

/** The i18n id to substitute for the server's message on a 403, or `null`. */
export function writeFailurePermissionKey(
  mutation: WriteFailureMutationLike | null | undefined,
): string | null {
  const value = mutation?.options?.meta?.[WRITE_FAILURE_PERMISSION_KEY];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Whether the write was refused for lack of permission. Same duck-typing rule
 *  as `isConflictError`, and for the same reason (no `@/data/api` import). */
export function isPermissionError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { status?: unknown }).status === 403
  );
}

/** Report a failed write, if the mutation asked to be reported.
 *
 *  Both the translator and the alerter are injected rather than imported, so
 *  this file stays free of `react-native` and of the i18n module's SecureStore
 *  dependency — which is what lets its rules run in the Node vitest lane.
 *  `data/query-client.ts` binds `translate` and `Alert.alert`.
 *
 *  A mutation carrying no `WRITE_FAILURE_TITLE_KEY` in its hook-level meta stays
 *  silent on purpose — see `writeFailureTitleKey`. */
export function reportWriteFailure(
  error: unknown,
  mutation: WriteFailureMutationLike | null | undefined,
  translate: (id: string) => string,
  alert: WriteFailureAlerter,
  /** Optional: renders a workflow refusal's own sentences. Passed in rather
   *  than imported so this module keeps its no-`@/data/api` property, and as a
   *  THUNK so the (cheap) check does not run for mutations that opted out. */
  workflowRefusal?: () => WorkflowRefusalCopy | null,
): void {
  // A hook that reports its own failures takes them off this channel, or the
  // user sees two alerts for one failure — see WRITE_FAILURE_HANDLED_KEY.
  if (writeFailureHandledByHook(mutation)) return;
  // A workflow refusal gets its own sentence INSTEAD of the generic title, not
  // in addition to it: 「更新失败」 over the specific line would still leave the
  // member unable to tell a workflow rule from a transient failure.
  const refusal = workflowRefusal?.();
  if (refusal) {
    alert(refusal.title, refusal.body);
    return;
  }
  const titleKey = writeFailureTitleKey(mutation);
  if (!titleKey) return;
  alert(translate(titleKey), writeFailureDetail(error, mutation, translate));
}

/** The rendered pair a workflow refusal shows instead of the generic line. */
export interface WorkflowRefusalCopy {
  title: string;
  body: string;
}

/**
 * Turns a failed write into the workflow refusals' own copy, or `null` for
 * every other failure.
 *
 * Lives here, next to `reportWriteFailure`, because the choice it makes —
 * "this failure is a workflow refusal, so the generic title must not be shown"
 * — is the same decision `reportWriteFailure` acts on. Keeping the two apart is
 * how a refusal ends up with BOTH the specific sentence and a generic title
 * above it.
 *
 * `translate` is used both for the fixed strings and, via `statusLabel`, for
 * the status keys the server names in `allowed_statuses`: those arrive as raw
 * keys (`todo`, `in_progress`) and would read as jargon, or worse as raw ids,
 * on a non-English client.
 */
export function workflowRefusalCopy(
  error: unknown,
  translate: (id: string, vars?: Record<string, unknown>) => string,
  statusLabel: (statusKey: string) => string,
): WorkflowRefusalCopy | null {
  const refusal = workflowWriteRefusal(error);
  if (!refusal) return null;
  if (refusal.kind === "workflow_step_moved") {
    return {
      title: translate("workflow.stepMovedTitle"),
      body: translate("workflow.stepMovedBody", {
        step: statusLabel(refusal.step),
        current: statusLabel(refusal.currentStatus),
      }),
    };
  }
  const allowed = refusal.allowedStatuses.map(statusLabel).join(", ");
  // Three shapes, each saying something the others cannot: with a workflow
  // name AND list, name both; with a name only, name it; with neither, say
  // just what is true. A single template would have to leave visible gaps
  // ("()"/"「」") in the poorer cases.
  let body: string;
  if (refusal.workflowName && allowed) {
    body = translate("workflow.notInWorkflowBody", {
      workflow: refusal.workflowName,
      allowed,
    });
  } else if (refusal.workflowName) {
    body = translate("workflow.notInWorkflowBodyNoList", {
      workflow: refusal.workflowName,
    });
  } else {
    body = translate("workflow.notInWorkflowBodyNoName");
  }
  return { title: translate("workflow.notInWorkflowTitle"), body };
}
