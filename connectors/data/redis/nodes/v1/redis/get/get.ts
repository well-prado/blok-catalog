// redis/get@1: reads a string key; a missing key answers null. A read: a replayed step simply reads again.
import { client, failure, type Ctx } from "../redis";

export default async function execute(input: { key: string }, ctx: Ctx): Promise<{ value: string | null }> {
  const redis = client(ctx);
  try {
    return { value: await redis.get(input.key) };
  } catch (e) {
    throw failure(e);
  }
}
