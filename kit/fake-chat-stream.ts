// How model APIs answer in pieces, for the fakes: each protocol cuts a plain answer of its API into the events the
// service documents, and asAsked() sends them when the request asked for a stream. Bytes leave in blocks that end
// anywhere, inside a character too.
import type { Recorded } from "./fake-http";

type Event = string | Uint8Array;
export type Protocol = {
  type: string; // the content-type of a stream
  asked: (req: Recorded) => boolean;
  events: (plain: any, req?: Recorded) => { body: Event[]; end: Event[] }; // without `end` the answer never finished
  text: (text: string) => Event[]; // the events that begin an answer with this text
  error: (message: string) => Event;
};

const sse = (data: unknown, name?: string) => `${name ? `event: ${name}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
const pieces = (text: unknown): string[] => String(text ?? "").match(/\s*\S+|\s+$/g) ?? [];
const halves = (s: string) => [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))];
const byStream = (req: Recorded) => req.body?.stream === true;

// OpenAI's Chat Completions, as Azure, OpenRouter and the compatible APIs speak it. A comment line and a first event with no choice (Azure's prompt
// filter) are in every stream; the usage comes last, with no choice, when stream_options asks for it.
export const completions: Protocol = {
  type: "text/event-stream; charset=utf-8",
  asked: byStream,
  events(plain, req) {
    const { message, finish_reason } = plain.choices[0];
    const chunk = (choices: object[], more: object = {}) =>
      sse({ id: plain.id, object: "chat.completion.chunk", created: plain.created, model: plain.model, choices, ...more });
    const delta = (d: object, finish: string | null = null) => chunk([{ index: 0, delta: d, finish_reason: finish }]);
    const body = [": PROCESSING\n\n", chunk([], { prompt_filter_results: [] }), delta({ role: "assistant", content: "" })];
    for (const piece of pieces(message.content)) body.push(delta({ content: piece }));
    if (message.refusal) body.push(delta({ refusal: message.refusal }));
    for (const [index, call] of (message.tool_calls ?? []).entries()) {
      body.push(delta({ tool_calls: [{ index, id: call.id, type: "function", function: { name: call.function.name, arguments: "" } }] }));
      for (const part of halves(call.function.arguments)) body.push(delta({ tool_calls: [{ index, function: { arguments: part } }] }));
    }
    const wanted = !req || req.body.stream_options?.include_usage === true;
    return { body, end: [delta({}, finish_reason), ...(wanted ? [chunk([], { usage: plain.usage })] : []), sse("[DONE]")] };
  },
  text: (text) => [sse({ choices: [{ delta: { content: text } }] })],
  error: (message) => sse({ error: { code: "server_error", message }, choices: [{ delta: {}, finish_reason: "error" }] }),
};

// Mistral takes no stream_options: the usage is on the event that ends the reply.
export const mistral: Protocol = {
  ...completions,
  events(plain, req) {
    if (req?.body.stream_options) throw new Error("Mistral refuses stream_options");
    const { body } = completions.events(plain);
    return { body, end: [sse({ model: plain.model, choices: [{ index: 0, delta: { content: "" }, finish_reason: plain.choices[0].finish_reason }], usage: plain.usage }), sse("[DONE]")] };
  },
};

// Claude's Messages API: named events, pings, thinking, and a tool's input as pieces of JSON text.
export const claude: Protocol = {
  type: "text/event-stream; charset=utf-8",
  asked: byStream,
  events(plain) {
    const { output_tokens, ...input } = plain.usage;
    const say = (type: string, more: object = {}) => sse({ type, ...more }, type);
    const body = [say("message_start", { message: { ...plain, content: [], stop_reason: null, stop_details: undefined, usage: { ...input, output_tokens: 1 } } }), say("ping")];
    for (const [index, block] of plain.content.entries()) {
      const delta = (d: object) => body.push(say("content_block_delta", { index, delta: d }));
      const empty = block.type === "text" ? { text: "" } : block.type === "tool_use" ? { input: {} } : { thinking: "", signature: "" };
      body.push(say("content_block_start", { index, content_block: { ...block, ...empty } }));
      if (block.type === "text") for (const text of pieces(block.text)) delta({ type: "text_delta", text });
      if (block.type === "tool_use") for (const partial_json of halves(JSON.stringify(block.input))) delta({ type: "input_json_delta", partial_json });
      if (block.type === "thinking") {
        delta({ type: "thinking_delta", thinking: block.thinking });
        delta({ type: "signature_delta", signature: block.signature });
      }
      body.push(say("content_block_stop", { index }));
    }
    const { stop_reason, stop_sequence, stop_details } = plain;
    body.push(say("an_event_made_later"), say("message_delta", { delta: { stop_reason, stop_sequence, stop_details }, usage: { output_tokens } }));
    return { body, end: [say("message_stop")] };
  },
  text: (text) => [
    sse({ type: "message_start", message: { content: [], usage: { input_tokens: 1, output_tokens: 1 } } }),
    sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
    sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }),
  ],
  error: (message) => sse({ type: "error", error: { type: "overloaded_error", message } }, "error"),
};

// Gemini's streamGenerateContent?alt=sse: each event is a small answer of its own; the last one says why it ended.
export const gemini: Protocol = {
  type: "text/event-stream",
  asked: (req) => req.path.endsWith(":streamGenerateContent") && req.query.get("alt") === "sse",
  events(plain) {
    const { content, ...ending } = plain.candidates[0];
    const chunk = (parts: object[], more: object = {}) =>
      `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts }, index: 0, ...more }], usageMetadata: plain.usageMetadata, modelVersion: plain.modelVersion })}\r\n\r\n`;
    const body: string[] = [];
    for (const part of content.parts)
      if (part.text) for (const text of pieces(part.text)) body.push(chunk([{ ...part, text }]));
      else body.push(chunk([part]));
    const last = body.pop()!;
    const event = JSON.parse(last.slice(5));
    return { body, end: [chunk(event.candidates[0].content.parts, ending)] };
  },
  text: (text) => [sse({ candidates: [{ content: { role: "model", parts: [{ text }] } }] })],
  error: (message) => sse({ error: { code: 503, status: "UNAVAILABLE", message } }),
};

// Ollama's own API: a JSON object per line.
export const ollama: Protocol = {
  type: "application/x-ndjson",
  asked: byStream,
  events({ message, ...rest }) {
    const line = (o: object) => `${JSON.stringify(o)}\n`;
    const body = pieces(message.content).map((content) => line({ model: rest.model, message: { role: "assistant", content }, done: false }));
    if (message.tool_calls) body.push(line({ model: rest.model, message: { role: "assistant", content: "", tool_calls: message.tool_calls }, done: false }));
    return { body, end: [line({ ...rest, message: { role: "assistant", content: "" }, done: true })] };
  },
  text: (text) => [`${JSON.stringify({ message: { role: "assistant", content: text }, done: false })}\n`],
  error: (message) => `${JSON.stringify({ error: message })}\n`,
};

// One frame of AWS's event stream, checksums included.
export function awsFrame(headers: Record<string, string>, body: object): Uint8Array {
  const heads = Buffer.concat(
    Object.entries(headers).map(([name, value]) => {
      const size = Buffer.alloc(2);
      size.writeUInt16BE(Buffer.byteLength(value));
      return Buffer.concat([Buffer.from([name.length]), Buffer.from(name), Buffer.from([7]), size, Buffer.from(value)]);
    }),
  );
  const payload = Buffer.from(JSON.stringify(body));
  const prelude = Buffer.alloc(12);
  prelude.writeUInt32BE(16 + heads.length + payload.length, 0);
  prelude.writeUInt32BE(heads.length, 4);
  prelude.writeUInt32BE(Bun.hash.crc32(prelude.subarray(0, 8)), 8);
  const whole = Buffer.concat([prelude, heads, payload]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(Bun.hash.crc32(whole));
  return Buffer.concat([whole, sum]);
}
const aws = (type: string, body: object) => awsFrame({ ":event-type": type, ":content-type": "application/json", ":message-type": "event" }, body);

// Bedrock's ConverseStream.
export const converse: Protocol = {
  type: "application/vnd.amazon.eventstream",
  asked: (req) => req.path.endsWith("/converse-stream"),
  events(plain) {
    const body = [aws("messageStart", { role: "assistant" })];
    for (const [contentBlockIndex, block] of plain.output.message.content.entries()) {
      const delta = (d: object) => body.push(aws("contentBlockDelta", { contentBlockIndex, delta: d }));
      if (block.toolUse) {
        const { input, ...start } = block.toolUse;
        body.push(aws("contentBlockStart", { contentBlockIndex, start: { toolUse: start } }));
        for (const part of halves(JSON.stringify(input))) delta({ toolUse: { input: part } });
      } else for (const text of pieces(block.text)) delta({ text });
      body.push(aws("contentBlockStop", { contentBlockIndex }));
    }
    return { body, end: [aws("messageStop", { stopReason: plain.stopReason }), aws("metadata", { usage: plain.usage, metrics: { latencyMs: 5 } })] };
  },
  text: (text) => [aws("contentBlockDelta", { contentBlockIndex: 0, delta: { text } })],
  error: (message) => awsFrame({ ":exception-type": "modelStreamErrorException", ":content-type": "application/json", ":message-type": "exception" }, { message }),
};

export const bytesOf = (events: Event[]) => Buffer.concat(events.map((e) => (typeof e === "string" ? Buffer.from(e) : e)));

export function streamOf(protocol: Protocol, events: Event[], blockSize = 7): Response {
  const bytes = new Uint8Array(bytesOf(events));
  let at = 0;
  const body = new ReadableStream({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.slice(at, (at += blockSize)));
    },
  });
  return new Response(body, { headers: { "content-type": protocol.type } });
}

// The fake's plain answer as the caller asked for it. A refusal answers as it is: it comes before any event.
export async function asAsked(protocol: Protocol, req: Recorded, res: Response): Promise<Response> {
  if (!res.ok || !protocol.asked(req)) return res;
  const { body, end } = protocol.events(await res.json(), req);
  return streamOf(protocol, [...body, ...end]);
}
