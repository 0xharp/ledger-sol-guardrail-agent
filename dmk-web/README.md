# dmk-web — the Ledger gate, in a browser

The same hardware approval as the Wallet CLI, embedded directly in a web app via
the **Device Management Kit (DMK)** over **WebHID**. Connect a Ledger, derive a
Solana address (shown on the device), and sign a transfer — the app only ever
gets a signature after you physically approve. This is the "drop the primitive
into any app" proof, with a screen instead of a terminal.

## Run it

WebHID is **Chromium-only** (Chrome / Edge / Brave) and needs a secure context
(`localhost` counts).

```bash
pnpm install
pnpm dev            # Vite serves on http://localhost:5173
```

Then in **Chrome/Edge** open **http://localhost:5173**, with the Ledger plugged
in, unlocked, and the **Solana app open**.

1. **Connect Ledger** → the browser shows a device picker; choose your Ledger.
2. **Derive Solana address** → the address appears on the device screen; verify
   and confirm. It shows in the page too.
3. **Sign a transfer** → the device prompts to review and approve a 0.0001 SOL
   self-transfer. Approve → a signature appears. Reject → "rejected on device, no
   signature". (It signs only; it does not broadcast.)

### Running the dev server from WSL

Run `pnpm dev` inside WSL and open **http://localhost:5173 in your Windows
browser** — WSL2 forwards `localhost`, and WebHID talks to the Ledger plugged
into Windows. No `usbipd` needed for this demo. (If `localhost` doesn't resolve,
use the WSL IP from `hostname -I`.)

## Why it exists

It proves the Ledger hardware gate is an **embeddable primitive**, not something
locked inside the pre-built Wallet CLI — an agent-builder can drop the same
DMK signing flow straight into their own app. The integration itself was written
by an AI agent (Claude Code) reading Ledger's agent-readable **DMK Skills**.
