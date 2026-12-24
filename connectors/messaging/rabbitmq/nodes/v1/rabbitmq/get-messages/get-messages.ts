// rabbitmq/get-messages@1: up to `limit` messages waiting in a queue. By default they go back to the queue (a look);
// with remove they leave it before the next step runs, so a crash right after loses them (at most once).
import { connect, failure, messageOf, type Ctx, type Format, type GetMessage, type Message } from "../lib/rabbitmq.ts";

type Input = { queue: string; limit?: number; remove?: boolean; format?: Format };
type Output = { messages: Message[]; left: number };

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
      messages: got.map((m) => messageOf(m, input.format)),
      left,
    };
  } catch (e) {
    throw failure(e);
  }
}
