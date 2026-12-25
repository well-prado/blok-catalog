// nats/listen@1: the source of a stream. It consumes a JetStream stream through a durable consumer and acknowledges a message
// only after ctx.deliver stored it in the app's database. The message's sequence is its id, so one that comes again is dropped.
import { AckPolicy, DeliverPolicy, fail, jetstreamManager, plain, session, valueOf, type ConsumerInfo, type Ctx, type Format, type JsMsg } from "../lib/nats.ts";

type Input = { stream: string; consumer: string; subjects?: string[]; from?: "earliest" | "latest"; format?: Format };
type Entry = { subject: string; value: unknown; headers: Record<string, string>; sequence: number; publishedAt: string };
type SourceMessage = { id: string; key: string; value: Entry };
type SourceCtx = Ctx & { listenMs?: number; deliver: (messages: SourceMessage[], cursor?: unknown) => Promise<number> };
type Manager = Awaited<ReturnType<typeof jetstreamManager>>;

const LISTEN_MS = 5 * 60_000; // then it returns and the host calls it again; a test shortens it
const PULL = 200;
const BATCH = 100;
const BATCH_BYTES = 4 * 1024 * 1024; // the worker's line holds 16 MB

async function durable(jsm: Manager, input: Input): Promise<void> {
  const { stream, consumer, subjects } = input;
  let found: ConsumerInfo;
  try {
    found = await jsm.consumers.info(stream, consumer);
  } catch (e: any) {
    if (e?.name !== "ConsumerNotFoundError") throw e;
    const deliver_policy = input.from === "latest" ? DeliverPolicy.New : DeliverPolicy.All;
    await jsm.consumers.add(stream, { durable_name: consumer, ack_policy: AckPolicy.Explicit, deliver_policy, ...(subjects ? { filter_subjects: subjects } : {}) });
    return;
  }
  const { config } = found;
  if (config.ack_policy !== AckPolicy.Explicit || config.deliver_subject)
    throw fail("conflict", `the consumer "${consumer}" exists and is not a pull consumer with explicit acknowledgement: use another name`);
  const now = config.filter_subjects ?? (config.filter_subject ? [config.filter_subject] : []);
  if (subjects && [...subjects].sort().join(" ") !== [...now].sort().join(" ")) await jsm.consumers.update(stream, consumer, { filter_subjects: subjects });
}

export default async function execute(input: Input, ctx: SourceCtx): Promise<{}> {
  const until = Date.now() + (ctx.listenMs ?? LISTEN_MS);
  return session(ctx, "upstream_unavailable", async (nc) => {
    const jsm = await jetstreamManager(nc);
    const { created } = await jsm.streams.info(input.stream); // a stream made again counts from 1 again
    await durable(jsm, input);
    const waiting: JsMsg[] = [];
    let ended: Error | undefined;
    let wake = () => {};
    const consumer = await jsm.jetstream().consumers.get(input.stream, input.consumer);
    const messages = await consumer.consume({ max_messages: PULL, abort_on_missing_resource: true, callback: (m) => (waiting.push(m), wake()) });
    void messages.closed().then((e) => {
      const deleted = !nc.isClosed() && (!e || /deleted|not found/i.test(e.message));
      ended = deleted ? fail("not_found", `NATS stopped the consumer "${input.consumer}": it was deleted`) : e ?? fail("upstream_unavailable", "the connection to NATS closed");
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
      while (count < Math.min(waiting.length, BATCH) && (count === 0 || bytes + waiting[count]!.data.length <= BATCH_BYTES)) bytes += waiting[count++]!.data.length;
      const batch = waiting.splice(0, count);
      await ctx.deliver(batch.map((m) => ({
        id: `${created}:${m.seq}`,
        key: m.subject,
        value: { subject: m.subject, value: valueOf(m.data, input.format), headers: plain(m.headers), sequence: m.seq, publishedAt: m.time.toISOString() },
      })));
      for (const m of batch) m.ack();
    }
    if (ended) throw ended;
    for (const m of waiting) m.nak(); // for the next call, at once
    await nc.flush();
    return {};
  });
}
