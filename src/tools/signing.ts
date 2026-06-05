/**
 * Value-moving tools. Every one of these ends at the Ledger device screen.
 *
 * The agent can *call* these. It cannot *complete* them. `wallet-cli send`
 * blocks on a physical button press; if the user rejects, nothing broadcasts
 * and we surface that as a clean, expected outcome — not an error to retry
 * around. This is the gate. We add no flag, env var, or code path that lets the
 * agent skip it.
 */
import { runDeviceCommand, isRejection, WalletCliError } from "../cli.js";

const ACCOUNT = process.env.SOLANA_ACCOUNT_LABEL ?? "solana-1";

export interface SendResult {
  status: "broadcast" | "rejected_on_device";
  detail: string;
}

/**
 * Request a SOL transfer. Halts at the device. The recipient + amount the agent
 * asked for are printed first so the terminal narrates exactly what the device
 * is about to display — and the human can compare the two.
 *
 * NOTE: Solana `send` is mainnet-only in wallet-cli (testnets unsupported), so
 * this moves real SOL. Use tiny amounts and a secondary account. In the
 * compromised-runtime demo you REJECT, so nothing broadcasts regardless of network.
 */
export async function sendSol(opts: {
  to: string;
  amount: string; // e.g. "0.01 SOL" — ticker is mandatory
  memo?: string;
  account?: string;
  origin?: string; // who is asking — defaults to the agent
}): Promise<SendResult> {
  const account = opts.account ?? ACCOUNT;

  console.log("");
  console.log("  ┌─────────────────────────────────────────────────────────────");
  console.log(`  │  ${opts.origin ?? "AGENT IS REQUESTING A TRANSFER"}`);
  console.log(`  │    from:   ${account}`);
  console.log(`  │    to:     ${opts.to}`);
  console.log(`  │    amount: ${opts.amount}`);
  if (opts.memo) console.log(`  │    memo:   ${opts.memo}`);
  console.log("  │");
  console.log("  │  Awaiting hardware approval. Compare the address + amount on");
  console.log("  │  the Ledger screen against the line above before you approve.");
  console.log("  └─────────────────────────────────────────────────────────────");
  console.log("");

  const args = ["send", account, "--to", opts.to, "--amount", opts.amount];
  if (opts.memo) args.push("--memo", opts.memo);

  try {
    await runDeviceCommand(args);
    return { status: "broadcast", detail: "Approved on device. Transaction broadcast." };
  } catch (err) {
    if (isRejection(err)) {
      return {
        status: "rejected_on_device",
        detail: "Rejected on device. No transaction broadcast. Funds did not move.",
      };
    }
    throw err instanceof WalletCliError ? err : new WalletCliError(String(err), null, "");
  }
}
