#!/usr/bin/env bash
# Builds the Android app, signed with the release key. Takes what `nsh package` takes.
set -euo pipefail

cd "$(dirname "$0")"
keys=$HOME/.android/pc-remote-control.properties
read_key() { sed -n "s/^$1=//p" "$keys"; }

JAVA_HOME=$(mise where java@temurin-21)
ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/sdk}
NSH_KEYSTORE_PASSWORD=$(read_key password)
export JAVA_HOME ANDROID_HOME NSH_KEYSTORE_PASSWORD PATH=$JAVA_HOME/bin:$PATH
export CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS:-4}

nsh package --target android --abi arm64-v8a \
  --keystore "$(read_key storeFile)" --key-alias "$(read_key keyAlias)" "$@"
