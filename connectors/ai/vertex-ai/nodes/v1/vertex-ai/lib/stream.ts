// A streamed generateContent (server-sent events, ?alt=sse) read back into the body a plain call answers, while each piece of its text goes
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

// Text that goes on joins the part before it. A part with a thought signature stays a part of its own, as Gemini asks.
function addPart(parts: any[], part: any) {
  const last = parts.at(-1);
  const plain = (p: any) => typeof p?.text === "string" && !p.thoughtSignature;
  if (plain(last) && plain(part) && Boolean(last.thought) === Boolean(part.thought)) last.text += part.text;
  else parts.push({ ...part });
}

// The body of the plain answer, or {error} when the service reports one on the way. A stream that ends with neither a
// finishReason nor a blocked prompt is a lost answer, never a short one.
export async function readGenerate(res: Response, write: Write, broken: (e: unknown) => Error): Promise<any> {
  const parts: any[] = [];
  let whole: any = {};
  let candidate: any;
  for await (const data of events(res, broken)) {
    let chunk: any;
    try {
      chunk = JSON.parse(data);
    } catch {
      throw broken({ code: "an event that is not JSON" });
    }
    if (chunk?.error) return { error: chunk.error };
    whole = { ...whole, ...chunk }; // usageMetadata counts so far
    const next = chunk?.candidates?.[0];
    if (!next) continue;
    candidate = { ...candidate, ...next };
    for (const part of next.content?.parts ?? []) {
      addPart(parts, part);
      if (typeof part?.text === "string" && part.text && !part.thought) await write({ text: part.text });
    }
  }
  if (!candidate?.finishReason && !whole.promptFeedback?.blockReason) throw broken({ code: "the stream ended early" });
  return { ...whole, candidates: candidate && [{ ...candidate, content: { role: "model", parts } }] };
}

const textOf = (data: any) => (data?.candidates?.[0]?.content?.parts ?? []).filter((p: any) => typeof p?.text === "string" && !p.thought).map((p: any) => p.text).join("");

export type Pieces = { read: (res: Response, broken: (e: unknown) => Error) => Promise<any>; whole: (data: any) => Promise<void> };

export const inPieces = (write: Write | undefined): Pieces | undefined =>
  write && {
    read: (res, broken) => readGenerate(res, write, broken),
    whole: async (data) => {
      const text = textOf(data);
      if (text) await write({ text });
    },
  };
