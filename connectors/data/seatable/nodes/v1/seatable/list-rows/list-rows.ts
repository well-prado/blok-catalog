// seatable/list-rows@1: Lists a table's rows, by column name.
import { type Ctx, base } from "../lib/client.ts";

type Input = { table: string; view?: string; start?: number; limit?: number };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await base(ctx, "GET", "/rows/", {
    query: { table_name: input.table, view_name: input.view, start: input.start, limit: input.limit ?? 100, convert_keys: true },
  });
  return { rows: data.rows };
}
