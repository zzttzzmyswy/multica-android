import { describe, expect, it } from "vitest";
import { LruCache } from "./lru-cache";

describe("LruCache", () => {
  it("evicts the least-recently-used key when full", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    // Touch "a" so "b" becomes LRU
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.has("b")).toBe(false);
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
    expect(cache.size).toBe(2);
  });

  it("overwrites existing key without growing size", () => {
    const cache = new LruCache<string, string>(2);
    cache.set("k", "v1");
    cache.set("k", "v2");
    expect(cache.size).toBe(1);
    expect(cache.get("k")).toBe("v2");
  });

  it("supports clearing", () => {
    const cache = new LruCache<string, number>(4);
    cache.set("a", 1);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get("a")).toBeUndefined();
  });
});
