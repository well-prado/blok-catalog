// kafka/produce@1: writes records to a topic and waits until every in-sync replica has them. Kafka takes no idempotency
// key from one process to the next: a step that has started before writes nothing and answers maybe_sent, unless
// atLeastOnce is on. Every record carries a blok-message-id header, the same on every start, so a consumer can drop repeats.
import { fail, failure, producers, topicOf, within, type Ctx } from "../lib/kafka.ts";

type Item = { key?: string; value: unknown; headers?: Record<string, string>; partition?: number };
type Input = { topic: string; records: Item[]; atLeastOnce?: boolean };
type Output = { status: "sent" | "maybe_sent"; count: number; offsets: { partition: number; offset: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", count: 0, offsets: [] };
  const producer = producers.get(ctx);
  let lost = "kafka_not_sent"; // until the records leave, a failure means nothing was written
  try {
    const { partitions } = await topicOf(producer, input.topic);
    const missing = input.records.find((r) => (r.partition ?? 0) >= partitions.length);
    if (missing) throw fail("not_found", `the topic "${input.topic}" has ${partitions.length} partitions, no ${missing.partition}`);
    const id = ctx.stepKey ?? crypto.randomUUID();
    lost = "upstream_unavailable";
    const done = await within(producer.send({
      messages: input.records.map((r, i) => ({
        topic: input.topic, key: r.key, partition: r.partition, headers: { "blok-message-id": `${id}#${i}`, ...r.headers },
        // null is Kafka's tombstone: a compacted topic drops the key.
        value: r.value === null ? undefined : typeof r.value === "string" ? r.value : JSON.stringify(r.value),
      })),
    }));
    return {
      status: "sent", count: input.records.length,
      offsets: (done.offsets ?? []).map((o) => ({ partition: o.partition, offset: String(o.offset) })).sort((a, b) => a.partition - b.partition),
    };
  } catch (e) {
    const error: any = failure(e, lost);
    if (["kafka_not_sent", "upstream_unavailable"].includes(error.code)) producers.drop(ctx);
    throw error;
  }
}
