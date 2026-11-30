/**
 * "Where do I go after signing in?" — the `next` parameter the auth screens
 * carry (iteration 305).
 *
 * The parameter exists so the share-link landing page (`app/join`) can be
 * reachable while signed out: a recipient taps "Sign in to join", signs in, and
 * must arrive back on the invite rather than on the default workspace inbox.
 *
 * It is a **guard, not a pass-through**, because the value comes from a URL
 * that anything on the device can open (`multica://login?next=...`). Two rules:
 *
 *   - **Relative, in-app paths only.** An absolute URL (`https://evil.example`)
 *     or a protocol-relative one (`//evil.example`) would turn the sign-in flow
 *     into an open redirect: the user signs in to Multica and is handed to
 *     somebody else's page. Both are rejected.
 *   - **Never the auth screens themselves.** `next=/login` or `next=/verify`
 *     loops the user back to the screen they just finished.
 *
 * Anything rejected yields `null`, and the caller falls back to the normal
 * post-login destination. Failing closed here means a crafted link can only
 * cost the recipient the redirect, never their session.
 *
 * Pure and exported for the Node vitest lane — the rule is the part worth
 * testing, and the screens have no renderer there.
 */
export function safeNextPath(
  next: string | string[] | null | undefined,
): string | null {
  const raw = (Array.isArray(next) ? next[0] : next) ?? "";
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Absolute URL or protocol-relative ("//host"): both leave the app.
  if (trimmed.startsWith("//")) return null;
  // A scheme ("https:", "multica:", "javascript:") makes it absolute. A colon
  // inside a path segment is fine and stays — only a scheme at the start is a
  // redirect.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
  // Must be rooted: an unrooted value would resolve relative to the current
  // route, which is unpredictable across entry points.
  if (!trimmed.startsWith("/")) {
    // Tolerate the query-only form the join page itself uses
    // ("join?code=...") by rooting it, since that is a legitimate caller.
    return safeNextPath(`/${trimmed}`);
  }

  // The auth screens are the one place signing in must not return to.
  const path = trimmed.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
  if (path === "/login" || path === "/verify" || path === "/demo") return null;

  return trimmed;
}
