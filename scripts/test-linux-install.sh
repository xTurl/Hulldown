#!/usr/bin/env bash
# Check the actual ZIP in a clean, temporary XDG profile, including a second installation.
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
