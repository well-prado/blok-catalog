// Tool use on Gemini's generateContent: llm/chat@1 messages into contents (a tool's answer is a functionResponse), its
// tools into functionDeclarations, and the reply's functionCall parts back into toolCalls. Gemini 3 and later refuse a
// call sent back without the thought signature it came with, so message.content keeps the reply's parts untouched.

export type ToolCall = { id: string; name: string; input?: unknown };
export type Message = { role: string; content?: unknown; toolCalls?: ToolCall[]; toolCallId?: string; isError?: boolean };
export type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; strict?: boolean };
export type ToolChoice = "auto" | "none" | "required" | { name: string };

// Google's own word for a call that carries no signature (one another model made).
const NO_SIGNATURE = "skip_thought_signature_validator";
const NO_ID = /^noid:\d+:(.+)$/; // the id given to a call Gemini gave none: its place and its tool's name

const asText = (c: unknown) => (typeof c === "string" ? c : c === undefined || c === null ? "" : JSON.stringify(c));
export const parts = (content: unknown): any[] =>
  Array.isArray(content) ? content.map((p: any) => (typeof p === "string" ? { text: p } : typeof p?.text === "string" && p.type === "text" ? { text: p.text } : p)) : [{ text: asText(content) }];

const callsIn = (list: any[]) => list.filter((p) => p?.functionCall).map((p) => p.functionCall);
const idOf = (call: any, k: number) => String(call.id ?? `noid:${k}:${call.name}`);

function modelTurn(m: Message): any[] {
  const own = m.content === undefined || m.content === null || m.content === "" ? [] : parts(m.content);
  if (callsIn(own).length || !m.toolCalls?.length) return own.length ? own : [{ text: "" }];
  const calls = m.toolCalls.map((c, k) => ({
    functionCall: { ...(NO_ID.test(c.id) ? {} : { id: c.id }), name: c.name, args: c.input ?? {} },
    ...(k === 0 ? { thoughtSignature: NO_SIGNATURE } : {}),
  }));
  return [...own, ...calls];
}

// The contents, and the system messages' text. `unknown` is thrown for an answer to a call no earlier turn made.
export function toContents(messages: Message[], unknown: (message: string) => Error) {
  const names = new Map<string, string>();
  const contents: { role: "user" | "model"; parts: any[] }[] = [];
  let answers: any[] | null = null; // the answers to one turn's calls go together, in one user turn
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      const id = m.toolCallId ?? "";
      const name = names.get(id) ?? NO_ID.exec(id)?.[1];
      if (!name) throw unknown(`no earlier message made the tool call ${id || "(no toolCallId)"}`);
      const response = m.isError ? { error: m.content ?? "" } : { output: m.content ?? "" };
      if (!answers) contents.push({ role: "user", parts: (answers = []) });
      answers.push({ functionResponse: { ...(NO_ID.test(id) ? {} : { id }), name, response } });
      continue;
    }
    answers = null;
    if (m.role !== "assistant") {
      contents.push({ role: "user", parts: parts(m.content) });
      continue;
    }
    const turn = modelTurn(m);
    callsIn(turn).forEach((c, k) => names.set(idOf(c, k), c.name));
    contents.push({ role: "model", parts: turn });
  }
  const system = messages.filter((m) => m.role === "system").map((m) => parts(m.content).map((p) => p.text ?? "").join(""));
  return { system, contents };
}

export function toolsBody(tools: Tool[] | undefined, choice: ToolChoice | undefined) {
  if (!tools?.length) return {};
  const mode =
    choice === "none" ? "NONE"
    : choice === "required" || typeof choice === "object" ? "ANY"
    : tools.some((t) => t.strict) ? "VALIDATED" // keeps the arguments to their schema, and may still answer with text
    : choice === "auto" ? "AUTO"
    : undefined;
  return {
    tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.inputSchema })) }],
    toolConfig: mode && { functionCallingConfig: { mode, ...(typeof choice === "object" ? { allowedFunctionNames: [choice.name] } : {}) } },
  };
}

// The reply's calls, and the reply as the message to append for the next turn.
export function reply(content: any) {
  const list: any[] = Array.isArray(content?.parts) ? content.parts : [];
  const toolCalls = callsIn(list).map((c, k) => ({ id: idOf(c, k), name: String(c.name), input: c.args ?? {} }));
  return { toolCalls: toolCalls.length ? toolCalls : undefined, message: { role: "assistant" as const, content: list } };
}
