// redis/delete@1: DEL of one or more keys. Safe to repeat: a key already gone just does not count.
import { client, failure, type Ctx } from "../lib/redis";

export default async function execute(input: { keys: string[] }, ctx: Ctx): Promise<{ deleted: number }> {
  const redis = client(ctx);
  try {
    return { deleted: Number(await redis.send("DEL", input.keys)) };
  } catch (e) {
    throw failure(e);
  }
}
