#!/usr/bin/env bash
# Runs the app's tests, each file against its own pretend PC. Takes what `nsh test` takes, for one run.
set -euo pipefail

cd "$(dirname "$0")"
port=18112
control_port=18113 # also in test-pc.ts
pc_address=192.168.77.1

run() {
  config_dir=$(mktemp -d)
  ../target/debug/pretend-pc "0.0.0.0:$port" "$control_port" "$config_dir" > /dev/null &
  pretend_pc=$!
  trap 'kill "$pretend_pc"; rm -r "$config_dir"' EXIT

  until [[ -s $config_dir/key ]]; do
    kill -0 "$pretend_pc"
    sleep 0.1
  done

  # Without these the app would control the real PC
  export PC_REMOTE_TEST_ADDRESS="127.0.0.1:$port" PC_REMOTE_TEST_CONFIG_DIR="$config_dir"
  nsh test --jobs 1 "$@"
}

if [[ ${1:-} == --isolated ]]; then
  shift
  ip link set lo up
  ip address add "$pc_address/24" dev lo
  # Waking and finding the PC send to the whole network, which ends here
  ip route add default dev lo src "$pc_address"
  run "$@"
  exit
fi

isolated() {
  # sccache and downloads would wait forever without a network
  RUSTC_WRAPPER='' CARGO_NET_OFFLINE=true unshare --map-root-user --net "$PWD/test.sh" --isolated "$@"
}

[[ -d .nsh/rust ]] || nsh check
cargo fetch --quiet --manifest-path .nsh/rust/Cargo.toml
cargo build --quiet --manifest-path ../Cargo.toml --package service --features pretend

if (($#)); then
  isolated "$@"
  exit
fi

nsh check
outputs=$(mktemp -d)
trap 'rm -r "$outputs"' EXIT
declare -A runs

for file in *.test.tsx; do
  isolated "$file" > "$outputs/$file" 2>&1 &
  runs[$file]=$!
done

status=0

for file in "${!runs[@]}"; do
  wait "${runs[$file]}" || status=1
  cat "$outputs/$file"
done

exit "$status"
