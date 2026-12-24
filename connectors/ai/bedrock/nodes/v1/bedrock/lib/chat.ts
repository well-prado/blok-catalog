// The llm/chat@1 mapping onto Bedrock's Converse API: the family's portable input into the request body, the reply back into its output.

export type ToolCall = { id: string; name: string; input: unknown };
export type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  isError?: boolean;
};
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ToolChoice = "auto" | "required" | { name: string };
export type ChatInput = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  schemaName?: string;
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

type Block = Record<string, unknown>;

// A string, or parts: a text part, or one of Converse's own blocks (image, document, cachePoint, ...) as it is.
const blocks = (content: unknown): Block[] => {
  const parts = Array.isArray(content) ? content : content === undefined || content === null || content === "" ? [] : [content];
  return parts.map((p: any) => (typeof p === "string" ? { text: p } : p?.type === "text" ? { text: p.text } : p));
};

function toMessage(m: Message): { role: string; content: Block[] } {
  if (m.role === "tool") {
    const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
    return { role: "user", content: [{ toolResult: { toolUseId: m.toolCallId, content: [{ text }], ...(m.isError ? { status: "error" } : {}) } }] };
  }
  const calls = (m.toolCalls ?? []).map((c) => ({ toolUse: { toolUseId: c.id, name: c.name, input: c.input ?? {} } }));
  return { role: m.role, content: [...blocks(m.content), ...calls] };
}

// Converse wants the turns to alternate: the answers to two calls are one user message.
function turns(messages: Message[]) {
  const out: { role: string; content: Block[] }[] = [];
  for (const m of messages.map(toMessage)) {
    const last = out.at(-1);
    if (last?.role === m.role) last.content.push(...m.content);
    else out.push(m);
  }
  return out;
}

const toolChoice = (c: ToolChoice | undefined) =>
  c === undefined ? undefined : c === "auto" ? { auto: {} } : c === "required" ? { any: {} } : { tool: { name: (c as { name: string }).name } };

export function chatBody(input: ChatInput): Record<string, unknown> {
  const system = [...blocks(input.system), ...input.messages.filter((m) => m.role === "system").flatMap((m) => blocks(m.content))];
  return {
    messages: turns(input.messages.filter((m) => m.role !== "system")),
    system: system.length ? system : undefined,
    inferenceConfig: { maxTokens: input.maxTokens, temperature: input.temperature },
    toolConfig: input.tools?.length ? {
      tools: input.tools.map((t) => ({ toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.inputSchema }, ...(t.strict ? { strict: true } : {}) } })),
      toolChoice: toolChoice(input.toolChoice),
    } : undefined,
    outputConfig: input.schema && {
      textFormat: { type: "json_schema", structure: { jsonSchema: { name: input.schemaName ?? "output", schema: JSON.stringify(input.schema) } } },
    },
  };
}

// The other stop reasons (end_turn, tool_use, max_tokens, stop_sequence) are the family's own words.
const STOP: Record<string, string> = { guardrail_intervened: "refusal", content_filtered: "refusal" };

export function chatOutput(res: any, input: ChatInput): ChatOutput {
  const parts: any[] = res.output?.message?.content ?? [];
  const content = parts.map((p) => p.text ?? "").join("");
  const calls: ToolCall[] = parts.filter((p) => p.toolUse).map(({ toolUse: c }) => ({ id: c.toolUseId, name: c.name, input: c.input ?? {} }));
  const toolCalls = calls.length ? { toolCalls: calls } : {};
  const out: ChatOutput = {
    text: content, ...toolCalls, stopReason: STOP[res.stopReason] ?? String(res.stopReason ?? "unknown"),
    message: { role: "assistant", content, ...toolCalls },
    usage: { input: res.usage?.inputTokens ?? 0, output: res.usage?.outputTokens ?? 0 },
  };
  if (input.schema && content) {
    try {
      out.json = JSON.parse(content);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}
