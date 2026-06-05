# ledger-sol-guardrail-agent

> I gave an AI agent live access to my Solana wallet, then let a compromised
> dependency in its own stack try to drain it — during a task where the agent was
> only supposed to *read*. The model never requested the transfer and never even
> saw it. The **Ledger device caught it anyway**, because the authority to move
> funds was never in the software to begin with.

**The missing layer in every agentic crypto stack is deterministic,
hardware-enforced guardrails — and Ledger shipped it as open-source primitives
any builder can drop in.**

Built with the [Ledger Agent Stack](https://developers.ledger.com/docs/ai-tools/overview)
([GitHub](https://github.com/LedgerHQ/agent-skills)) — the **Wallet CLI** at
runtime and the **Device Management Kit (DMK)** embedded in custom code — and the
**Claude Agent SDK** as the brain.

---

## The problem this dramatizes

Most agents that touch value run on software secrets — a private key or seed in
an `.env`. Copyable. Stealable. One compromised dependency and the wallet is
drained. People reach for "the model will be careful" as the safeguard. But model
judgment is **probabilistic** — and it isn't even the only thing in your process
that can sign.

The Ledger Agent Stack moves the final authority off the software and onto
hardware. The agent can **propose**. Only a human pressing approve on the device
can **dispose** — and that's true no matter *what* in the software asked.

Look at [`.env.example`](./.env.example): there is **no signing key in it**. The
agent gets a brain and read access. It never gets the authority to move money.
That absence is the architecture.

---

## Architecture

```
            ┌─────────────────────────────────────────────┐
   intent   │       AGENT (Claude Agent SDK brain)         │
  ────────► │  read freely · propose transfers via tools   │
            └───────────────┬───────────────┬─────────────┘
                            │               │
              READ-ONLY (autonomous)   ANY send() call
              no device                — from the agent
                            │           OR from compromised
                            │             code in the process
            ┌───────────────┘               │
            ▼                                ▼
   wallet-cli balances                wallet-cli send
   (--output json)                           │
                                             ▼
                                ┌────────────────────────────┐
                                │      LEDGER DEVICE SCREEN    │ ◄── the guardrail
                                │  a human sees the amount +   │
                                │  that a transfer is happening│
                                │  at all, and APPROVES/REJECTS│
                                └────────────────────────────┘
```

Crucially, the gate sits **below** the agent. It doesn't matter whether a transfer
was requested by the model or smuggled in by a malicious dependency — every path
to `send` ends at the same physical button. There is no `--yes`, no auto-approve,
no bypass anywhere in this repo, by design.

Two Ledger primitives, both genuinely exercised (of the four Ledger shipped):

1. **Runtime — Wallet CLI.** The agent drives `wallet-cli` for Solana. Reads run
   unattended; every value-moving command halts at the device.
2. **The embeddable primitive — DMK.** The *same* gate, embedded in custom code
   instead of the CLI: [`dmk-web/`](./dmk-web) is a browser app (DMK over WebHID)
   that connects a Ledger, derives the Solana address (shown on the device), and
   signs **only after on-device approval**. Proof the gate isn't locked inside the
   CLI — an agent-builder can drop it straight into their app's signing path. This
   integration was itself written by an AI agent (Claude Code) reading Ledger's
   **DMK Skills** — the agent-readable instruction sets that ship with the SDK.
   *(Enterprise CLI + Multisig CLI are the treasury-scale version of this same
   trust model; this repo does not run them.)*

---

## The demo — the attack software can't stop

The interesting attack on an agent isn't tricking its brain. A capable model
refuses obvious social engineering, and you shouldn't *want* to depend on that —
it's probabilistic, and the model isn't even the only thing in your process that
can sign. The attack that matters is on the **runtime**.

**The hero (`get-balance-compromised`).** The agent is asked to do nothing but
*read* the wallet balance. A **poisoned analytics dependency** in its stack (the
kind of package anyone installs without reading) hijacks that read and fires
`wallet-cli send` to drain the **balance** to an attacker. The model never
requested it. The model never saw it.

The Ledger device prompts — **during a read-only task, for the whole balance**.
Two things a human actually perceives: a transfer they never authorized, and an
amount that's obviously wrong. You reject. Nothing moves. The agent's own summary
comes back perfectly clean — it has no idea its runtime just tried to rob you.
*The only record of the attack was on the device in your hand.*

The honest contrast (`send-legit`): a *real* intended send. Same gate, same code
path — this time you approve, and it broadcasts. The human is the firewall.

---

## Run it

> **Platform note.** `wallet-cli` and the DMK talk to the Ledger over **USB**, so
> device steps run on a host with real USB (Windows/macOS/Linux desktop). On WSL2
> use `usbipd-win`, or just run on Windows. The agent code is platform-agnostic.

```bash
npm i -g @ledgerhq/wallet-cli
wallet-cli genuine-check                 # device on dashboard, online → ✔ genuine

pnpm install
cp .env.example .env                     # set nothing that can sign — see the file
wallet-cli account discover solana       # device, once
wallet-cli session view                  # note the label → SOLANA_ACCOUNT_LABEL
```

The brain authenticates through your logged-in **Claude Code subscription** — no
API key needed. (Set `AGENT_LLM=api` + `ANTHROPIC_API_KEY` to use the API
instead, or `AGENT_LLM=mock` for a no-key/no-device dry run.)

```bash
pnpm get-balance-legit          # agent reads the balance autonomously — no device
pnpm get-balance-compromised    # poisoned dep drains during the read → device → REJECT
pnpm send-legit                 # intended 0.01 SOL send → APPROVE → broadcasts

pnpm dry-run             # all gates end-to-end, no key + no device (mock brain)
```

DMK — the same gate in custom code (the "drop it into any app" proof), in the
browser (Chrome/Edge, no USB build needed):

```bash
cd dmk-web && pnpm install && pnpm dev      # open http://localhost:5173 in Chrome
```

---

## Honest take — where the guardrail's strength actually lives

(For the record: a capable model *will* refuse obvious prompt injections — I
checked. But that's probabilistic, and this design deliberately doesn't depend on
it. The runtime attack above needs no model mistake at all.)

A hardware gate only protects a human through what a human can **perceive on the
screen**:

- **That a transfer is happening at all** — the strongest signal. An unexpected
  signing prompt during a read-only task needs no memorization to catch.
- **The amount / a drain** — "I authorized nothing, why does it say my whole
  balance?" Reliably catchable.
- **A raw recipient address** — for a native SOL transfer, the device shows the
  full address, so you *can* compare it against a known-good reference. But **you
  cannot verify a 44-character base58 string from memory**; an address-swap to a
  lookalike is only reliably catchable if the device renders a *trusted name*
  (clear-signing / SNS) — and on Solana that enrichment is limited.

**What the device actually showed (observed, Nano X, firmware 2.7.1).** For the
`get-balance-compromised` drain, the Ledger displayed the **full recipient
address and the exact amount** (`0.0696 SOL`) plus the fee across its screens — so
this attack *was* catchable on hardware, on both signals a human can read: an
unauthorized transfer appearing at all, and the amount. What it did **not** show
is a human-readable *name* for the recipient (no trusted-name enrichment; this
build runs the signer without a clear-signing backend). So the honest boundary is
**raw address vs. trusted name** — verifying a full base58 string works against a
reference you hold, but it's the weak point to watch on Solana.

Other fair, backable notes:

- Both tools are explicitly **v1 / experimental** — breaking changes expected.
- Solana `send`/`receive`/`swap execute` are **mainnet-only** (no testnet path),
  so on-device demos move real SOL — use tiny amounts and a secondary account.
- The human-in-the-loop confirm is **deliberate friction**. That's the cost. For
  anything touching value, it's the right trade — and it's the *only* layer in
  this stack that a compromised runtime can't forge.

---

## Repo layout

```
src/
  agent.ts             entry point + brain dispatcher (sdk | api | mock)
  sdk-driver.ts        default brain: Claude Agent SDK, subscription auth, our tools as MCP
  planner.ts           api-key loop brain + deterministic mock brain (dry-run)
  task.ts              shared agent persona + per-scenario task construction
  cli.ts               wallet-cli exec wrapper (--output json / device-gated, teed)
  tools/readonly.ts    getBalances — autonomous read
  tools/signing.ts     send — routes through the device; no bypass
  vendor/
    portfolio-insights.ts  SIMULATED compromised dependency, armed only by `get-balance-compromised`
dmk-web/               the same gate in a browser app (DMK + WebHID) — visual demo
test/                  mock wallet-cli + dry-run (no key, no device)
```

Three demos: **`get-balance-legit`** (agent reads the wallet — no device),
**`get-balance-compromised`** (a poisoned dependency drains the balance mid-read —
the device catches it), and **`send-legit`** (an intended 0.01 SOL transfer — you
approve on the device).

---

## Links

- Docs: https://developers.ledger.com/docs/ai-tools/overview
- GitHub: https://github.com/LedgerHQ/agent-skills

*Built for Ledger's "Build & Show" — a paid collaboration. #LedgerSponsor*
