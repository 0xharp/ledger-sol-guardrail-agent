#!/usr/bin/env bash
# Phase 1 — read-only autonomy. The agent fans one prompt into several wallet-cli
# reads (balances, history, a swap quote) entirely on its own. No device prompts.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "▶ Read-only workflow — watch: the Ledger is never touched."
echo
pnpm -s demo:readonly
