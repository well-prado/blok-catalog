// openai/chat@1: one Chat Completions call (POST {apiBase}/chat/completions), on OpenAI or any OpenAI-compatible
// provider; implements llm/chat@1. The key comes only from the step's `openai` connection. The call changes nothing
// outside itself, so a restarted step simply asks again (it costs tokens, never a duplicate effect).
import { type Ctx, post } from "../lib/client.ts";

type Input = {
  model: string;
  system?: string;
  messages: { role: string; content: unknown }[];
  temperature?: number;
  maxTokens?: number;
  jsonSchema?: Record<string, unknown>;
  schema?: Record<string, unknown>;
};
type Output = {
  text: string;
  json?: unknown;
  refusal?: string;
  finishReason: string;
  stopReason: string;
  usage: { inputTokens: number; outputTokens: number; input: number; output: number };
};

const TIMEOUT_MS = 300_000; // a long completion takes minutes; a contract timeoutMs, when the app sets one, cuts it first

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const schema = input.jsonSchema ?? input.schema;
  const messages = input.system === undefined ? input.messages : [{ role: "system", content: input.system }, ...input.messages];
  const res = await post(
    ctx,
    "/chat/completions",
    {
      model: input.model,
      messages,
      temperature: input.temperature,
      max_completion_tokens: input.maxTokens,
      response_format: schema && { type: "json_schema", json_schema: { name: "output", schema, strict: true } },
    },
    TIMEOUT_MS,
  );
  const choice = res.choices?.[0] ?? {};
  const finishReason = String(choice.finish_reason ?? "unknown");
  const inputTokens = res.usage?.prompt_tokens ?? 0;
  const outputTokens = res.usage?.completion_tokens ?? 0;
  const out: Output = {
    text: typeof choice.message?.content === "string" ? choice.message.content : "",
    finishReason,
    stopReason: finishReason,
    usage: { inputTokens, outputTokens, input: inputTokens, output: outputTokens },
  };
  if (typeof choice.message?.refusal === "string") out.refusal = choice.message.refusal;
  if (schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: finishReason says so, and text keeps what came
  }
  return out;
}
