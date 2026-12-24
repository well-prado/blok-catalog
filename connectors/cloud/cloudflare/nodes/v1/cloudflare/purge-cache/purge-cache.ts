// cloudflare/purge-cache@1: Clears a site's cache: some addresses, or all of it.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { zoneId: string; urls?: string[]; everything?: boolean };
type Output = { purged: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (Boolean(input.urls?.length) === Boolean(input.everything)) throw fail("invalid_input", "give either urls or everything");
  await call(ctx, "POST", `/zones/${encodeURIComponent(input.zoneId)}/purge_cache`, { json: input.everything ? { purge_everything: true } : { files: input.urls } });
  return { purged: true };
}
