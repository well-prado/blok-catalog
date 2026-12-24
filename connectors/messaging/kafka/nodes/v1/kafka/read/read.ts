// kafka/read@1: reads records from a topic starting at the offsets it is given, and answers where to go on. It joins no
// consumer group and commits nothing: the app keeps `next` and passes it back, so a replay reads the same records.
import { fail, failure, readers, topicOf, within, type Consumer, type Ctx, type Topic } from "../lib/kafka.ts";

type Position = { partition: number; offset: string };
type Input = {
  topic: string; offsets?: Position[]; from?: "earliest" | "latest"; maxRecords?: number; maxWaitMs?: number; format?: "text" | "json" | "base64";
};
type Entry = { partition: number; offset: string; key: string | null; value: unknown; headers: { name: string; value: string }[]; timestamp: string };
type Output = { records: Entry[]; next: Position[]; atEnd: boolean };

const TRANSACTIONAL = 0x10; // a batch's attributes (Kafka's message format)
const CONTROL = 0x20;
const EARLIEST = -2n;
const LATEST = -1n;

function valueOf(bytes: Buffer | null, format: Input["format"]): unknown {
  if (!bytes) return null;
  if (format === "base64") return bytes.toString("base64");
  const text = bytes.toString("utf8");
  if (format !== "json") return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // one record that is not JSON does not hold the others
  }
}

// One partition's answer as records from `offset` on, without control records or those of an aborted transaction.
function* recordsOf(answer: any, partition: number, offset: bigint, format: Input["format"]): Generator<{ entry?: Entry; next: bigint }> {
  const aborted = [...(answer.abortedTransactions ?? [])].sort((a: any, b: any) => Number(a.firstOffset - b.firstOffset));
  const dropping = new Set<bigint>();
  for (const batch of answer.records ?? []) {
    const last: bigint = batch.firstOffset + BigInt(batch.lastOffsetDelta);
    while (aborted.length && aborted[0].firstOffset <= last) dropping.add(aborted.shift().producerId);
    const control = Boolean(batch.attributes & CONTROL);
    if (control) dropping.delete(batch.producerId); // its commit or abort marker
    const drop = control || (Boolean(batch.attributes & TRANSACTIONAL) && dropping.has(batch.producerId));
    if (!drop)
      for (const r of batch.records) {
        const at: bigint = batch.firstOffset + BigInt(r.offsetDelta);
        if (at < offset) continue; // a batch comes whole, even when the offset is in its middle
        yield {
          next: at + 1n,
          entry: {
            partition, offset: String(at), key: r.key?.toString("utf8") ?? null, value: valueOf(r.value, format),
            headers: r.headers.map(([name, value]: (Buffer | null)[]) => ({ name: name?.toString() ?? "", value: value?.toString() ?? "" })),
            timestamp: new Date(Number(batch.firstTimestamp + r.timestampDelta)).toISOString(),
          },
        };
      }
    if (last + 1n > offset) yield { next: last + 1n }; // past what was dropped, or compacted away
  }
}

const fetchFrom = (reader: Consumer, topic: Topic, leader: number, at: Map<number, bigint>, waitMs: number) =>
  within(reader.fetch({
    node: leader, maxWaitTime: waitMs, minBytes: 1, maxBytes: 8 * 1024 * 1024, isolationLevel: 1,
    topics: [{
      topicId: topic.id,
      partitions: [...at].filter(([p]) => topic.partitions[p]!.leader === leader).map(([partition, fetchOffset]) => ({
        partition, fetchOffset, currentLeaderEpoch: -1, lastFetchedEpoch: -1, partitionMaxBytes: 1024 * 1024,
      })),
    }],
  }));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const max = input.maxRecords ?? 100;
  const until = Date.now() + (input.maxWaitMs ?? 1000);
  const reader = readers.get(ctx);
  try {
    const topic = await topicOf(reader, input.topic);
    const given = new Map((input.offsets ?? []).map((o) => [o.partition, BigInt(o.offset)]));
    for (const p of given.keys()) if (p >= topic.partitions.length) throw fail("not_found", `the topic "${input.topic}" has no partition ${p}`);
    const starts = (await within(reader.listOffsets({ topics: [input.topic], timestamp: input.from === "latest" ? LATEST : EARLIEST }))).get(input.topic)!;
    const at = new Map(topic.partitions.map((_, p) => [p, given.get(p) ?? starts[p]!]));

    const records: Entry[] = [];
    const ends = new Map<number, bigint>();
    const behind = () => [...at].some(([p, offset]) => offset < (ends.get(p) ?? 0n));
    for (let first = true; first || (records.length < max && (behind() || (!records.length && Date.now() < until))); first = false) {
      // What is there already comes at once; the wait is only for a topic with nothing new.
      const wait = first || behind() ? 0 : Math.min(until - Date.now(), 500);
      const leaders = [...new Set(topic.partitions.map((p) => p.leader))];
      for (const answer of await Promise.all(leaders.map((l) => fetchFrom(reader, topic, l, at, Math.max(wait, 0)))))
        for (const p of answer.responses.flatMap((r: any) => r.partitions)) {
          ends.set(p.partitionIndex, p.lastStableOffset);
          for (const { entry, next } of recordsOf(p, p.partitionIndex, at.get(p.partitionIndex)!, input.format)) {
            if (records.length === max) break;
            if (entry) records.push(entry);
            at.set(p.partitionIndex, next);
          }
        }
    }
    return { records, next: [...at].map(([partition, offset]) => ({ partition, offset: String(offset) })), atEnd: !behind() };
  } catch (e) {
    const error: any = failure(e);
    if (error.code === "upstream_unavailable") readers.drop(ctx);
    throw error;
  }
}
