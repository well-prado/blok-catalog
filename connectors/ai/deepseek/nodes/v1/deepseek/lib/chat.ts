// The llm/chat@1 mapping onto DeepSeek's Chat Completions API: the family's portable input into the request body, the reply back into its output.

export type ToolCall = { id: string; name: string; input: unknown };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
  toolCalls?: ToolCall[];
  toolCallId?: string;
};
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ToolChoice = "auto" | "none" | "required" | { name: string };
export type ChatInput = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  tools?: Tool[];
  toolChoice?: ToolChoice;
};
export type ChatOutput = {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  stopReason: string;
  model?: string;
  message: { role: "assistant"; content: string; toolCalls?: ToolCall[] };
  usage: { input: number; output: number };
};

const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? ""));

function toMessage(m: Message): Record<string, unknown> {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: text(m.content) };
  if (m.role === "assistant" && m.toolCalls?.length)
    return {
      role: "assistant",
      content: m.content ?? null,
      tool_calls: m.toolCalls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
      })),
    };
  return { role: m.role, content: m.content ?? "" };
}

const toolChoice = (c: ToolChoice | undefined) =>
  c === undefined ? undefined : typeof c === "string" ? c : { type: "function", function: { name: c.name } };

// The request body.
export function chatBody(input: ChatInput): Record<string, unknown> {
  // DeepSeek has no json_schema format, only JSON mode, which wants the shape told in words.
  const shape = input.schema && `Answer only with JSON that fits this JSON Schema:\n${JSON.stringify(input.schema)}`;
  const system = [input.system, shape].filter(Boolean).join("\n\n");
  return {
    model: input.model,
    messages: [...(system ? [{ role: "system", content: system }] : []), ...input.messages.map(toMessage)],
    max_tokens: input.maxTokens,
    temperature: input.temperature,
    tools: input.tools?.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.inputSchema, ...(t.strict ? { strict: true } : {}) },
    })),
    tool_choice: toolChoice(input.toolChoice),
    response_format: input.schema && { type: "json_object" },
  };
}

// The family's stop reasons (Anthropic's words, shared by every llm/chat@1 node).
const STOP: Record<string, string> = { stop: "end_turn", tool_calls: "tool_use", function_call: "tool_use", length: "max_tokens", content_filter: "refusal" };

export function chatOutput(res: any, input: ChatInput): ChatOutput {
  const choice = res?.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  const out: ChatOutput = {
    text: typeof msg.content === "string" ? msg.content : "",
    stopReason: STOP[choice.finish_reason] ?? String(choice.finish_reason ?? "unknown"),
    message: { role: "assistant", content: "" },
    usage: { input: res?.usage?.prompt_tokens ?? 0, output: res?.usage?.completion_tokens ?? 0 },
  };
  out.message.content = out.text;
  const calls: ToolCall[] = (Array.isArray(msg.tool_calls) ? msg.tool_calls : []).map((c: any) => {
    let args: unknown = {};
    try {
      args = JSON.parse(c?.function?.arguments || "{}");
    } catch {
      args = { _raw: String(c?.function?.arguments) }; // cut by maxTokens: stopReason says so
    }
    return { id: String(c?.id ?? ""), name: String(c?.function?.name ?? ""), input: args };
  });
  if (calls.length) {
    out.toolCalls = calls;
    out.message.toolCalls = calls;
  }
  if (input.schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}
