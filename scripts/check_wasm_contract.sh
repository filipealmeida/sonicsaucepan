#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
wasm-pack build crates/ss_wasm --target nodejs --dev --out-dir "$PWD/target/wasm-contract"
node --test contracts/wasm_interval_test.cjs
