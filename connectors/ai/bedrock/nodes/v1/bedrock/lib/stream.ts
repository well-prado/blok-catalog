// A streamed Converse (ConverseStream, in AWS's binary event stream) read back into the body a plain call answers, while each piece of its text goes
// to `write` (BLOK's ctx.write: there only when a caller listens).

export type Write = (piece: { text: string }) => Promise<void>;

type Frame = { headers: Record<string, string>; body: any };

// How many bytes a header's value takes, by its type; 6 (bytes) and 7 (text) say it in two bytes before it.
const SIZES = [0, 0, 1, 2, 4, 8, -1, -1, 8, 16];

// One frame: total length, headers' length, a checksum, the headers, the payload, a checksum. TLS already guards the
// bytes, so the checksums are not computed again.
function decode(frame: Uint8Array): Frame {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const text = new TextDecoder();
  const end = 12 + view.getUint32(4);
  const headers: Record<string, string> = {};
  for (let at = 12; at < end; ) {
    const nameEnd = at + 1 + frame[at]!;
    const name = text.decode(frame.subarray(at + 1, nameEnd));
    const type = frame[nameEnd]!;
    const sized = SIZES[type] === -1;
    const from = nameEnd + (sized ? 3 : 1);
    at = from + (sized ? view.getUint16(nameEnd + 1) : SIZES[type]!);
    if (type === 7) headers[name] = text.decode(frame.subarray(from, at));
  }
  const payload = text.decode(frame.subarray(end, frame.length - 4));
  return { headers, body: payload ? JSON.parse(payload) : {} };
}

async function* frames(res: Response, broken: (e: unknown) => Error): AsyncGenerator<Frame> {
  if (!res.body) return;
  const reader = res.body.getReader();
  let rest = new Uint8Array();
  try {
    for (;;) {
      const { done, value } = await reader.read().catch((e) => {
        throw broken(e);
      });
      if (done) return;
      const joined = new Uint8Array(rest.length + value.length);
      joined.set(rest);
      joined.set(value, rest.length);
      rest = joined;
      while (rest.length >= 12) {
        const size = new DataView(rest.buffer, rest.byteOffset).getUint32(0);
        if (size < 16 || size > 16 * 1024 * 1024) throw broken({ code: "a frame that is not an event" });
        if (rest.length < size) break;
        let frame: Frame;
        try {
          frame = decode(rest.subarray(0, size));
        } catch {
          throw broken({ code: "a frame that is not an event" });
        }
        rest = rest.slice(size);
        yield frame;
      }
    }
  } finally {
    await reader.cancel().catch(() => {}); // whoever stops reading also stops the model
  }
}

// The body of the plain answer, or {exception, message} when Bedrock reports one on the way. A stream that ends before
// messageStop is a lost answer, never a short one.
export async function readConverse(res: Response, write: Write, broken: (e: unknown) => Error): Promise<any> {
  const blocks: any[] = [];
  let stopReason: string | undefined;
  let usage: unknown;
  for await (const { headers, body } of frames(res, broken)) {
    if (headers[":message-type"] === "exception") return { exception: headers[":exception-type"], message: body.message };
    if (headers[":message-type"] === "error") return { exception: headers[":error-code"], message: headers[":error-message"] };
    const event = headers[":event-type"];
    const at = body.contentBlockIndex;
    if (event === "contentBlockStart" && body.start?.toolUse) blocks[at] = { toolUse: { ...body.start.toolUse, input: "" } };
    else if (event === "contentBlockDelta" && body.delta?.toolUse) blocks[at].toolUse.input += body.delta.toolUse.input ?? "";
    else if (event === "contentBlockDelta" && body.delta?.text) {
      blocks[at] = { text: (blocks[at]?.text ?? "") + body.delta.text };
      await write({ text: body.delta.text });
    } else if (event === "messageStop") stopReason = body.stopReason;
    else if (event === "metadata") usage = body.usage;
  }
  if (stopReason === undefined) throw broken({ code: "the stream ended early" });
  for (const { toolUse } of blocks.filter((b) => b?.toolUse))
    try {
      toolUse.input = JSON.parse(toolUse.input || "{}");
    } catch {
      toolUse.input = { _raw: toolUse.input }; // cut by maxTokens: stopReason says so
    }
  return { output: { message: { role: "assistant", content: blocks.filter(Boolean) } }, stopReason, usage };
}

export type Pieces = { read: (res: Response, broken: (e: unknown) => Error) => Promise<any>; whole: (data: any) => Promise<void> };

export const inPieces = (write: Write | undefined): Pieces | undefined =>
  write && {
    read: (res, broken) => readConverse(res, write, broken),
    whole: async (data) => {
      const text = (data?.output?.message?.content ?? []).map((p: any) => p.text ?? "").join("");
      if (text) await write({ text });
    },
  };
