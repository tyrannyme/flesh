#!/usr/bin/env bash
# Builds every example with a packed copy and writes down what came out: build-examples.sh FLESH OUT
set -euo pipefail
mkdir -p "$2"
cp "$1"/examples/*.ts "$2"/
main="$(cd "$1" && pwd)/src/ts/main.ts"
cd "$2"
for script in *.ts; do node "$main" "$script"; done
if command -v sha256sum > /dev/null; then sha256sum *.glb *.png; else shasum -a 256 *.glb *.png; fi | tr -d '*' | tr -s ' ' > sums.txt
