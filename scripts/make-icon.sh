#!/usr/bin/env bash
# Regenerate build/icon.icns from scripts/make-icon.py.
# Requires macOS (sips + iconutil) and Python with Pillow.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$ROOT/build"
MASTER="$BUILD/icon-master.png"
ICONSET="$BUILD/icon.iconset"

python3 "$ROOT/scripts/make-icon.py"

rm -rf "$ICONSET"
mkdir -p "$ICONSET"

# macOS .iconset expects these exact names/sizes.
for spec in "16:icon_16x16" "32:icon_16x16@2x" "32:icon_32x32" "64:icon_32x32@2x" \
            "128:icon_128x128" "256:icon_128x128@2x" "256:icon_256x256" \
            "512:icon_256x256@2x" "512:icon_512x512" "1024:icon_512x512@2x"; do
  size="${spec%%:*}"
  name="${spec##*:}"
  sips -z "$size" "$size" "$MASTER" --out "$ICONSET/$name.png" >/dev/null
done

iconutil -c icns "$ICONSET" -o "$BUILD/icon.icns"
# Also keep a 512 PNG for docs/READMEs.
sips -z 512 512 "$MASTER" --out "$BUILD/icon.png" >/dev/null
rm -rf "$ICONSET"
echo "wrote $BUILD/icon.icns and $BUILD/icon.png"
