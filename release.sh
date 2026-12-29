#!/usr/bin/env bash
# Makes a release in two steps, so what gets published is exactly what was tested.
# Usage: release.sh build   checks, tests and builds the last commit into target/package
#        release.sh draft   sends those files to a GitHub draft, which only you can see
set -euo pipefail

cd "$(dirname "$0")"
out=target/package
commit=$(git rev-parse HEAD)
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml)
notes=$(awk -v title="## $version" '$0 == title { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)
files=("pc-remote-control_${version}_amd64.deb" "pc-remote-control-$version-arm64-v8a.apk")

fail() {
  echo "$1" >&2
  exit 1
}

app_field() { python3 -c 'import json, sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }

check() {
  [[ -z $(git status --porcelain) ]] || fail "There are changes that aren't committed"
  [[ $(app_field version < app/nsh.json) == "$version" ]] || fail "app/nsh.json has another version"
  [[ -n $notes ]] || fail "CHANGELOG.md says nothing about $version"

  # Publishing a draft creates its tag on GitHub, not here
  git fetch --quiet --tags origin

  local last last_build=8
  last=$(git tag --list 'v*' --sort=-version:refname | head -1)
  [[ $last != "v$version" ]] || fail "$version was already released"
  [[ -z $last ]] || last_build=$(git show "$last:app/nsh.json" | app_field build)
  (($(app_field build < app/nsh.json) > last_build)) || fail "Android needs a build above $last_build"

  local manifest
  for manifest in Cargo.toml app/ext/pc-link/Cargo.toml; do
    cargo metadata --locked --format-version 1 --manifest-path "$manifest" > /dev/null
  done

  [[ -d app/.nsh/rust-describe ]] || (cd app && nsh check)
  packaging/third-party.py
  git diff --quiet || fail "The third-party licenses changed. Commit them first"
}

check_certificate() {
  local java sdk signer certificate
  java=$(mise where java@temurin-21)
  sdk=${ANDROID_HOME:-$HOME/Android/sdk}
  signer=$(printf '%s\n' "$sdk"/build-tools/*/apksigner | sort -V | tail -1)
  certificate=$(PATH=$java/bin:$PATH "$signer" verify --print-certs "$1" |
    sed -n 's/.*certificate SHA-256 digest: //p')

  # Phones refuse an update signed by anyone else
  [[ $certificate == "$(< packaging/android-certificate.sha256)" ]] || fail "The APK has another signature"
}

check_paths() {
  local found
  found=$(unzip -p "$1" 'lib/*' | grep -caF -e "$HOME" -e "$PWD" || true)
  [[ $found == 0 ]] || fail "The APK has paths of this computer"
}

build() {
  check
  cargo test --workspace
  app/test.sh

  rm -rf "$out"
  ./package-deb.sh
  app/package-android.sh final
  check_certificate "$out/${files[1]}"
  check_paths "$out/${files[1]}"
  [[ -z $(git status --porcelain) && $(git rev-parse HEAD) == "$commit" ]] || fail "Something changed during the build"

  (cd "$out" && sha256sum "${files[@]}" > SHA256SUMS)
  echo "$commit" > "$out/commit"
  echo "Built $version. Test the files in $out, then: ./release.sh draft"
}

draft() {
  [[ $(cat "$out/commit" 2> /dev/null) == "$commit" ]] || fail "Build this commit first"
  (cd "$out" && sha256sum --check --quiet SHA256SUMS)
  ! gh release view "v$version" > /dev/null 2>&1 || fail "GitHub already has $version. Delete it first if it's only a draft"
  git fetch --quiet origin
  git merge-base --is-ancestor "$commit" origin/master || fail "Push master first"

  (cd "$out" && gh release create "v$version" --draft --target "$commit" --title "$version" \
    --notes "$notes" "${files[@]}" SHA256SUMS)
  echo "Publishing the draft on GitHub creates the tag. Never replace a published file: release another version."
}

case ${1:-} in
  build) build ;;
  draft) draft ;;
  *) fail "Usage: release.sh build|draft" ;;
esac
