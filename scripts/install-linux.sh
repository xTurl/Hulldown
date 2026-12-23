#!/usr/bin/env bash
# Per-user installation. Never touch the Electron profile or the replay folder.
set -euo pipefail
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
dest="$data/hulldown-desktop"
entries="$data/applications"
icons="$data/icons/hicolor/256x256/apps"
if [[ $data != /* || $data == *$'\n'* || $data == *$'\r'* ]]; then
  echo 'Use an absolute XDG_DATA_HOME without line breaks.' >&2
  exit 1
fi
if [[ ! -x "$src/hulldown" || ! -f "$src/resources/app.asar" ||
      ! -f "$src/resources/node_modules/better-sqlite3/build/Release/better_sqlite3.node" ]]; then
  echo 'Extract the entire Hulldown ZIP before installing.' >&2
  exit 1
fi
mkdir -p "$dest" "$entries" "$icons"
if [[ -e "$dest/current" && ! -L "$dest/current" ]]; then
  echo "Existing directory in the way: $dest/current" >&2
  exit 1
fi
# Copy to a new directory so an interrupted extraction cannot corrupt a running install.
stage=$(mktemp -d "$dest/build.XXXXXXXX")
previous=$(readlink "$dest/current" || true)
cp -a -- "$src/." "$stage/"
install -m 644 "$stage/hulldown.png" "$icons/hulldown.png"
# Escape the quoted desktop Exec argument, including literal percent field codes.
binary="$dest/current/hulldown"
binary=${binary//\\/\\\\\\\\}
binary=${binary//\"/\\\\\"}
binary=${binary//\$/\\\\\$}
binary=${binary//\`/\\\\\`}
binary=${binary//%/%%}
entry=$(mktemp "$entries/.hulldown.XXXXXXXX")
cat > "$entry" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Hulldown
Comment=Review World of Tanks replays and track your sessions
Exec="$binary"
Icon=hulldown
Terminal=false
Categories=Game;
StartupWMClass=hulldown
DESKTOP
chmod 644 "$entry"
ln -s -- "${stage##*/}" "$stage.link"
mv -Tf -- "$stage.link" "$dest/current"
mv -Tf -- "$entry" "$entries/hulldown.desktop"
echo "Installed Hulldown. Open it from your application menu or run $dest/current/hulldown"
if [[ -n $previous ]]; then
  echo "Previous files retained in $dest/$previous. Close the older app before removing them."
fi
