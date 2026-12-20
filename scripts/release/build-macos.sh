#!/bin/bash
# Run on a native macOS runner from the repository root.
set -euo pipefail
arch=$(uname -m)
test "$(uname -s)" = Darwin
test "$arch" = "$1"
test "$(bun --version)" = 1.4.5
stage=$(mktemp -d)
app="$stage/disk/Socrates.app"
mkdir -p "$stage/disk" "$stage/volume" dist
image="Socrates-macOS-$arch.dmg"

# The bundle version and the GitHub release use the same semver.
bun run --cwd apps/desktop tauri build --ci --no-sign --bundles app \
  --config '{"version":"0.1.0-alpha.2","bundle":{"macOS":{"minimumSystemVersion":"13.0","bundleVersion":"2"}}}' -- --locked
ditto apps/desktop/src-tauri/target/release/bundle/macos/Socrates.app "$app"
node scripts/multica-license-audit.mjs
python3 scripts/release/stage-engine.py "$app"
for binary in "$app"/Contents/MacOS/* "$app"/Contents/Resources/engine/node_modules/@napi-rs/keyring/*.node; do
  lipo "$binary" -verify_arch "$arch"
  if ! codesign --verify --strict "$binary" 2>/dev/null; then
    codesign --force --sign - "$binary"
  fi
done
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
ln -s /Applications "$stage/disk/Applications"
hdiutil create -format UDZO -srcfolder "$stage/disk" -volname Socrates "dist/$image"
hdiutil verify "dist/$image"
hdiutil attach -nobrowse -readonly -mountpoint "$stage/volume" "dist/$image"
trap 'hdiutil detach "$stage/volume"' EXIT
mounted="$stage/volume/Socrates.app"
codesign --verify --deep --strict "$mounted"
python3 scripts/release/check-secrets.py "$mounted"
python3 scripts/release/smoke.py "$mounted"
(cd dist && shasum -a 256 "$image" > "$image.sha256")
