// upstash/set@1 (implements kv/set@1): SET, with EX when ttlSeconds is given, over the Upstash Redis REST API. Setting
// the same value again leaves the same state, so a repeated step is safe.
import { checkKey, upstash, type Ctx } from "../lib/client.ts";

type Input = { key: string; value: string; ttlSeconds?: number };

export default async function execute(input: Input, ctx: Ctx) {
  const run = upstash(ctx);
  checkKey(input.key);
  const command: (string | number)[] = ["SET", input.key, input.value];
  if (input.ttlSeconds !== undefined) command.push("EX", input.ttlSeconds);
  await run(command);
  return { ok: true as const, status: "set" as const, found: true as const, value: input.value };
}
