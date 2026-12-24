// rabbitmq/get-messages@1: up to `limit` messages waiting in a queue. By default they go back to the queue (a look);
// with remove they leave it before the next step runs, so a crash right after loses them (at most once).
import { connect, failure, type Ctx, type GetMessage } from "../lib/rabbitmq.ts";

type Input = { queue: string; limit?: number; remove?: boolean; format?: "text" | "json" | "base64" };
type Message = {
  value: unknown; messageId: string | null; exchange: string; routingKey: string; contentType: string | null; headers: unknown;
  redelivered: boolean; sentAt: string | null;
};
type Output = { messages: Message[]; left: number };

function valueOf(bytes: Buffer, format: Input["format"]): unknown {
  if (format === "base64") return bytes.toString("base64");
  const text = bytes.toString("utf8");
  if (format !== "json") return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // one message that is not JSON does not hold the others
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const connection = await connect(ctx, "upstream_unavailable");
  const channel = await connection.createChannel().catch((e) => Promise.reject(failure(e)));
  channel.on("error", () => {}); // the pending call rejects with it
  try {
    const got: GetMessage[] = [];
    let left = 0;
    while (got.length < (input.limit ?? 10)) {
      const m = await channel.get(input.queue, { noAck: false });
      if (!m) break;
      got.push(m);
      left = m.fields.messageCount;
    }
    if (input.remove) for (const m of got) channel.ack(m);
    // Closing the channel puts back, in their order, the messages that were not acknowledged.
    await channel.close();
    return {
      messages: got.map(({ content, fields, properties: p }) => ({
        value: valueOf(content, input.format), messageId: p.messageId ?? null, exchange: fields.exchange, routingKey: fields.routingKey,
        contentType: p.contentType ?? null, headers: p.headers ?? {}, redelivered: fields.redelivered,
        sentAt: p.timestamp ? new Date(p.timestamp * 1000).toISOString() : null,
      })),
      left,
    };
  } catch (e) {
    throw failure(e);
  }
}
