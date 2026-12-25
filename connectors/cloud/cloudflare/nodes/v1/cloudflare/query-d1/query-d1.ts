// cloudflare/query-d1@1: Runs one SQL statement on a D1 database. A write whose answer was lost may have happened:
// make it safe to repeat.
import { call, type Ctx, accountOf } from "../lib/client.ts";

type Input = { databaseId: string; sql: string; params?: unknown[] };
type Output = { rows: unknown[]; changes: number; lastRowId: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/accounts/${encodeURIComponent(accountOf(ctx))}/d1/database/${encodeURIComponent(input.databaseId)}/query`, { json: { sql: input.sql, params: input.params } });
  const [r] = data.result;
  return { rows: r.results ?? [], changes: r.meta?.changes ?? 0, lastRowId: r.meta?.last_row_id ?? null };
}
