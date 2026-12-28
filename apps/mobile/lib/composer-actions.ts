/**
 * Running-agent reply action resolver (aligned with upstream v0.17.4
 * `apps/mobile/lib/composer-actions.ts`).
 *
 * One trailing button slot holds Send or Stop:
 * - While idle: Send.
 * - While running on a queue-capable server with typed content: Send follows
 *   the user's preference (`steer` vs `after_run`), locked to Queue unless
 *   `canSteerWhileSending === true` (and caller gates out active `$skill`
 *   links via `hasActiveSkillRef`).
 * - Empty composer or in-flight upload during a run keeps Stop reachable.
 * - Long-pressing Send when `offersAlternate === true` offers the opposite
 *   mode (Queue vs Steer) for that single message.
 */
import { hasActiveSkillRef } from "@multica/core/markdown";

export type RunningReplyMode = "steer" | "after_run";

export interface ComposerActionInput {
  /** A run is active for this conversation. */
  isSending: boolean;
  /** The owner accepts sends during a run (chat on a queue-capable server). */
  allowSubmitWhileSending: boolean;
  /**
   * Server-confirmed steering capability for the active turn. Steering stays
   * locked to Queue until `true` is explicitly confirmed (and no active skill
   * link is present).
   */
  canSteerWhileSending?: boolean;
  /** User preference for default send behavior while a run is active. */
  defaultReplyMode?: RunningReplyMode;
  /** The owner provided a Stop control. */
  hasStop: boolean;
  /** The owner supports a one-shot send in the other mode (queue or steer). */
  hasQueueAction: boolean;
  hasContent: boolean;
  hasInFlightUpload: boolean;
  submitting: boolean;
  disabled: boolean;
}

export interface ComposerActions {
  canSend: boolean;
  showStop: boolean;
  /** True when long-pressing Send offers this one message in the other mode. */
  offersAlternate: boolean;
  /** True when tapping the primary button queues for the next turn. */
  primaryQueues: boolean;
  /** True when the long-press alternative queues; false when it steers. */
  alternateQueues: boolean;
}

/**
 * Resolves whether steering is allowed for the current draft content.
 * Active `$skill` / `/skill` references always lock the send to Queue to match
 * server-side Goldmark AST dispatch semantics.
 */
export function resolveCanSteerDraft(
  serverCanSupplement: boolean | undefined,
  draftContent: string,
): boolean {
  return serverCanSupplement === true && !hasActiveSkillRef(draftContent);
}

export function composerActions(input: ComposerActionInput): ComposerActions {
  const submitWhileSending = input.isSending && input.allowSubmitWhileSending;
  const canSteer = input.canSteerWhileSending === true;
  const defaultQueues = input.defaultReplyMode === "after_run";
  const primaryQueues = submitWhileSending && (!canSteer || defaultQueues);
  const canSend =
    !input.disabled &&
    (!input.isSending || input.allowSubmitWhileSending) &&
    !input.submitting &&
    !input.hasInFlightUpload &&
    input.hasContent;
  const showStop =
    input.isSending &&
    input.hasStop &&
    (!submitWhileSending ||
      input.hasInFlightUpload ||
      (!input.hasContent && !input.submitting));
  const offersAlternate =
    submitWhileSending &&
    canSteer &&
    input.hasQueueAction &&
    input.hasContent &&
    !input.hasInFlightUpload;
  return {
    canSend,
    showStop,
    offersAlternate,
    primaryQueues,
    alternateQueues: !primaryQueues,
  };
}
