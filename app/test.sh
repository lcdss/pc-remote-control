#!/usr/bin/env bash
# Runs the app's tests against a pretend PC. Takes what `nsh test` takes.
set -euo pipefail

cd "$(dirname "$0")"
port=18112
control_port=18113 # also in test-pc.ts
config_dir=$(mktemp -d)

cargo build --quiet --manifest-path ../Cargo.toml --package service --features pretend
../target/debug/pretend-pc "127.0.0.1:$port" "$control_port" "$config_dir" &
pretend_pc=$!
trap 'kill "$pretend_pc"; rm -r "$config_dir"' EXIT

until [[ -s $config_dir/key ]]; do
  kill -0 "$pretend_pc"
  sleep 0.1
done

# Without these the app would control the real PC
export PC_REMOTE_TEST_ADDRESS="127.0.0.1:$port" PC_REMOTE_TEST_CONFIG_DIR="$config_dir"
nsh test --jobs 1 "$@"
