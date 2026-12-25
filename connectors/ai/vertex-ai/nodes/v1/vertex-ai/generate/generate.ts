// vertex-ai/generate@1: one Gemini generateContent call on Vertex AI (llm/chat@1). It changes nothing outside itself, so
// a restarted step asks again.
import { call, fail, type Ctx, modelPath } from "../lib/client.ts";
import { inPieces, type Write } from "../lib/stream.ts";
import { parts, reply, toContents, toolsBody, type Message, type Tool, type ToolCall, type ToolChoice } from "../lib/tools.ts";

type Input = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  temperature?: number;
  schema?: Record<string, unknown>;
  tools?: Tool[];
  toolChoice?: ToolChoice;
};
type Output = {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  stopReason: string;
  message: { role: "assistant"; content: unknown[] };
  model?: string;
  usage: { input: number; output: number };
};

// The family's stop reasons; the ones not here are Gemini's own (SAFETY, RECITATION, ...), in lower case.
const STOP: Record<string, string> = { STOP: "end_turn", MAX_TOKENS: "max_tokens", SAFETY: "refusal", PROHIBITED_CONTENT: "refusal", BLOCKLIST: "refusal" };

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const system = [...(input.system ? parts(input.system) : []), ...input.messages.filter((m) => m.role === "system").flatMap((m) => parts(m.content))];
  const { contents } = toContents(input.messages, (m) => fail("invalid_input", m));
  if (!contents.length) throw fail("invalid_input", "messages has no user message");
  const { data } = await call(ctx, "POST", `${modelPath(ctx, input.model)}:${ctx.write ? "streamGenerateContent" : "generateContent"}`, {
    query: ctx.write && { alt: "sse" },
    pieces: inPieces(ctx.write),
    json: {
      contents, systemInstruction: system.length ? { parts: system } : undefined, ...toolsBody(input.tools, input.toolChoice),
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
  const { toolCalls, message } = reply(candidate.content);
  const out: Output = {
    text, message, ...(toolCalls ? { toolCalls } : {}), stopReason: toolCalls ? "tool_use" : STOP[candidate.finishReason] ?? String(candidate.finishReason ?? "unknown").toLowerCase(), model: data.modelVersion ?? input.model,
    usage: { input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount },
  };
  if (input.schema && text) {
    try {
      out.json = JSON.parse(text);
    } catch {} // cut by maxTokens: stopReason says so, and text keeps what came
  }
  return out;
}
