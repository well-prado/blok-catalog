// What a Chat Completions fake answers to a request with "stream": true: its own plain answer cut into the events the
// OpenAI, Azure and OpenRouter APIs document. A role first, the text word by word, a refusal, each tool call's id and
// name before its arguments in two parts, the finish_reason, the usage with no choice when stream_options asks for it,
// then [DONE]. A comment line and a first event with no choice (Azure's prompt filter) are in every stream, and the
// bytes leave in blocks that end anywhere, inside a character too.
import type { Recorded } from "./fake-http";

const event = (data: unknown) => `data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;

export function streamOf(events: string, blockSize = 7): Response {
  const bytes = new TextEncoder().encode(events);
  let at = 0;
  const body = new ReadableStream({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.slice(at, (at += blockSize)));
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8" } });
}

export function eventsOf(plain: any, withUsage: boolean): string {
  const { message, finish_reason } = plain.choices[0];
  const chunk = (choices: object[], more: object = {}) =>
    event({ id: plain.id, object: "chat.completion.chunk", created: plain.created, model: plain.model, choices, ...more });
  const delta = (d: object, finish: string | null = null) => chunk([{ index: 0, delta: d, finish_reason: finish }]);
  let out = `: PROCESSING\n\n${chunk([], { prompt_filter_results: [] })}${delta({ role: "assistant", content: "" })}`;
  for (const piece of String(message.content ?? "").match(/\s*\S+|\s+$/g) ?? []) out += delta({ content: piece });
  if (message.refusal) out += delta({ refusal: message.refusal });
  for (const [index, call] of (message.tool_calls ?? []).entries()) {
    const { name, arguments: args } = call.function;
    const half = Math.ceil(args.length / 2);
    out += delta({ tool_calls: [{ index, id: call.id, type: "function", function: { name, arguments: "" } }] });
    for (const part of [args.slice(0, half), args.slice(half)]) out += delta({ tool_calls: [{ index, function: { arguments: part } }] });
  }
  out += delta({}, finish_reason);
  if (withUsage) out += chunk([], { usage: plain.usage });
  return out + event("[DONE]");
}

// The fake's answer as the caller asked for it. An error answers as it is: it comes before any event.
export async function asAsked(req: Recorded, res: Response): Promise<Response> {
  if (!res.ok || req.body?.stream !== true) return res;
  const plain = await res.clone().json();
  return plain.choices ? streamOf(eventsOf(plain, req.body.stream_options?.include_usage === true)) : res;
}
