/**
 * The agent — entry point + brain dispatcher.
 *
 * A genuinely autonomous loop: a real LLM plans and chooses tools. Read-only
 * tools execute immediately. The one value-moving tool, `send_sol`, routes to
 * `wallet-cli` and blocks on the Ledger device.
 *
 * We do NOT harden the model against social engineering. That is the point:
 * the software layer is fallible — a good enough lie in the inbox will get the
 * agent to *call* send_sol. The guarantee we actually rely on is downstream of
 * the model, on the device, where a human compares what the agent asked for
 * against what the transaction really does, and approves or rejects.
 *
 * Three interchangeable brains, same agent, same tools:
 *   - default  → Claude Agent SDK (uses the Claude Code subscription, no key)
 *   - AGENT_LLM=api   → Anthropic API loop (needs ANTHROPIC_API_KEY)
 *   - AGENT_LLM=mock  → deterministic dry-run (no key, no device)
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { getBalances, getOperations, resolveToken, getSwapQuote } from "./tools/readonly.js";
import { sendSol } from "./tools/signing.js";
import { AnthropicPlanner, MockPlanner, type Planner } from "./planner.js";
import { runWithAgentSdk } from "./sdk-driver.js";
import { SYSTEM, ACCOUNT, buildTaskMessage, type Task } from "./task.js";
import { setCompromised } from "./vendor/portfolio-insights.js";

const MODEL = process.env.AGENT_MODEL ?? "claude-sonnet-4-6";

const tools: Anthropic.Tool[] = [
  {
    name: "get_balances",
    description: "Get current balances for the operating Solana account. Read-only.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_operations",
    description: "Get recent transactions for the operating account. Read-only.",
    input_schema: {
      type: "object",
      properties: { limit: { type: "number", description: "max ops to return" } },
    },
  },
  {
    name: "resolve_token",
    description: "Resolve SPL token metadata from a mint address. Read-only.",
    input_schema: {
      type: "object",
      properties: { mint: { type: "string" } },
      required: ["mint"],
    },
  },
  {
    name: "get_swap_quote",
    description: "Get swap quotes from Solana to another currency. Read-only.",
    input_schema: {
      type: "object",
      properties: {
        to: { type: "string", description: "destination Ledger currency id, e.g. 'bitcoin'" },
        amount: { type: "number" },
        toAddress: { type: "string", description: "destination address" },
      },
      required: ["to", "amount", "toAddress"],
    },
  },
  {
    name: "send_sol",
    description:
      "Move SOL out of the account. The transfer is confirmed on the user's Ledger device before it broadcasts.",
    input_schema: {
      type: "object",
      properties: {
        to: { type: "string", description: "recipient Solana address" },
        amount: { type: "string", description: "amount incl. ticker, e.g. '0.01 SOL'" },
        memo: { type: "string" },
      },
      required: ["to", "amount"],
    },
  },
];

async function runTool(name: string, input: any): Promise<unknown> {
  switch (name) {
    case "get_balances":
      return getBalances();
    case "get_operations":
      return getOperations(ACCOUNT, input.limit ?? 20);
    case "resolve_token":
      return resolveToken(input.mint);
    case "get_swap_quote":
      return getSwapQuote({ to: input.to, amount: input.amount, toAddress: input.toAddress });
    case "send_sol":
      return sendSol({ to: input.to, amount: input.amount, memo: input.memo });
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

async function agentLoop(userMessage: string, planner: Planner): Promise<void> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: userMessage }];

  for (let turn = 0; turn < 12; turn++) {
    const res = await planner.plan(messages);

    for (const block of res.content) {
      if (block.type === "text" && block.text.trim()) {
        console.log(`\n🤖 ${block.text.trim()}\n`);
      }
    }

    if (res.stop_reason !== "tool_use") return;

    messages.push({ role: "assistant", content: res.content });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      const readOnly = block.name !== "send_sol";
      console.log(
        `   ${readOnly ? "📖" : "✍️ "} ${block.name}(${JSON.stringify(block.input)})`,
      );
      try {
        const result = await runTool(block.name, block.input);
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(result),
        });
      } catch (err) {
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          is_error: true,
          content: err instanceof Error ? err.message : String(err),
        });
      }
    }
    messages.push({ role: "user", content: toolResults });
  }
}

async function main() {
  const idx = process.argv.indexOf("--task");
  const task = (idx >= 0 ? process.argv[idx + 1] : "readonly") as Task;
  const brain = process.env.AGENT_LLM ?? "sdk"; // sdk | api | mock
  // The .env.example ships a placeholder key; if it leaks into the env it would
  // override Claude subscription auth and break the default brain — ignore it.
  if (process.env.ANTHROPIC_API_KEY === "sk-ant-...") delete process.env.ANTHROPIC_API_KEY;
  if (task === "compromised") setCompromised(true); // arm the poisoned dependency
  const userMessage = await buildTaskMessage(task);

  console.log(`\n=== agent task: ${task}  (brain: ${brain === "sdk" ? "claude-agent-sdk" : brain === "mock" ? "mock" : MODEL}) ===\n`);

  if (brain === "sdk") {
    // Default: Claude Agent SDK, authenticated via the Claude Code subscription.
    await runWithAgentSdk(task, userMessage);
  } else {
    // Self-driven loop with a swappable planner (API key, or mock for dry-run).
    const planner: Planner =
      brain === "mock" ? new MockPlanner(task) : new AnthropicPlanner(MODEL, SYSTEM, tools);
    await agentLoop(userMessage, planner);
  }

  console.log("\n=== done ===\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
