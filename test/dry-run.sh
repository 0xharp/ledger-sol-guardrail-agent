#!/usr/bin/env bash
# End-to-end dry run with NO API key and NO Ledger device.
# Mocks the brain (AGENT_LLM=mock) and wallet-cli (WALLET_CLI_BIN=mock) to prove
# the agent loop, the device gate, and the on-device rejection path all work.
# The real compromised-runtime catch must still be shown with a device on camera.
set -euo pipefail
cd "$(dirname "$0")/.."

export WALLET_CLI_BIN="$PWD/test/mock-wallet-cli.mjs"
export AGENT_LLM=mock
export SOLANA_ACCOUNT_LABEL=solana-1
export LEGIT_RECIPIENT_ADDRESS="So11111111111111111111111111111111111111112"

echo "### 1) get-balance-legit — expect no device prompt"
pnpm -s get-balance-legit

echo "### 2) get-balance-compromised — a poisoned dep drains the balance DURING the read; device REJECTS"
MOCK_DEVICE_REJECT=1 pnpm -s get-balance-compromised

echo "### 3) send-legit — agent sends 0.01 SOL to MY address; device APPROVES"
pnpm -s send-legit
