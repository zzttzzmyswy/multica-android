#!/usr/bin/env bash
# Issue-detail perf bench — measures the pure-JS work on the open path against a
# REAL issue timeline fixture (default: MYS-2293, 249 entries / 100 attachments).
#
# Why esbuild: the bench imports the app's `@/` aliases and the `@multica/core`
# workspace package, which plain node cannot resolve. Bundling from inside
# apps/mobile gives an exact runnable snapshot of the modules the app ships, so
# a number from here is a number the device pays too — no re-implementation.
#
# The three stubs under ./stubs exist because those modules are device- or
# platform-bound (keychain, Flow-typed RN entry). Each answers with the Android
# values so the code under test takes the same branch it takes on-device.
#
# Usage: scripts/perf/bench-issue-detail.sh [fixture.json]
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOBILE="$(cd "$HERE/../.." && pwd)"
REPO="$(cd "$MOBILE/../.." && pwd)"
FIXTURE=${1:-/tmp/bench-2293.json}

if [ ! -f "$FIXTURE" ]; then
  echo "missing fixture: $FIXTURE" >&2
  echo "build one with scripts/perf/fetch-issue-fixture.mjs <issue-id>" >&2
  exit 1
fi

ESBUILD="$REPO/node_modules/.bin/esbuild"
[ -x "$ESBUILD" ] || ESBUILD="$MOBILE/node_modules/.bin/esbuild"

cd "$MOBILE"
"$ESBUILD" \
  "$HERE/bench-issue-detail.ts" \
  --bundle \
  --tsconfig="$MOBILE/tsconfig.json" \
  --platform=node \
  --format=esm \
  --target=node20 \
  --outfile="$HERE/.bench-issue-detail.mjs" \
  --alias:expo-localization="$HERE/stubs/expo-localization.mjs" \
  --alias:expo-secure-store="$HERE/stubs/expo-secure-store.mjs" \
  --alias:react-native="$HERE/stubs/react-native.mjs" \
  --log-level=warning

node "$HERE/.bench-issue-detail.mjs" "$FIXTURE"
