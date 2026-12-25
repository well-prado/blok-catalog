// A streamed Ollama chat (a JSON object per line) read back into the body a plain call answers, while each piece of its text goes
// to `write` (BLOK's ctx.write: there only when a caller listens).

export type Write = (piece: { text: string }) => Promise<void>;

// Each line that is not empty. `broken` names a failure on the wire; the consumer's own errors never pass through it.
async function* lines(res: Response, broken: (e: unknown) => Error): AsyncGenerator<string> {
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
      const whole = rest.split("\n");
      rest = done ? "" : whole.pop()!;
      for (const line of whole) if (line.trim()) yield line;
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {}); // whoever stops reading also stops the model
  }
}

// The body of the plain answer, or {error} when the server reports one on the way. A stream that ends before "done" is
// a lost answer, never a short one.
export async function readChat(res: Response, write: Write, broken: (e: unknown) => Error): Promise<any> {
  let content = "";
  const calls: any[] = [];
  for await (const line of lines(res, broken)) {
    let chunk: any;
    try {
      chunk = JSON.parse(line);
    } catch {
      throw broken({ code: "a line that is not JSON" });
    }
    if (chunk?.error) return { error: chunk.error };
    calls.push(...(chunk?.message?.tool_calls ?? []));
    const text = chunk?.message?.content;
    if (typeof text === "string" && text) {
      content += text;
      await write({ text });
    }
    if (chunk?.done) return { ...chunk, message: { role: "assistant", content, ...(calls.length ? { tool_calls: calls } : {}) } };
  }
  throw broken({ code: "the stream ended early" });
}

export type Pieces = { read: (res: Response, broken: (e: unknown) => Error) => Promise<any>; whole: (data: any) => Promise<void> };

export const inPieces = (write: Write | undefined): Pieces | undefined =>
  write && {
    read: (res, broken) => readChat(res, write, broken),
    whole: async (data) => {
      const text = data?.message?.content;
      if (typeof text === "string" && text) await write({ text });
    },
  };
