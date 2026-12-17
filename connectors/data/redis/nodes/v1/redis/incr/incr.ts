// redis/incr@1: INCR, and with ttlSeconds an expiry when the key has none (it was just created). Both run in one
// script, so no crash between them leaves a counter that never expires. Redis takes no idempotency key and INCR is not
// safe to repeat: a step that has started before adds nothing and answers maybe_incremented.
import { client, failure, type Ctx } from "../redis";

type Input = { key: string; ttlSeconds?: number };
type Output = { status: "incremented" | "maybe_incremented"; value?: number };

const SCRIPT = `local v = redis.call('INCR', KEYS[1])
if tonumber(ARGV[1]) > 0 and redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return v`;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const redis = client(ctx);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_incremented" };
  try {
    const value = await redis.send("EVAL", [SCRIPT, "1", input.key, String(input.ttlSeconds ?? 0)]);
    return { status: "incremented", value };
  } catch (e) {
    throw failure(e);
  }
}
