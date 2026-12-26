/**
 * Fast structural validator for `GET /api/issues/:id/timeline` responses.
 *
 * On ultra-long issues (MYS-2293: 1,597 timeline entries), running Zod 4's
 * recursive `.loose()` object schema across every entry synchronously on Hermes
 * burns ~250–350 ms of JS thread time and allocates ~15k transient parse
 * objects + shallow clones of every row.
 *
 * This module enforces the EXACT same structural contract as
 * `TimelineEntriesSchema` (packages/core/api/schemas.ts):
 *   - root must be an array
 *   - every element must be a plain object with string `type`, `id`,
 *     `actor_type`, `actor_id`, `created_at`
 *   - optional fields (`action`, `content`, `updated_at`, `comment_type`,
 *     `parent_id`, `source_task_id`, `details`, `coalesced_count`,
 *     `reactions`, `attachments`) match their Zod types
 *   - `revision` and `deleted_at` apply `.catch(undefined)` semantics when
 *     present with an invalid type (so a drifted field never fails the list)
 *   - unknown properties are preserved (`.loose()` parity)
 *
 * If ANY element fails validation (or needs complex coercion), we return `null`
 * so the caller delegates to `parseWithFallback(raw, TimelineEntriesSchema, …)`
 * — preserving identical drift-defense logging and fallback semantics.
 */
import type { TimelineEntry } from "@multica/core/types";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isOptionalString(v: unknown): boolean {
  return v === undefined || typeof v === "string";
}

function isOptionalNullableString(v: unknown): boolean {
  return v === undefined || v === null || typeof v === "string";
}

function isValidReaction(r: unknown): boolean {
  if (!isPlainObject(r)) return false;
  return (
    typeof r.id === "string" &&
    typeof r.comment_id === "string" &&
    typeof r.actor_type === "string" &&
    typeof r.actor_id === "string" &&
    typeof r.emoji === "string" &&
    typeof r.created_at === "string"
  );
}

function isValidAttachment(a: unknown): boolean {
  return isPlainObject(a) && typeof a.id === "string";
}

/**
 * Validates `raw` against the `TimelineEntriesSchema` contract without
 * allocating Zod result envelopes. Returns the validated `TimelineEntry[]` on
 * fast-path success, or `null` if the payload requires the full Zod fallback.
 */
export function parseTimelineEntriesFast(raw: unknown): TimelineEntry[] | null {
  if (!Array.isArray(raw)) return null;

  let cloned: TimelineEntry[] | null = null;

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) return null;

    if (
      typeof item.type !== "string" ||
      typeof item.id !== "string" ||
      typeof item.actor_type !== "string" ||
      typeof item.actor_id !== "string" ||
      typeof item.created_at !== "string"
    ) {
      return null;
    }

    if (
      !isOptionalString(item.action) ||
      !isOptionalString(item.content) ||
      !isOptionalNullableString(item.parent_id) ||
      !isOptionalString(item.updated_at) ||
      !isOptionalString(item.comment_type) ||
      !isOptionalNullableString(item.source_task_id)
    ) {
      return null;
    }

    if (item.details !== undefined && !isPlainObject(item.details)) {
      return null;
    }

    if (
      item.coalesced_count !== undefined &&
      (typeof item.coalesced_count !== "number" || !Number.isFinite(item.coalesced_count))
    ) {
      return null;
    }

    if (item.reactions !== undefined) {
      if (!Array.isArray(item.reactions)) return null;
      for (let j = 0; j < item.reactions.length; j++) {
        if (!isValidReaction(item.reactions[j])) return null;
      }
    }

    if (item.attachments !== undefined) {
      if (!Array.isArray(item.attachments)) return null;
      for (let j = 0; j < item.attachments.length; j++) {
        if (!isValidAttachment(item.attachments[j])) return null;
      }
    }

    // `.catch(undefined)` parity for `revision` and `deleted_at`:
    // Valid payloads need zero allocation; only a drifted value clones.
    const badRevision =
      item.revision !== undefined &&
      (typeof item.revision !== "number" || !Number.isFinite(item.revision));
    const badDeletedAt =
      item.deleted_at !== undefined &&
      item.deleted_at !== null &&
      typeof item.deleted_at !== "string";

    if (badRevision || badDeletedAt) {
      if (!cloned) cloned = (raw as TimelineEntry[]).slice();
      const copy: Record<string, unknown> = { ...item };
      if (badRevision) copy.revision = undefined;
      if (badDeletedAt) copy.deleted_at = undefined;
      cloned[i] = copy as unknown as TimelineEntry;
    }
  }

  return cloned ?? (raw as TimelineEntry[]);
}
