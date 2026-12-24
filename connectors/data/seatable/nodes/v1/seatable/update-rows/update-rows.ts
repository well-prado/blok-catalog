// seatable/update-rows@1: Changes some columns of rows.
import { type Ctx, base } from "../lib/client.ts";

type Input = { table: string; updates: { id: string; values: Record<string, unknown> }[] };
type Output = { updated: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await base(ctx, "PUT", "/rows/", { json: { table_name: input.table, updates: input.updates.map((u) => ({ row_id: u.id, row: u.values })) } });
  return { updated: input.updates.length };
}
