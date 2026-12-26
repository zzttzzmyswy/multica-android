/**
 * Reference-keyed WeakMap caches for expensive timeline derivations.
 *
 * TanStack Query preserves the exact `entries` array reference across screen
 * re-entries when the cache has not changed. Caching `coalesceTimeline +
 * buildTimelineRows` and `collectDeliverableFiles` by `entries` reference turns
 * warm issue switches and remounts into O(1) lookups (~0.0 ms) with automatic
 * GC when TanStack Query evicts the underlying entry.
 */
import type { TimelineEntry } from "@multica/core/types";
import {
  collectDeliverableFiles,
  type DeliverableFile,
} from "@multica/core/attachments/deliverables";
import { coalesceTimeline } from "./timeline-coalesce";
import { buildTimelineRows, type TimelineRow } from "./timeline-thread";

const EMPTY_ROWS: TimelineRow[] = [];
const EMPTY_DELIVERABLES: DeliverableFile[] = [];

const rowsCache = new WeakMap<readonly TimelineEntry[], TimelineRow[]>();
const deliverablesCache = new WeakMap<
  readonly TimelineEntry[],
  DeliverableFile[]
>();

export function getDerivedTimelineRows(
  entries: TimelineEntry[] | undefined,
): TimelineRow[] {
  if (!entries || entries.length === 0) return EMPTY_ROWS;
  const cached = rowsCache.get(entries);
  if (cached) return cached;
  const rows = buildTimelineRows(coalesceTimeline(entries));
  rowsCache.set(entries, rows);
  return rows;
}

export function getCachedDeliverableFiles(
  entries: TimelineEntry[] | undefined,
  compute: () => DeliverableFile[] = () =>
    collectDeliverableFiles(entries ?? []),
): DeliverableFile[] {
  if (!entries || entries.length === 0) return EMPTY_DELIVERABLES;
  const cached = deliverablesCache.get(entries);
  if (cached) return cached;
  const files = compute();
  deliverablesCache.set(entries, files);
  return files;
}
