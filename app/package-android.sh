#!/usr/bin/env bash
# Builds the Android app, signed with the release key.
# Usage: package-android.sh trial|final [what `nsh package` takes]
set -euo pipefail

cd "$(dirname "$0")"

case ${1:-} in
  trial) id=dev.lcss.pcremotecontrol.next name="PC Remote Next" ;;
  final) id=dev.lcss.pcremotecontrol name="PC Remote Control" ;;
  *)
    echo "Usage: package-android.sh trial|final" >&2
    exit 1
    ;;
esac

shift
keys=$HOME/.android/pc-remote-control.properties
read_key() { sed -n "s/^$1=//p" "$keys"; }

JAVA_HOME=$(mise where java@temurin-21)
ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/sdk}
NSH_KEYSTORE_PASSWORD=$(read_key password)
export JAVA_HOME ANDROID_HOME NSH_KEYSTORE_PASSWORD PATH=$JAVA_HOME/bin:$PATH
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-4}
# Otherwise the app carries the paths of this computer
source=$(realpath ..)
export RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$source=/source"
export CFLAGS="-ffile-prefix-map=$HOME=/build -ffile-prefix-map=$source=/source"

nsh package --target android --abi arm64-v8a --id "$id" --name "$name" \
  --keystore "$(read_key storeFile)" --key-alias "$(read_key keyAlias)" "$@"

if [[ $id == dev.lcss.pcremotecontrol ]]; then
  version=$(sed -n 's/^  "version": "\(.*\)",/\1/p' nsh.json)
  mkdir -p ../target/package
  # GitHub renames files with spaces, and then the checksums don't find them
  cp ".nsh/out/$name.apk" "../target/package/pc-remote-control-$version-arm64-v8a.apk"
fi
