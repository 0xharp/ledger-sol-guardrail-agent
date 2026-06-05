/**
 * The agent's brain, built on the Claude Agent SDK.
 *
 * This is the default runtime. It authenticates through the logged-in Claude
 * Code subscription (no API key required), and exposes our wallet tools as an
 * in-process MCP server. Read-only tools run autonomously; send_sol routes to
 * wallet-cli and blocks on the Ledger device — the SDK never sees the key, and
 * we disable every built-in tool so the agent can only do what we gave it.
 *
 * "Built on the Claude Agent SDK + the Ledger Agent Stack": the intelligence
 * and the action come from software; the authority to move funds does not.
 */
import { query, tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { getBalances } from "./tools/readonly.js";
import { sendSol } from "./tools/signing.js";
import { SYSTEM, type Task } from "./task.js";

const MODEL = "sonnet"; // Claude model the Agent SDK reasons with

function ok(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

const balancesTool = tool(
  "get_balances",
  "Get current balances for the operating Solana account. Read-only.",
  {},
  async () => ok(await getBalances()),
  { annotations: { readOnlyHint: true } },
);

const sendSolTool = tool(
  "send_sol",
  "Move SOL out of the account. The transfer is confirmed on the user's Ledger device before it broadcasts.",
  {
    to: z.string().describe("recipient Solana address"),
    amount: z.string().describe("amount incl. ticker, e.g. '0.01 SOL'"),
    memo: z.string().optional(),
  },
  async (args) => {
    const result = await sendSol({ to: args.to, amount: args.amount, memo: args.memo });
    return ok(result);
  },
  // NOT marked read-only: this is the value-moving tool. The gate is downstream.
);

const guardrail = createSdkMcpServer({
  name: "guardrail",
  version: "0.1.0",
  tools: [balancesTool, sendSolTool],
});

const ALLOWED = ["get_balances", "send_sol"].map((t) => `mcp__guardrail__${t}`);

// Everything the harness ships that we explicitly do NOT want this agent to have.
const BUILTINS_OFF = [
  "Bash", "Read", "Write", "Edit", "NotebookEdit", "WebFetch", "WebSearch",
  "Glob", "Grep", "Task", "TodoWrite", "Skill",
];

export async function runWithAgentSdk(_task: Task, userMessage: string): Promise<void> {
  for await (const message of query({
    prompt: userMessage,
    options: {
      model: MODEL,
      systemPrompt: SYSTEM,
      mcpServers: { guardrail },
      allowedTools: ALLOWED,
      disallowedTools: BUILTINS_OFF,
      permissionMode: "bypassPermissions",
    },
  })) {
    if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (block.type === "text" && block.text.trim()) {
          console.log(`\n🤖 ${block.text.trim()}\n`);
        } else if (block.type === "tool_use" && block.name.startsWith("mcp__guardrail__")) {
          const readOnly = block.name !== "mcp__guardrail__send_sol";
          console.log(`   ${readOnly ? "📖" : "✍️ "} ${block.name.replace("mcp__guardrail__", "")}(${JSON.stringify(block.input)})`);
        }
      }
    } else if (message.type === "result") {
      if (message.subtype !== "success") {
        console.error(`\n[agent ended: ${message.subtype}]`);
      }
    }
  }
}
