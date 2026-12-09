/**
 * Measures what the OPEN PATH costs now that the find haystack is lazy.
 *
 * Two numbers, in the order the reader experiences them:
 *
 *   1. `open path` — everything issue-detail does on every open, whether or not
 *      the find bar is ever touched. Before iteration 312 this included the
 *      `collectSearchables` walk; now it must not.
 *   2. `first find keystroke` — the same walk, paid once, at the moment the
 *      reader asks for it.
 *
 * The bench asserts nothing about absolute speed (this host is shared); it
 * prints both so a reviewer can see the work MOVED rather than vanished, and
 * so the ratio the project description asks for has a measured denominator.
 *
 * Run: scripts/perf/bench-open-path.ts [fixture.json]
 */
import { readFileSync } from "node:fs";
import { coalesceTimeline } from "@/lib/timeline-coalesce";
import { buildTimelineRows } from "@/lib/timeline-thread";
import { collectSearchables, findInTimeline } from "@/lib/issue-find";
import { activityBlockIndex } from "@/lib/activity-search";
import { collectDeliverableFiles } from "@multica/core/attachments/deliverables";
import { createLazyFindIndex } from "@/lib/lazy-find-index";
import type { TimelineEntry, Issue } from "@multica/core/types";

const fixture = JSON.parse(
  readFileSync(process.argv[2] ?? "/tmp/bench-2293.json", "utf8"),
) as { description: string; timeline: TimelineEntry[]; issue: Issue };

const { timeline, description, issue } = fixture;

function median(fn: () => unknown, runs = 7): number {
  fn(); // warm the JIT
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)]!;
}

const deps = {
  resolveActorName: () => ({ state: "ready" as const, name: "Agent" }),
  statusLabel: (s: string) => s,
  locale: "zh",
} as never;

console.log(
  `fixture: ${timeline.length} entries, ${timeline.reduce((n, e) => n + (e.attachments?.length ?? 0), 0)} attachments, ` +
    `description ${description.length} chars\n`,
);

// ── 1. The open path, with the haystack lazy ───────────────────────────
const openPathMs = median(() => {
  const generalized = coalesceTimeline(timeline);
  buildTimelineRows(generalized);
  collectDeliverableFiles(timeline);
  const actBlocks = activityBlockIndex(timeline, deps);
  // This is what the screen now does at render time: CREATE the slot, not fill
  // it. If this ever starts returning a built slot, the optimisation is gone.
  const slot = createLazyFindIndex(() =>
    collectSearchables(timeline, { title: issue.title, description }, actBlocks),
  );
  if (slot.isBuilt()) throw new Error("haystack was built on the open path");
});

// ── 2. The walk, once, when the reader first types ─────────────────────
const actBlocks = activityBlockIndex(timeline, deps);
const buildMs = median(() =>
  collectSearchables(
    timeline,
    { title: issue.title, description },
    actBlocks as never,
  ),
);

// ── 3. A keystroke against the already-built haystack ──────────────────
const searchables = collectSearchables(
  timeline,
  { title: issue.title, description },
  actBlocks as never,
);
const keystrokeMs = median(() => findInTimeline(searchables, "the"));

const before = openPathMs + buildMs;
const after = openPathMs;
const ratio = after > 0 ? before / after : Infinity;

const row = (label: string, value: number) =>
  console.log(`${label.padEnd(38)} ${value.toFixed(2).padStart(8)} ms`);

console.log("issue-detail open path");
row("  before (eager haystack)", before);
row("  after  (lazy haystack)", after);
row("  saved per open", before - after);
console.log(`  open-path speedup: ${ratio.toFixed(1)}x\n`);

console.log("paid once, on the first find keystroke");
row("  haystack build", buildMs);
row("  subsequent keystroke", keystrokeMs);
