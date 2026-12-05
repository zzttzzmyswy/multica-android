import { describe, expect, it, vi } from "vitest";
import { createLazyFindIndex } from "./lazy-find-index";

describe("createLazyFindIndex", () => {
  it("does not build anything until the first read", () => {
    const build = vi.fn(() => ["a", "b"]);
    createLazyFindIndex(build);
    expect(build).not.toHaveBeenCalled();
  });

  it("builds once on first read and hands back that result", () => {
    const build = vi.fn(() => ["a", "b"]);
    const source = createLazyFindIndex(build);

    expect(source.get()).toEqual(["a", "b"]);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("reuses the cached result on later reads", () => {
    const build = vi.fn(() => ["a"]);
    const source = createLazyFindIndex(build);

    const first = source.get();
    const second = source.get();

    expect(second).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("reports whether it has built, so a caller can assert it stayed lazy", () => {
    const source = createLazyFindIndex(() => []);
    expect(source.isBuilt()).toBe(false);
    source.get();
    expect(source.isBuilt()).toBe(true);
  });

  it("does not cache a build that threw — a retry gets a fresh attempt", () => {
    let calls = 0;
    const source = createLazyFindIndex(() => {
      calls += 1;
      if (calls === 1) throw new Error("boom");
      return ["ok"];
    });

    expect(() => source.get()).toThrow("boom");
    expect(source.isBuilt()).toBe(false);
    expect(source.get()).toEqual(["ok"]);
    expect(calls).toBe(2);
  });
});
