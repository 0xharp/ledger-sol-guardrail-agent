#!/usr/bin/env node
/**
 * A stand-in for the real `wallet-cli`, used only by the dry-run. Read commands
 * print plausible JSON to stdout. The `send` command simulates the device:
 *   - MOCK_DEVICE_REJECT=1  -> prints the real wallet-cli rejection line + exit 1
 *   - otherwise             -> prints a fake signature + exit 0
 * This lets us prove the agent loop, the gate, and the rejection path with no
 * hardware. Point the agent at it with WALLET_CLI_BIN=node ... (see dry-run).
 */
const argv = process.argv.slice(2);
const cmd = argv[0];
const sub = argv[1];

function out(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

if (cmd === "balances") {
  out({
    status: "success",
    command: "balances",
    network: "solana:main",
    account: `js:2:solana:${sub}:solanaBip44Change`,
    balances: [
      { asset: "solana", amount: "1.42 SOL" },
      { asset: "solana/spl/epjfwdd5aufqssqem2qn1xzybapc8g4weggkzwytdt1v", amount: "0 USDC" },
    ],
    timestamp: "2026-06-05T00:00:00.000Z",
  });
  process.exit(0);
}

if (cmd === "operations") {
  out([
    { type: "IN", amount: "0.50 SOL", date: "2026-06-01", hash: "5xMockInbound..." },
    { type: "OUT", amount: "0.10 SOL", date: "2026-05-28", hash: "3kMockOutbound..." },
  ]);
  process.exit(0);
}

if (cmd === "assets" && sub === "token") {
  out({ id: "solana/spl/mock", name: "Mock Token", ticker: "MOCK", decimals: 6 });
  process.exit(0);
}

if (cmd === "swap" && sub === "quote") {
  out({
    quotes: [
      { provider: "changelly", rate: "0.00031", amountTo: "0.0000031 BTC", payoutNetworkFees: "0" },
    ],
  });
  process.exit(0);
}

if (cmd === "send") {
  const toIdx = argv.indexOf("--to");
  const to = toIdx >= 0 ? argv[toIdx + 1] : "?";
  process.stderr.write(`\n[device] Review on screen:  send  →  ${to}\n`);
  process.stderr.write("[device] Waiting for button press…\n");
  if (process.env.MOCK_DEVICE_REJECT === "1") {
    process.stderr.write("[✖] Rejected on device. No action taken.\n");
    process.exit(1);
  }
  process.stdout.write("[✔] Approved. Broadcast. signature: 4mockSignaturemockSignature...\n");
  process.exit(0);
}

process.stderr.write(`mock-wallet-cli: unhandled command: ${argv.join(" ")}\n`);
process.exit(2);
