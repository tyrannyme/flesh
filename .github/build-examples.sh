#!/usr/bin/env bash
# Builds every example with a packed copy and writes down what came out: build-examples.sh FLESH OUT
set -euo pipefail
mkdir -p "$2"
cp "$1"/examples/*.ts "$2"/
main="$(cd "$1" && pwd)/src/ts/main.ts"
mkdir -p "$2/host/node_modules/flesh"
cp -R "$1/." "$2/host/node_modules/flesh"
cp "$(dirname "$0")/installed.mjs" "$2/host/"
echo '{"private":true}' > "$2/host/package.json"
cd "$2"
for script in *.ts; do node "$main" "$script"; done
node host/installed.mjs
if command -v sha256sum > /dev/null; then sha256sum *.glb *.png *.fbx; else shasum -a 256 *.glb *.png *.fbx; fi | tr -d '*' | tr -s ' ' > sums.txt
