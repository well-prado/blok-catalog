// supabase/delete@1: Deletes the rows that match the filters.
import { call, type Ctx, filtersOf } from "../lib/client.ts";

type Input = { table: string; filters: string[] };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "DELETE", `/rest/v1/${encodeURIComponent(input.table)}?${filtersOf(input.filters)}`, {
    headers: { prefer: "return=representation" },
  });
  return { rows: data };
}
