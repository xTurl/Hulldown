#!/usr/bin/env bash
# Check both release packages in a temporary profile, including a second installation.
set -euo pipefail
root=$(mktemp -d)
export HOME="$root/Home with spaces" XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/Apps with spaces"
mkdir -p "$HOME"
trap 'rm -rf -- "$root"' EXIT
version=$(node -p "require('./package.json').version")
zip="out/make/zip/linux/x64/hulldown-linux-x64-$version.zip"
unzip -tq "$zip"
unzip -q "$zip" -d "$root"
install="$root/hulldown-linux-x64/install.sh"
app="$XDG_DATA_HOME/hulldown-desktop/current/hulldown"
"$install"
desktop-file-validate "$XDG_DATA_HOME/applications/hulldown.desktop"
test -f "$XDG_DATA_HOME/icons/hicolor/256x256/apps/hulldown.png"
node scripts/smoke-desktop.mjs "$app" "$root/QA" "$version" fresh --check-views
previous=$(readlink -f "$app")
"$install"
test "$(readlink -f "$app")" != "$previous"
node scripts/smoke-desktop.mjs "$app" "$root/QA" "$version" restart --check-views

# Test AppImage metadata and its real entry point without requiring a FUSE mount on CI.
image="$PWD/out/make/appimage/linux/x64/hulldown-linux-x64-$version.AppImage"
test -x "$image"
(
  cd "$root"
  "$image" --appimage-extract >/dev/null
  desktop-file-validate squashfs-root/hulldown.desktop
  grep -Fxq "X-AppImage-Version=$version" squashfs-root/hulldown.desktop
  cmp squashfs-root/hulldown.png "$XDG_DATA_HOME/icons/hicolor/256x256/apps/hulldown.png"
  cmp squashfs-root/resources/app.asar "$XDG_DATA_HOME/hulldown-desktop/current/resources/app.asar"
)
export APPIMAGE_EXTRACT_AND_RUN=1
node scripts/smoke-desktop.mjs "$image" "$root/AppImage QA" "$version" fresh --check-views
node scripts/smoke-desktop.mjs "$image" "$root/AppImage QA" "$version" restart --check-views
