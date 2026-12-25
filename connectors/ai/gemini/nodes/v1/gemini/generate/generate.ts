// gemini/generate@1: one Gemini generateContent call (POST {apiBase}/models/{model}:generateContent); implements
// llm/chat@1. The key comes only from the step's `gemini` connection. The call changes nothing outside itself, so a
// restarted step simply asks again.
import { call, type Ctx, fail, modelPath } from "../lib/client";
import { inPieces, type Write } from "../lib/stream";
import { reply, toContents, toolsBody, type Message, type Tool, type ToolCall, type ToolChoice } from "../lib/tools";

type Input = {
  model: string;
  prompt?: string;
  messages?: Message[];
  contents?: unknown[];
  systemInstruction?: string;
  system?: string;
  maxTokens?: number;
  temperature?: number;
  jsonSchema?: Record<string, unknown>;
  schema?: Record<string, unknown>;
  tools?: Tool[];
  toolChoice?: ToolChoice;
};
type Usage = { inputTokens: number; outputTokens: number; input: number; output: number };
type Output = {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  finishReason: string;
  stopReason: string;
  message: { role: "assistant"; content: unknown[] };
  usage: Usage;
};

const TIMEOUT_MS = 300_000; // a long reply takes minutes; a contract timeoutMs, when the app sets one, cuts it first

export default async function execute(input: Input, ctx: Ctx & { write?: Write }): Promise<Output> {
  const fromMsgs = input.messages ? toContents(input.messages, (m) => fail("invalid_input", m)) : { system: [], contents: undefined };
  const contents = input.contents ?? fromMsgs.contents ?? (input.prompt === undefined ? undefined : [{ role: "user", parts: [{ text: input.prompt }] }]);
  if (!contents?.length) throw fail("invalid_input", "give prompt, messages or contents");
  const systemText = [input.systemInstruction ?? input.system, ...fromMsgs.system].filter((s) => s !== undefined).join("\n\n");
  const schema = input.jsonSchema ?? input.schema;
  const model = modelPath(input.model);
  const res = await call(ctx, model, ctx.write ? "streamGenerateContent?alt=sse" : "generateContent", {
    contents,
    systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
    ...toolsBody(input.tools, input.toolChoice),
    generationConfig: {
      maxOutputTokens: input.maxTokens,
      temperature: input.temperature,
      ...(schema ? { responseMimeType: "application/json", responseJsonSchema: schema } : {}),
    },
  }, TIMEOUT_MS, inPieces(ctx.write));
  const candidate = res.candidates?.[0];
  const blocked = res.promptFeedback?.blockReason;
  if (!candidate) throw fail("provider_rejected", `Gemini blocked the prompt (${blocked ?? "no candidate"})`);
  const u = res.usageMetadata ?? {};
  const inputTokens = u.promptTokenCount ?? 0;
  const outputTokens = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  const finishReason = String(candidate.finishReason ?? "unknown");
  const { toolCalls, message } = reply(candidate.content);
  const out: Output = {
    text: (candidate.content?.parts ?? []).filter((p: any) => typeof p?.text === "string" && !p.thought).map((p: any) => p.text).join(""),
    finishReason,
    ...(toolCalls ? { toolCalls } : {}),
    stopReason: toolCalls ? "tool_use" : finishReason, // the family's word for it; Gemini says STOP
    message,
    usage: { inputTokens, outputTokens, input: inputTokens, output: outputTokens },
  };
  if (schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: finishReason says so, and text keeps what came
  }
  return out;
}
