// seatable/query@1: Only SELECT: SeaTable's endpoint also takes writes, which this node refuses.
import { fail, type Ctx, base } from "../lib/client.ts";

type Input = { sql: string; params?: unknown[] };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!/^\s*select\b/i.test(input.sql)) throw fail("invalid_input", "only a SELECT; add-rows and update-rows write");
  return { rows: (await base(ctx, "POST", "/sql/", { json: { sql: input.sql, parameters: input.params, convert_keys: true } })).results };
}
