/**
 * The join screen's navigation decisions, extracted so the two rules that are
 * easiest to get wrong are testable in the Node lane (the screen itself has no
 * renderer there).
 *
 * Both rules come from web's `join/page.tsx`, and both are about NOT stranding
 * the user:
 *
 *   1. **After any successful join, refresh the workspace list before
 *      navigating.** `[workspace]/_layout` checks membership against
 *      `workspaceListOptions()`. Navigating with a stale list means the layout
 *      cannot find the workspace it was just told to open, and the user is
 *      bounced to "no access" / the picker having in fact joined successfully.
 *   2. **A 409 is a success with a different starting point.** The user is
 *      already in; the only question is which workspace to open.
 */
import type { ShareLinkJoinOutcome } from "@multica/core/workspace/share-links";

/** What the screen should do next after a join attempt. */
export type JoinNavigation =
  /** Navigate into the workspace with this slug (after refreshing the list). */
  | { kind: "enter"; slug: string }
  /** No slug to enter — go to the workspace picker instead of a dead route. */
  | { kind: "picker" }
  /** Stay on the page and render `state`. */
  | { kind: "stay"; state: ShareLinkJoinOutcome | { kind: "joined" } };

/**
 * Decide where a join attempt goes.
 *
 * `joinedSlug` is what `POST /api/share-links/join` answered (its
 * `workspace_slug`); `previewSlug` is the public preview's, used as the
 * fallback when the success body was unreadable.
 */
export function resolveJoinNavigation(input: {
  /** The join succeeded (the response body may still be unreadable). */
  outcome: ShareLinkJoinOutcome | { kind: "ok"; workspaceSlug: string };
  /** The preview's slug, from `GET /api/share-links/{code}`. */
  previewSlug: string;
}): JoinNavigation {
  const { outcome, previewSlug } = input;

  if (outcome.kind === "ok") {
    const slug = outcome.workspaceSlug || previewSlug;
    // A join that returned no readable slug still succeeded. Enter via the
    // preview's slug when there is one; otherwise land on the picker, which
    // now contains the workspace, rather than building `//inbox`.
    return slug ? { kind: "enter", slug } : { kind: "picker" };
  }

  // Already a member: the user is in, so this is a success with a different
  // starting point — NOT the red sentence a failure would show. Web does the
  // same, which is what makes a double tap on a slow network harmless.
  if (outcome.kind === "already_member") {
    return previewSlug ? { kind: "enter", slug: previewSlug } : { kind: "picker" };
  }

  // The three capacity refusals each keep their own sentence on screen; none of
  // them is a navigation.
  return { kind: "stay", state: outcome };
}
