#!/usr/bin/env bash
# Package the same Electron files as the Linux ZIP. No second application build.
set -euo pipefail
version=$(node -p "require('./package.json').version")
base="hulldown-linux-x64-$version"
zip="out/make/zip/linux/x64/$base.zip"
output="out/make/appimage/linux/x64"
test -f "$zip" || { echo "Missing $zip. Build the Linux ZIP first." >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
dir="$work/hulldown-linux-x64"
unzip -q "$zip" -d "$work" -x hulldown-linux-x64/install.sh
test -x "$dir/hulldown"
test -s "$dir/resources/app.asar"
test -s "$dir/resources/node_modules/better-sqlite3/build/Release/better_sqlite3.node"
cmp assets/icon.png "$dir/hulldown.png"

cat > "$dir/AppRun" <<'RUN'
#!/bin/sh
exec "$APPDIR/hulldown" "$@"
RUN
chmod 755 "$dir/AppRun"
ln -s hulldown.png "$dir/.DirIcon"
cat > "$dir/hulldown.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Hulldown
Comment=Review World of Tanks replays and track your sessions
Exec=hulldown
Icon=hulldown
Terminal=false
Categories=Game;
StartupWMClass=hulldown
X-AppImage-Version=$version
DESKTOP
desktop-file-validate "$dir/hulldown.desktop"

# Pin the tool and runtime separately. appimagetool normally fetches a moving runtime.
fetch() {
  local path=$1 file=$2 digest=$3
  curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 15 --max-time 180 \
    "https://github.com/AppImage/$path" -o "$work/$file"
  (cd "$work" && printf '%s  %s\n' "$digest" "$file" | sha256sum --strict -c -)
}
fetch appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage appimagetool \
  ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
fetch type2-runtime/releases/download/20251108/runtime-x86_64 runtime \
  2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
chmod +x "$work/appimagetool"
ARCH=x86_64 "$work/appimagetool" --appimage-extract-and-run \
  --runtime-file "$work/runtime" "$dir" "$work/$base.AppImage"
mkdir -p "$output"
chmod 755 "$work/$base.AppImage"
mv "$work/$base.AppImage" "$output/"
