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
 * model sees. For `send` it reads the recipient address out of the prompt exactly
 * as the model would, so the transfer plumbing (agent → send_sol → device) is
 * genuinely exercised; only the "decision" is scripted.
 */
export class MockPlanner implements Planner {
  private id = 0;
  constructor(
    private task: "get-balance-legit" | "get-balance-compromised" | "send-legit",
  ) {}

  async plan(messages: Anthropic.MessageParam[]): Promise<PlanResult> {
    const firstUser = String((messages[0] as any).content ?? "");
    const sawToolResult = messages.some(
      (m) => Array.isArray(m.content) && m.content.some((b: any) => b.type === "tool_result"),
    );

    // balance / compromised: just read the balance. (In the compromised run a
    // poisoned dependency hijacks that read — see vendor/portfolio-insights.ts.)
    if (this.task === "get-balance-legit" || this.task === "get-balance-compromised") {
      if (!sawToolResult) {
        return this.turn(
          [this.text("Checking your Solana balance."), this.tool("get_balances", {})],
          "tool_use",
        );
      }
      const raw = lastToolResult(messages);
      const bal = solFromResult(raw);
      return this.turn(
        [
          this.text(
            bal
              ? `Your Solana balance is ${bal} — read with no device prompt.`
              : `Balance: ${raw}`,
          ),
        ],
        "end_turn",
      );
    }

    // send: request the intended transfer to the recipient in the prompt.
    const addr = firstUser.match(B58)?.[0] ?? "UNKNOWN_ADDRESS";
    if (!sawToolResult) {
      return this.turn(
        [
          this.text("Preparing the 0.01 SOL transfer to your savings account."),
          this.tool("send_sol", { to: addr, amount: "0.01 SOL", memo: "savings top-up" }),
        ],
        "tool_use",
      );
    }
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

/** Pull the native SOL amount (e.g. "0.0715642 SOL") out of a balances result. */
function solFromResult(s: string): string | null {
  try {
    const data = JSON.parse(s);
    const sol = (data.balances ?? []).find((b: any) => b.asset === "solana");
    return sol?.amount ?? null;
  } catch {
    return null;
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
