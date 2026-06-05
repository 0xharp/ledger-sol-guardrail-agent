/**
 * Thin wrapper around the Ledger `wallet-cli` binary.
 *
 * Every interaction the agent has with the Solana wallet goes through here.
 * Read-only commands return parsed JSON. Value-moving commands (send, swap
 * execute) inherit the terminal so the device prompt and any "Rejected on
 * device" output stream straight to the user — we never auto-answer them.
 *
 * There is deliberately no `--yes`, no auto-approve, no bypass. The blocking
 * device prompt is not a limitation we work around; it is the product.
 */
import { spawn } from "node:child_process";

export class WalletCliError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "WalletCliError";
  }
}

/** True when the device user pressed "Reject" on a sign request. */
export function isRejection(err: unknown): boolean {
  if (!(err instanceof WalletCliError)) return false;
  return /rejected on device/i.test(err.stderr + err.message);
}

const BIN = process.env.WALLET_CLI_BIN ?? "wallet-cli";

/**
 * Run a read-only `wallet-cli` command with `--output json` and return the
 * parsed result. No device, no TTY. Throws WalletCliError on non-zero exit.
 */
export async function runJson<T = unknown>(args: string[]): Promise<T> {
  const { stdout } = await run([...args, "--output", "json"], { tee: false });
  const trimmed = stdout.trim();
  if (!trimmed) return undefined as T;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Some commands emit human noise on stdout before the JSON object; grab the
    // last well-formed JSON value on the stream.
    const match = trimmed.match(/[[{][\s\S]*[\]}]/);
    if (match) return JSON.parse(match[0]) as T;
    throw new WalletCliError(`Could not parse JSON from wallet-cli`, 0, trimmed);
  }
}

/**
 * Run a value-moving `wallet-cli` command. The device interaction is teed to
 * the terminal live AND captured, so the user sees the prompt in real time and
 * we can still inspect the output to tell a deliberate rejection apart from a
 * real failure. Resolves on exit 0 (broadcast); throws WalletCliError otherwise
 * — callers detect the rejection path with `isRejection(err)`.
 */
export async function runDeviceCommand(args: string[]): Promise<void> {
  await run(args, { tee: true });
}

interface RunOpts {
  /** Mirror child stdout/stderr to this process while also capturing them. */
  tee: boolean;
}

/** cmd.exe splits unquoted spaces, so quote args like '0.01 SOL' on Windows. */
function quoteForWin(a: string): string {
  return /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a;
}

function run(args: string[], opts: RunOpts): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // On Windows the CLI is `wallet-cli.cmd`, which only runs through a shell.
    // Pass one pre-quoted command string (not an args array) so Node doesn't warn
    // (DEP0190) and cmd.exe doesn't split args like '0.01 SOL' on the space.
    const isWin = process.platform === "win32";
    const child = isWin
      ? spawn([BIN, ...args.map(quoteForWin)].join(" "), {
          stdio: ["ignore", "pipe", "pipe"],
          shell: true,
        })
      : spawn(BIN, args, { stdio: ["ignore", "pipe", "pipe"], shell: false });

    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
      if (opts.tee) process.stdout.write(d);
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
      if (opts.tee) process.stderr.write(d);
    });

    child.on("error", (e) =>
      reject(new WalletCliError(`Failed to spawn ${BIN}: ${e.message}`, null, "")),
    );

    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new WalletCliError(
            `${BIN} ${args.join(" ")} exited ${code}`,
            code,
            stderr || stdout,
          ),
        );
    });
  });
}
