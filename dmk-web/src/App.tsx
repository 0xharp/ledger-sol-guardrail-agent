/**
 * The DMK gate, in a web app.
 *
 * Three buttons, one point: connect a Ledger over WebHID, derive a Solana
 * address (shown on the device), and sign a transfer — which only ever returns
 * a signature after the user physically approves on the device. Reject, and you
 * get a clean "rejected on device" with no signature. Same primitive as the CLI,
 * embedded straight into app code.
 */
import { useState } from "react";
import {
  DeviceActionStatus,
  UserInteractionRequired,
} from "@ledgerhq/device-management-kit";
import { SignerSolanaBuilder } from "@ledgerhq/device-signer-kit-solana";
import { firstValueFrom } from "rxjs";
import {
  Connection,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { useDmk } from "./dmk.js";

const PATH = "44'/501'/0'/0'"; // Solana community standard
// Public mainnet RPC 403s browser requests; devnet is permissive. We only ever
// sign (never broadcast), so the network is irrelevant — the blockhash just has
// to make the message well-formed.
const RPC = "https://api.devnet.solana.com";
// Valid 32-byte (all-zero) blockhash. If even devnet is blocked, we sign over
// this so the demo never depends on a reachable RPC. We do not broadcast.
const PLACEHOLDER_BLOCKHASH = "11111111111111111111111111111111";

// The Solana signer's context module requires an `originToken` to identify the
// app to Ledger's clear-signing backend — its data source throws on construction
// without one, even just to derive an address. A placeholder satisfies that
// check; the actual metadata fetches are best-effort (wrapped in try/catch) and
// aren't triggered when deriving an address or signing a plain SOL transfer, so
// this is enough to make the demo work. (For production clear-signing enrichment
// you'd use a real token issued by Ledger.)
const ORIGIN_TOKEN = "ledger-sol-guardrail-demo";

function buildSolanaSigner(dmk: ReturnType<typeof useDmk>, sessionId: string) {
  return new SignerSolanaBuilder({ dmk, sessionId, originToken: ORIGIN_TOKEN }).build();
}

const PROMPTS: Record<string, string> = {
  [UserInteractionRequired.UnlockDevice]: "Unlock your Ledger and enter your PIN",
  [UserInteractionRequired.ConfirmOpenApp]: "Confirm opening the Solana app on your Ledger",
  [UserInteractionRequired.VerifyAddress]: "Verify the address on your Ledger screen",
  [UserInteractionRequired.SignTransaction]: "Review and approve the transfer on your Ledger",
};

function isUserRejection(err: any): boolean {
  const code = err?.errorCode ?? err?.originalError?.errorCode;
  return code === "6985" || code === "6982" || code === "5501";
}

export function App() {
  const dmk = useDmk();
  const [sessionId, setSessionId] = useState<string>();
  const [address, setAddress] = useState<string>();
  const [signature, setSignature] = useState<string>();
  const [prompt, setPrompt] = useState<string>();
  const [status, setStatus] = useState<string>("Not connected");
  const [busy, setBusy] = useState(false);

  /** Drive a DMK action observable to completion, surfacing device prompts. */
  function runAction<T>(action: { observable: any; cancel: () => void }): Promise<T> {
    return new Promise((resolve, reject) => {
      action.observable.subscribe({
        next: (s: any) => {
          if (s.status === DeviceActionStatus.Pending) {
            const i = s.intermediateValue?.requiredUserInteraction;
            setPrompt(PROMPTS[i] ?? "Check your Ledger…");
          } else if (s.status === DeviceActionStatus.Completed) {
            setPrompt(undefined);
            resolve(s.output as T);
          } else if (s.status === DeviceActionStatus.Error) {
            setPrompt(undefined);
            reject(s.error);
          } else if (s.status === DeviceActionStatus.Stopped) {
            setPrompt(undefined);
            reject(new Error("Action cancelled on device"));
          }
        },
        error: (e: unknown) => {
          setPrompt(undefined);
          reject(e);
        },
      });
    });
  }

  async function connect() {
    setBusy(true);
    setStatus("Connecting…");
    try {
      const device = await firstValueFrom(dmk.startDiscovering({ transport: "WEB-HID" }));
      const id = await dmk.connect({ device });
      setSessionId(id);
      setStatus("Connected");
    } catch (e) {
      setStatus(`Connect failed: ${msg(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function derive() {
    if (!sessionId) return;
    setBusy(true);
    setSignature(undefined);
    try {
      const signer = buildSolanaSigner(dmk, sessionId);
      const publicKey = await runAction<string>(
        signer.getAddress(PATH, { checkOnDevice: true }),
      );
      setAddress(publicKey);
      setStatus("Address derived + verified on device");
    } catch (e) {
      setStatus(isUserRejection(e) ? "Address check rejected on device" : `Error: ${msg(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function sign() {
    if (!sessionId || !address) return;
    setBusy(true);
    setSignature(undefined);
    setStatus("Building transfer…");
    try {
      const owner = new PublicKey(address);
      let blockhash = PLACEHOLDER_BLOCKHASH;
      try {
        blockhash = (await new Connection(RPC, "confirmed").getLatestBlockhash()).blockhash;
      } catch (e) {
        console.warn("[dmk-web] blockhash RPC blocked; using placeholder (sign-only):", e);
      }
      const message = new TransactionMessage({
        payerKey: owner,
        recentBlockhash: blockhash,
        instructions: [
          SystemProgram.transfer({
            fromPubkey: owner,
            toPubkey: owner, // harmless self-transfer; we sign, we don't broadcast
            lamports: Math.round(0.0001 * LAMPORTS_PER_SOL),
          }),
        ],
      }).compileToV0Message();
      new VersionedTransaction(message); // sanity: message is well-formed

      setStatus("Awaiting approval on device…");
      const signer = buildSolanaSigner(dmk, sessionId);
      const signature = await runAction<Uint8Array>(
        signer.signTransaction(PATH, message.serialize(), { solanaRPCURL: RPC }),
      );
      setSignature(toHex(signature));
      setStatus("Signed — only after on-device approval ✓");
    } catch (e) {
      if (isUserRejection(e)) setStatus("Rejected on device — no signature produced");
      else setStatus(`Error: ${msg(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (sessionId) await dmk.disconnect({ sessionId }).catch(() => {});
    setSessionId(undefined);
    setAddress(undefined);
    setSignature(undefined);
    setStatus("Not connected");
  }

  return (
    <main className="wrap">
      <header>
        <h1>The Ledger gate</h1>
        <p className="sub">
          The same hardware approval as the Wallet CLI — embedded straight into a web app
          with the Device Management Kit. The app proposes. Only the device disposes.
        </p>
      </header>

      <div className={`status ${sessionId ? "on" : ""}`}>{status}</div>
      {prompt && <div className="prompt">⏳ {prompt}</div>}

      <ol className="steps">
        <li>
          <button onClick={connect} disabled={!!sessionId || busy}>
            1 · Connect Ledger
          </button>
        </li>
        <li>
          <button onClick={derive} disabled={!sessionId || busy}>
            2 · Derive Solana address
          </button>
          {address && <code className="out">{address}</code>}
        </li>
        <li>
          <button onClick={sign} disabled={!address || busy}>
            3 · Sign a transfer
          </button>
          {signature && <code className="out sig">signature: {signature}</code>}
        </li>
      </ol>

      {sessionId && (
        <button className="ghost" onClick={disconnect} disabled={busy}>
          Disconnect
        </button>
      )}

      <footer>
        No private key in this app. The key never leaves the device. That absence is the point.
      </footer>
    </main>
  );
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
