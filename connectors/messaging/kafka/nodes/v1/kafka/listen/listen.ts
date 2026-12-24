// kafka/listen@1: the source of a stream. It follows a topic and hands ctx.deliver each batch with the offsets past it, which
// the host stores in one transaction, so a crash neither skips nor repeats a record. It joins no consumer group.
import type { Ctx } from "../lib/kafka.ts";
import { readFrom, type Entry, type Position } from "../lib/read.ts";

type Input = { topic: string; from?: "earliest" | "latest"; format?: "text" | "json" | "base64" };
type Cursor = { topicId: string; offsets: Position[] };
type SourceMessage = { id: string; key: string | null; orderBy: string; value: Entry };
type SourceCtx = Ctx & { listenMs?: number; cursor?: Cursor | null; deliver: (messages: SourceMessage[], cursor: Cursor) => Promise<number> };

const LISTEN_MS = 5 * 60_000; // then it returns and the host calls it again; a test shortens it
const WAIT_MS = 5_000;
const MAX_RECORDS = 500;
const BATCH_BYTES = 4 * 1024 * 1024; // the worker's line holds 16 MB

export default async function execute(input: Input, ctx: SourceCtx): Promise<{}> {
  const until = Date.now() + (ctx.listenMs ?? LISTEN_MS);
  let cursor = ctx.cursor ?? null;
  for (let first = true; first || Date.now() < until; first = false) {
    const read = await readFrom(
      { ...input, offsets: cursor?.offsets, maxRecords: MAX_RECORDS, maxWaitMs: WAIT_MS }, ctx, cursor ? { topicId: cursor.topicId } : undefined,
    );
    const { topicId } = read;
    const at = new Map((cursor?.topicId === topicId ? cursor.offsets : []).map((o) => [o.partition, o.offset]));
    const offsets = () => [...at].map(([partition, offset]) => ({ partition, offset }));
    let batch: SourceMessage[] = [];
    let bytes = 0;
    for (const r of read.records) {
      const size = JSON.stringify(r).length;
      if (batch.length && bytes + size > BATCH_BYTES) {
        await ctx.deliver(batch, { topicId, offsets: offsets() });
        batch = [];
        bytes = 0;
      }
      batch.push({ id: `${topicId}:${r.partition}:${r.offset}`, key: r.key, orderBy: String(r.partition), value: r });
      bytes += size;
      at.set(r.partition, String(BigInt(r.offset) + 1n));
    }
    const next = { topicId, offsets: read.next };
    // Also with no records: the first time, which keeps where "latest" was and clears the last failure, and past what an
    // aborted transaction left.
    if (first || batch.length || JSON.stringify(next) !== JSON.stringify(cursor)) await ctx.deliver(batch, next);
    cursor = next;
  }
  return {};
}
