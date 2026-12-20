// redis/get@1 (implements kv/get@1): reads a string key; a missing key answers found false and value null. A read: a
// replayed step simply reads again.
import { client, failure, type Ctx } from "../lib/redis";

export default async function execute(input: { key: string }, ctx: Ctx): Promise<{ found: boolean; value: string | null }> {
  const redis = client(ctx);
  try {
    const value = await redis.get(input.key);
    return { found: value !== null, value };
  } catch (e) {
    throw failure(e);
  }
}
