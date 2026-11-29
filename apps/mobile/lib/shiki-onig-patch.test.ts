import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard for `patches/react-native-shiki-engine@0.3.10.patch`.
 *
 * The bug this pins is invisible in every test and every type check: the
 * Android build links `libonig.so` for the HOST architecture and fails with
 *
 *     ld.lld: error: /usr/lib/libonig.so is incompatible with aarch64linux
 *
 * only on a fresh CMake configure, only on a machine that happens to have
 * Oniguruma installed. An incremental build reuses `app/.cxx`, which by then
 * holds the correct absolute path, so the failure looks intermittent and
 * machine-specific when it is neither.
 *
 * Three things have to stay true together, and each can regress alone:
 *   1. the patch is registered, so pnpm applies it at install time;
 *   2. it carries `NO_DEFAULT_PATH` — the actual fix;
 *   3. the installed copy carries it too, because `node_modules` may predate
 *      the patch registration and CMake reads the installed file, not ours.
 */
const APP_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(APP_ROOT, "../..");

function read(rel: string): string {
  return readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

const PATCH = "patches/react-native-shiki-engine@0.3.10.patch";

describe("shiki engine onig linker patch", () => {
  it("is registered with pnpm, or it is never applied", () => {
    const pkg = JSON.parse(read("package.json")) as {
      pnpm?: { patchedDependencies?: Record<string, string> };
    };
    expect(pkg.pnpm?.patchedDependencies?.["react-native-shiki-engine@0.3.10"]).toBe(PATCH);
  });

  it("adds NO_DEFAULT_PATH while keeping NO_CMAKE_FIND_ROOT_PATH", () => {
    const patch = read(PATCH);
    // The fix: skip CMake's default (host) locations entirely.
    expect(patch).toContain("+    NO_DEFAULT_PATH");
    // And KEEP the sibling flag. Dropping `NO_CMAKE_FIND_ROOT_PATH` also looks
    // like it should work, and does not: the NDK toolchain re-roots `PATHS`
    // entries through the sysroot, so the lookup then finds nothing at all
    // ("Could not find ONIG_LIB using the following names: onig"). The two
    // flags do different jobs and both are required:
    //   NO_DEFAULT_PATH          — do not search the host's own directories
    //   NO_CMAKE_FIND_ROOT_PATH  — do not re-root the PATHS entry
    expect(patch).toContain("NO_CMAKE_FIND_ROOT_PATH");
  });

  it("the installed package carries the fix", () => {
    // CMake reads node_modules; a patch registered after the last install
    // would leave the build broken while every other assertion passed.
    //
    // Resolved through the HOISTED link (`node_modules/<pkg>`), which is the
    // path Gradle and CMake actually open, rather than a hardcoded
    // `node_modules/.pnpm/<name>_<peer-hash>` directory. That directory name
    // encodes the full peer-resolution hash and is pnpm's own bookkeeping: a
    // fresh install under a different pnpm version produced ONLY the
    // `_patch_hash=…` variant, and this assertion then failed with ENOENT
    // while the installed file was in fact patched. Reading the hoisted link
    // asks the question the comment above means — "does the copy the build
    // will read carry the fix" — and survives a re-resolution.
    const installed = path.join(
      REPO_ROOT,
      "node_modules/react-native-shiki-engine/android/CMakeLists.txt",
    );
    const src = readFileSync(installed, "utf8");
    const block = src.slice(src.indexOf("find_library(ONIG_LIB"));
    const call = block.slice(0, block.indexOf(")"));
    expect(call).toContain("NO_DEFAULT_PATH");
    expect(call).toContain("NO_CMAKE_FIND_ROOT_PATH");
  });
});
