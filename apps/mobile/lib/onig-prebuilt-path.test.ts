/**
 * Guards the shiki-engine ONIG_LIB redirect (plugins/with-onig-prebuilt-path.js).
 *
 * Why this test exists: the library's own CMakeLists asks
 * `find_library(ONIG_LIB onig ... NO_CMAKE_FIND_ROOT_PATH)`, which lets CMake
 * prefer the BUILD MACHINE's oniguruma over the vendored Android .so. On a host
 * that has distro oniguruma installed, the aarch64 link then fails with
 *
 *   ld.lld: error: /usr/lib/libonig.so is incompatible with aarch64linux
 *
 * This is not hypothetical: iter-181 hit it, patched the CMakeLists in place
 * under node_modules (a gitignored directory), and the fix evaporated on the
 * next install — iter-182's first build failed with it again, on a tree whose
 * tracked source was untouched. These tests pin the splice itself, including
 * the failure mode that matters: an upstream reshuffle of the find_library call
 * must throw rather than silently leave the host fallback in place.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require("../plugins/with-onig-prebuilt-path.js") as {
  MARKER: string;
  spliceOnigPath: (contents: string) => string;
};

/** The upstream call, verbatim from react-native-shiki-engine 0.3.10. */
const UPSTREAM = `cmake_minimum_required(VERSION 3.13)
project(ReactNativeShikiEngine)

# Find prebuilt oniguruma library
find_library(LOG_LIB log)
find_library(ONIG_LIB onig
    PATHS \${CMAKE_CURRENT_SOURCE_DIR}/src/main/jniLibs/\${ANDROID_ABI}
    NO_CMAKE_FIND_ROOT_PATH
    REQUIRED
)

add_library(react-native-shiki-engine SHARED
    src/main/cpp/cpp-adapter.cpp
)
`;

describe("with-onig-prebuilt-path", () => {
  it("replaces the host-searching find_library with the vendored path", () => {
    const patched = plugin.spliceOnigPath(UPSTREAM);
    expect(patched).not.toContain("find_library(ONIG_LIB");
    expect(patched).toContain(plugin.MARKER);
    // CACHE ... FORCE so a stale value already in the CMake cache cannot win.
    expect(patched).toContain("CACHE FILEPATH \"\" FORCE");
    expect(patched).toContain("jniLibs/\${ANDROID_ABI}/libonig.so");
    // The unrelated find_library call must survive untouched.
    expect(patched).toContain("find_library(LOG_LIB log)");
  });

  it("keeps a FATAL_ERROR for a missing prebuilt instead of falling back to the host", () => {
    const patched = plugin.spliceOnigPath(UPSTREAM);
    // A silent fallback is the whole bug; the patched file must refuse to build.
    expect(patched).toContain("FATAL_ERROR");
    expect(patched).toContain("Missing prebuilt oniguruma");
  });

  it("is idempotent — prebuild re-runs every plugin on every build", () => {
    const once = plugin.spliceOnigPath(UPSTREAM);
    expect(plugin.spliceOnigPath(once)).toBe(once);
  });

  it("throws when upstream reshapes the call, rather than silently no-op'ing", () => {
    // If the dependency bump renames the variable or drops the call, the patch
    // cannot apply — failing loudly here beats shipping a host-linked APK that
    // only breaks on machines with distro oniguruma.
    expect(() => plugin.spliceOnigPath("project(X)\n")).toThrow(
      /find_library\(ONIG_LIB/,
    );
  });

  it("ships the vendored prebuilt for every ABI it patches", () => {
    // The plugin's whole premise: the per-ABI .so exists to point at.
    const libDir = path.resolve(
      __dirname,
      "../node_modules/react-native-shiki-engine/android",
    );
    for (const abi of ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"]) {
      const so = path.join(libDir, "src", "main", "jniLibs", abi, "libonig.so");
      expect(() => readFileSync(so)).not.toThrow();
    }
  });
});

/**
 * Idempotency must survive a DIFFERENT patcher's wording (iteration 309).
 *
 * The file this plugin rewrites lives under `node_modules` — machine state, not
 * tracked source. On the long-lived build host it had already been patched by
 * hand (iter-181) with different prose than `MARKER` carries, so the
 * `contents.includes(MARKER)` guard did not recognise it and fell through to
 * the `find_library(ONIG_LIB ...)` regex. That call was gone (the hand patch
 * had replaced it), so the plugin threw and **every `expo prebuild` failed**:
 *
 *   with-onig-prebuilt-path: no find_library(ONIG_LIB ...) call found
 *
 * Iterations 307/308 shipped by not running prebuild at all — they built
 * against the existing generated `android/` — so the regression was invisible
 * in their results while remaining a hard stop for anyone regenerating the
 * native project.
 *
 * The fix is to recognise the patched state by its EFFECT (the vendored
 * ONIG_LIB is already set) rather than by prose. Any patcher's comment must then
 * be a no-op, which is what idempotency actually means here.
 */
const PATCHED_BY_HAND = `cmake_minimum_required(VERSION 3.13)
project(ReactNativeShikiEngine)

# Find prebuilt oniguruma library.
# Multica Android adapt: point ONIG_LIB *directly* at the per-ABI prebuilt .so shipped
# in src/main/jniLibs. Plain find_library(PATHS ... NO_CMAKE_FIND_ROOT_PATH) falls back
# to the HOST lib (/usr/lib/libonig.so, x86_64) during cross-compile, which fails the
# aarch64 link. Bypass the search so CMake can never resolve the wrong (host) onig.
find_library(LOG_LIB log)
if(EXISTS "\${CMAKE_CURRENT_SOURCE_DIR}/src/main/jniLibs/\${ANDROID_ABI}/libonig.so")
    set(ONIG_LIB "\${CMAKE_CURRENT_SOURCE_DIR}/src/main/jniLibs/\${ANDROID_ABI}/libonig.so" CACHE FILEPATH "" FORCE)
else()
    message(FATAL_ERROR "Missing prebuilt oniguruma for ABI \${ANDROID_ABI}: src/main/jniLibs/\${ANDROID_ABI}/libonig.so")
endif()

add_library(react-native-shiki-engine SHARED
    src/main/cpp/cpp-adapter.cpp
)
`;

describe("idempotency recognises a patch written by another patcher", () => {
  it("leaves a hand-patched CMakeLists alone instead of throwing", () => {
    // The live regression: this exact shape made every prebuild fail.
    expect(() => plugin.spliceOnigPath(PATCHED_BY_HAND)).not.toThrow();
    expect(plugin.spliceOnigPath(PATCHED_BY_HAND)).toBe(PATCHED_BY_HAND);
  });

  it("recognises the patched state by effect, not by our own marker", () => {
    // It carries another patcher's comment — no MARKER anywhere.
    expect(PATCHED_BY_HAND).not.toContain(plugin.MARKER);
    // Yet the vendored ONIG_LIB is already set, which is what matters.
    expect(PATCHED_BY_HAND).toContain("CACHE FILEPATH \"\" FORCE");
    expect(plugin.spliceOnigPath(PATCHED_BY_HAND)).toBe(PATCHED_BY_HAND);
  });

  it("still patches a pristine upstream file", () => {
    // The original behaviour must not regress while widening the guard.
    const patched = plugin.spliceOnigPath(UPSTREAM);
    expect(patched).toContain(plugin.MARKER);
    expect(patched).not.toContain("find_library(ONIG_LIB");
  });

  it("still throws on an upstream reshape that is NOT already patched", () => {
    // The loud-failure contract stands: only a tree that is genuinely unpatched
    // and un-patchable may throw.
    expect(() => plugin.spliceOnigPath("project(X)\n")).toThrow(
      /find_library\(ONIG_LIB/,
    );
  });

  it("does not mistake an unrelated find_library(CACHE ... FORCE) for a patch", () => {
    // A file that sets some OTHER variable with CACHE FORCE is still unpatched.
    const unrelated = UPSTREAM.replace(
      "project(ReactNativeShikiEngine)",
      'project(ReactNativeShikiEngine)\nset(FOO_LIB "/x/libfoo.so" CACHE FILEPATH "" FORCE)',
    );
    const patched = plugin.spliceOnigPath(unrelated);
    expect(patched).toContain(plugin.MARKER);
  });
});
