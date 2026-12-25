// anthropic/message@2: one Claude Messages API call with tool use, structured output and prompt caching
// (llm/chat@1). The key comes only from the step's `anthropic` connection. The call changes nothing outside itself,
// so a restarted step asks again.
//
// Structured output goes through output_config.format (json_schema), not a forced tool: the API constrains the reply
// to the schema itself, it works next to the app's own tools, and forced tool_choice (any/tool) is refused with a 400
// on Claude Opus 5.5, Sonnet 5.5 and Fable 5.1/5.2. (output_format is the deprecated name of the same thing.)
import {
  claudeMessages,
  claudeSystem,
  claudeToolChoice,
  claudeTools,
  postClaude,
  type Conn,
  type Message,
  type Tool,
  type ToolCall,
  type ToolChoice,
} from "../../../v1/anthropic/lib/messages-v2";
import type { Write } from "../../../v1/anthropic/lib/stream";

type Input = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  tools?: Tool[];
  toolChoice?: ToolChoice;
  cacheSystem?: boolean;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  stopSequences?: string[];
  timeoutMs?: number;
};
type Ctx = { connections?: { anthropic?: Conn }; write?: Write };
type Output = {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  stopReason: string;
  refusalCategory?: string;
  message: { role: "assistant"; content: unknown[] };
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.anthropic;
  if (!conn?.apiKey) throw new Error("the anthropic connection has no apiKey field");
  const outputConfig = {
    ...(input.effort ? { effort: input.effort } : {}),
    ...(input.schema ? { format: { type: "json_schema", schema: input.schema } } : {}),
  };
  const res = await postClaude(
    "/v1/messages",
    conn,
    {
      model: input.model,
      max_tokens: input.maxTokens,
      system: claudeSystem(input.system, input.cacheSystem),
      messages: claudeMessages(input.messages),
      temperature: input.temperature,
      stop_sequences: input.stopSequences,
      tools: claudeTools(input.tools),
      tool_choice: claudeToolChoice(input.toolChoice),
      output_config: Object.keys(outputConfig).length ? outputConfig : undefined,
    },
    input.timeoutMs,
    ctx.write,
  );
  const content: any[] = Array.isArray(res.content) ? res.content : [];
  const u = res.usage ?? {};
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  const out: Output = {
    text: content.filter((b) => b?.type === "text").map((b) => b.text).join(""),
    stopReason: String(res.stop_reason ?? "unknown"),
    message: { role: "assistant", content },
    usage: { input: (u.input_tokens ?? 0) + cacheRead + cacheWrite, output: u.output_tokens ?? 0, cacheRead, cacheWrite },
  };
  const calls = content.filter((b) => b?.type === "tool_use").map((b) => ({ id: String(b.id), name: String(b.name), input: b.input ?? {} }));
  if (calls.length) out.toolCalls = calls;
  if (typeof res.stop_details?.category === "string") out.refusalCategory = res.stop_details.category;
  if (input.schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens or refused: stopReason says so
  }
  return out;
}
