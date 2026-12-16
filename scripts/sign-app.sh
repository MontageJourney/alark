#!/bin/sh
# Ad-hoc sign the packaged app so macOS gets a complete bundle signature
# (CodeResources). Without an Apple Developer ID this is the most we can do;
# notarization still requires a paid Apple Developer account.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/dist/Alark-darwin-arm64/Alark.app"
if [ ! -d "$APP" ]; then
  echo "app not found: $APP" >&2
  exit 1
fi
# Menu-bar only app: no Dock icon (LSUIElement), set before signing.
PLIST="$APP/Contents/Info.plist"
if /usr/libexec/PlistBuddy -c "Print :LSUIElement" "$PLIST" >/dev/null 2>&1; then
  /usr/libexec/PlistBuddy -c "Set :LSUIElement true" "$PLIST"
else
  /usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$PLIST"
fi

codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
echo "ad-hoc signed: $APP"
