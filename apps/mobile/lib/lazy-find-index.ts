/**
 * A memo slot whose value is computed on FIRST READ rather than on creation.
 *
 * ## Why this exists
 *
 * The issue-detail screen builds the in-page-find haystack (`collectSearchables`)
 * from the whole timeline the moment the issue record and timeline land. On a
 * long issue that is the single most expensive piece of pure JS on the open
 * path — measured at 25.7 ms median (24.7–33.3 ms over 5 runs) on the MYS-2293
 * fixture: 249 entries, 100 attachments, 14 KB of description
 * (`scripts/perf/bench-issue-detail.sh`). The user pays it on every open and
 * only ever collects on it if they press the find button, which most readers
 * never do.
 *
 * `useMemo` cannot express "build later": its factory runs during render, so
 * deferring means either a second piece of state (and the re-render that
 * follows) or rebuilding the memo whenever the timeline changes underneath a
 * closed find bar. This slot keeps the work off the open path while staying a
 * plain synchronous value at the call site.
 *
 * ## Contract
 *
 * - Nothing runs until `get()`.
 * - `get()` builds at most once and returns the SAME value every time, so a
 *   caller may use it as an identity (a `useMemo` dependency, a `Map` key)
 *   without re-triggering work.
 * - A throwing build is NOT cached: `isBuilt()` stays false and the next `get()`
 *   retries. Caching a throw would turn one transient failure into a
 *   permanently empty haystack for the life of the screen — a find bar that
 *   silently reports "no matches" on an issue full of them is worse than a
 *   retry.
 *
 * ## Lifecycle
 *
 * The caller owns the slot and drops it when the inputs it was built from
 * change (the screen already re-creates its per-issue state on `id` change). No
 * invalidation API here on purpose: a "reset" that callers must remember to
 * call is how stale haystacks outlive the timeline they indexed.
 */
export interface LazyFindIndex<T> {
  /** Build (once) and return the value. */
  get(): T;
  /** Whether a value has been built and cached — lets a caller (or a test)
   *  assert the slot stayed lazy through a render that never needed it. */
  isBuilt(): boolean;
}

export function createLazyFindIndex<T>(build: () => T): LazyFindIndex<T> {
  let built = false;
  let value: T;

  return {
    get(): T {
      if (!built) {
        // Assign only after a successful build; a throw leaves `built` false
        // so the next read retries instead of serving a poisoned cache.
        value = build();
        built = true;
      }
      return value;
    },
    isBuilt(): boolean {
      return built;
    },
  };
}
