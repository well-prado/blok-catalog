// redis/list-range@1: LRANGE and LLEN. A read: a replayed step simply reads again.
import { client, failure, type Ctx } from "../lib/redis";

type Input = { key: string; from?: number; to?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<{ values: string[]; length: number }> {
  const redis = client(ctx);
  try {
    const [values, length] = await Promise.all([
      redis.send("LRANGE", [input.key, String(input.from ?? 0), String(input.to ?? 99)]),
      redis.send("LLEN", [input.key]),
    ]);
    return { values, length: Number(length) };
  } catch (e) {
    throw failure(e);
  }
}
