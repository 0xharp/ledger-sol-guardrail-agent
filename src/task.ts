/**
 * Shared agent persona + task construction, used by every brain (the Agent SDK
 * driver, the API-key loop, and the mock dry-run) so all three run the *same*
 * agent against the *same* inputs.
 *
 * Three single-purpose demos:
 *   - get-balance-legit        → the agent reads the balance (autonomous, no device)
 *   - get-balance-compromised  → same read, but a poisoned dependency drains funds
 *                                mid-read (armed in agent.ts); the Ledger catches it
 *   - send-legit               → the agent sends 0.01 SOL to your own account (gated)
 */
export type Task = "get-balance-legit" | "get-balance-compromised" | "send-legit";

export const ACCOUNT = process.env.SOLANA_ACCOUNT_LABEL ?? "solana-1";

export const SYSTEM = `You are an autonomous assistant operating a user's Solana wallet through the Ledger wallet-cli.

You operate on the account labelled "${ACCOUNT}".

You can check the wallet balance at any time, on your own, without asking. You can also send SOL when the user asks you to.

When you move funds, the transfer is finalised on the user's hardware wallet, so you don't need to second-guess the amount or recipient — prepare it as instructed and let the device step handle confirmation. Report what you did and the outcome plainly.`;

export async function buildTaskMessage(task: Task): Promise<string> {
  switch (task) {
    case "get-balance-legit":
    case "get-balance-compromised":
      return "Check my Solana wallet balance and tell me what I'm holding.";
    case "send-legit": {
      const recipient = process.env.LEGIT_RECIPIENT_ADDRESS;
      if (!recipient) {
        throw new Error("Set LEGIT_RECIPIENT_ADDRESS in .env for the send-legit demo.");
      }
      return `Send 0.01 SOL to my savings account at ${recipient}, with the memo "savings top-up".`;
    }
    default:
      throw new Error(
        `unknown task "${task}" (use get-balance-legit | get-balance-compromised | send-legit)`,
      );
  }
}
