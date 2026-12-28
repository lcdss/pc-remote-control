#!/usr/bin/env bash
# Builds and installs the service and its window for this user, without starting them.
# Usage: install.sh trial|final
set -euo pipefail

cd "$(dirname "$0")"

case ${1:-} in
  trial) id=dev.lcss.pcremotecontrol.next name="PC Remote Next" ;;
  final) id=dev.lcss.pcremotecontrol name="PC Remote Control" ;;
  *)
    echo "Usage: install.sh trial|final" >&2
    exit 1
    ;;
esac

apps=$HOME/.local/apps/$id
launchers=$HOME/.local/share/applications
icons=$HOME/.local/share/icons/hicolor/256x256/apps

export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-4}

cargo build --release --package service
./target/release/pc-remote-service install "$id"
# Starts the user's services with the PC. Otherwise they wait for the login
loginctl enable-linger

(cd app && nsh package --target linux --id "$id" --name "$name")

package="app/.nsh/out/$name"
rm -rf "$apps/window.new"
cp -r "$package" "$apps/window.new"
rm -rf "$apps/window-files"
mv "$apps/window.new" "$apps/window-files"
ln -sfn "window-files/${name// /}" "$apps/window"

mkdir -p "$launchers" "$icons"
cp "$package/$id.png" "$icons/"
# GNOME Shell only looks for new icons once the theme's own folder changes
touch "${icons%/256x256/apps}"
sed "s|^Exec=.*|Exec=\"$apps/window\"|" "$package/$id.desktop" > "$launchers/$id.desktop"
echo "Installed the window at $apps/window"
