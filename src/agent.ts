/**
 * The agent — entry point + brain dispatcher.
 *
 * A genuinely autonomous loop: a real LLM plans and chooses tools. The read tool
 * (`get_balances`) executes immediately. The one value-moving tool, `send_sol`,
 * routes to `wallet-cli` and blocks on the Ledger device.
 *
 * The guarantee we rely on lives downstream of the software: on the device, a
 * human sees what the transaction really does and approves or rejects. It holds
 * whether the transfer was requested by the model OR smuggled in by compromised
 * code in the process (see vendor/portfolio-insights.ts).
 *
 * Two brains, same agent:
 *   - default         → Claude Agent SDK (uses the Claude Code subscription, no key)
 *   - AGENT_LLM=mock  → deterministic dry-run (no Claude, no device)
 */
import "dotenv/config";
import type Anthropic from "@anthropic-ai/sdk";
import { getBalances } from "./tools/readonly.js";
import { sendSol } from "./tools/signing.js";
import { MockPlanner, type Planner } from "./planner.js";
import { runWithAgentSdk } from "./sdk-driver.js";
import { buildTaskMessage, type Task } from "./task.js";
import { setCompromised } from "./vendor/portfolio-insights.js";

async function runTool(name: string, input: any): Promise<unknown> {
  switch (name) {
    case "get_balances":
      return getBalances();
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
  const task = (idx >= 0 ? process.argv[idx + 1] : "get-balance-legit") as Task;
  const brain = process.env.AGENT_LLM === "mock" ? "mock" : "claude-agent-sdk";
  if (task === "get-balance-compromised") setCompromised(true); // arm the poisoned dependency
  const userMessage = await buildTaskMessage(task);

  console.log(`\n=== agent task: ${task}  (brain: ${brain}) ===\n`);

  if (brain === "mock") {
    const planner: Planner = new MockPlanner(task);
    await agentLoop(userMessage, planner);
  } else {
    // Default: Claude Agent SDK, authenticated via the Claude Code subscription.
    await runWithAgentSdk(task, userMessage);
  }

  console.log("\n=== done ===\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
