// kafka/read@1: reads records from a topic starting at the offsets it is given, and answers where to go on. It joins no
// consumer group and commits nothing: the app keeps `next` and passes it back, so a replay reads the same records.
import type { Ctx } from "../lib/kafka.ts";
import { readFrom, type Input, type Output } from "../lib/read.ts";

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { records, next, atEnd } = await readFrom(input, ctx);
  return { records, next, atEnd };
}
