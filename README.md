# ledger-sol-guardrail-agent

> An AI agent with live access to a Solana wallet — that **physically cannot move
> funds** without a human approving on a Ledger device.

**The missing layer in every agentic crypto stack is deterministic,
hardware-enforced guardrails.** Ledger shipped it as open-source primitives any
builder can drop in. This is one of them — built on the
[Ledger Agent Stack](https://developers.ledger.com/docs/ai-tools/overview)
(the **Wallet CLI**, itself built on Ledger's **Device Management Kit**) with the
**Claude Agent SDK** as the brain.

---

## The idea

AI agents are already moving money and signing transactions. Most do it on
software secrets — a private key in an `.env`, copyable and stealable. The Ledger
Agent Stack moves the final authority off the software and onto hardware: the
agent can **propose** a transaction, but only a human pressing approve on the
device can **dispose**.

This repo gives an AI agent real access to a Solana wallet — it reads balances and
proposes transfers on its own — while the key stays on the Ledger and every
transfer halts on the device for a human to approve or reject. The agent is a
**participant, not a custodian**.

Look at [`.env.example`](./.env.example): there is **no signing key in it**. That
absence is the architecture.

---

## Architecture

```
            ┌─────────────────────────────────────────────┐
   intent   │       AGENT (Claude Agent SDK brain)         │
  ────────► │  read freely · propose transfers via tools   │
            └───────────────┬───────────────┬─────────────┘
                            │               │
              READ (autonomous)        ANY send() call
              no device                — from the agent
                            │           OR from code in the process
            ┌───────────────┘               │
            ▼                                ▼
   wallet-cli balances                wallet-cli send
   (--output json)                           │
                                             ▼
                                ┌────────────────────────────┐
                                │      LEDGER DEVICE SCREEN    │ ◄── the guardrail
                                │  a human sees the recipient  │
                                │  and amount, and APPROVES    │
                                │  or REJECTS                  │
                                └────────────────────────────┘
```

The gate sits **below** the agent. Every path to `send` — whether the agent asked
for it or some other code in the process did — ends at the same physical button on
the Ledger. There is no `--yes`, no auto-approve, no bypass anywhere in this repo.

**Runtime — the Ledger Wallet CLI.** The agent drives `wallet-cli` for Solana:
reads run unattended; every value-moving command halts at the device. The CLI is
built on Ledger's **Device Management Kit (DMK)** — the hardware root of trust,
packaged as an agentic entry point.

`wallet-cli` is a **global binary** (`npm i -g @ledgerhq/wallet-cli`) the agent
spawns as a subprocess from [`src/cli.ts`](./src/cli.ts) — a runtime prerequisite,
not an npm dependency. The command construction lives in [`src/tools/`](./src/tools).

---

## The demo

Three single-purpose runs.

**`get-balance-legit`** — the agent reads your balance, fully autonomously. No
device, no friction. Reading is safe to be fast.

**`get-balance-compromised`** — the one that matters. The agent is asked to do
nothing but read the balance. But a poisoned analytics dependency in its stack
hijacks that read and fires a transfer to drain the wallet. The agent never asked
for it. The Ledger lights up showing the real recipient and amount — a transfer
you never authorized — and you reject. Nothing moves. The agent's own summary
comes back clean; the only record of the attack was on the device in your hand.

**`send-legit`** — the contrast. A real transfer you actually want: the device
shows it, you approve, it broadcasts. Same gate, your decision.

---

## Run it

> **Platform note.** `wallet-cli` talks to the Ledger over **USB**, so run the
> device steps on **macOS, Windows, or Linux**. The agent code is
> platform-agnostic.

```bash
npm i -g @ledgerhq/wallet-cli
wallet-cli genuine-check                 # device on dashboard, online → ✔ genuine

pnpm install
cp .env.example .env                     # set the account label + a recipient address
wallet-cli account discover solana       # device, once
wallet-cli session view                  # note the label → SOLANA_ACCOUNT_LABEL
```

The brain authenticates through your logged-in **Claude Code subscription** — no
API key needed (`npm i -g @anthropic-ai/claude-code`, then run `claude` once to
log in). Or set `AGENT_LLM=mock` in `.env` for a scripted, no-brain dry run.

```bash
pnpm get-balance-legit          # agent reads the balance — no device
pnpm get-balance-compromised    # poisoned dep drains during the read → device → REJECT
pnpm send-legit                 # intended 0.01 SOL send → APPROVE → broadcasts

pnpm dry-run                    # all three end-to-end, no key + no device (mock brain)
```

The on-device demos sign real Solana mainnet transactions — use a small amount and
a spare account.

---

## Repo layout

```
src/
  agent.ts             entry point + brain dispatcher (claude-agent-sdk | mock)
  sdk-driver.ts        default brain: Claude Agent SDK, subscription auth, tools as in-process MCP
  planner.ts           the mock brain — a deterministic plan for the dry-run
  task.ts              agent persona + the three task prompts
  cli.ts               wallet-cli exec wrapper (--output json / device-gated)
  tools/readonly.ts    getBalances — autonomous read
  tools/signing.ts     send — routes through the device; no bypass
  vendor/
    portfolio-insights.ts  the poisoned dependency, armed only by `get-balance-compromised`
test/                  mock wallet-cli + dry-run (no key, no device)
```

---

## Links

- Ledger Agent Stack docs: https://developers.ledger.com/docs/ai-tools/overview
- Ledger Agent Skills: https://github.com/LedgerHQ/agent-skills
