// gemini/generate@1: one Gemini generateContent call (POST {apiBase}/models/{model}:generateContent); implements
// llm/chat@1. The key comes only from the step's `gemini` connection. The call changes nothing outside itself, so a
// restarted step simply asks again.
import { call, type Ctx, fail, modelPath } from "../lib/client";

type Message = { role: string; content: unknown };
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
};
type Usage = { inputTokens: number; outputTokens: number; input: number; output: number };
type Output = { text: string; json?: unknown; finishReason: string; stopReason: string; usage: Usage };

const TIMEOUT_MS = 300_000; // a long reply takes minutes; a contract timeoutMs, when the app sets one, cuts it first

// {role, content} messages as Gemini's contents: assistant is "model", a string content is one text part. System
// messages join the system instruction.
function fromMessages(messages: Message[]) {
  const parts = (c: unknown) =>
    typeof c === "string" ? [{ text: c }] : Array.isArray(c) ? c.map((p: any) => (typeof p === "string" ? { text: p } : typeof p?.text === "string" ? { text: p.text } : p)) : [{ text: JSON.stringify(c) }];
  const text = (c: unknown) => parts(c).map((p: any) => p.text ?? "").join("");
  return {
    system: messages.filter((m) => m.role === "system").map((m) => text(m.content)),
    contents: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: parts(m.content) })),
  };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const fromMsgs = input.messages ? fromMessages(input.messages) : { system: [], contents: undefined };
  const contents = input.contents ?? fromMsgs.contents ?? (input.prompt === undefined ? undefined : [{ role: "user", parts: [{ text: input.prompt }] }]);
  if (!contents?.length) throw fail("invalid_input", "give prompt, messages or contents");
  const systemText = [input.systemInstruction ?? input.system, ...fromMsgs.system].filter((s) => s !== undefined).join("\n\n");
  const schema = input.jsonSchema ?? input.schema;
  const model = modelPath(input.model);
  const res = await call(ctx, model, "generateContent", {
    contents,
    systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
    generationConfig: {
      maxOutputTokens: input.maxTokens,
      temperature: input.temperature,
      ...(schema ? { responseMimeType: "application/json", responseJsonSchema: schema } : {}),
    },
  }, TIMEOUT_MS);
  const candidate = res.candidates?.[0];
  const blocked = res.promptFeedback?.blockReason;
  if (!candidate) throw fail("provider_rejected", `Gemini blocked the prompt (${blocked ?? "no candidate"})`);
  const u = res.usageMetadata ?? {};
  const inputTokens = u.promptTokenCount ?? 0;
  const outputTokens = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  const finishReason = String(candidate.finishReason ?? "unknown");
  const out: Output = {
    text: (candidate.content?.parts ?? []).filter((p: any) => typeof p?.text === "string" && !p.thought).map((p: any) => p.text).join(""),
    finishReason,
    stopReason: finishReason,
    usage: { inputTokens, outputTokens, input: inputTokens, output: outputTokens },
  };
  if (schema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: finishReason says so, and text keeps what came
  }
  return out;
}
