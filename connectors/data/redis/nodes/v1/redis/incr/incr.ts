// redis/incr@1 (implements kv/incr@1): INCRBY (by, default 1), and with ttlSeconds an expiry when the key has none (it
// was just created). Both run in one script, so no crash between them leaves a counter that never expires. Redis
// takes no idempotency key and INCRBY is not safe to repeat: a step that has started before adds nothing, reads the
// counter and answers maybe_incremented with its current value (0 when the key is missing).
import { client, failure, type Ctx } from "../lib/redis";

type Input = { key: string; by?: number; ttlSeconds?: number };
type Output = { status: "incremented" | "maybe_incremented"; value: number };

const SCRIPT = `local v = redis.call('INCRBY', KEYS[1], ARGV[2])
if tonumber(ARGV[1]) > 0 and redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return v`;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const redis = client(ctx);
  try {
    if ((ctx.stepStarts ?? 1) > 1) {
      const now = await redis.get(input.key);
      const value = Number(now ?? 0);
      if (!Number.isSafeInteger(value)) throw fail("conflict", "ERR value is not an integer or out of range");
      return { status: "maybe_incremented", value };
    }
    const value = await redis.send("EVAL", [SCRIPT, "1", input.key, String(input.ttlSeconds ?? 0), String(input.by ?? 1)]);
    return { status: "incremented", value };
  } catch (e: any) {
    throw e?.code === "conflict" ? e : failure(e);
  }
}
