// A streamed Chat Completion (server-sent events) read back into the body a plain call answers, while each piece of
// its text goes to `write` (BLOK's ctx.write: there only when a caller listens). openai, azure-openai and openrouter
// keep one copy each, since a node imports only its own connector's files.

export type Write = (piece: { text: string }) => Promise<void>;

// What a plain request adds to be answered in pieces, with the usage at the end.
export const STREAMED = { stream: true, stream_options: { include_usage: true } };

export const isEventStream = (res: Response) => /^text\/event-stream\b/i.test(res.headers.get("content-type") ?? "");

type Call = { id?: string; type: "function"; function: { name: string; arguments: string } };

// The data of each event. `broken` names a failure on the wire; the consumer's own errors never pass through it.
async function* events(res: Response, broken: (e: unknown) => Error): AsyncGenerator<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read().catch((e) => {
        throw broken(e);
      });
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = done ? "" : lines.pop()!;
      for (const line of lines) if (line.startsWith("data:")) yield line.slice(5).trim(); // a line with ":" first is a comment
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {}); // whoever stops reading also stops the model
  }
}

// A tool call comes in parts: its id and name first, then its arguments, by index.
function addCalls(calls: Call[], parts: any[]) {
  for (const part of parts) {
    const at = Number.isInteger(part?.index) ? part.index : part?.id ? calls.length : Math.max(calls.length - 1, 0);
    const call = (calls[at] ??= { type: "function", function: { name: "", arguments: "" } });
    if (part?.id) call.id = part.id;
    if (part?.function?.name) call.function.name = part.function.name;
    call.function.arguments += part?.function?.arguments ?? "";
  }
}

// The body of the plain answer: {model, choices: [{message, finish_reason}], usage}, or {error} when the service
// reports one on the way. A stream that ends before a finish_reason is a lost answer, never a short one.
export async function readChatStream(res: Response, write: Write, broken: (e: unknown) => Error): Promise<any> {
  const calls: Call[] = [];
  const message: { content: string; refusal?: string; tool_calls?: Call[] } = { content: "" };
  let model: unknown;
  let usage: unknown;
  let finish: string | undefined;
  for await (const data of events(res, broken)) {
    if (data === "[DONE]") break;
    let chunk: any;
    try {
      chunk = JSON.parse(data);
    } catch {
      throw broken({ code: "an event that is not JSON" });
    }
    if (chunk?.error) return { error: chunk.error };
    model ??= chunk?.model || undefined;
    usage = chunk?.usage ?? usage;
    const choice = chunk?.choices?.[0]; // none in the usage event, nor in Azure's first one
    if (typeof choice?.finish_reason === "string") finish = choice.finish_reason;
    const delta = choice?.delta;
    if (Array.isArray(delta?.tool_calls)) addCalls(calls, delta.tool_calls);
    if (typeof delta?.refusal === "string") message.refusal = (message.refusal ?? "") + delta.refusal;
    if (typeof delta?.content === "string" && delta.content) {
      message.content += delta.content;
      await write({ text: delta.content });
    }
  }
  if (finish === undefined) throw broken({ code: "the stream ended early" });
  const made = calls.filter(Boolean);
  if (made.length) message.tool_calls = made;
  return { model, choices: [{ message, finish_reason: finish }], usage };
}
