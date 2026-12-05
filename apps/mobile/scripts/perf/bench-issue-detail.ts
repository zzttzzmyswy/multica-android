/**
 * Perf baseline: measure the pure-JS work that happens on the issue-detail
 * render path, using the REAL MYS-2293 timeline (249 entries, 100 attachments,
 * ~140KB of comment bodies, ~18KB description).
 *
 * Run: node --experimental-strip-types is not enough (aliases), so this is
 * bundled by esbuild first — see bench-issue-detail.sh.
 */
import { readFileSync } from "node:fs";
import { coalesceTimeline } from "@/lib/timeline-coalesce";
import { buildTimelineRows } from "@/lib/timeline-thread";
import { collectSearchables, findInTimeline } from "@/lib/issue-find";
import { activityBlockIndex } from "@/lib/activity-search";
import { splitMarkdown } from "@/lib/markdown/split-markdown";
import { collectDeliverableFiles } from "@multica/core/attachments/deliverables";
import type { TimelineEntry, Issue } from "@multica/core/types";

const fixture = JSON.parse(
  readFileSync(process.argv[2] ?? "/tmp/bench-2293.json", "utf8"),
) as {
  description: string;
  timeline: TimelineEntry[];
  issue: Issue;
};

function timeIt(label: string, fn: () => unknown, runs = 5): number {
  // one warmup to let JIT settle, then median of `runs`
  fn();
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)]!;
  const min = samples[0]!;
  const max = samples[samples.length - 1]!;
  console.log(
    `${label.padEnd(34)} median ${median.toFixed(1).padStart(8)} ms   (min ${min.toFixed(1)} / max ${max.toFixed(1)})`,
  );
  return median;
}

/** Same timing, but also hands back the computed value (for chaining). */
function timeValue<T>(label: string, fn: () => T, runs = 5): T {
  const value = fn();
  timeIt(label, fn, runs);
  return value;
}

const { timeline, description, issue } = fixture;
console.log(
  `fixture: ${timeline.length} timeline entries, description ${description.length} chars, ` +
    `${timeline.reduce((n, e) => n + (e.attachments?.length ?? 0), 0)} attachments\n`,
);

const deps = {
  resolveActorName: () => ({ state: "ready" as const, name: "Agent" }),
  statusLabel: (s: string) => s,
  locale: "zh",
} as never;

// ── The render path as it is today ──────────────────────────────────────
const coalesced = timeIt("coalesceTimeline", () => coalesceTimeline(timeline));
const rows = timeIt("buildTimelineRows", () =>
  buildTimelineRows(coalesceTimeline(timeline)),
);
void coalesced;
void rows;

timeIt("collectDeliverableFiles", () => collectDeliverableFiles(timeline));

// ── The find index — computed on EVERY issue open today, even when the
//    user never opens the find bar ────────────────────────────────────────
const actBlocks = activityBlockIndex(timeline, deps);
const actIndexMs = timeIt("activityBlockIndex (find index)", () =>
  activityBlockIndex(timeline, deps),
);
const searchables = collectSearchables(
  timeline,
  { title: issue.title, description },
  actBlocks as never,
);
const haystackMs = timeIt("collectSearchables (find haystack)", () =>
  collectSearchables(
    timeline,
    { title: issue.title, description },
    actBlocks as never,
  ),
);
timeIt("findInTimeline (one keystroke)", () =>
  findInTimeline(searchables as never, "the"),
);

// ── Markdown splitting, which both the renderer and find do ──────────────
timeIt("splitMarkdown(description)", () => splitMarkdown(description), 5);
const comments = timeline.filter((e) => e.type === "comment");
timeIt(`splitMarkdown(all ${comments.length} comment bodies)`, () => {
  for (const c of comments) splitMarkdown(c.content ?? "");
}, 3);

console.log(
  `\nblocking-before-first-paint (find index + haystack): ` +
    `${(actIndexMs + haystackMs).toFixed(1)} ms of pure JS`,
);
