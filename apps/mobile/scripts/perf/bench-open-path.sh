#!/usr/bin/env bash
# Open-path bench: shows the find haystack's cost MOVING off the open path.
# See bench-open-path.ts for what the two numbers mean.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOBILE="$(cd "$HERE/../.." && pwd)"
REPO="$(cd "$MOBILE/../.." && pwd)"
FIXTURE=${1:-/tmp/bench-2293.json}

ESBUILD="$REPO/node_modules/.bin/esbuild"
[ -x "$ESBUILD" ] || ESBUILD="$MOBILE/node_modules/.bin/esbuild"

cd "$MOBILE"
"$ESBUILD" \
  "$HERE/bench-open-path.ts" \
  --bundle --tsconfig="$MOBILE/tsconfig.json" \
  --platform=node --format=esm --target=node20 \
  --outfile="$HERE/.bench-open-path.mjs" \
  --alias:expo-localization="$HERE/stubs/expo-localization.mjs" \
  --alias:expo-secure-store="$HERE/stubs/expo-secure-store.mjs" \
  --alias:react-native="$HERE/stubs/react-native.mjs" \
  --log-level=warning

node "$HERE/.bench-open-path.mjs" "$FIXTURE"
