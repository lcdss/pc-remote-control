#!/usr/bin/env bash
# Builds the package for Debian and Ubuntu, which the AUR one unpacks, from the last commit.
# Goes in a container: programs built here would only run on systems and processors like this one.
set -euo pipefail

cd "$(dirname "$0")"
image=pc-remote-control-deb
nsh=$(readlink -f "$(command -v nsh)")
out=$PWD/target/package
# The versions tested here, or cargo would pick newer ones there
lock=$PWD/app/.nsh/rust-describe/Cargo.lock

podman build --quiet --tag "$image" packaging/debian
mkdir -p "$out"
[[ -f $lock ]] || (cd app && nsh check)

git archive HEAD | podman run --rm --interactive \
  --volume "${nsh%/bin/nsh}:/nsh:ro" \
  --volume "$out:/out" \
  --volume "$lock:/tested.lock:ro" \
  --volume pc-remote-control-cargo:/cargo/registry \
  --volume pc-remote-control-target:/source/target \
  --volume pc-remote-control-nsh:/source/app/.nsh \
  --env CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}" \
  "$image" bash -c 'tar -x -m -C /source && exec bash /source/packaging/debian/build.sh'
