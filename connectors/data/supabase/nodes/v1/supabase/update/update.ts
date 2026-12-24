// supabase/update@1: Changes the rows that match the filters.
import { call, type Ctx, filtersOf } from "../lib/client.ts";

type Input = { table: string; filters: string[]; values: Record<string, unknown> };
type Output = { rows: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/rest/v1/${encodeURIComponent(input.table)}?${filtersOf(input.filters)}`, {
    json: input.values, headers: { prefer: "return=representation" },
  });
  return { rows: data };
}
