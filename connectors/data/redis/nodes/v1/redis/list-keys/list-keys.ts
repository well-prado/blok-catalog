// redis/list-keys@1: SCAN until limit keys match. A read: a replayed step simply reads again.
import { client, failure, type Ctx } from "../lib/redis";

type Input = { pattern: string; limit?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<{ keys: string[]; truncated: boolean }> {
  const redis = client(ctx);
  const limit = input.limit ?? 100;
  const keys = new Set<string>(); // SCAN may answer the same key twice
  try {
    let cursor = "0";
    do {
      const [next, page] = await redis.send("SCAN", [cursor, "MATCH", input.pattern, "COUNT", "500"]);
      for (const key of page) keys.add(key);
      cursor = String(next);
    } while (cursor !== "0" && keys.size <= limit);
  } catch (e) {
    throw failure(e);
  }
  return { keys: [...keys].slice(0, limit), truncated: keys.size > limit };
}
