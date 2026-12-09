/**
 * Bounded O(1) LRU cache backed by JS `Map` insertion order.
 *
 * Used by the markdown / identifier / Shiki / image-aspect hot paths so
 * FlashList cell recycles and issue re-entries avoid re-running lexers,
 * regex scanners, or syntax highlighters while bounding memory growth.
 */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxEntries: number;

  constructor(maxEntries: number) {
    if (maxEntries < 1) {
      throw new Error(`LruCache maxEntries must be >= 1, got ${maxEntries}`);
    }
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined && !this.map.has(key)) return undefined;
    // Refresh recency in O(1).
    this.map.delete(key);
    this.map.set(key, value as V);
    return value;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
      }
    }
    this.map.set(key, value);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}
