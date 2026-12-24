// vertex-ai/generate@1: Tools are not taken yet: Gemini wants its thought signatures back with each call, which
// llm/chat@1 has no field for.
import { call, fail, type Ctx, modelPath } from "../lib/client.ts";

type Input = {
  model: string;
  system?: string;
  messages: { role: "system" | "user" | "assistant" | "tool"; content?: unknown; toolCalls?: { id: string; name: string; input?: unknown }[]; toolCallId?: string; isError?: boolean }[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
};
type Output = {
  text: string;
  json?: unknown;
  stopReason: string;
  model?: string;
  usage: { input: number; output: number };
};

// The family's stop reasons; the ones not here are Gemini's own (SAFETY, RECITATION, ...), in lower case.
const STOP: Record<string, string> = { STOP: "end_turn", MAX_TOKENS: "max_tokens", SAFETY: "refusal", PROHIBITED_CONTENT: "refusal", BLOCKLIST: "refusal" };
const parts = (content: unknown) => (Array.isArray(content) ? content : [content ?? ""]).map((p: any) => (typeof p === "string" ? { text: p } : p?.type === "text" ? { text: p.text } : p));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const messages = input.messages as { role: string; content?: unknown }[];
  if (messages.some((m) => m.role === "tool")) throw fail("invalid_input", "vertex-ai/generate takes no tool messages");
  const system = [...(input.system ? parts(input.system) : []), ...messages.filter((m) => m.role === "system").flatMap((m) => parts(m.content))];
  const contents = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: parts(m.content) }));
  if (!contents.length) throw fail("invalid_input", "messages has no user message");
  const { data } = await call(ctx, "POST", `${modelPath(ctx, input.model)}:generateContent`, {
    json: {
      contents, systemInstruction: system.length ? { parts: system } : undefined,
      generationConfig: {
        maxOutputTokens: input.maxTokens, temperature: input.temperature,
        ...(input.schema ? { responseMimeType: "application/json", responseJsonSchema: input.schema } : {}),
      },
    },
  });
  const candidate = data.candidates?.[0];
  if (!candidate) throw fail("provider_rejected", `Gemini blocked the prompt (${data.promptFeedback?.blockReason ?? "no candidate"})`);
  const text = (candidate.content?.parts ?? []).filter((p: any) => typeof p.text === "string" && !p.thought).map((p: any) => p.text).join("");
  const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = data.usageMetadata ?? {};
  const out: Output = {
    text, stopReason: STOP[candidate.finishReason] ?? String(candidate.finishReason ?? "unknown").toLowerCase(), model: data.modelVersion ?? input.model,
    usage: { input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount },
  };
  if (input.schema && text) {
    try {
      out.json = JSON.parse(text);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}
