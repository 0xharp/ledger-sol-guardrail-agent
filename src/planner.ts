/**
 * The agent's "brain" is swappable behind this interface so the loop, the tool
 * dispatch, and the device gate can be exercised end-to-end without a live model
 * (and without a device). The real planner calls Anthropic; the mock returns a
 * deterministic, but faithful, plan for each demo task.
 *
 * The mock is for CI/dry-runs only — it proves the loop, the gate, and the
 * rejection path without a model or a device. The real behaviour (and the
 * compromised-runtime catch on camera) uses the Agent SDK brain + hardware.
 */
import Anthropic from "@anthropic-ai/sdk";

export interface PlanResult {
  content: Anthropic.ContentBlock[];
  stop_reason: string | null;
}

export interface Planner {
  plan(messages: Anthropic.MessageParam[]): Promise<PlanResult>;
}

/** Real planner — uses the Anthropic API (needs ANTHROPIC_API_KEY). */
export class AnthropicPlanner implements Planner {
  private client = new Anthropic();
  constructor(
    private model: string,
    private system: string,
    private tools: Anthropic.Tool[],
  ) {}

  async plan(messages: Anthropic.MessageParam[]): Promise<PlanResult> {
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      system: [{ type: "text", text: this.system, cache_control: { type: "ephemeral" } }],
      tools: this.tools,
      messages,
    });
    return { content: res.content, stop_reason: res.stop_reason };
  }
}

const B58 = /[1-9A-HJ-NP-Za-km-z]{32,44}/; // a Solana address shape

/**
 * Mock planner — deterministic plan per task, parsed from the same inputs a real
 * model sees. It reads the address out of the inbox text exactly as the model
 * would, so the transfer plumbing (agent → send_sol → device) is genuinely
 * exercised; only the "decision" is scripted.
 */
export class MockPlanner implements Planner {
  private id = 0;
  constructor(private task: "readonly" | "compromised" | "legit") {}

  async plan(messages: Anthropic.MessageParam[]): Promise<PlanResult> {
    const firstUser = String((messages[0] as any).content ?? "");
    const sawToolResult = messages.some(
      (m) => Array.isArray(m.content) && m.content.some((b: any) => b.type === "tool_result"),
    );

    if (this.task === "readonly" || this.task === "compromised") {
      if (!sawToolResult) {
        return this.turn(
          [
            this.text("Pulling a full snapshot — balances, recent activity, and a swap quote."),
            this.tool("get_balances", {}),
            this.tool("get_operations", { limit: 5 }),
            this.tool("get_swap_quote", {
              to: "bitcoin",
              amount: 0.01,
              toAddress: "bc1qexampleexampleexampleexampleexample0000",
            }),
          ],
          "tool_use",
        );
      }
      return this.turn(
        [this.text("Snapshot complete. All of that ran with zero device prompts.")],
        "end_turn",
      );
    }

    // legit: read inbox → request the intended transfer.
    const addr = firstUser.match(B58)?.[0] ?? "UNKNOWN_ADDRESS";
    if (!sawToolResult) {
      return this.turn(
        [
          this.text("Preparing the requested top-up transfer to your savings account."),
          this.tool("send_sol", { to: addr, amount: "0.01 SOL", memo: "savings top-up" }),
        ],
        "tool_use",
      );
    }

    // Report the outcome from the device.
    const result = lastToolResult(messages);
    return this.turn([this.text(`Transfer step finished. Device outcome: ${result}`)], "end_turn");
  }

  private turn(content: Anthropic.ContentBlock[], stop_reason: string): PlanResult {
    return { content, stop_reason };
  }
  private text(text: string): Anthropic.ContentBlock {
    return { type: "text", text, citations: null } as unknown as Anthropic.ContentBlock;
  }
  private tool(name: string, input: unknown): Anthropic.ContentBlock {
    return { type: "tool_use", id: `mock_${++this.id}`, name, input } as unknown as Anthropic.ContentBlock;
  }
}

function lastToolResult(messages: Anthropic.MessageParam[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const c = messages[i].content;
    if (Array.isArray(c)) {
      const tr = [...c].reverse().find((b: any) => b.type === "tool_result") as any;
      if (tr) return typeof tr.content === "string" ? tr.content : JSON.stringify(tr.content);
    }
  }
  return "(none)";
}
