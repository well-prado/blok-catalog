// The llm/chat@1 mapping onto Ollama's native chat API: the family's portable input into the request body, the reply back into its output.

import { fail } from "./client.ts";

export type ToolCall = { id: string; name: string; input: unknown };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
  toolCalls?: ToolCall[];
  toolCallId?: string;
};
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ChatInput = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  tools?: Tool[];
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


const text = (v: unknown) => {
  if (typeof v === "string") return v;
  if (v === undefined || v === null) return "";
  throw fail("invalid_input", "content must be text: Ollama takes no content parts");
};

// Ollama names the tool in its answer, not the call's id: the name comes from the call it answers.
function toMessage(m: Message, all: Message[]): Record<string, unknown> {
  if (m.role === "tool") {
    const call = all.flatMap((x) => x.toolCalls ?? []).find((c) => c.id === m.toolCallId);
    return { role: "tool", tool_name: call?.name, content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "") };
  }
  const calls = m.toolCalls?.map((c) => ({ function: { name: c.name, arguments: c.input ?? {} } }));
  return { role: m.role, content: text(m.content), tool_calls: calls?.length ? calls : undefined };
}

export function chatBody(input: ChatInput): Record<string, unknown> {
  const messages = input.messages.map((m) => toMessage(m, input.messages));
  return {
    model: input.model, stream: false, format: input.schema,
    messages: input.system ? [{ role: "system", content: input.system }, ...messages] : messages,
    tools: input.tools?.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
    options: { num_predict: input.maxTokens, temperature: input.temperature },
  };
}

export function chatOutput(res: any, input: ChatInput): ChatOutput {
  const content = res.message?.content ?? "";
  // Ollama gives calls no id; the turn's length keeps ids apart across a conversation.
  const calls: ToolCall[] = (res.message?.tool_calls ?? []).map((c: any, i: number) => ({
    id: `call_${input.messages.length}_${i}`, name: c.function.name, input: c.function.arguments ?? {},
  }));
  const stop = res.done_reason === "length" ? "max_tokens" : calls.length ? "tool_use" : res.done_reason === "stop" ? "end_turn" : String(res.done_reason ?? "unknown");
  const toolCalls = calls.length ? { toolCalls: calls } : {};
  const out: ChatOutput = {
    text: content, ...toolCalls, stopReason: stop, message: { role: "assistant", content, ...toolCalls },
    usage: { input: res.prompt_eval_count ?? 0, output: res.eval_count ?? 0 },
  };
  if (input.schema && content) {
    try {
      out.json = JSON.parse(content);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}
