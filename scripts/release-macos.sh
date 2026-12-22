#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"

IDENTITY="${APPLE_SIGNING_IDENTITY:-Developer ID Application: JOOWAN KIM (6G55J464M8)}"
KEYCHAIN_PROFILE="${NOTARY_KEYCHAIN_PROFILE:-MacDamNotary}"
VERSION="$(node -p "require('./package.json').version")"
TARGET="${1:-aarch64-apple-darwin}"

case "$TARGET" in
  aarch64-apple-darwin)
    SUFFIX="macOS-ARM.dmg"
    ;;
  x86_64-apple-darwin)
    SUFFIX="macOS-intel.dmg"
    ;;
  *)
    echo "Unsupported target: $TARGET" >&2
    exit 1
    ;;
esac

echo "==> Building Dock-do v${VERSION} (${TARGET})"
npm run tauri build -- --target "$TARGET" --bundles app

APP_PATH="$(find "src-tauri/target/${TARGET}/release/bundle/macos" -maxdepth 1 -name '*.app' -print -quit)"
if [[ -z "$APP_PATH" || ! -d "$APP_PATH" ]]; then
  echo "App bundle not found under src-tauri/target/${TARGET}/release/bundle/macos" >&2
  exit 1
fi

echo "==> Re-signing app bundle with Developer ID & Hardened Runtime"
codesign --force --deep --options runtime --timestamp --sign "$IDENTITY" "$APP_PATH"
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

mkdir -p release-assets
DMG_PATH="release-assets/Dock-do-${VERSION}-${SUFFIX}"
rm -f "$DMG_PATH"

echo "==> Packaging DMG: ${DMG_PATH}"
dmgbuild -s src-tauri/dmg_settings.py -D app="$APP_PATH" "독도 Apps-Dock" "$DMG_PATH"

echo "==> Signing DMG"
codesign --force --timestamp --sign "$IDENTITY" "$DMG_PATH"
codesign --verify --strict --verbose=2 "$DMG_PATH"

echo "==> Submitting DMG for notarization (profile: ${KEYCHAIN_PROFILE})"
xcrun notarytool submit "$DMG_PATH" --keychain-profile "$KEYCHAIN_PROFILE" --wait

echo "==> Stapling notarization ticket to DMG"
xcrun stapler staple "$DMG_PATH"
xcrun stapler validate "$DMG_PATH"

echo "==> Verifying Gatekeeper assessment"
spctl -a -t open --context context:primary-signature -vv "$DMG_PATH"

echo "==> Done: ${DMG_PATH}"
