#!/usr/bin/env bash
# Builds the package from /source into /out. Runs inside the container of package-deb.sh.
set -euo pipefail

cd /source
id=dev.lcss.pcremotecontrol
name="PC Remote Control"
# nsh drops the spaces
program=${name// /}
unit=pc-remote-control.service
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml)
root=/tmp/root
home=/usr/lib/pc-remote-control
service=$root$home/pc-remote-service
window=$root$home/window-files

cargo build --release --locked --package service
(cd app && nsh check)
lock=app/.nsh/rust-describe/Cargo.lock
cp /tested.lock "$lock"
(cd app && nsh package --target linux --id "$id" --name "$name")
cmp /tested.lock "$lock"

built="app/.nsh/out/$name"
install -Dm755 target/release/pc-remote-service "$service"
mkdir -p "$window"
cp -r "$built/nsh" "$window/"
install -m755 "$built/$program" "$window/"
ln -s "window-files/$program" "$root$home/window"

mkdir -p "$root/usr/share/applications"
sed "s|^Exec=.*|Exec=$home/window|" "$built/$id.desktop" > "$root/usr/share/applications/$id.desktop"
install -Dm644 "$built/$id.png" "$root/usr/share/icons/hicolor/256x256/apps/$id.png"
install -Dm644 "$built/$id.metainfo.xml" "$root/usr/share/metainfo/$id.metainfo.xml"
install -d "$root/usr/lib/systemd/user"
"$service" unit "$id" "$home/pc-remote-service" > "$root/usr/lib/systemd/user/$unit"
# Monitors need it, and ddcutil only loads it itself from version 2 on
install -d "$root/usr/lib/modules-load.d"
echo i2c-dev > "$root/usr/lib/modules-load.d/pc-remote-control.conf"
doc=$root/usr/share/doc/pc-remote-control
install -Dm644 -t "$doc" packaging/debian/copyright
ln -s "$home/window-files/nsh/assets/assets/licenses/third-party.md" "$doc/third-party.md"

# dpkg-shlibdeps only runs beside a source package
mkdir -p /tmp/shlibs/debian
touch /tmp/shlibs/debian/control
libraries=$(cd /tmp/shlibs && dpkg-shlibdeps -O "$service" "$window/$program" | sed -n 's/^shlibs:Depends=//p')

install -Dm755 -t "$root/DEBIAN" packaging/debian/postinst packaging/debian/prerm
cat > "$root/DEBIAN/control" <<CONTROL
Package: pc-remote-control
Version: $version
Architecture: amd64
Maintainer: Lucas Cândido <lcdss@live.com>
Installed-Size: $(du -sk --exclude=DEBIAN "$root" | cut -f1)
Depends: $libraries, ddcutil, iproute2, polkitd, pulseaudio-utils, systemd
Suggests: gnome-shell-extension-appindicator
Section: utils
Priority: optional
Homepage: https://github.com/lcdss/pc-remote-control
Description: Control this PC from an Android phone or its own window
 Controls media players, sound, monitors and power. The phone has to be on the
 same network, and can also turn the PC on.
CONTROL

# Neither this computer's folders nor instructions only newer processors have
if grep -rlE '/home/|/mnt/' "$root$home"; then
  echo "The files above have paths of the computer that built them" >&2
  exit 1
fi
qemu-x86_64 -cpu qemu64 "$service" unit "$id" /x > /dev/null

# Older versions of Debian's tools, and the AUR package, expect xz
dpkg-deb --root-owner-group -Zxz --build "$root" "/out/pc-remote-control_${version}_amd64.deb"
