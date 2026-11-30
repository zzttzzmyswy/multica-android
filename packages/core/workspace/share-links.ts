/**
 * Share-link rules — the parts of web's members-tab / join page that are
 * decisions rather than layout, extracted so the Node vitest lane can pin
 * them.
 *
 * Two surfaces read this module and they must never disagree: the members
 * page's "share links" view (which renders an existing link and mints new
 * ones) and the join landing page (which redeems one). Both work off the same
 * numbers, so a link the page calls "expired" must not be offered as fresh by
 * the create dialog's defaults, and a failure the join page calls "already a
 * member" must not be reported as an error.
 */
import type { MemberRole } from "../types";

/** Hours. Web's create dialog presets (members-tab.tsx `expiryOptions`). */
export const SHARE_LINK_EXPIRY_HOURS = {
  "24": 24,
  "168": 168,
  "720": 720,
} as const;

/**
 * Web's default selection: 7 days. Kept as the *hours* value the API takes, so
 * no caller has to remember to multiply — the units bug this file exists to
 * prevent (sending 7, meaning 7 days, getting a link that dies in 7 hours).
 */
export const SHARE_LINK_DEFAULT_EXPIRY_HOURS = 168;

/** Web's default role for a new link. */
export const SHARE_LINK_DEFAULT_ROLE = "member";

/**
 * The public join URL a share link resolves to — the exact string the copy
 * button puts on the clipboard and the one a recipient taps.
 *
 * `webBase` is passed in rather than read from a module-level config because
 * the app's server can change at runtime (self-hosted override): a link minted
 * against deployment A must carry A's origin, not the build-time default.
 *
 * Returns `""` when there is no web origin or no code — callers treat that as
 * "no link to copy" rather than building `"undefined/join?code=undefined"`.
 */
export function buildShareLinkJoinUrl(
  webBase: string | null | undefined,
  code: string | null | undefined,
): string {
  const base = (webBase ?? "").trim().replace(/\/+$/, "");
  const trimmed = (code ?? "").trim();
  if (!base || !trimmed) return "";
  return `${base}/join?code=${encodeURIComponent(trimmed)}`;
}

/**
 * The "used N / M" line.
 *
 * `max_uses: null` means unlimited, and web prints `∞` for it. Rendering the
 * null as `0` reads as "this link is used up" — the opposite of the truth —
 * which is why this is a function with its own test rather than an inline
 * ternary at the call site.
 */
export function describeShareLinkUses(
  link: { use_count: number; max_uses: number | null },
): { used: number; max: number | "∞" } {
  const used = Number.isFinite(link.use_count) && link.use_count > 0
    ? Math.floor(link.use_count)
    : 0;
  const max =
    link.max_uses === null || link.max_uses === undefined || !Number.isFinite(link.max_uses)
      ? ("∞" as const)
      : Math.max(0, Math.floor(link.max_uses));
  return { used, max };
}

/**
 * Whether the link is past its expiry.
 *
 * A link with no `expires_at` never expires. A link whose timestamp cannot be
 * parsed is treated as NOT expired: the failure mode of guessing "expired" is
 * hiding a working link from the person who needs to send it, while guessing
 * "live" merely shows one the server will refuse — and the server is the real
 * gate either way.
 */
export function isShareLinkExpired(
  link: { expires_at: string | null },
  now: Date = new Date(),
): boolean {
  if (!link.expires_at) return false;
  const at = Date.parse(link.expires_at);
  if (Number.isNaN(at)) return false;
  return at <= now.getTime();
}

/**
 * The stable `code` a join failure carries, when it has one.
 *
 * Duck-typed rather than `instanceof` against a specific error class: the
 * mobile client throws its own `ApiError` while core's is a different
 * constructor, and the join page reads failures from an await whose type
 * differs between the two clients.
 */
function failureCode(err: unknown): string | null {
  if (typeof err !== "object" || err === null) return null;
  const body = (err as { body?: unknown }).body;
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && code.length > 0 ? code : null;
}

function failureStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function failureMessage(err: unknown): string {
  return err instanceof Error ? err.message : "";
}

/** The server's own sentence, wherever this client kept it. The mobile client
 *  copies `body.error` into `Error.message` at construction, but a layer that
 *  wraps the failure (or a plain `ApiError` read directly) may only carry it in
 *  the body — so both are considered. */
function failureServerMessage(err: unknown): string {
  const body = (err as { body?: unknown } | null)?.body;
  if (typeof body === "object" && body !== null) {
    const message =
      (body as { error?: unknown }).error ?? (body as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return "";
}

/**
 * What a failed "join workspace" actually means, so the landing page can say
 * one specific sentence instead of "failed".
 *
 * The mapping is not cosmetic:
 *
 *   - **`already_member` is not a failure.** The server answers 409 for a
 *     second tap of the same button, which is exactly what a user does when
 *     the first tap looked slow. Web navigates straight into the workspace;
 *     showing a red error there punishes a harmless double tap.
 *   - **`member_limit` is recoverable without a new link.** It means the
 *     workspace has no free seat right now, not that the link is dead — the
 *     same link works again after an upgrade, so the page offers a retry
 *     instead of sending the visitor away.
 *   - **`seat_capacity_*` are two different apologies.** `full` is "ask an
 *     admin for a seat", `unavailable` is "try again in a moment"; collapsing
 *     them tells half the users to wait for something waiting cannot fix.
 *   - **Everything else is `failed`** and shows the server's own sentence,
 *     because an unrecognised refusal is the one case where its wording is the
 *     most informative thing available.
 */
export type ShareLinkJoinOutcome =
  | { kind: "already_member" }
  | { kind: "member_limit" }
  | { kind: "seats_full" }
  | { kind: "seats_unavailable" }
  | { kind: "failed"; message: string };

export function classifyShareLinkJoinError(err: unknown): ShareLinkJoinOutcome {
  const code = failureCode(err);
  const message = failureMessage(err);
  const serverMessage = failureServerMessage(err);
  const anyMessage = `${message} ${serverMessage}`;

  switch (code) {
    case "member_limit_reached":
      return { kind: "member_limit" };
    case "seat_capacity_full":
      return { kind: "seats_full" };
    case "seat_capacity_unavailable":
      return { kind: "seats_unavailable" };
    default:
      break;
  }

  // The server sends this one as a bare 409 with no `code` (share_link.go's
  // `writeError(w, http.StatusConflict, "you are already a member of this
  // workspace")`), so the status and the sentence are the only signals. Web
  // matches on the sentence for the same reason.
  if (failureStatus(err) === 409 || anyMessage.includes("already a member")) {
    return { kind: "already_member" };
  }

  // Prefer the server's sentence: it is what the user can act on, and it is
  // what survives a client that reworded the wrapper's message.
  return { kind: "failed", message: serverMessage || message };
}

/**
 * Which role chip to highlight for a link whose role the server chose.
 *
 * The role field is a free string (see `ShareLink.role`), so an unknown value
 * must not be coerced into `member` — that would show an admin link as an
 * ordinary one. Returning `null` means "this picker has no entry for it", and
 * the caller renders the raw role as text instead of pretending to know it.
 */
export function shareLinkRoleOption(
  role: string | null | undefined,
): MemberRole | null {
  switch ((role ?? "").trim().toLowerCase()) {
    case "owner":
      return "owner";
    case "admin":
      return "admin";
    case "member":
      return "member";
    default:
      return null;
  }
}

/** Whether the app locale's copy of a role is worth rendering for an unknown
 *  value — the raw string, shown as-is rather than guessed at. */
export function shareLinkRoleLabelFallback(role: string | null | undefined): string {
  return (role ?? "").trim();
}
