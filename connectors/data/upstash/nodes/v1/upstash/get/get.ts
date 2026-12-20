// upstash/get@1 (implements kv/get@1): GET over the Upstash Redis REST API. A missing key answers found false.
import { checkKey, upstash, type Ctx } from "../lib/client.ts";

export default async function execute(input: { key: string }, ctx: Ctx): Promise<{ found: boolean; value?: string }> {
  const run = upstash(ctx);
  checkKey(input.key);
  const value = await run(["GET", input.key]);
  return value === null || value === undefined ? { found: false } : { found: true, value: String(value) };
}
