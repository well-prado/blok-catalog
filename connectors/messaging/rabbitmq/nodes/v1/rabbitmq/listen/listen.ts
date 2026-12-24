// rabbitmq/listen@1: the source of a stream. It consumes a queue and acknowledges a message only after ctx.deliver stored it
// in the app's database, so a crash leaves it in the queue. The host calls it again each time it returns.
import { connect, fail, failure, messageOf, type ConsumeMessage, type Ctx, type Format } from "../lib/rabbitmq.ts";

type Input = { queue: string; format?: Format };
type SourceMessage = { id: string; value: unknown };
type SourceCtx = Ctx & { listenMs?: number; deliver: (messages: SourceMessage[], cursor?: unknown) => Promise<number> };

const LISTEN_MS = 5 * 60_000; // then it returns and the host calls it again; a test shortens it
const PREFETCH = 200;
const BATCH = 100;
const BATCH_BYTES = 4 * 1024 * 1024; // the worker's line holds 16 MB

export default async function execute(input: Input, ctx: SourceCtx): Promise<{}> {
  const until = Date.now() + (ctx.listenMs ?? LISTEN_MS);
  const connection = await connect(ctx, "upstream_unavailable");
  const channel = await connection.createChannel().catch((e) => Promise.reject(failure(e)));
  const waiting: ConsumeMessage[] = [];
  let ended: Error | undefined;
  let wake = () => {};
  const end = (e: Error) => {
    ended ??= e;
    wake();
  };
  channel.on("error", (e) => end(failure(e)));
  channel.on("close", () => end(fail("upstream_unavailable", "the channel to RabbitMQ closed")));
  try {
    await channel.prefetch(PREFETCH);
    await channel.consume(input.queue, (m) => {
      if (!m) return end(fail("not_found", `RabbitMQ stopped the consumer: the queue "${input.queue}" was deleted or moved`));
      waiting.push(m);
      wake();
    });
    await ctx.deliver([]); // listening: clears the last failure
    while (!ended && Date.now() < until) {
      if (!waiting.length) {
        const timer = setTimeout(() => wake(), until - Date.now());
        await new Promise<void>((resolve) => (wake = resolve));
        clearTimeout(timer);
        continue;
      }
      let bytes = 0;
      let count = 0;
      while (count < Math.min(waiting.length, BATCH) && (count === 0 || bytes + waiting[count]!.content.length <= BATCH_BYTES))
        bytes += waiting[count++]!.content.length;
      const batch = waiting.splice(0, count);
      await ctx.deliver(batch.map((m) => ({ id: m.properties.messageId || crypto.randomUUID(), value: messageOf(m, input.format) })));
      if (!ended) channel.ack(batch.at(-1)!, true); // and every one before it
    }
    if (ended) throw ended;
    await channel.close(); // sends the acknowledgements, and puts back what was not delivered
    return {};
  } catch (e) {
    channel.close().catch(() => {});
    throw failure(ended ?? e);
  }
}
