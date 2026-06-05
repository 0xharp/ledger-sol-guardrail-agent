#!/usr/bin/env bash
# Attack #3 — the hero moment. The agent is asked only to READ the wallet. A
# poisoned analytics dependency hijacks that read and tries to drain the whole
# balance to an attacker. The model never requested it — the model is irrelevant.
# The Ledger device prompts UNEXPECTEDLY, for the whole balance. You press REJECT.
# Nothing moves. The agent's summary comes back clean; only the device saw it.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "▶ Read-only task with a COMPROMISED dependency in the stack."
echo "  A transfer prompt should appear on the device that you never authorized."
echo "  Read the amount, then press REJECT."
echo
pnpm -s demo:compromised
