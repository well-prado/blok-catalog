// redis/push@1: RPUSH (or LPUSH) and, with keep, LTRIM in the same script, so a crash never leaves the list too long.
// Pushing twice is not safe: a step that has started before adds nothing and answers maybe_pushed.
import { client, failure, type Ctx } from "../lib/redis";

type Input = { key: string; values: string[]; start?: boolean; keep?: number };
type Output = { status: "pushed" | "maybe_pushed"; length: number };

const SCRIPT = `local side, keep = ARGV[1], tonumber(ARGV[2])
for i = 3, #ARGV do redis.call(side, KEYS[1], ARGV[i]) end
if keep > 0 then
  if side == 'LPUSH' then redis.call('LTRIM', KEYS[1], 0, keep - 1) else redis.call('LTRIM', KEYS[1], -keep, -1) end
end
return redis.call('LLEN', KEYS[1])`;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const redis = client(ctx);
  try {
    if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_pushed", length: Number(await redis.send("LLEN", [input.key])) };
    const args = [SCRIPT, "1", input.key, input.start ? "LPUSH" : "RPUSH", String(input.keep ?? 0), ...input.values];
    return { status: "pushed", length: Number(await redis.send("EVAL", args)) };
  } catch (e) {
    throw failure(e);
  }
}
