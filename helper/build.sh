#!/usr/bin/env bash
# Builds the helper for Apple silicon and Intel, into the plugin's bin folder.
set -euo pipefail
cd "$(dirname "$0")"

bin=../io.github.al8.appstack.sdPlugin/bin
parts="$(mktemp -d)"
trap 'rm -rf "$parts"' EXIT
mkdir -p "$bin"
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos14" main.swift -o "$parts/$arch"
done
lipo -create "$parts/arm64" "$parts/x86_64" -output "$parts/appstack-helper"
# Ad-hoc signature: enough to run on this Mac.
codesign --force --sign - --identifier io.github.al8.appstack.helper "$parts/appstack-helper"
# Moved into place, because macOS can kill a signed program that is overwritten.
mv -f "$parts/appstack-helper" "$bin/appstack-helper"
echo "Built $bin/appstack-helper"
