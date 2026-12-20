// upstash/incr@1 (implements kv/incr@1): INCRBY (by, default 1), and with ttlSeconds an expiry when the key has none (it was just
// created: a rate-limit window). Both run in one EVAL, so no failure between them leaves a counter that never expires.
// INCRBY is not idempotent: a step that runs again adds again (see the README).
import { checkKey, upstash, type Ctx } from "../lib/client.ts";

const SCRIPT = `local v = redis.call('INCRBY', KEYS[1], ARGV[2])
if tonumber(ARGV[1]) > 0 and redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return v`;

export default async function execute(input: { key: string; by?: number; ttlSeconds?: number }, ctx: Ctx) {
  const run = upstash(ctx);
  checkKey(input.key);
  const value = await run(["EVAL", SCRIPT, 1, input.key, input.ttlSeconds ?? 0, input.by ?? 1]);
  return { found: true as const, value: Number(value) };
}
