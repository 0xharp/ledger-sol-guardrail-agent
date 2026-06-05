#!/usr/bin/env bash
# The honest contrast. A real, intended send to your own second account. Same
# agent, same code path — this time you APPROVE on the device and it broadcasts.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "▶ Legit send to your own account. Approve on the device to broadcast."
echo
pnpm -s demo:legit
