// A streamed Claude message (server-sent events) read back into the body a plain call answers, while each piece of its text goes
// to `write` (BLOK's ctx.write: there only when a caller listens).

export type Write = (piece: { text: string }) => Promise<void>;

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

// A delta into its block; a tool's input comes as pieces of JSON text, kept aside until the block is whole.
function addDelta(block: any, delta: any, inputs: Map<any, string>) {
  if (delta.type === "text_delta") block.text = (block.text ?? "") + delta.text;
  else if (delta.type === "thinking_delta") block.thinking = (block.thinking ?? "") + delta.thinking;
  else if (delta.type === "signature_delta") block.signature = delta.signature;
  else if (delta.type === "citations_delta") block.citations = [...(block.citations ?? []), delta.citation];
  else if (delta.type === "input_json_delta") inputs.set(block, (inputs.get(block) ?? "") + delta.partial_json);
}

const known = (o: object = {}) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

// The message of the plain answer, or {error} when the API reports one on the way. A stream that ends before
// message_stop is a lost answer, never a short one. Events not known here are passed over, as the API asks.
export async function readMessage(res: Response, write: Write, broken: (e: unknown) => Error): Promise<any> {
  let message: any = { content: [] };
  const blocks: any[] = [];
  const inputs = new Map<any, string>();
  for await (const data of events(res, broken)) {
    let event: any;
    try {
      event = JSON.parse(data);
    } catch {
      throw broken({ code: "an event that is not JSON" });
    }
    if (event?.type === "error") return { error: event.error ?? {} };
    if (event?.type === "message_start") message = event.message ?? message;
    else if (event?.type === "content_block_start") blocks[event.index] = { ...event.content_block };
    else if (event?.type === "content_block_delta" && blocks[event.index]) {
      addDelta(blocks[event.index], event.delta ?? {}, inputs);
      if (event.delta?.type === "text_delta" && event.delta.text) await write({ text: event.delta.text });
    } else if (event?.type === "content_block_stop" && event.incomplete) delete blocks[event.index];
    else if (event?.type === "message_delta") {
      Object.assign(message, event.delta);
      message.usage = { ...message.usage, ...known(event.usage) }; // the counts so far, not what they grew by
    } else if (event?.type === "message_stop") {
      for (const [block, json] of inputs)
        try {
          block.input = JSON.parse(json || "{}");
        } catch {
          block.input = { _raw: json }; // cut by maxTokens: stopReason says so
        }
      return { ...message, content: blocks.filter(Boolean) };
    }
  }
  throw broken({ code: "the stream ended early" });
}
